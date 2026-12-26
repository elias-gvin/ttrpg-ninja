import { expect, it } from 'vitest';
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
  await files.fileWrite('Sheet.md', new Blob(['mine']));
  await files.fileReplace('Sheet.md', new Blob(['theirs']));
  expect(await (await files.fileRead('Sheet.md')).blob.text()).toBe('theirs');
  expect((await files.fileList()).map(f => f.name)).toEqual(['Sheet.md']);
  await expect(files.fileReplace('Absent.md', new Blob(['x']))).rejects.toMatchObject({ code: 'missing' });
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
