import { AddingFiles, type Adding } from './addingFiles';
import { UnsavedNotes } from './unsaved';
import type { LegacyFiles } from './legacyFiles';
import { imageExtension, sizeText } from './chat';
import {
  allowed, cleanName, errorText, freeName, kindOf, kindsFor, limitFor, MAX_NOTE_BYTES, sentMax, typeOf, validName,
  type FileEntry, type FileError, type FileReq, type FileResult, type FilesHost,
} from './files';

/** A file request that did not go through, with the reason (and the file as it is now, for "changed" and "exists"). */
export class FileProblem extends Error {
  constructor(readonly code: FileError, readonly entry?: FileEntry) {
    super(code);
  }
}

export const fileMessage = (e: unknown, name?: string) => e instanceof FileProblem
  ? errorText(e.code, e.code === 'exists' ? e.entry?.name ?? name : name)
  : (e as Error)?.message || String(e);

interface Folder { host: FilesHost; who: string; gm: boolean }

/** A single local writer for edits, restores and incoming copies. Take the
 * folder at enqueue time. Storage changes wait for the whole operation. */
export class FileWorkspace {
  private tail: Promise<unknown> = Promise.resolve();
  historyWarning = '';

  // Files and Settings can both close while notes and imports are still saving.
  readonly unsaved = new UnsavedNotes(
    (name, text, base) => this.fileWrite(name, new Blob([text], { type: 'text/plain' }), base),
    e => e instanceof FileProblem ? e.code : undefined,
  );
  readonly uploads = new AddingFiles((name, blob) => this.fileWrite(name, blob), fileMessage);
  private preparing = 0;
  importing = false;
  importStatus = '';
  private listing = 0;
  private seen?: Set<string>;
  files: FileEntry[] | null = null;
  opened: FileEntry | null = null;
  more = 0;
  listError = '';
  rejected = '';
  lastCopy = '';
  location = 0;
  incoming = 0;
  pictures = 0;

  constructor(private readonly folder: () => Folder, private readonly changed: () => void, private readonly written?: (...names: string[]) => void) {
    this.unsaved.subscribe(changed);
    this.uploads.subscribe(changed);
    this.uploads.listed = () => this.refresh();
  }

  get storageBlocked() {
    return this.unsaved.notes.size ? 'Save your changes before switching storage.'
      : this.importing || this.preparing || this.uploads.rows.length ? 'Finish adding files or dismiss failed imports in Files first.' : '';
  }

  resetLocation() {
    this.location++;
    this.listing++;
    this.files = this.opened = null;
    this.more = 0;
    this.seen = undefined;
    this.uploads.arrived = new Set();
    this.importStatus = this.rejected = this.listError = this.historyWarning = this.lastCopy = '';
    this.changed();
  }

  async refresh() {
    const id = ++this.listing;
    try {
      const { files, more } = await this.fileListing();
      if (id !== this.listing) return;
      this.files = files;
      this.more = more;
      this.seen ??= new Set(files.map(f => f.name));
      this.listError = '';
    } catch (e) {
      if (id !== this.listing) return;
      this.listError = fileMessage(e);
    }
    this.changed();
  }

  open(file: FileEntry | null) {
    if (file) this.seen?.add(file.name);
    this.opened = file;
    this.changed();
  }

  isNew(name: string) { return !!this.seen && !this.seen.has(name); }
  dismissRejected() { this.rejected = ''; this.changed(); }

  async add(list: File[], prepareFilePicture: (file: File) => Promise<{ name: string; blob: Blob }>) {
    if (!list.length) return;
    this.preparing++;
    this.changed();
    try {
      const { gm: isGm, host } = this.folder();
      const taken = [...(this.files ?? []), ...this.uploads.rows].map(f => f.name);
      const rows: Omit<Adding, 'id'>[] = [];
      const said: string[] = [];
      for (const file of list) {
        const raw = cleanName(file.name || 'picture.png');
        const kind = kindOf(raw);
        if (!kind || !kindsFor(isGm).includes(kind)) {
          said.push(`“${raw}”: ${isGm ? 'notes (.md), pictures, PDFs, boards (.excalidraw) and music can be kept here.' : 'notes (.md), pictures (PNG, JPEG, WebP, GIF) and PDFs can be kept here.'}`);
          continue;
        }
        let blob: Blob = file;
        let name = raw;
        try {
          if (kind === 'picture') {
            ({ blob, name } = await prepareFilePicture(file));
          } else if (kind === 'note' && file.size > MAX_NOTE_BYTES) throw new Error(errorText('big', raw));
          else if (file.size > limitFor(kind, isGm)) throw new Error(`“${raw}” is ${sizeText(file.size)}; ${kind === 'pdf' ? 'PDFs' : 'files like this'} can be up to ${sizeText(limitFor(kind, isGm))}.`);
        } catch (e) {
          said.push((e as Error).message);
          continue;
        }
        const dot = name.lastIndexOf('.');
        name = freeName(name.slice(0, dot), name.slice(dot + 1), taken);
        taken.push(name);
        rows.push({ name, kind, blob });
      }
      if (host !== this.folder().host) throw new Error('Storage changed. Select the files again.');
      if (said.length) this.rejected = said.join(' ');
      if (rows.length) await this.uploads.add(rows);
    } catch (e) {
      this.rejected = fileMessage(e);
    } finally {
      this.preparing--;
      this.changed();
    }
  }

  async importLegacy(name: string, source: Pick<LegacyFiles, 'request'>) {
    if (this.importing) throw new FileProblem('busy');
    if (!allowed(name, false)) throw new FileProblem('kind');
    const { host } = this.folder();
    this.importing = true;
    this.importStatus = '';
    this.changed();
    try {
      const r = await source.request({ op: 'read', name });
      if (!r.ok) throw new FileProblem(r.error);
      if (!r.blob) throw new FileProblem('failed');
      if (this.folder().host !== host) throw new Error('Storage changed. Select the file again.');
      const saved = await this.saveCopy(name, r.blob);
      this.importStatus = `Saved a copy as “${saved.name}”.`;
      return saved;
    } catch (e) {
      this.importStatus = fileMessage(e, name);
      throw e;
    } finally {
      this.importing = false;
      this.changed();
    }
  }

  async settled() {
    // A folder picker may have been open while a new import or autosave started.
    if (this.storageBlocked) throw new Error(this.storageBlocked);
    await this.tail;
  }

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
    if (req.op === 'rename') this.written?.(req.name, req.to);
    else if (req.op === 'write' || req.op === 'delete') this.written?.(req.name);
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
  fileWrite(name: string, blob: Blob, base?: number, force?: boolean) {
    return this.write({ op: 'write', name, base, force }, blob);
  }

  private async write(req: Extract<FileReq, { op: 'write' }>, blob: Blob): Promise<FileEntry> {
    const r = await this.ask(req, blob);
    if (!r.entry) throw new FileProblem('failed');
    this.seen?.add(r.entry.name);
    if (r.historyWarning) {
      this.historyWarning = `Saved “${req.name}”, but its local history could not be updated. Check disk space and folder permissions.`;
      this.changed();
    }
    return r.entry;
  }

  /** Keep a note snapshot and replace only the version the player chose to discard. */
  async fileReplace(name: string, blob: Blob, base: number) {
    await this.write({ op: 'write', name, base, snapshot: true }, blob);
    this.incoming++;
    this.changed();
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
    this.seen?.add(r.entry.name);
    return r.entry;
  }

  async fileDelete(name: string): Promise<void> {
    await this.ask({ op: 'delete', name });
  }

  async receive(name: string, blob: Blob, sent = false) {
    const saved = await this.saveCopy(name, blob);
    if (sent) this.lastCopy = saved.name;
    this.incoming++;
    this.changed();
    return saved.name;
  }

  async saveLocalPicture(name: string, blob: Blob) {
    if (kindOf(name) !== 'picture') throw new FileProblem('picture');
    const entry = await this.saveCopy(name, blob);
    this.seen?.add(entry.name);
    this.pictures++;
    this.changed();
    return entry;
  }

  async keepPicture(sender: string, blob: Blob) {
    const ext = imageExtension(blob.type);
    if (!ext) throw new FileProblem('picture');
    const stem = cleanName('Picture from ' + sender) || 'Picture';
    return (await this.saveLocalPicture(cleanName(stem + '.' + ext), blob)).name;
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
    this.written?.(dest);
    return check.entry;
  }
}
