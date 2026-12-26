import { removeUnchanged, writeBlob } from './fileIO';
// The GM's storage folder: plain files on the GM's machine, through Chromium's File
// System Access API.
//
// Why a folder (GM, 2026-12-16; PRD §5.10): plain files can be backed up, synced and
// moved, and they survive a cleared browser profile. The folder holds room passwords,
// so it must stay private.
//
// Layout:
//   table.json                formatVersion, the app version that last wrote it, GM name
//   games/<game id>/game.json one game
//   games/<game id>/files/<person>/   each person's files and notes (N11): "gm" or a player's ID
//   games/<game id>/removed-files/<person>/<time> <name>   files deleted in the app (moved, not erased)
//   removed/<game id>-<time>/ games the GM removed (moved here, never erased)

import { folderBackups, type BackupFolder } from './backupFolder';
import { prepareAccess, type GameAccess } from './access';
import { FORMAT_VERSION, gameFromFile, linksChanged, normalize, type Game } from './game';
import { NoteVersions } from './noteVersions';
import { copyStorage, occupied, separateFolders, type StorageChange } from './storageCopy';
import { GM_FILES, sameName, validName, validPerson, type FileDisk, type FileEntry } from './files';

export const APP_VERSION = '0.2.0';
/** The game's board (N10), in the game's folder. */
export const BOARD_FILE = 'board.excalidraw';

interface TableFile {
  formatVersion: number;
  appVersion: string;
  gmName: string;
}

type Dir = FileSystemDirectoryHandle;
type Permission = 'granted' | 'denied' | 'prompt';
interface WithPermission {
  queryPermission(d: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission(d: { mode: 'readwrite' }): Promise<Permission>;
}

export const folderAccessSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

// --- remembering the chosen folder between visits (a handle cannot go in localStorage) ---

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('table', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function remember(dir: Dir | null): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('handles', 'readwrite');
    if (dir) tx.objectStore('handles').put(dir, 'root');
    else tx.objectStore('handles').delete('root');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function remembered(): Promise<Dir | null> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const get = d.transaction('handles').objectStore('handles').get('root');
    get.onsuccess = () => resolve((get.result as Dir | undefined) ?? null);
    get.onerror = () => reject(get.error);
  });
}

// --- small file helpers ---

// Creating a file handle makes an empty file at once, before anything is
// written, so a first save cut short (reload, closed tab) leaves an empty file:
// that reads as "not there yet". Damaged non-empty text still throws, because
// that is real damage and must not be written over silently.
export function parseJsonFile<T>(text: string): T | null {
  if (text.trim() === '') return null;
  return JSON.parse(text) as T;
}

async function readJson<T>(dir: Dir, name: string): Promise<T | null> {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    return parseJsonFile<T>(await file.text());
  } catch (err) {
    if ((err as DOMException).name === 'NotFoundError') return null;
    throw err;
  }
}

async function writeJson(dir: Dir, name: string, value: unknown): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(JSON.stringify(value, null, 2) + '\n');
  await w.close();
}

async function copyDir(from: Dir, to: Dir): Promise<void> {
  for await (const [name, entry] of from as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (entry.kind === 'file') {
      const file = await (entry as FileSystemFileHandle).getFile();
      const w = await (await to.getFileHandle(name, { create: true })).createWritable();
      await w.write(file);
      await w.close();
    } else {
      await copyDir(entry as Dir, await to.getDirectoryHandle(name, { create: true }));
    }
  }
}

// --- the store ---

export type OpenResult =
  | { state: 'none' }
  /** A folder is remembered, but the browser wants a click before it gives access again. */
  | { state: 'locked'; name: string; unlock: () => Promise<OpenResult> }
  | { state: 'open'; store: Store };

export class Store {
  private constructor(
    private readonly root: Dir,
    private table: TableFile,
    /**
     * True when the folder was written by a newer version of the app: it is shown but
     * never changed, so a newer layout cannot be damaged by older code.
     */
    readonly readOnly: boolean,
  ) {}

  get folderName(): string { return this.root.name; }
  /** Games found by the last listGames in a folder that is not named after the game's ID. They are not opened. */
  misplaced: { folder: string; id: string; name: string }[] = [];
  get formatVersion(): number { return this.table.formatVersion; }
  get gmName(): string { return this.table.gmName; }

  /** The folder remembered from last time, if any. */
  static async restore(testFolder?: boolean): Promise<OpenResult> {
    if (testFolder) {
      // Automated tests: a private folder inside the browser, same API as a real one.
      const opfs = await navigator.storage.getDirectory();
      return { state: 'open', store: await Store.open(await opfs.getDirectoryHandle('table-test', { create: true })) };
    }
    const dir = await remembered().catch(() => null);
    if (!dir) return { state: 'none' };
    const p = dir as unknown as WithPermission;
    if ((await p.queryPermission({ mode: 'readwrite' })) === 'granted') {
      return { state: 'open', store: await Store.open(dir) };
    }
    return {
      state: 'locked',
      name: dir.name,
      unlock: async () => {
        if ((await p.requestPermission({ mode: 'readwrite' })) !== 'granted') return { state: 'none' };
        return { state: 'open', store: await Store.open(dir) };
      },
    };
  }

  private static pick(): Promise<Dir> {
    return (window as unknown as {
      showDirectoryPicker(o: { mode: 'readwrite'; id: string }): Promise<Dir>;
    }).showDirectoryPicker({ mode: 'readwrite', id: 'table-storage' });
  }

  /** First workspace, or an inaccessible former workspace with no open source. */
  static async choose(): Promise<Store> {
    return Store.activate(await Store.pick());
  }

  private static async activate(dir: Dir): Promise<Store> {
    const store = await Store.open(dir);
    await remember(dir);
    return store;
  }

  async changeFolder(): Promise<StorageChange<Store>> {
    const dir = await Store.pick();
    await separateFolders(this.root, dir);
    return {
      destination: dir.name,
      occupied: await occupied(dir),
      apply: async (action, progress) => {
        await this.flushLogs();
        return this.inTurn(async () => {
          if (this.unsavedEvents) throw new Error('Save the remaining session log entries before switching folders.');
          if (action === 'copy') await copyStorage(this.root, dir, 'workspace', progress);
          return Store.activate(dir);
        });
      },
    };
  }

  private static async open(root: Dir): Promise<Store> {
    let table = await readJson<TableFile>(root, 'table.json');
    if (!table) {
      table = { formatVersion: FORMAT_VERSION, appVersion: APP_VERSION, gmName: 'GM' };
      await writeJson(root, 'table.json', table);
    }
    if (typeof table.formatVersion !== 'number') throw new Error('table.json in this folder is not readable.');
    // Older formats would be upgraded here, after copying the old files aside. There is
    // only format 1 so far.
    return new Store(root, table, table.formatVersion > FORMAT_VERSION);
  }

  /**
   * Writes run one after another. Two writes to the same file at the same moment can
   * fail or finish in the wrong order, and the older content would win.
   */
  private queue: Promise<unknown> = Promise.resolve();
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Games saved by a newer app, noted when a game is read or handed in for saving. */
  private readonly newer = new Set<string>();
  /** True when this app must not change the folder, or this one game in it: a newer app saved it. */
  frozen(gameId?: string): boolean {
    return this.readOnly || (gameId !== undefined && this.newer.has(gameId));
  }
  /** Methods that write call this first, so older code cannot damage a newer layout. Only the log asks `frozen` itself, to stay silent. */
  private guard(gameId?: string): void {
    if (!this.frozen(gameId)) return;
    throw new Error(this.readOnly
      ? 'This folder was written by a newer version of the app and is read-only here.'
      : 'This game needs a newer app.');
  }

  private async saveTable(change: Partial<TableFile>): Promise<void> {
    this.guard();
    this.table = { ...this.table, ...change, appVersion: APP_VERSION };
    const table = this.table;
    await this.inTurn(() => writeJson(this.root, 'table.json', table));
  }

  setGmName(gmName: string): Promise<void> {
    return this.saveTable({ gmName });
  }

  // Saves may be queued while a previous membership change is being signed.
  private readonly authorities = new Map<string, GameAccess>();

  async listGames(): Promise<Game[]> {
    const games: Game[] = [];
    this.misplaced = [];
    let dir: Dir;
    try {
      dir = await this.root.getDirectoryHandle('games');
    } catch {
      return games;
    }
    for await (const [folder, entry] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      if (entry.kind !== 'directory') continue;
      const game = await readJson<Game>(entry as Dir, 'game.json').catch(() => null);
      if (game && typeof game.id === 'string' && Array.isArray(game.players)) {
        // Everything else opens games/<game id>/, so a game in a folder of another name would be saved twice.
        if (folder !== game.id) {
          this.misplaced.push({ folder, id: game.id, name: String(game.name ?? '') });
          continue;
        }
        if (game.formatVersion > FORMAT_VERSION) this.newer.add(game.id);
        if (this.frozen(game.id)) {
          games.push(normalize(game));
          continue;
        }
        const current = fromDisk(game);
        // Persist newly issued keys before exposing the first usable invitation.
        games.push(await this.persist(current, linksChanged(game, current) || !current.access));
      }
    }
    return games.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  saveGame(game: Game): Promise<Game> {
    return this.persist(game, true);
  }

  /**
   * Put a game.json saved on another machine into this folder as games/<game id>/game.json
   * (G27). People, links, settings and the key come from the file. Files, the board and
   * logs of a game already here stay. With a game of that ID already here it answers
   * 'exists' unless `replace` is set: the caller asks first.
   */
  async addGame(text: string, replace = false): Promise<Game | 'exists'> {
    const game = gameFromFile(text);
    if (game.formatVersion > FORMAT_VERSION) throw new Error('This game was saved by a newer version of the app. Update the app here first.');
    this.guard(game.id);
    const here = await this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games', { create: true });
      return games.getDirectoryHandle(game.id).then(dir => readJson<Game>(dir, 'game.json'), () => null).catch(() => ({}));
    });
    if (here && !replace) return 'exists';
    // The key in the file is the game's key from now on, also over the one of a game it replaces.
    this.authorities.delete(game.id);
    return this.persist(fromDisk(game), true);
  }

  private async persist(game: Game, write: boolean): Promise<Game> {
    if (game.formatVersion > FORMAT_VERSION) this.newer.add(game.id);
    this.guard(game.id);
    return this.inTurn(async () => {
      const access = this.authorities.get(game.id) ?? game.access;
      const prepared = await prepareAccess({ ...game, access });
      if (write || prepared.access !== access) {
        const games = await this.root.getDirectoryHandle('games', { create: true });
        const dir = await games.getDirectoryHandle(game.id, { create: true });
        await writeJson(dir, 'game.json', { ...prepared, formatVersion: FORMAT_VERSION });
      }
      this.authorities.set(game.id, prepared.access!);
      return prepared;
    });
  }

  /**
   * Moves the game's folder to removed/, so a mistake can be undone by hand.
   * Why not erase (PRD §5.10): disk space is cheap, a lost campaign is not.
   */
  async removeGame(id: string, now = new Date()): Promise<void> {
    this.guard(id);
    await this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games');
      const from = await games.getDirectoryHandle(id);
      const removed = await this.root.getDirectoryHandle('removed', { create: true });
      const stamp = now.toISOString().replace(/[:.]/g, '-');
      await copyDir(from, await removed.getDirectoryHandle(`${id}-${stamp}`, { create: true }));
      await games.removeEntry(id, { recursive: true });
    });
  }

  // --- session logs: games/<id>/logs/<start time>.jsonl ---

  private pending = new Map<string, string[]>();
  private failedLogs = new Map<string, string[]>();
  private logListeners = new Set<() => void>();
  get unsavedEvents(): number {
    let count = 0;
    for (const lines of this.failedLogs.values()) count += lines.length;
    return count;
  }
  subscribeLogErrors(listener: () => void): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Adds a line to a session's log. Lines are collected for a moment and written
   * together, because every write to a folder file rewrites the file.
   * Why JSON Lines, one file per session (PRD §7.6a): adding a line cannot damage what
   * is already there, and a crash loses at most the last moment.
   */
  log(gameId: string, file: string, event: object): void {
    if (this.frozen(gameId)) return;
    const key = `${gameId}/${file}`;
    const lines = this.pending.get(key) ?? [];
    lines.push(JSON.stringify({ at: new Date().toISOString(), ...event }));
    this.pending.set(key, lines);
    this.flushTimer ??= setTimeout(() => void this.flushLogs(), 300);
  }

  flushLogs(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const batch = this.pending;
    this.pending = new Map();
    return this.inTurn(async () => {
      // Merge failures inside the serialized job, including a failure from an earlier
      // flush that was still writing when this batch was collected.
      const before = this.unsavedEvents;
      for (const [key, older] of this.failedLogs) batch.set(key, older.concat(batch.get(key) ?? []));
      for (const [key, lines] of batch) {
        const [gameId, file] = key.split('/');
        try {
          const games = await this.root.getDirectoryHandle('games');
          // No "create" for the game: a log line must not bring back a removed game.
          const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('logs', { create: true });
          const handle = await dir.getFileHandle(file, { create: true });
          const size = (await handle.getFile()).size;
          const w = await handle.createWritable({ keepExistingData: true });
          await w.write({ type: 'write', position: size, data: lines.join('\n') + '\n' });
          await w.close();
          this.failedLogs.delete(key);
        } catch {
          this.failedLogs.set(key, lines);
        }
      }
      if (before !== this.unsavedEvents) for (const notify of this.logListeners) notify();
    });
  }

  // --- chat pictures: games/<id>/media/<file> ---

  /** Keeps a picture from the chat as a plain file next to the logs (DEV-PLAN, M4). */
  async saveMedia(gameId: string, file: string, blob: Blob): Promise<void> {
    this.guard(gameId);
    await this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games');
      const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('media', { create: true });
      const w = await (await dir.getFileHandle(file, { create: true })).createWritable();
      await w.write(blob);
      await w.close();
    });
  }

  async loadMedia(gameId: string, file: string): Promise<Blob | null> {
    try {
      const games = await this.root.getDirectoryHandle('games');
      const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('media');
      return await (await dir.getFileHandle(file)).getFile();
    } catch {
      return null;
    }
  }

  // --- the board (N10): games/<id>/board.excalidraw ---

  /**
   * Keeps the game's board as a plain Excalidraw file, which Excalidraw itself can open.
   * Written whatever "Save full game log" says: the board is part of the game, like its
   * players, not a record of the session.
   */
  async saveBoard(gameId: string, text: string): Promise<void> {
    this.guard(gameId);
    await this.inTurn(async () => {
      const dir = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      const w = await (await dir.getFileHandle(BOARD_FILE, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    });
  }

  /**
   * A saved board that could not be read is copied aside before anything else is done,
   * as board.unreadable-<time>.excalidraw next to it, so nothing the GM drew is lost.
   * Returns the name of the copy.
   */
  async setAsideBoard(gameId: string, text: string, reason = 'unreadable'): Promise<string> {
    this.guard(gameId);
    const name = `board.${reason}-${new Date().toISOString().slice(0, 23).replace(/:/g, '-')}.excalidraw`;
    await this.inTurn(async () => {
      const dir = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    });
    return name;
  }

  /** The game's board as text, or null when it has none. */
  async loadBoard(gameId: string): Promise<string | null> {
    // In turn with the writes, so a board closed and opened again at once reads what was just saved.
    return this.inTurn(async () => {
      const dir = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      let file: FileSystemFileHandle;
      try {
        file = await dir.getFileHandle(BOARD_FILE);
      } catch (e) {
        if ((e as DOMException).name === 'NotFoundError') return null;
        throw e;
      }
      return (await file.getFile()).text();
    });
  }

  // --- files and notes (N11): games/<id>/files/<person>/<name> ---

  /** One person's files folder; with `create`, made when missing. Names are checked by the caller and again here. */
  private async filesDir(gameId: string, person: string, create: boolean): Promise<Dir | null> {
    if (!validPerson(person)) throw new Error('not a person');
    try {
      const game = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      const files = await game.getDirectoryHandle('files', { create });
      return await files.getDirectoryHandle(person, { create });
    } catch (e) {
      if (!create && (e as DOMException).name === 'NotFoundError') return null;
      throw e;
    }
  }

  /**
   * "Open folder" (GM, 2026-12-18): the system's file dialog, opened at a person's folder or the campaign root.
   * A web page cannot start the file manager itself; this dialog is what a page can open,
   * and it shows the folder as it is on disk. The folder is made if it is not there yet.
   * Files picked in the dialog are given back, for the caller to add; none when it is closed.
   */
  async showFolder(gameId: string, person?: string, kind?: 'board'): Promise<File[]> {
    this.guard(gameId);
    const dir = person === undefined
      ? await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId)
      : (await this.filesDir(gameId, person, true))!;
    const pick = (window as unknown as { showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (!pick) throw new Error('This browser cannot open a folder from a page.');
    try {
      const picked = await pick(kind === 'board'
        ? { startIn: dir, multiple: false, types: [{ description: 'Excalidraw board', accept: { 'application/json': ['.excalidraw'] } }] }
        : { startIn: dir, multiple: true });
      return person === undefined ? [] : await Promise.all(picked.map((h) => h.getFile()));
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return [];
      throw e;
    }
  }

  /** A person's files as the list shows them: plain files with a name the app keeps; folders and other files are left out. */
  async listFiles(gameId: string, person: string): Promise<FileEntry[]> {
    const dir = await this.filesDir(gameId, person, false);
    if (!dir) return [];
    const out: FileEntry[] = [];
    for await (const [name, entry] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      if (entry.kind !== 'file' || !validName(name)) continue;
      const f = await (entry as FileSystemFileHandle).getFile();
      out.push({ name, bytes: f.size, at: f.lastModified });
    }
    return out;
  }

  async readFile(gameId: string, person: string, name: string): Promise<{ blob: Blob; entry: FileEntry } | null> {
    if (!validName(name)) return null;
    const dir = await this.filesDir(gameId, person, false);
    if (!dir) return null;
    try {
      const f = await (await dir.getFileHandle(name)).getFile();
      return { blob: f, entry: { name, bytes: f.size, at: f.lastModified } };
    } catch {
      return null;
    }
  }

  async writeFile(gameId: string, person: string, name: string, blob: Blob): Promise<FileEntry> {
    this.guard(gameId);
    if (!validName(name)) throw new Error('not a file name');
    return this.inTurn(async () => {
      const dir = (await this.filesDir(gameId, person, true))!;
      await NoteVersions.prepareName(dir, name);
      const f = await writeBlob(dir, name, blob);
      return { name, bytes: f.size, at: f.lastModified };
    });
  }

  /**
   * Renames by copying and then removing the old file: moving a file handle is not
   * available for every folder in every Chromium. A change of letter case alone goes
   * through a temporary name, because on Windows and macOS both names are one file.
   */
  async renameFile(gameId: string, person: string, from: string, to: string): Promise<FileEntry> {
    this.guard(gameId);
    if (!validName(from) || !validName(to)) throw new Error('not a file name');
    return this.inTurn(async () => {
      const dir = (await this.filesDir(gameId, person, true))!;
      await NoteVersions.prepareName(dir, to);
      const copy = async (a: string, b: string) => {
        const data = await (await dir.getFileHandle(a)).getFile();
        const saved = await writeBlob(dir, b, data);
        await removeUnchanged(dir, a, data);
        return saved;
      };
      if (sameName(from, to)) {
        const tmp = `rename-${crypto.randomUUID()}.tmp`;
        await copy(from, tmp);
        const f = await copy(tmp, to);
        return { name: to, bytes: f.size, at: f.lastModified };
      }
      const f = await copy(from, to);
      return { name: to, bytes: f.size, at: f.lastModified };
    });
  }

  /**
   * "Delete" in the app moves the file to games/<id>/removed-files/<person>/, with the time
   * in front of its name, never erases it (as with removed games): a lost character sheet
   * costs more than disk space. The time has milliseconds and a counter, so two deletes of
   * the same name in one second keep both. A player's bin keeps the last REMOVED_KEEP files
   * and REMOVED_KEEP_BYTES (oldest dropped first, the one just moved always kept), so a page
   * that writes and deletes in a loop cannot fill the GM's disk (review of N11). The GM's own
   * bin has no limit: only the GM fills it, and a deleted music file can be large.
   */
  async removeFile(gameId: string, person: string, name: string): Promise<void> {
    this.guard(gameId);
    if (!validName(name)) throw new Error('not a file name');
    await this.inTurn(async () => {
      const dir = (await this.filesDir(gameId, person, true))!;
      const data = await (await dir.getFileHandle(name)).getFile();
      const game = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      const bin = await (await game.getDirectoryHandle('removed-files', { create: true })).getDirectoryHandle(person, { create: true });
      const stamp = new Date().toISOString().slice(0, 23).replace(/[:.]/g, '-');
      const kept = `${stamp} ${String(++this.removedSeq % 1000).padStart(3, '0')} ${name}`;
      await writeBlob(bin, kept, data);
      await removeUnchanged(dir, name, data);
      if (person !== GM_FILES) await trimBin(bin, kept);
    });
  }
  private removedSeq = 0;

  /**
   * The backups of the players' files in one game (F17): games/<id>/backups/<seat>/<name>,
   * ordinary files. A game that cannot be written here takes no backup.
   */
  backupsOf(gameId: string): BackupFolder {
    return folderBackups(async create => {
      if (create) this.guard(gameId);
      try {
        const game = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
        return await game.getDirectoryHandle('backups', { create });
      } catch (e) {
        if (!create && (e as DOMException).name === 'NotFoundError') return null;
        throw e;
      }
    });
  }

  /** The files of one game as a FileDisk, for the session's FilesHost. */
  filesOf(gameId: string): FileDisk {
    return {
      versions: async (p, name) => {
        if (p !== GM_FILES) throw new Error('History belongs to the local owner.');
        const dir = await this.filesDir(gameId, p, false);
        if (!dir) throw new Error('Missing folder.');
        return new NoteVersions(dir, name, this.frozen(gameId));
      },
      list: (p) => this.listFiles(gameId, p),
      read: (p, n) => this.readFile(gameId, p, n),
      write: (p, n, b) => this.writeFile(gameId, p, n, b),
      rename: (p, a, b) => this.renameFile(gameId, p, a, b),
      remove: (p, n) => this.removeFile(gameId, p, n),
    };
  }

  /**
   * The game's file as saved: its people, its links and every key behind them.
   * On another machine this file alone opens the game as its GM.
   */
  async gameFile(gameId: string): Promise<Blob> {
    // Read inside the turn: a save right after would make a file snapshot unreadable.
    return this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games');
      const file = await (await (await games.getDirectoryHandle(gameId)).getFileHandle('game.json')).getFile();
      return new Blob([await file.arrayBuffer()]);
    });
  }

  /** The text of a session's log, or '' when there is none. */
  async readLog(gameId: string, file: string): Promise<string> {
    await this.flushLogs();
    try {
      const games = await this.root.getDirectoryHandle('games');
      const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('logs');
      return await (await (await dir.getFileHandle(file)).getFile()).text();
    } catch {
      return '';
    }
  }
}

/**
 * A game read from disk, in the current shape. A game made here gets its key when it is
 * first saved, so a file without a whole one lost it (an old backup, a repair by hand):
 * the key made next is another one, and the GM must know.
 */
function fromDisk(game: Game): Game {
  const current = normalize(game);
  const a = current.access as Partial<NonNullable<Game['access']>> | undefined;
  const whole = !!a && typeof a.pin === 'string' && a.pin.trim()
    && typeof a.privateKey === 'string' && a.privateKey.trim() && Array.isArray(a.rules)
    && !!a.secrets && typeof a.secrets === 'object';
  if (!whole) {
    delete current.access;
    current.rekeyed = new Date().toISOString();
  }
  return current;
}

/** A player's removed-files folder keeps at most this many files (review of N11)… */
export const REMOVED_KEEP = 50;
/** …and at most this many bytes. */
export const REMOVED_KEEP_BYTES = 50_000_000;

/** Drops the oldest files of a bin over the limits; `keep` (the file just moved there) always stays. */
async function trimBin(bin: Dir, keep: string): Promise<void> {
  const all: { name: string; bytes: number; at: number }[] = [];
  for await (const [n, entry] of bin as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (entry.kind !== 'file') continue;
    const f = await (entry as FileSystemFileHandle).getFile();
    all.push({ name: n, bytes: f.size, at: f.lastModified });
  }
  // Newest first: by time, then by name (the stamp in front of it).
  all.sort((a, b) => b.at - a.at || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
  let count = 0;
  let bytes = 0;
  for (const f of all) {
    count++;
    bytes += f.bytes;
    if (f.name !== keep && (count > REMOVED_KEEP || bytes > REMOVED_KEEP_BYTES)) await bin.removeEntry(f.name).catch(() => undefined);
  }
}
