// Shared file rules for the GM workspace, seat-local folders and legacy imports.
// Each host applies the same name, size, content and conflict checks to its disk.

import type { NoteVersions } from './noteVersions';
import { MAX_IMAGE_BYTES, sizeText } from './chat';

/** A note (Markdown) may be this large; a character sheet is a note like any other. */
export const MAX_NOTE_BYTES = 200_000;
/** A picture: the same limit as a chat picture, so it travels the same way. */
export const MAX_PICTURE_BYTES = MAX_IMAGE_BYTES;
/**
 * The GM's own board files and music never travel (the GM's page reads them from the
 * folder itself), so their limits only keep the app from reading something huge into memory.
 */
export const MAX_BOARD_BYTES = 50_000_000;
/**
 * A PDF (a rules summary, a handout). This is the most the GM's own page keeps; a PDF that
 * travels between a player's page and the GM's is held to MAX_SENT_BYTES as well, see there.
 */
export const MAX_PDF_BYTES = 20_000_000;
/** Keep the existing limit across legacy imports and independent transfers. */
export const MAX_SENT_BYTES = MAX_IMAGE_BYTES;
export const MAX_MUSIC_BYTES = 500_000_000;
/** A fresh local collection must fit the largest per-seat backup. */
export const MAX_FILES = 500;
/** The most entries one list carries; the rest are counted ("and N more"), so the answer stays a size every page takes. */
export const MAX_LISTED = 1000;
/** The longest file name, extension included. */
export const MAX_NAME = 100;
/** The folder of the GM's own files (players' folders are their player IDs, "p_..."). */
export const GM_FILES = 'gm';

export type FileKind = 'note' | 'picture' | 'pdf' | 'board' | 'music';
const EXTS: Record<FileKind, string[]> = {
  note: ['md'],
  // No SVG: it can carry scripts (as in the chat).
  picture: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
  // Read only, in the browser's own PDF viewer (the GM, 2026-12-19: "Mostly: .md, images, .pdf").
  pdf: ['pdf'],
  board: ['excalidraw'],
  music: ['mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'm4a', 'aac'],
};
/** What players keep: notes, pictures and PDFs, nothing else (the GM, 2026-12-19). The GM also keeps boards and music (item 77). */
const PLAYER_KINDS: FileKind[] = ['note', 'picture', 'pdf'];
const GM_KINDS: FileKind[] = ['note', 'picture', 'pdf', 'board', 'music'];

/** The picture types the app shows, by extension. Never SVG. */
const PICTURE_TYPE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/** The kind of file a name stands for, by its extension; null when it is none the app keeps. */
export function kindOf(name: string): FileKind | null {
  const ext = /\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1].toLowerCase();
  if (!ext) return null;
  for (const k of GM_KINDS) if (EXTS[k].includes(ext)) return k;
  return null;
}

/** The type an app page gives a file's bytes: a picture type for pictures, else plain text or bytes. */
export function typeOf(name: string): string {
  const k = kindOf(name);
  if (k === 'picture') return PICTURE_TYPE[/\.([A-Za-z0-9]+)$/.exec(name)![1].toLowerCase()];
  if (k === 'note') return 'text/plain;charset=utf-8';
  if (k === 'pdf') return 'application/pdf';
  return 'application/octet-stream';
}

/** The largest file of a kind. */
export function maxBytes(kind: FileKind): number {
  return kind === 'note' ? MAX_NOTE_BYTES : kind === 'picture' ? MAX_PICTURE_BYTES : kind === 'pdf' ? MAX_PDF_BYTES : kind === 'board' ? MAX_BOARD_BYTES : MAX_MUSIC_BYTES;
}

/** The largest file of a kind that travels between a player's page and the GM's (see MAX_SENT_BYTES). */
export const sentMax = (kind: FileKind): number => Math.min(maxBytes(kind), MAX_SENT_BYTES);

/** The largest file of a kind this person can keep in the app: the GM's own stay on disk, players can send any file they keep. */
export const limitFor = (kind: FileKind, gm: boolean): number => (gm ? maxBytes(kind) : sentMax(kind));

/** The kinds a person keeps in the app. */
export const kindsFor = (gm: boolean): FileKind[] => (gm ? GM_KINDS : PLAYER_KINDS);
/** The extensions a person may give their files, for a file dialog. */
export const extsFor = (gm: boolean): string[] => kindsFor(gm).flatMap((k) => EXTS[k]);

const KIND_WORD: Record<FileKind, string> = { picture: 'pictures', pdf: 'PDF', note: 'notes (.md)', board: 'boards', music: 'music' };
/** The order the limits are told in: what people add most often first. */
const TOLD: FileKind[] = ['picture', 'pdf', 'note', 'board', 'music'];

/**
 * What a person may add and how large, in words made from the limits above (never typed by
 * hand): kinds with the same limit share one part. For a player: "pictures and PDF up to
 * 3.2 MB", "notes up to 200 kB". Shown wherever files are added, so nobody has to guess
 * (the GM, 2026-12-19: "it should be obvious for all users that cap is there").
 */
export function limitsParts(gm: boolean): string[] {
  const kinds = TOLD.filter((k) => kindsFor(gm).includes(k));
  const groups: { max: number; kinds: FileKind[] }[] = [];
  for (const k of kinds) {
    const max = limitFor(k, gm);
    const g = groups.find((x) => x.max === max);
    if (g) g.kinds.push(k);
    else groups.push({ max, kinds: [k] });
  }
  return groups.map((g) => {
    const words = g.kinds.map((k) => KIND_WORD[k]);
    const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
    return `${list} up to ${sizeText(g.max)}`;
  });
}

/** limitsParts() as one line: "Pictures and PDF up to 3.2 MB · notes up to 200 kB". */
export function limitsLine(gm: boolean): string {
  const line = limitsParts(gm).join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// Names Windows will not make a file of, whatever the extension ("con.md" cannot be saved);
// Windows also ignores spaces before the dot ("con .md") and counts the superscript digits
// ¹ ² ³ as digits here ("COM¹"); CONIN$ and CONOUT$ are reserved too (review of N11).
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])\s*(\..*)?$/i;

/** One file on Windows and macOS: the same name in another letter case or Unicode form. */
export const nameKey = (name: string) => name.normalize('NFC').toLowerCase();
export const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);

/**
 * A file name made safe for the GM's disk, from what someone typed or what a dropped file
 * was called: one name, no folders ("../" and "\" are gone with everything before them), no
 * control, line-separator or direction-changing characters, none of < > : " | ? * (not
 * allowed on Windows), no dots or spaces at either end, not a name Windows reserves, at most
 * MAX_NAME characters with the extension kept. Applying it twice gives the same as once, so
 * validName() can be "the name is already clean".
 */
export function cleanName(raw: string): string {
  const ends = (s: string) => s.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  let name = ends(raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/.*[\\/]/, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' '));
  if (name.length > MAX_NAME) {
    const ext = /\.[A-Za-z0-9]{1,10}$/.exec(name)?.[0] ?? '';
    let stem = name.slice(0, MAX_NAME - ext.length);
    if (/[\ud800-\udbff]$/.test(stem)) stem = stem.slice(0, -1);
    name = ends(ends(stem) + ext);
  }
  if (RESERVED.test(name)) name = '_' + name;
  return name;
}

/** A name that is already clean and names a kind of file the app keeps. */
export function validName(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name.length <= MAX_NAME && name === cleanName(name) && kindOf(name) !== null;
}

/** May this person keep a file of this name in the app? */
export function allowed(name: string, gm: boolean): boolean {
  const k = validName(name) ? kindOf(name) : null;
  return !!k && kindsFor(gm).includes(k);
}

/** "Session 3" + ".md": a name for a new note that is not taken yet. */
export function freeName(stem: string, ext: string, taken: readonly string[]): string {
  const lower = new Set(taken.map(nameKey));
  const base = cleanName(`${stem}.${ext}`);
  if (!lower.has(nameKey(base))) return base;
  for (let i = 2; ; i++) {
    // Keep the suffix even when the original stem already fills MAX_NAME.
    const suffix = ` ${i}.${ext}`;
    const short = stem.slice(0, MAX_NAME - suffix.length).replace(/[\ud800-\udbff]$/, '');
    const n = cleanName(short + suffix);
    if (!lower.has(nameKey(n))) return n;
  }
}

/** A person's folder name: the GM's ("gm") or a player's ID. Nothing that could leave the files folder. */
export const validPerson = (p: unknown): p is string => typeof p === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(p);

/** One file in a list: its name, size, and when it last changed on disk (ms). */
export interface FileEntry { name: string; bytes: number; at: number }

export function validEntry(v: unknown): v is FileEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return validName(e.name) && typeof e.bytes === 'number' && Number.isInteger(e.bytes) && e.bytes >= 0 && e.bytes <= MAX_MUSIC_BYTES
    && typeof e.at === 'number' && Number.isFinite(e.at) && e.at >= 0;
}

/** Why a file request did not go through. The words are in errorText(). */
export type FileError =
  | 'name' | 'kind' | 'big' | 'full' | 'exists' | 'missing' | 'changed' | 'denied' | 'failed' | 'away' | 'timeout' | 'picture' | 'busy';
export const FILE_ERRORS: readonly FileError[] = ['name', 'kind', 'big', 'full', 'exists', 'missing', 'changed', 'denied', 'failed', 'away', 'timeout', 'picture', 'busy'];

export function errorText(e: FileError, name?: string): string {
  const it = name ? `“${name}”` : 'The file';
  switch (e) {
    case 'name': return 'That name cannot be used for a file.';
    case 'kind': return 'This kind of file cannot be kept here.';
    case 'big': return `${it} is too large (${limitsParts(false).join(', ')}).`;
    case 'full': return `You have ${MAX_FILES} files, the most there can be. Delete one first.`;
    case 'exists': return name ? `There is already a file called ${it} (names that differ only in capital letters count as the same). Choose another name.` : 'There is already a file with that name. Choose another name.';
    case 'missing': return `${it} is not there any more.`;
    case 'changed': return `${it} was changed on disk since you opened it.`;
    case 'denied': return 'You cannot change these files here.';
    case 'away': return 'Connect to the GM to import older files.';
    case 'timeout': return "The GM's page did not answer. Try again.";
    case 'picture': return 'This is not a PNG, JPEG, WebP or GIF picture.';
    case 'busy': return "The GM's page is still busy with your earlier requests. Try again in a moment.";
    default: return `${it} could not be saved or read.`;
  }
}

/** A local workspace or seat folder. */
export interface FileDisk {
  versions?(person: string, name: string): Promise<NoteVersions>;
  list(person: string): Promise<FileEntry[]>;
  /** The file with its entry, or null when it is not there. */
  read(person: string, name: string): Promise<{ blob: Blob; entry: FileEntry } | null>;
  /** Writes (creates or replaces) a file; returns its entry as now on disk. */
  write(person: string, name: string, blob: Blob): Promise<FileEntry>;
  /** Renames a file; the new name is free (checked before). */
  rename(person: string, from: string, to: string): Promise<FileEntry>;
  /** Takes a file out of the list (the game folder keeps it aside, see Store.removeFile). */
  remove(person: string, name: string): Promise<void>;
}

/** What one asks of one person's files. */
export type FileReq =
  | { op: 'list' }
  | { op: 'read'; name: string }
  /** `base`: when the file was last read or saved by the writer (FileEntry.at); absent for a new file. */
  | { op: 'write'; name: string; base?: number; force?: boolean; snapshot?: boolean }
  | { op: 'rename'; name: string; to: string }
  | { op: 'delete'; name: string };

export type FileResult =
  /** `more`: files in the folder past the MAX_LISTED in `files`. */
  | { ok: true; historyWarning?: boolean; files?: FileEntry[]; more?: number; entry?: FileEntry; blob?: Blob }
  | { ok: false; error: FileError; entry?: FileEntry };

const fail = (error: FileError, entry?: FileEntry): FileResult => ({ ok: false, error, ...(entry ? { entry } : {}) });

/** Is this what a picture of its extension starts with? So a player cannot keep a web page named "map.png". */
export async function looksLikePicture(blob: Blob): Promise<boolean> {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  return at(0, 0x89, 0x50, 0x4e, 0x47) // PNG
    || at(0, 0xff, 0xd8, 0xff) // JPEG
    || at(0, 0x47, 0x49, 0x46, 0x38) // GIF
    || (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)); // WebP
}

/** Does this start as a PDF does ("%PDF-")? So a player cannot keep a web page named "rules.pdf". */
export async function looksLikePdf(blob: Blob): Promise<boolean> {
  const b = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
  return b.length === 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;
}

/** Is this text a note can be: UTF-8, as a Markdown file is. */
async function isText(blob: Blob): Promise<boolean> {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer());
    return true;
  } catch {
    return false;
  }
}

/** Session chooses the local owner. Remote legacy requests can only list and read. */
export class FilesHost {
  constructor(private readonly disk: FileDisk) {}

  async versions(person: string, name: string) {
    if (!this.disk.versions || !validPerson(person) || !validName(name) || kindOf(name) !== 'note') {
      throw new Error('History is unavailable for this note.');
    }
    return this.disk.versions(person, name);
  }

  async serve(person: string, gm: boolean, req: FileReq, blob?: Blob): Promise<FileResult> {
    if (!validPerson(person)) return fail('denied');
    try {
      const shown = (list: FileEntry[]) => list.filter((e) => allowed(e.name, gm)).sort((a, b) => a.name.localeCompare(b.name));
      switch (req.op) {
        case 'list': {
          const all = shown(await this.disk.list(person));
          return all.length > MAX_LISTED ? { ok: true, files: all.slice(0, MAX_LISTED), more: all.length - MAX_LISTED } : { ok: true, files: all };
        }
        case 'read': {
          if (!allowed(req.name, gm)) return fail('kind');
          const got = await this.disk.read(person, req.name);
          if (!got) return fail('missing');
          // Music and boards are not sent anywhere; a note or picture over its limit (put there by hand) is not either.
          if (!gm && got.entry.bytes > sentMax(kindOf(req.name)!)) return fail('big', got.entry);
          return { ok: true, entry: got.entry, blob: got.blob };
        }
        case 'write': {
          if (!validName(req.name)) return fail('name');
          if (!allowed(req.name, gm)) return fail('kind');
          const kind = kindOf(req.name)!;
          if (!blob || blob.size > limitFor(kind, gm)) return fail('big');
          if (kind === 'picture' && !(await looksLikePicture(blob))) return fail('picture');
          if (kind === 'pdf' && !(await looksLikePdf(blob))) return fail('kind');
          if (kind === 'note' && !(await isText(blob))) return fail('kind');
          const list = await this.disk.list(person);
          const same = list.find((e) => sameName(e.name, req.name));
          let historyWarning = false;
          if (same) {
            // A new file whose name is taken, or one with a different case (one file on Windows and macOS).
            if (req.base === undefined || same.name !== req.name) return fail('exists', same);
            // Changed on disk since the writer read it: say so, unless they chose to write over it.
            if (same.at !== req.base && !req.force) return fail('changed', same);
            if (kind === 'note' && same.bytes && this.disk.versions) {
              const previous = await this.disk.read(person, req.name);
              if (!previous) return fail('missing');
              if (!req.force && previous.entry.at !== req.base) return fail('changed', previous.entry);
              try {
                const versions = await this.versions(person, req.name);
                await versions.keep(previous.blob, !!req.force || !!req.snapshot);
              } catch {
                // A failed snapshot is visible but should not prevent a normal save.
                historyWarning = true;
              }
              const current = await this.disk.read(person, req.name);
              if (!current) return fail('missing');
              if (current.entry.at !== previous.entry.at || current.entry.bytes !== previous.entry.bytes) return fail('changed', current.entry);
            }
          } else {
            if (req.base !== undefined && !req.force) return fail('missing');
            if (list.length >= MAX_FILES) return fail('full');
          }
          return { ok: true, entry: await this.disk.write(person, req.name, blob), ...(historyWarning ? { historyWarning } : {}) };
        }
        case 'rename': {
          if (!validName(req.to)) return fail('name');
          if (!allowed(req.name, gm) || !allowed(req.to, gm)) return fail('kind');
          // The kind stays: a note does not become a picture by its name.
          if (kindOf(req.name) !== kindOf(req.to)) return fail('kind');
          const list = await this.disk.list(person);
          if (!list.some((e) => e.name === req.name)) return fail('missing');
          if (req.to === req.name) return { ok: true, entry: list.find((e) => e.name === req.name) };
          const taken = list.find((e) => sameName(e.name, req.to) && e.name !== req.name);
          if (taken) return fail('exists', taken);
          return { ok: true, entry: await this.disk.rename(person, req.name, req.to) };
        }
        case 'delete': {
          if (!allowed(req.name, gm)) return fail('kind');
          const list = await this.disk.list(person);
          if (!list.some((e) => e.name === req.name)) return fail('missing');
          await this.disk.remove(person, req.name);
          return { ok: true };
        }
      }
    } catch {
      return fail('failed');
    }
    return fail('failed');
  }
}

/** A FileDisk in memory: the tests' game folder. */
export function memoryDisk(clock = () => Date.now()): FileDisk & { files: Map<string, { blob: Blob; at: number }>; removed: string[] } {
  const files = new Map<string, { blob: Blob; at: number }>();
  const removed: string[] = [];
  const key = (p: string, n: string) => `${p}/${n}`;
  return {
    files,
    removed,
    async list(person) {
      const out: FileEntry[] = [];
      for (const [k, f] of files) if (k.startsWith(person + '/')) out.push({ name: k.slice(person.length + 1), bytes: f.blob.size, at: f.at });
      return out;
    },
    async read(person, name) {
      const f = files.get(key(person, name));
      return f ? { blob: f.blob, entry: { name, bytes: f.blob.size, at: f.at } } : null;
    },
    async write(person, name, blob) {
      const prev = files.get(key(person, name));
      // Always a new time, as a disk would give (also within the same millisecond in tests).
      const at = Math.max(clock(), (prev?.at ?? 0) + 1);
      files.set(key(person, name), { blob, at });
      return { name, bytes: blob.size, at };
    },
    async rename(person, from, to) {
      const f = files.get(key(person, from))!;
      files.delete(key(person, from));
      files.set(key(person, to), f);
      return { name: to, bytes: f.blob.size, at: f.at };
    },
    async remove(person, name) {
      files.delete(key(person, name));
      removed.push(key(person, name));
    },
  };
}
