type Dir = FileSystemDirectoryHandle;
type Progress = (files: number) => void;

/** Preparing a change must not create files or remember the new location. */
export interface StorageChange<T> {
  destination: string;
  occupied: boolean;
  apply(action: 'copy' | 'switch', progress: Progress): Promise<T>;
}

function entries(dir: Dir) {
  return dir as unknown as AsyncIterable<[string, FileSystemFileHandle | Dir]>;
}

export async function separateFolders(source: Dir, target: Dir) {
  if (await source.isSameEntry(target)) throw new Error('You are already using this folder.');
  if (await source.resolve(target) || await target.resolve(source)) {
    throw new Error('Choose a separate folder. One folder cannot be inside the other.');
  }
}

export async function occupied(dir: Dir) {
  for await (const _ of entries(dir)) return true;
  return false;
}

// A case-sensitive source may contain two names that collide on the destination disk.
// Never open an existing file for writing, even if the destination was empty at first.
async function requireNew(dir: Dir, name: string, kind: FileSystemHandleKind) {
  try {
    if (kind === 'file') await dir.getFileHandle(name);
    else await dir.getDirectoryHandle(name);
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError') return;
    throw e;
  }
  throw new Error(`“${name}” already exists in the destination.`);
}

export async function copyFile(file: FileSystemFileHandle, target: Dir) {
  const data = await file.getFile();
  await requireNew(target, file.name, 'file');
  const output = await target.getFileHandle(file.name, { create: true });
  const stream = await output.createWritable();
  try {
    await stream.write(data);
    await stream.close();
  } catch (e) {
    await stream.abort().catch(() => undefined);
    throw e;
  }
  if ((await output.getFile()).size !== data.size) throw new Error(`Incomplete copy of “${file.name}”.`);
}

/** Copy one dedicated seat folder or the app-owned parts of a GM workspace.
 * No deletes on failure: a user or another program may have changed the destination. */
export async function copyStorage(source: Dir, target: Dir, scope: 'workspace' | 'seat', progress: Progress) {
  await separateFolders(source, target);
  if (await occupied(target)) throw new Error('The destination is no longer empty. Choose another folder.');
  let count = 0;
  async function copyTree(from: Dir, to: Dir) {
    for await (const [name, entry] of entries(from)) {
      if (entry.kind === 'file') {
        await copyFile(entry, to);
        progress(++count);
      } else {
        await requireNew(to, name, 'directory');
        await copyTree(entry, await to.getDirectoryHandle(name, { create: true }));
      }
    }
  }

  if (scope === 'seat') return copyTree(source, target);
  // A workspace root may also contain unrelated personal files. Copy table.json last.
  const table = await source.getFileHandle('table.json');
  for (const name of ['games', 'removed']) {
    let dir: Dir;
    try {
      dir = await source.getDirectoryHandle(name);
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') continue;
      throw e;
    }
    await requireNew(target, name, 'directory');
    await copyTree(dir, await target.getDirectoryHandle(name, { create: true }));
  }
  await copyFile(table, target);
  progress(++count);
}
