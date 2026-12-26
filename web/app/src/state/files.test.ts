import { describe, expect, it } from 'vitest';
import { allowed, cleanName, errorText, extsFor, limitsLine, FilesHost, freeName, kindOf, MAX_FILES, MAX_LISTED, MAX_SHARED_BYTES, memoryDisk, sameName, validName, validPerson } from './files';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const png = () => new Blob([PNG], { type: 'image/png' });
const md = (t: string) => new Blob([t], { type: 'text/plain' });

describe('file names', () => {
  it('keeps one plain name: no folders, no control or direction characters, nothing Windows refuses', () => {
    expect(cleanName('../../game.json')).toBe('game.json');
    expect(cleanName('..\\..\\secrets.md')).toBe('secrets.md');
    expect(cleanName('a/b/../c.md')).toBe('c.md');
    expect(cleanName('Note\u202Edm.exe')).toBe('Notedm.exe');
    expect(cleanName('What? <now>.md')).toBe('What_ _now_.md');
    expect(cleanName(' .hidden.md. ')).toBe('hidden.md');
    expect(cleanName('con.md')).toBe('_con.md');
    expect(cleanName('x'.repeat(300) + '.md')).toHaveLength(100);
    expect(cleanName('x'.repeat(300) + '.md').endsWith('.md')).toBe(true);
    for (const raw of ['../a.md', 'con.md', ' a .md ', 'x'.repeat(300) + '.md']) expect(cleanName(cleanName(raw))).toBe(cleanName(raw));
  });

  it('names only kinds the app keeps, and only clean names', () => {
    expect(validName('Sheet.md')).toBe(true);
    expect(validName('map.PNG')).toBe(true);
    expect(validName('../Sheet.md')).toBe(false);
    expect(validName('sub/Sheet.md')).toBe(false);
    expect(validName('.md')).toBe(false);
    expect(validName('page.html')).toBe(false);
    expect(validName('icon.svg')).toBe(false);
    expect(validName('')).toBe(false);
    expect(validName(42)).toBe(false);
    expect(kindOf('a.excalidraw')).toBe('board');
    expect(kindOf('theme.ogg')).toBe('music');
  });

  it('players keep notes and pictures; the GM also boards and music', () => {
    expect(allowed('a.md', false)).toBe(true);
    expect(allowed('a.webp', false)).toBe(true);
    expect(allowed('a.excalidraw', false)).toBe(false);
    expect(allowed('a.mp3', false)).toBe(false);
    expect(allowed('a.excalidraw', true)).toBe(true);
    expect(allowed('a.mp3', true)).toBe(true);
  });

  it('a person is a plain folder name', () => {
    expect(validPerson('p_ab12')).toBe(true);
    expect(validPerson('gm')).toBe(true);
    expect(validPerson('..')).toBe(false);
    expect(validPerson('a/b')).toBe(false);
    expect(validPerson('')).toBe(false);
  });

  it('finds a free name for a new note, whatever the case', () => {
    expect(freeName('Note', 'md', [])).toBe('Note.md');
    const long = 'a'.repeat(97);
    expect(freeName(long, 'md', [long + '.md'])).toBe('a'.repeat(95) + ' 2.md');
    expect(freeName('Note', 'md', ['note.md', 'Note 2.md'])).toBe('Note 3.md');
  });

  it('more names Windows refuses, a direction mark, and one name in two Unicode forms (review of N11)', () => {
    for (const n of ['con .md', 'COM\u00b9.md', 'lpt\u00b3.png', 'CONIN$.md', 'conout$.md', 'Aux  .md']) expect(cleanName(n).startsWith('_')).toBe(true);
    expect(cleanName('console.md')).toBe('console.md');
    expect(cleanName('Note\u061c.md')).toBe('Note.md');
    const nfd = 'Cafe\u0301.md';
    expect(sameName(nfd, 'CAF\u00c9.md')).toBe(true);
    expect(freeName('Caf\u00e9', 'md', [nfd])).toBe('Caf\u00e9 2.md');
  });
});

describe('the rules the GM page applies', () => {
  it('creates, saves, renames and deletes a note', async () => {
    const disk = memoryDisk();
    const host = new FilesHost(disk);
    const made = await host.serve('p_a', false, { op: 'write', name: 'Sheet.md' }, md('# Ann'));
    expect(made.ok).toBe(true);
    const at = made.ok ? made.entry!.at : 0;
    expect(await host.serve('p_a', false, { op: 'write', name: 'Sheet.md', base: at }, md('# Ann 2'))).toMatchObject({ ok: true });
    expect(await host.serve('p_a', false, { op: 'rename', name: 'Sheet.md', to: 'Ann.md' })).toMatchObject({ ok: true, entry: { name: 'Ann.md' } });
    expect(await host.serve('p_a', false, { op: 'list' })).toMatchObject({ ok: true, files: [{ name: 'Ann.md' }] });
    expect(await host.serve('p_a', false, { op: 'delete', name: 'Ann.md' })).toEqual({ ok: true });
    expect(disk.removed).toEqual(['p_a/Ann.md']);
  });

  it('says "changed" when the file changed since it was read, and writes over it only when asked', async () => {
    const disk = memoryDisk();
    const host = new FilesHost(disk);
    const r = await host.serve('p_a', false, { op: 'write', name: 'n.md' }, md('one'));
    const first = r.ok ? r.entry!.at : 0;
    // The GM edits it in the folder.
    await disk.write('p_a', 'n.md', md('the GM'));
    const stale = await host.serve('p_a', false, { op: 'write', name: 'n.md', base: first }, md('mine'));
    expect(stale).toMatchObject({ ok: false, error: 'changed', entry: { name: 'n.md' } });
    expect(await (await disk.read('p_a', 'n.md'))!.blob.text()).toBe('the GM');
    expect(await host.serve('p_a', false, { op: 'write', name: 'n.md', base: first, force: true }, md('mine'))).toMatchObject({ ok: true });
    expect(await (await disk.read('p_a', 'n.md'))!.blob.text()).toBe('mine');
  });

  it('does not make a second file whose name differs only in case, nor rename onto one', async () => {
    const host = new FilesHost(memoryDisk());
    await host.serve('p_a', false, { op: 'write', name: 'a.md' }, md(''));
    await host.serve('p_a', false, { op: 'write', name: 'b.md' }, md(''));
    expect(await host.serve('p_a', false, { op: 'write', name: 'A.md' }, md(''))).toMatchObject({ ok: false, error: 'exists' });
    expect(await host.serve('p_a', false, { op: 'rename', name: 'b.md', to: 'A.md' })).toMatchObject({ ok: false, error: 'exists' });
    expect(await host.serve('p_a', false, { op: 'rename', name: 'a.md', to: 'A.md' })).toMatchObject({ ok: true });
  });

  it('accepts 10 MB for each player file type and rejects an extra byte', async () => {
    const host = new FilesHost(memoryDisk());
    for (const [name, prefix] of [['sheet.md', '#'], ['map.png', png()], ['book.pdf', '%PDF-']] as const) {
      const header = new Blob([prefix]);
      const exact = new Blob([header, new Uint8Array(10_000_000 - header.size)]);
      const write = (file: Blob) => host.serve('p_a', false, { op: 'write', name }, file);
      expect(await write(exact)).toMatchObject({ ok: true });
      expect(await write(new Blob([exact, 'x']))).toEqual({ ok: false, error: 'big' });
    }
  });

  it('keeps limits: size, count, kind, and what a picture really is', async () => {
    const host = new FilesHost(memoryDisk());
    expect(await host.serve('p_a', false, { op: 'write', name: 'big.md' }, md('x'.repeat(MAX_SHARED_BYTES + 1)))).toMatchObject({ ok: false, error: 'big' });
    expect(await host.serve('p_a', false, { op: 'write', name: 'page.png' }, new Blob(['<html><script>'], { type: 'image/png' }))).toMatchObject({ ok: false, error: 'picture' });
    expect(await host.serve('p_a', false, { op: 'write', name: 'map.png' }, png())).toMatchObject({ ok: true });
    expect(await host.serve('p_a', false, { op: 'write', name: 'm.mp3' }, new Blob(['x']))).toMatchObject({ ok: false, error: 'kind' });
    expect(await host.serve('gm', true, { op: 'write', name: 'm.mp3' }, new Blob(['x']))).toMatchObject({ ok: true });
    expect(await host.serve('p_a', false, { op: 'write', name: '../x.md' }, md(''))).toMatchObject({ ok: false, error: 'name' });
    expect(await host.serve('p_a', false, { op: 'rename', name: 'map.png', to: 'map.md' })).toMatchObject({ ok: false, error: 'kind' });
    expect(await host.serve('../gm', false, { op: 'list' })).toMatchObject({ ok: false, error: 'denied' });
    for (let i = 0; i < MAX_FILES - 1; i++) await host.serve('p_b', false, { op: 'write', name: `${i}.md` }, md(''));
    expect(await host.serve('p_b', false, { op: 'write', name: 'one more.md' }, md(''))).toMatchObject({ ok: true });
    expect(await host.serve('p_b', false, { op: 'write', name: 'too many.md' }, md(''))).toMatchObject({ ok: false, error: 'full' });
    // Saving an existing file is not a new one.
    const l = await host.serve('p_b', false, { op: 'list' });
    const e = l.ok ? l.files!.find((f) => f.name === '0.md')! : null;
    expect(await host.serve('p_b', false, { op: 'write', name: '0.md', base: e!.at }, md('x'))).toMatchObject({ ok: true });
  });

  it('a player list leaves out what players do not keep (a GM file put there by hand)', async () => {
    const disk = memoryDisk();
    await disk.write('p_a', 'secret.excalidraw', new Blob(['{}']));
    await disk.write('p_a', 'notes.md', md('hi'));
    const host = new FilesHost(disk);
    expect(await host.serve('p_a', false, { op: 'list' })).toMatchObject({ ok: true, files: [{ name: 'notes.md' }] });
    expect(await host.serve('p_a', false, { op: 'read', name: 'secret.excalidraw' })).toMatchObject({ ok: false, error: 'kind' });
  });
});

describe('more rules from review (N11)', () => {
  it('a new name in another Unicode form of a file that is there counts as taken', async () => {
    const disk = memoryDisk();
    const host = new FilesHost(disk);
    await disk.write('p_1', 'Cafe\u0301.md', md('x'));
    expect(await host.serve('p_1', false, { op: 'write', name: 'Caf\u00e9.md' }, md('y'))).toMatchObject({ ok: false, error: 'exists' });
  });

  it('a list is cut at MAX_LISTED, saying how many more', async () => {
    const disk = memoryDisk();
    for (let i = 0; i < MAX_LISTED + 3; i++) await disk.write('p_1', `n${i}.md`, md(''));
    const r = await new FilesHost(disk).serve('p_1', false, { op: 'list' });
    expect(r).toMatchObject({ ok: true, more: 3 });
    expect(r.ok && r.files!.length).toBe(MAX_LISTED);
  });
});

describe('PDFs (the GM, 2026-12-19: "Mostly: .md, images, .pdf")', () => {
  it('players can share every file they can keep, while the GM can keep larger PDFs', async () => {
    const { allowed: ok, kindOf: k, limitFor, MAX_PDF_BYTES, typeOf, extsFor } = await import('./files');
    expect(k('Rules.PDF')).toBe('pdf');
    expect(typeOf('a.pdf')).toBe('application/pdf');
    expect(ok('Rules.pdf', false)).toBe(true);
    expect(ok('Rules.pdf', true)).toBe(true);
    expect(extsFor(false)).toEqual(['md', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf']);
    expect(limitFor('pdf', true)).toBe(MAX_PDF_BYTES);
    for (const kind of ['note', 'picture', 'pdf'] as const) expect(limitFor(kind, false)).toBe(10_000_000);
  });

  it('a player\'s "PDF" must start as one; a big one is refused before it is read', async () => {
    const host = new FilesHost(memoryDisk());
    const pdf = new Blob(['%PDF-1.7\n...']);
    expect(await host.serve('p_ann', false, { op: 'write', name: 'Rules.pdf' }, pdf)).toMatchObject({ ok: true });
    expect(await host.serve('p_ann', false, { op: 'write', name: 'Fake.pdf' }, new Blob(['<html>']))).toEqual({ ok: false, error: 'kind' });
    expect(await host.serve('p_ann', false, { op: 'write', name: 'Big.pdf' }, new Blob(['%PDF-', new Uint8Array(10_000_000)]))).toEqual({ ok: false, error: 'big' });
    // The GM's own may be larger: it never travels.
    expect(await host.serve('gm', true, { op: 'write', name: 'Big.pdf' }, new Blob(['%PDF-', new Uint8Array(10_000_000)]))).toMatchObject({ ok: true });
  });
});

describe('limits told up front (the GM, 2026-12-19: "it should be obvious for all users that cap is there")', () => {
  it('a player is told one line made from the real limits', () => {
    expect(limitsLine(false)).toBe('Notes (.md), pictures and PDFs up to 10 MB each');
  });
  it('the GM is told every kind the GM keeps', () => {
    expect(limitsLine(true)).toBe('Notes (.md) and pictures up to 10 MB · PDFs up to 20 MB · boards up to 50 MB · music up to 500 MB');
  });
  it('the "too large" words use the same limits', () => {
    expect(errorText('big', 'a.pdf')).toBe('“a.pdf” exceeds the 10 MB file limit.');
  });
  it('a player\'s file dialog offers PDF', () => {
    expect(extsFor(false)).toContain('pdf');
    expect(extsFor(true)).toContain('pdf');
  });
});
