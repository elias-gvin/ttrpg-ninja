import { expect, it, vi } from 'vitest';
import { FileWorkspace } from './fileWorkspace';
import { FilesHost, memoryDisk } from './files';

it('reserves names across local edits and concurrent restores even after a failed write', async () => {
  const host = new FilesHost(memoryDisk());
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  const original = files.fileWrite('Sheet.md', new Blob(['mine']));
  const conflict = files.fileWrite('Sheet.md', new Blob(['overwrite']));
  const first = files.saveCopy('Sheet.md', new Blob(['first']));
  const second = files.saveCopy('Sheet.md', new Blob(['second']));
  await expect(conflict).rejects.toMatchObject({ code: 'exists' });
  await files.settled();
  const names = (await Promise.all([original, first, second])).map(f => f.name);
  expect(names).toEqual(['Sheet.md', 'Sheet 2.md', 'Sheet 3.md']);
  const contents = await Promise.all(names.map(async name => (await files.fileRead(name)).blob.text()));
  expect(contents).toEqual(['mine', 'first', 'second']);
});

it('replaces an existing file when the user chose the other version', async () => {
  const host = new FilesHost(memoryDisk());
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  const mine = await files.fileWrite('Sheet.md', new Blob(['mine']));
  await files.fileReplace('Sheet.md', new Blob(['theirs']), mine.at);
  await expect(files.fileReplace('Sheet.md', new Blob(['late']), mine.at)).rejects.toMatchObject({ code: 'changed' });
  expect(await (await files.fileRead('Sheet.md')).blob.text()).toBe('theirs');
  expect((await files.fileList()).map(f => f.name)).toEqual(['Sheet.md']);
  await expect(files.fileReplace('Absent.md', new Blob(['x']), 1)).rejects.toMatchObject({ code: 'missing' });
});

it('a storage switch waits for read-back verification and cannot redirect a pending copy', async () => {
  const old = memoryDisk();
  const next = memoryDisk();
  const read = old.read.bind(old);
  let checked = false;
  old.read = async (person, name) => {
    const saved = await read(person, name);
    checked = true;
    return saved;
  };
  let host = new FilesHost(old);
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  const pending = files.saveCopy('Note.md', new Blob(['original']));
  const drained = files.settled();
  host = new FilesHost(next);
  expect(checked).toBe(false);
  await drained;
  expect(checked).toBe(true);
  expect((await pending).name).toBe('Note.md');
  expect(await old.list('p_1')).toHaveLength(1);
  expect(await files.fileList()).toEqual([]);
});

it('owns selection, incoming markers and listing for one location, even when an old refresh finishes late', async () => {
  let host = new FilesHost(memoryDisk());
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  await files.refresh();
  await files.receive('Gift.md', new Blob(['gift']), true);
  await files.refresh();
  expect(files.isNew('Gift.md')).toBe(true);
  files.open(files.files![0]);
  expect(files.isNew('Gift.md')).toBe(false);
  expect(files.lastCopy).toBe('Gift.md');
  const stale = files.refresh();
  host = new FilesHost(memoryDisk());
  files.resetLocation();
  await stale;
  expect(files.files).toBeNull();
  expect(files.opened).toBeNull();
  expect(files.lastCopy).toBe('');
  await files.refresh();
  expect(files.files).toEqual([]);
});

it('keeps the rejected names from a mixed import across refresh until dismissed', async () => {
  const host = new FilesHost(memoryDisk());
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  const adding = files.add([new File(['ok'], 'Good.md'), new File(['bad'], 'No.exe')],
    async () => { throw new Error('No pictures'); });
  expect(files.storageBlocked).toBeTruthy();
  await expect(files.settled()).rejects.toThrow('Finish adding files');
  await adding;
  expect(files.files?.map(f => f.name)).toEqual(['Good.md']);
  await files.refresh();
  expect(files.rejected).toContain('No.exe');
  expect(files.storageBlocked).toBe('');
  files.dismissRejected();
  expect(files.rejected).toBe('');
});

it('cannot send a photo to a different folder if storage switches during image preparation', async () => {
  let host = new FilesHost(memoryDisk());
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  const adding = files.add([new File(['bytes'], 'photo.png')], async file => ({ name: file.name, blob: file }));
  host = new FilesHost(memoryDisk());
  await adding;
  expect(files.rejected).toContain('Storage changed');
  expect(await files.fileList()).toEqual([]);
});

it('clears only the receipt five seconds after the last delivery', async () => {
  vi.useFakeTimers();
  try {
    const host = new FilesHost(memoryDisk());
    const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
    await files.refresh();
    await files.receive('First.md', new Blob(['one']), true);
    vi.advanceTimersByTime(4000);
    await files.receive('Second.md', new Blob(['two']), true);
    await files.refresh();
    vi.advanceTimersByTime(1000);
    expect(files.lastCopy).toBe('Second.md');
    vi.advanceTimersByTime(4000);
    expect(files.lastCopy).toBe('');
    expect(files.isNew('Second.md')).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('reopens the same draft while writing and blocks switching folders until undo is on disk', async () => {
  const host = new FilesHost(memoryDisk());
  const files = new FileWorkspace(() => ({ host, who: 'p_1', gm: false }), () => {});
  await files.fileWrite('Sheet.md', new Blob(['A']));
  const draft = await files.openNote('Sheet.md');
  draft.edit('B');
  await expect(files.settled()).rejects.toThrow('Save your changes');
  const writing = draft.flush();
  draft.edit('A');
  expect(await files.openNote('Sheet.md')).toBe(draft);
  expect(files.storageBlocked).toBeTruthy();
  await writing;
  await files.settled();
  expect(await (await files.fileRead('Sheet.md')).blob.text()).toBe('A');
});
