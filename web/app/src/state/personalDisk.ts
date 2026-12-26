import { lookup, removeUnchanged, writeBlob } from './fileIO';
import { NoteVersions } from './noteVersions';
import { validName, type FileDisk, type FileEntry } from './files';

type Dir = FileSystemDirectoryHandle;
const entry = (name: string, f: File): FileEntry => ({ name, at: f.lastModified, bytes: f.size });

function checkName(name: string) {
  if (!validName(name)) throw new Error('Invalid personal file name');
}

async function archive(dir: Dir, name: string, original: File) {
  const bin = await dir.getDirectoryHandle('removed-files', { create: true });
  const kept = `${new Date().toISOString().replace(/:/g, '-')} ${crypto.randomUUID()} ${name}`;
  const backup = await writeBlob(bin, kept, original);
  await removeUnchanged(dir, name, original);
  return { bin, kept, backup };
}

/**
 * The caller selects one seat's dedicated directory and serializes FilesHost requests.
 * The person argument never becomes a path. User folders and OPFS use the same handles.
 */
export function personalDisk(dir: Dir): FileDisk {
  return {
    versions: async (_, name) => new NoteVersions(dir, name),
    async list() {
      const entries: FileEntry[] = [];
      for await (const [name, handle] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (handle.kind !== 'file' || !validName(name)) continue;
        entries.push(entry(name, await (handle as FileSystemFileHandle).getFile()));
      }
      return entries;
    },
    async read(_, name) {
      checkName(name);
      const handle = await lookup(dir, name);
      if (!handle) return null;
      const blob = await handle.getFile();
      return { blob, entry: entry(name, blob) };
    },
    async write(_, name, blob) {
      checkName(name);
      await NoteVersions.prepareName(dir, name);
      return entry(name, await writeBlob(dir, name, blob));
    },
    async rename(_, from, to) {
      checkName(from);
      checkName(to);
      const source = await dir.getFileHandle(from);
      const original = await source.getFile();
      if (from === to) return entry(from, original);
      const target = await lookup(dir, to);
      if (target) {
        if (!await source.isSameEntry(target)) throw new Error('Destination exists');
        // On case-insensitive disks both spellings refer to the same entry.
        // Leave the backup in removed-files if creating the new spelling fails.
        const { bin, kept, backup } = await archive(dir, from, original);
        const saved = await writeBlob(dir, to, backup);
        await bin.removeEntry(kept).catch(() => undefined);
        return entry(to, saved);
      }
      await NoteVersions.prepareName(dir, to);
      const saved = await writeBlob(dir, to, original);
      await removeUnchanged(dir, from, original);
      return entry(to, saved);
    },
    async remove(_, name) {
      checkName(name);
      await archive(dir, name, await (await dir.getFileHandle(name)).getFile());
    },
  };
}
