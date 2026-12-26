// Where the GM's page keeps the backups of the players' files (F17): ordinary files in the
// game folder, one folder per seat, readable with any program and without the app.
//
//   games/<game>/backups/<seat>/<file>                      the files as last backed up
//   games/<game>/backups/<seat>/previous-versions/<file>    one version from before the last change
//   games/<game>/backups/<seat>/deleted-files/<file>        files their owner deleted, kept 30 days
//   games/<game>/backups/<seat>/backup-index.json           what the app knows about them

import { validPerson } from './files';

/** A part of a seat's backup folder. '' is the folder itself. */
export type BackupArea = '' | 'previous-versions' | 'deleted-files';
export interface BackupFile { name: string; bytes: number; at: number }

export interface BackupFolder {
  /** Seats that have a backup folder. */
  seats(): Promise<string[]>;
  list(seat: string, area: BackupArea): Promise<BackupFile[]>;
  read(seat: string, area: BackupArea, name: string): Promise<Blob | null>;
  /** Writes (creates or replaces) a file and answers when the disk says it was changed. */
  write(seat: string, area: BackupArea, name: string, blob: Blob): Promise<number>;
  /** Removes a file. A file that is not there is no error. */
  remove(seat: string, area: BackupArea, name: string): Promise<void>;
}

type Dir = FileSystemDirectoryHandle;
const missing = (e: unknown) => (e as DOMException)?.name === 'NotFoundError';
/** One name inside one folder: no path, no way up. */
const plain = (name: string) => !!name && name.length <= 200 && !/[\\/]/.test(name) && name !== '.' && name !== '..';

/**
 * Backups in a folder on disk. `root` gives the folder of all seats; with `create` it is
 * made when missing, and refuses when the game cannot be written.
 */
export function folderBackups(root: (create: boolean) => Promise<Dir | null>): BackupFolder {
  async function open(seat: string, area: BackupArea, create: boolean): Promise<Dir | null> {
    if (!validPerson(seat)) throw new Error('not a person');
    try {
      const all = await root(create);
      const dir = await all?.getDirectoryHandle(seat, { create });
      return !dir || !area ? dir ?? null : await dir.getDirectoryHandle(area, { create });
    } catch (e) {
      if (!create && missing(e)) return null;
      throw e;
    }
  }
  return {
    async seats() {
      const all = await root(false);
      const out: string[] = [];
      if (all) for await (const [name, entry] of all as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (entry.kind === 'directory' && validPerson(name)) out.push(name);
      }
      return out;
    },
    async list(seat, area) {
      const dir = await open(seat, area, false);
      const out: BackupFile[] = [];
      if (dir) for await (const [name, entry] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (entry.kind !== 'file') continue;
        const file = await (entry as FileSystemFileHandle).getFile();
        out.push({ name, bytes: file.size, at: file.lastModified });
      }
      return out;
    },
    async read(seat, area, name) {
      if (!plain(name)) return null;
      try {
        const dir = await open(seat, area, false);
        return dir ? await (await dir.getFileHandle(name)).getFile() : null;
      } catch (e) {
        if (missing(e)) return null;
        throw e;
      }
    },
    async write(seat, area, name, blob) {
      if (!plain(name)) throw new Error('not a file name');
      const dir = (await open(seat, area, true))!;
      const handle = await dir.getFileHandle(name, { create: true });
      const stream = await handle.createWritable();
      try {
        await stream.write(blob);
        await stream.close();
      } catch (e) {
        await stream.abort().catch(() => undefined);
        throw e;
      }
      const saved = await handle.getFile();
      if (saved.size !== blob.size) throw new Error('Incomplete file write');
      return saved.lastModified;
    },
    async remove(seat, area, name) {
      if (!plain(name)) return;
      try {
        await (await open(seat, area, false))?.removeEntry(name);
      } catch (e) {
        if (!missing(e)) throw e;
      }
    },
  };
}

/** Backups kept in memory, for tests. `files` shows what would be on disk. */
export function memoryBackups(): BackupFolder & { files: Map<string, { blob: Blob; at: number }>; clock: number } {
  const files = new Map<string, { blob: Blob; at: number }>();
  const key = (seat: string, area: BackupArea, name: string) => [seat, area, name].join('/');
  const store = {
    files,
    clock: 1,
    async seats() { return [...new Set([...files.keys()].map(k => k.split('/')[0]))]; },
    async list(seat: string, area: BackupArea) {
      const prefix = `${seat}/${area}/`;
      return [...files].filter(([k]) => k.startsWith(prefix))
        .map(([k, f]) => ({ name: k.slice(prefix.length), bytes: f.blob.size, at: f.at }));
    },
    async read(seat: string, area: BackupArea, name: string) { return files.get(key(seat, area, name))?.blob ?? null; },
    async write(seat: string, area: BackupArea, name: string, blob: Blob) {
      const at = ++store.clock;
      files.set(key(seat, area, name), { blob, at });
      return at;
    },
    async remove(seat: string, area: BackupArea, name: string) { files.delete(key(seat, area, name)); },
  };
  return store;
}
