import { writeBlob } from './fileIO';
import { copyFile } from './storageCopy';
import { kindOf, MAX_SHARED_BYTES, validName } from './files';

const KEEP = 5;
const INTERVAL = 5 * 60_000;
// Only snapshots named by this app participate in rotation.
const SNAPSHOT = /^snapshot-(\d{13})-[0-9a-f-]{36}\.md$/;

export interface NoteVersion {
  id: string;
  at: number;
}

/** Bounded history in a reserved subdirectory of the active local folder.
 * No document text, folder handles or history IDs go over the wire. */
export class NoteVersions {
  /** A frozen history can be listed and read. It takes no new snapshot and drops no old one. */
  constructor(private root: FileSystemDirectoryHandle, private name: string, private frozen = false) {
    if (!validName(name) || kindOf(name) !== 'note') throw new Error('Invalid note name.');
  }

  private async folder(create: boolean) {
    const dir = await this.root.getDirectoryHandle('note-history', { create });
    return dir.getDirectoryHandle(this.name, { create });
  }

  /** A new note can reuse an old name. Keep the old snapshots out of its history
   * and exports, including orphans left by older versions or external edits. */
  static async prepareName(root: FileSystemDirectoryHandle, name: string) {
    if (kindOf(name) !== 'note') return;
    try {
      await root.getFileHandle(name);
      return; // Editing the current note, including a case-only rename.
    } catch (e) {
      if ((e as DOMException).name !== 'NotFoundError') throw e;
    }
    const history = new NoteVersions(root, name);
    const entries = await history.list();
    if (!entries.length) return;
    const from = await history.folder(false);
    const bin = await root.getDirectoryHandle('removed-files', { create: true });
    const to = await bin.getDirectoryHandle(`history-${crypto.randomUUID()} ${name}`, { create: true });
    for (const { id } of entries) {
      await copyFile(await from.getFileHandle(id), to);
      await from.removeEntry(id);
    }
  }

  async list(): Promise<NoteVersion[]> {
    const rows: NoteVersion[] = [];
    let folder;
    try {
      folder = await this.folder(false);
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') return [];
      throw e;
    }
    for await (const [id, file] of folder as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      const match = SNAPSHOT.exec(id);
      if (file.kind === 'file' && match) rows.push({ id, at: Number(match[1]) });
    }
    return rows.sort((a, b) => b.at - a.at);
  }

  async read(id: string): Promise<Blob> {
    if (!SNAPSHOT.test(id)) throw new Error('Invalid version.');
    return (await (await this.folder(false)).getFileHandle(id)).getFile();
  }

  async keep(original: Blob, force: boolean, now = Date.now()): Promise<void> {
    if (this.frozen) throw new Error('This note history is read-only here.');
    if (!original.size || original.size > MAX_SHARED_BYTES) return;
    const versions = await this.list();
    if (!force && versions.length && now - versions[0].at < INTERVAL) return;
    const folder = await this.folder(true);
    const id = `snapshot-${now}-${crypto.randomUUID()}.md`;
    await writeBlob(folder, id, original);
    for (const old of versions.slice(KEEP - 1)) await folder.removeEntry(old.id);
  }
}
