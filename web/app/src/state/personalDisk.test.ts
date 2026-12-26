import { describe, expect, it } from 'vitest';
import { folderBackups } from './backupFolder';
import { FilesHost } from './files';
import { personalDisk } from './personalDisk';
import { copyStorage } from './storageCopy';

class Folder {
  kind = 'directory';
  caseSensitive = false;
  files = new Map<string, File>();
  bin?: Folder;
  children = new Map<string, Folder>();
  denied = false;
  failClose = false;
  beforeClose?: () => void;

  async *[Symbol.asyncIterator]() {
    if (this.denied) throw new DOMException('Denied', 'NotAllowedError');
    for (const name of this.files.keys()) yield [name, await this.getFileHandle(name)];
    if (this.bin) yield ['removed-files', this.bin];
    yield* this.children;
  }

  async isSameEntry(other: Folder) { return this === other; }
  async resolve(other: Folder) {
    for (const [name, dir] of this.children) if (dir === other) return [name];
    return null;
  }

  async getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<Folder> {
    if (name === 'removed-files' && (this.bin || opts?.create)) return this.bin ??= new Folder();
    if (!this.children.has(name)) {
      if (!opts?.create) throw new DOMException('Missing', 'NotFoundError');
      this.children.set(name, new Folder());
    }
    return this.children.get(name)!;
  }

  async getFileHandle(name: string, opts?: { create?: boolean }) {
    if (this.denied) throw new DOMException('Denied', 'NotAllowedError');
    const key = this.caseSensitive ? name : [...this.files.keys()].find(n => n.toLowerCase() === name.toLowerCase()) ?? name;
    if (!this.files.has(key)) {
      if (!opts?.create) throw new DOMException('Missing', 'NotFoundError');
      this.files.set(key, new File([], key));
    }
    return {
      kind: 'file', name: key,
      getFile: async () => this.files.get(key)!,
      isSameEntry: async (target: { name: string }) => target.name === key,
      createWritable: async () => {
        let pending: Blob;
        return {
          write: async (blob: Blob) => { pending = blob; },
          abort: async () => undefined,
          close: async () => {
            this.beforeClose?.();
            if (this.failClose) throw new Error('disk full');
            this.files.set(key, new File([pending], key));
          },
        };
      },
    };
  }

  async removeEntry(name: string) { this.files.delete(name); }
}

describe('storage changes', () => {
  const copy = (from: Folder, to: Folder) => copyStorage(
    from as unknown as FileSystemDirectoryHandle, to as unknown as FileSystemDirectoryHandle, 'seat', () => {},
  );

  it('copies hidden versions, archived files and empty notes alongside ordinary files', async () => {
    const { dir, disk } = setup();
    await (await disk.versions!('p1', 'map.md')).keep(new Blob(['version']), true);
    await disk.remove('p1', 'map.md');
    await disk.write('p1', 'blank.md', new Blob([]));
    const target = new Folder();
    await copy(dir, target);
    expect(target.files.get('blank.md')?.size).toBe(0);
    expect(await [...target.bin!.files.values()][0].text()).toBe('secret');
    const snapshots = target.children.get('note-history')!.children.get('map.md')!;
    expect(await [...snapshots.files.values()][0].text()).toBe('version');
    expect(await [...dir.bin!.files.values()][0].text()).toBe('secret');
  });

  it('refuses the same folder, nested folders and a destination populated after selection', async () => {
    const source = new Folder();
    const child = await source.getDirectoryHandle('inside', { create: true });
    await expect(copy(source, source)).rejects.toThrow('already using');
    await expect(copy(source, child)).rejects.toThrow('inside');
    await expect(copy(child, source)).rejects.toThrow('inside');
    const { dir } = setup();
    await expect(copy(source, dir)).rejects.toThrow('no longer empty');
    expect(await dir.files.get('map.md')?.text()).toBe('secret');
  });

  it('stops on a case collision instead of replacing the first file on a case-insensitive disk', async () => {
    const { dir } = setup();
    dir.caseSensitive = true;
    dir.files.set('MAP.md', new File(['second'], 'MAP.md'));
    const target = new Folder();
    await expect(copy(dir, target)).rejects.toThrow('already exists');
    expect(await target.files.get('map.md')?.text()).toBe('secret');
    expect(await dir.files.get('MAP.md')?.text()).toBe('second');
  });
});

function setup() {
  const dir = new Folder();
  dir.files.set('map.md', new File(['secret'], 'map.md'));
  const disk = personalDisk(dir as unknown as FileSystemDirectoryHandle);
  return { dir, disk };
}

describe('personal disk', () => {
  it('uses the dedicated folder directly and leaves deleted material outside the list', async () => {
    const { dir, disk } = setup();
    const host = new FilesHost(disk);
    expect(await host.serve('p1', false, { op: 'write', name: 'new.md' }, new Blob(['a']))).toMatchObject({ ok: true });
    expect(await dir.files.get('new.md')?.text()).toBe('a');
    await disk.rename('p1', 'new.md', 'New.md');
    await disk.rename('p1', 'New.md', 'note.md');
    await disk.remove('p1', 'map.md');
    expect(await disk.list('p1')).toEqual([{ name: 'note.md', bytes: 1, at: expect.any(Number) }]);
    expect(await (await disk.read('p1', 'note.md'))?.blob.text()).toBe('a');
    expect(await disk.read('p1', 'map.md')).toBeNull();
    expect(await [...dir.bin!.files.values()][0].text()).toBe('secret');
  });

  it('keeps snapshots of a removed note private when its name is reused', async () => {
    const { dir, disk } = setup();
    const history = await disk.versions!('p1', 'map.md');
    await history.keep(new Blob(['private draft']), true);
    await disk.remove('p1', 'map.md');
    await disk.write('p1', 'map.md', new Blob(['new note']));
    expect(await history.list()).toEqual([]);
    const [archived] = dir.bin!.children.values();
    expect(await [...archived.files.values()][0].text()).toBe('private draft');
  });

  it('distinguishes an inaccessible folder from an empty collection', async () => {
    const { dir, disk } = setup();
    dir.denied = true;
    await expect(disk.list('p1')).rejects.toThrow('Denied');
    await expect(disk.read('p1', 'map.md')).rejects.toThrow('Denied');
  });

  it('removes only a new empty placeholder on a failed GM backup write', async () => {
    const root = new Folder();
    const dir = await root.getDirectoryHandle('p1', { create: true });
    const backups = folderBackups(async () => root as unknown as FileSystemDirectoryHandle);
    const write = () => backups.write('p1', '', 'A.md', new Blob(['hello']));
    dir.failClose = true;
    await expect(write()).rejects.toThrow('disk full');
    expect(dir.files.has('A.md')).toBe(false);
    dir.files.set('A.md', new File([], 'A.md'));
    await expect(write()).rejects.toThrow('disk full');
    expect(dir.files.has('A.md')).toBe(true);
    dir.files.clear();
    dir.beforeClose = () => dir.files.set('A.md', new File(['external edit'], 'A.md'));
    await expect(write()).rejects.toThrow('disk full');
    expect(await dir.files.get('A.md')?.text()).toBe('external edit');
  });

  it('preserves originals if saving, renaming or archiving fails', async () => {
    const { dir, disk } = setup();
    dir.failClose = true;
    const bin = await dir.getDirectoryHandle('removed-files', { create: true });
    bin.failClose = true;
    await expect(disk.write('p1', 'map.md', new Blob(['oops']))).rejects.toThrow('disk full');
    await expect(disk.rename('p1', 'map.md', 'other.md')).rejects.toThrow('disk full');
    expect(dir.files.has('other.md')).toBe(false);
    await expect(disk.remove('p1', 'map.md')).rejects.toThrow('disk full');
    expect(await dir.files.get('map.md')?.text()).toBe('secret');
  });

  it('rejects invalid paths, existing destinations and external changes during rename', async () => {
    const { dir, disk } = setup();
    await expect(disk.read('p1', '../map.md')).rejects.toThrow();
    dir.files.set('taken.md', new File(['old'], 'taken.md'));
    await expect(disk.rename('p1', 'map.md', 'taken.md')).rejects.toThrow('exists');
    dir.beforeClose = () => dir.files.set('map.md', new File(['edited elsewhere'], 'map.md'));
    await expect(disk.rename('p1', 'map.md', 'new.md')).rejects.toThrow('changed');
    expect(await dir.files.get('map.md')?.text()).toBe('edited elsewhere');
    expect(await dir.files.get('taken.md')?.text()).toBe('old');
  });
});

describe('local note recovery', () => {
  it('keeps five versions per filename, spaces autosaves and skips empty notes', async () => {
    const { disk, dir } = setup();
    const versions = await disk.versions!('p1', 'map.md');
    const start = 1_800_000_000_000;
    await versions.keep(new Blob([]), false, start);
    expect(await versions.list()).toEqual([]);
    await versions.keep(new Blob(['first']), false, start);
    await versions.keep(new Blob(['second']), false, start + 60_000);
    const list = await versions.list();
    expect(list.length).toBe(1);
    expect(await (await versions.read(list[0].id)).text()).toBe('first');
    const folder = dir.children.get('note-history')!.children.get('map.md')!;
    folder.files.set('user.md', new File(['mine'], 'user.md'));
    for (let n = 1; n <= 6; n++) await versions.keep(new Blob([String(n)]), false, start + n * 300_000);
    await versions.keep(new Blob(['before overwrite']), true, start + 6 * 300_000 + 1);
    const saved = await versions.list();
    expect(saved).toHaveLength(5);
    expect(await Promise.all(saved.map(async v => (await versions.read(v.id)).text()))).toEqual(['before overwrite', '6', '5', '4', '3']);
    expect(folder.files.has('user.md')).toBe(true);
    await expect(versions.read('../map.md')).rejects.toThrow();
    expect((await disk.list('p1')).map(f => f.name)).toEqual(['map.md']);
  });

  it('reports history failure separately from the result of the main save', async () => {
    const { disk, dir } = setup();
    const host = new FilesHost(disk);
    const versions = await host.versions('p1', 'map.md');
    await versions.keep(new Blob(['earlier']), true);
    dir.children.get('note-history')!.children.get('map.md')!.failClose = true;
    const base = dir.files.get('map.md')!.lastModified;
    const result = await host.serve('p1', false, { op: 'write', name: 'map.md', base, force: true }, new Blob(['new text']));
    expect(result).toMatchObject({ ok: true, historyWarning: true });
    expect(await dir.files.get('map.md')!.text()).toBe('new text');
    expect(await versions.list()).toHaveLength(1);
  });
});
