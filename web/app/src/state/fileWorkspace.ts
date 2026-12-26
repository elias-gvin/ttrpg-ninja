import { imageExtension } from './chat';
import {
  allowed, cleanName, freeName, kindOf, sentMax, typeOf, validName,
  type FileEntry, type FileError, type FileReq, type FileResult, type FilesHost,
} from './files';

/** A file request that did not go through, with the reason (and the file as it is now, for "changed" and "exists"). */
export class FileProblem extends Error {
  constructor(readonly code: FileError, readonly entry?: FileEntry) {
    super(code);
  }
}

interface Folder { host: FilesHost; who: string; gm: boolean }

/** A single local writer for edits, restores and incoming copies. Take the
 * folder at enqueue time. Storage changes wait for the whole operation. */
export class FileWorkspace {
  private tail: Promise<unknown> = Promise.resolve();
  historyWarning = '';

  constructor(private readonly folder: () => Folder, private readonly changed: () => void) {}

  settled() { return this.tail; }

  private async run<T>(job: (folder: Folder) => Promise<T>): Promise<T> {
    const folder = this.folder();
    const result = this.tail.then(() => job(folder));
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async ask(req: FileReq, blob?: Blob): Promise<Extract<FileResult, { ok: true }>> {
    const result = await this.run(({ host, who, gm }) => {
      if ((req.op !== 'list' && !validName(req.name)) || (req.op === 'rename' && !validName(req.to))) {
        throw new FileProblem('name');
      }
      return host.serve(who, gm, req, blob);
    });
    if (!result.ok) throw new FileProblem(result.error, result.entry);
    return result;
  }

  async fileList(): Promise<FileEntry[]> {
    return (await this.fileListing()).files;
  }

  /** The same, with how many more files the folder has past the MAX_LISTED in the list. */
  async fileListing(): Promise<{ files: FileEntry[]; more: number }> {
    const r = await this.ask({ op: 'list' });
    return { files: r.files ?? [], more: r.more ?? 0 };
  }

  /** A file's bytes (typed by its name: a picture type, plain text, or plain bytes) and its entry. */
  async fileRead(name: string): Promise<{ blob: Blob; entry: FileEntry }> {
    const r = await this.ask({ op: 'read', name });
    if (!r.blob || !r.entry) throw new FileProblem('failed');
    return { blob: r.blob.type === typeOf(name) ? r.blob : new Blob([r.blob], { type: typeOf(name) }), entry: r.entry };
  }

  /**
   * Save one of this person's files. `base`: when it was last read or saved here (its
   * entry's `at`); absent for a new file. Throws FileProblem('changed') when the file
   * changed on disk meanwhile, unless the user explicitly chose to overwrite it.
   */
  async fileWrite(name: string, blob: Blob, base?: number, force?: boolean): Promise<FileEntry> {
    const r = await this.ask({ op: 'write', name, base, force }, blob);
    if (!r.entry) throw new FileProblem('failed');
    this.filesMadeHere.add(r.entry.name);
    if (r.historyWarning) {
      this.historyWarning = `Saved “${name}”, but its local history could not be updated. Check disk space and folder permissions.`;
      this.changed();
    }
    return r.entry;
  }

  /**
   * Puts these bytes in place of an existing file, whatever it holds now: the user chose
   * them over what is there. A note's replaced text stays in its history.
   */
  async fileReplace(name: string, blob: Blob): Promise<FileEntry> {
    const { entry } = await this.fileRead(name);
    return this.fileWrite(name, blob, entry.at, true);
  }

  dismissHistoryWarning() {
    this.historyWarning = '';
    this.changed();
  }

  noteVersions(name: string) {
    return this.run(async ({ host, who }) => (await host.versions(who, name)).list());
  }

  restoreVersion(name: string, id: string) {
    return this.run(async folder => {
      const versions = await folder.host.versions(folder.who, name);
      return this.writeCopy(folder, name, await versions.read(id));
    });
  }

  async fileRename(name: string, to: string): Promise<FileEntry> {
    const r = await this.ask({ op: 'rename', name, to });
    if (!r.entry) throw new FileProblem('failed');
    this.filesMadeHere.add(r.entry.name);
    return r.entry;
  }

  /** Used by the file list to distinguish local edits from incoming copies. */
  readonly filesMadeHere = new Set<string>();

  async fileDelete(name: string): Promise<void> {
    await this.ask({ op: 'delete', name });
  }

  async keepPicture(sender: string, blob: Blob) {
    const ext = imageExtension(blob.type);
    if (!ext) throw new FileProblem('picture');
    const stem = cleanName('Picture from ' + sender) || 'Picture';
    const entry = await this.saveCopy(cleanName(stem + '.' + ext), blob);
    this.filesMadeHere.add(entry.name);
    return entry.name;
  }

  saveCopy(name: string, blob: Blob) {
    return this.run(folder => this.writeCopy(folder, name, blob));
  }

  /** New file only. Verify the bytes on disk before acknowledging receipt. */
  private async writeCopy({ host, who, gm }: Folder, name: string, blob: Blob): Promise<FileEntry> {
    if (!allowed(name, false) || blob.size > sentMax(kindOf(name)!)) throw new FileProblem('denied');
    const serve = (req: FileReq) => host.serve(who, gm, req, blob);
    const list = await serve({ op: 'list' });
    if (!list.ok) throw new FileProblem(list.error);
    const dot = name.lastIndexOf('.');
    const dest = freeName(name.slice(0, dot), name.slice(dot + 1), (list.files ?? []).map(f => f.name));
    const saved = await serve({ op: 'write', name: dest });
    if (!saved.ok) throw new FileProblem(saved.error);
    const check = await serve({ op: 'read', name: dest });
    if (!check.ok || !check.blob || check.blob.size !== blob.size || !check.entry) throw new FileProblem('failed');
    const [input, output] = await Promise.all([blob.arrayBuffer(), check.blob.arrayBuffer()]);
    const bytes = new Uint8Array(output);
    if (!new Uint8Array(input).every((b, i) => bytes[i] === b)) throw new FileProblem('failed');
    return check.entry;
  }
}
