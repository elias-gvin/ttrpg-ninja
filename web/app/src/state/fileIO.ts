type Dir = FileSystemDirectoryHandle;

export async function lookup(dir: Dir, name: string) {
  try {
    return await dir.getFileHandle(name);
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError') return null;
    throw e;
  }
}

/** Creating a handle can leave an empty file even if opening the stream fails.
 * Only clean up a new placeholder that still matches the one we opened. */
export async function writeBlob(dir: Dir, name: string, blob: Blob): Promise<File> {
  const prior = await lookup(dir, name);
  const handle = prior ?? await dir.getFileHandle(name, { create: true });
  const created = !prior && await handle.getFile();
  let stream: FileSystemWritableFileStream | undefined;
  try {
    stream = await handle.createWritable();
    await stream.write(blob);
    await stream.close();
    const saved = await handle.getFile();
    if (saved.size !== blob.size) throw new Error('Incomplete file write');
    return saved;
  } catch (e) {
    await stream?.abort().catch(() => undefined);
    if (created && !created.size) {
      try {
        const current = await dir.getFileHandle(name);
        const file = await current.getFile();
        if (!file.size && file.lastModified === created.lastModified && await current.isSameEntry(handle)) {
          await dir.removeEntry(name);
        }
      } catch { /* Leave uncertain entries alone. Report the original error. */ }
    }
    throw e;
  }
}

/** Never remove an original until a copy has closed and the source still matches. */
export async function removeUnchanged(dir: Dir, name: string, original: File) {
  const now = await (await dir.getFileHandle(name)).getFile();
  if (now.lastModified !== original.lastModified || now.size !== original.size) {
    throw new Error('File changed during copy');
  }
  await dir.removeEntry(name);
}
