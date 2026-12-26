// Backup to the GM (F17). A permanent player's files are copied to the GM's game folder,
// and only there. The player's page (Backup) decides what goes up and never changes its
// own files without the player's word. The GM's page (BackupHost) keeps what it is given,
// one earlier version of each file, and deleted files for 30 days.
//
// Both sides talk only over the connection the session checked: the player's page with the
// GM it proved, the GM's page with a seat of the game.

import { MAX_LISTED, allowed, kindOf, sameName, sentMax, type FileEntry } from './files';
import type { BackupArea, BackupFolder } from './backupFolder';
import { LocalData } from './localData';
import { Transfers, digest, validBlock, type Block } from './transfer';

export interface Version extends FileEntry { hash: string }
/** A file in the backup. `old`: the version from before its last change. `gone`: deleted by its owner at `since`. */
export interface Entry extends Version { state?: 'old' | 'gone'; since?: number }
export interface Limit { bytes: number; files: number }
/** Why the GM's page did not do what was asked. */
type Refusal = 'off' | 'space' | 'name' | 'changed' | 'failed';

export type BackupBody = Block
  | { op: 'probe' }
  /** The backup of the asking seat, in pages. Page 0 starts a new listing; the last one has no `more`. */
  | { op: 'index'; i: number; files: Entry[]; more?: true; limit?: Limit; off?: true }
  /** `base`: the version the sender believes is in the backup now; absent when it believes there is none. */
  | { op: 'put'; file: Version; token: string; base?: string }
  | { op: 'saved'; file: Version }
  /** The owner deleted this file. The backup sets it aside. */
  | { op: 'drop'; name: string; base: string }
  | { op: 'no'; why: Refusal; name?: string }
  | { op: 'request'; file: Version; request: string; state?: 'old' | 'gone' }
  | { op: 'restore'; file: Version; request: string; token: string };

/** What the GM may choose per game. Absent: backups are taken, 100 MB and 100 files per seat. */
export interface BackupSettings { off?: true; megabytes?: number; files?: number }
export const BACKUP_MEGABYTES = [50, 100, 250, 500, 1000];
export const BACKUP_FILES = [100, 250, 500];
export function backupLimit(s?: BackupSettings): Limit {
  return {
    bytes: (BACKUP_MEGABYTES.includes(s?.megabytes ?? 0) ? s!.megabytes! : 100) * 1_000_000,
    files: BACKUP_FILES.includes(s?.files ?? 0) ? s!.files! : 100,
  };
}
/** A game file edited by hand keeps only choices the app offers. */
export function cleanBackupSettings(s: unknown): BackupSettings | undefined {
  if (!s || typeof s !== 'object') return undefined;
  const { off, megabytes, files } = s as BackupSettings;
  const out: BackupSettings = {};
  if (off === true) out.off = true;
  if (BACKUP_MEGABYTES.includes(megabytes ?? 0)) out.megabytes = megabytes;
  if (BACKUP_FILES.includes(files ?? 0)) out.files = files;
  return Object.keys(out).length ? out : undefined;
}

/** No setting gives a seat more files than this. */
const MOST_FILES = Math.max(...BACKUP_FILES);
const PAGE = 25;
/** With nothing new on this device, the backup is listed again this often: another device may have changed it. */
const RELIST_MS = 120_000;
/** A deleted file stays in the backup this long. */
export const KEEP_DELETED_MS = 30 * 86_400_000;
/** And no more than this many per seat: the oldest goes first. */
const MAX_DELETED = 100;

const isHash = (x: unknown) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const isId = (x: unknown) => typeof x === 'string' && x.length === 36;
/** The backup takes what one person may send another: notes, pictures and PDFs up to the sending size. */
function eligible(f: FileEntry) {
  return !!f && typeof f === 'object' && typeof f.name === 'string' && allowed(f.name, false)
    && Number.isSafeInteger(f.bytes) && f.bytes >= 0 && f.bytes <= sentMax(kindOf(f.name)!)
    && Number.isSafeInteger(f.at) && f.at >= 0;
}
const isVersion = (f: Version, keys = 4) => eligible(f) && isHash(f.hash) && Object.keys(f).length === keys;
const isEntry = (f: Entry) => f?.state === undefined ? isVersion(f)
  : f.state === 'old' ? isVersion(f, 5)
  : f.state === 'gone' && Number.isSafeInteger(f.since) && isVersion(f, 6);
/** Only what travels: a kept file without the GM's own bookkeeping. */
const versionOf = ({ name, bytes, at, hash }: Version): Version => ({ name, bytes, at, hash });

export function validBackup(b: BackupBody): boolean {
  switch (b?.op) {
    case 'probe': return true;
    case 'read': case 'data': return validBlock(b);
    case 'index':
      return Number.isSafeInteger(b.i) && b.i >= 0 && b.i < 100 && Array.isArray(b.files) && b.files.length <= PAGE
        && b.files.every(isEntry) && (b.more === undefined || b.more === true) && (b.off === undefined || b.off === true)
        && (b.limit === undefined || (Number.isSafeInteger(b.limit?.bytes) && Number.isSafeInteger(b.limit?.files)));
    case 'put': return isVersion(b.file) && (b.base === undefined || isHash(b.base)) && isId(b.token);
    case 'saved': return isVersion(b.file);
    case 'drop': return typeof b.name === 'string' && allowed(b.name, false) && isHash(b.base);
    case 'no':
      return ['off', 'space', 'name', 'changed', 'failed'].includes(b.why)
        && (b.name === undefined || (typeof b.name === 'string' && allowed(b.name, false)));
    case 'request':
      return isVersion(b.file) && isId(b.request) && (b.state === undefined || b.state === 'old' || b.state === 'gone');
    case 'restore': return isVersion(b.file) && isId(b.request) && isId(b.token);
    default: return false;
  }
}

// --- The GM's side ---

interface Kept extends Version { disk: number }
interface Gone extends Kept { since: number; file: string }
interface Index { files: Kept[]; previous: Kept[]; deleted: Gone[]; last?: number }
const INDEX = 'backup-index.json';

function readIndex(text: string | undefined): Index {
  const empty: Index = { files: [], previous: [], deleted: [] };
  try {
    const raw = JSON.parse(text ?? '') as Partial<Index>;
    const kept = (list: unknown): Kept[] => !Array.isArray(list) ? []
      : (list as Kept[]).filter(f => eligible(f) && isHash(f.hash) && Number.isFinite(f.disk));
    return {
      files: kept(raw.files).slice(0, MOST_FILES),
      previous: kept(raw.previous).slice(0, MOST_FILES),
      deleted: (kept(raw.deleted) as Gone[]).filter(f => Number.isSafeInteger(f.since) && typeof f.file === 'string').slice(0, MAX_DELETED),
      last: Number.isFinite(raw.last) ? raw.last : undefined,
    };
  } catch {
    return empty;
  }
}

/** What the GM sees of the backups: who, how much and when. Never the files themselves. */
export interface SeatBackup { seat: string; files: number; bytes: number; last?: number }
export async function backupOverview(folder: BackupFolder): Promise<SeatBackup[]> {
  const out: SeatBackup[] = [];
  for (const seat of await folder.seats()) {
    const index = readIndex(await (await folder.read(seat, '', INDEX))?.text());
    out.push({ seat, files: index.files.length, bytes: index.files.reduce((n, f) => n + f.bytes, 0), last: index.last });
  }
  return out;
}

interface HostIO {
  folder: BackupFolder;
  settings(): BackupSettings | undefined;
  /** A permanent seat of this game, here on its checked connection. */
  member(id: string): boolean;
  send(id: string, body: BackupBody): boolean;
  congested?(): boolean;
  /** Something in the folder changed: an open overview reads it again. */
  changed?(): void;
}

export class BackupHost {
  private readonly transfers: Transfers;
  private readonly turns = new Map<string, { last: Promise<void>; waiting: number }>();
  private stopped = false;

  constructor(private io: HostIO) {
    this.transfers = new Transfers((id, body) => !this.stopped && io.member(id) && io.send(id, body), io.congested);
  }
  stop() { this.stopped = true; this.transfers.reset(); }
  tick(now = Date.now()) { if (!this.stopped) this.transfers.tick(now); }

  receive(seat: string, m: BackupBody): void {
    if (this.stopped || !this.io.member(seat)) return;
    if (m.op === 'read' || m.op === 'data') return void this.transfers.receive(seat, m);
    if (m.op !== 'probe' && m.op !== 'put' && m.op !== 'drop' && m.op !== 'request') return;
    // One seat's requests go one after another: its folder and index never change under a request.
    const turn = this.turns.get(seat) ?? { last: Promise.resolve(), waiting: 0 };
    if (turn.waiting >= 8) return;
    turn.waiting++;
    turn.last = turn.last.then(() => this.handle(seat, m)).catch(() => {
      this.send(seat, { op: 'no', why: 'failed', ...('file' in m ? { name: m.file.name } : {}) });
    }).finally(() => { turn.waiting--; });
    this.turns.set(seat, turn);
  }

  private send(seat: string, body: BackupBody) {
    return !this.stopped && this.io.member(seat) && this.io.send(seat, body);
  }

  /** The seat's index, made to agree with what is in the folder now. */
  private async load(seat: string): Promise<Index> {
    const { folder } = this.io;
    const index = readIndex(await (await folder.read(seat, '', INDEX))?.text());
    const disk = new Map((await folder.list(seat, '')).map(f => [f.name, f]));
    let changed = false;
    const files: Kept[] = [];
    for (const f of index.files) {
      const on = disk.get(f.name);
      if (on && on.bytes === f.bytes && on.at === f.disk) { files.push(f); continue; }
      changed = true;
      // Removed or changed by hand in the folder: the backup is what is on disk now.
      const blob = on && await folder.read(seat, '', f.name);
      if (!blob) continue;
      const now: Kept = { name: f.name, bytes: blob.size, at: on.at, hash: await digest(blob), disk: on.at };
      if (eligible(now)) files.push(now);
    }
    const deleted: Gone[] = [];
    for (const g of index.deleted) {
      if (Date.now() - g.since <= KEEP_DELETED_MS) { deleted.push(g); continue; }
      changed = true;
      await folder.remove(seat, 'deleted-files', g.file);
    }
    const now = { ...index, files, deleted };
    if (changed) await this.save(seat, now);
    return now;
  }
  private async save(seat: string, index: Index) {
    await this.io.folder.write(seat, '', INDEX, new Blob([JSON.stringify(index, null, 1)], { type: 'application/json' }));
    this.io.changed?.();
  }

  /** A page goes out when the connection has room for it. A listing with a hole is of no use to the seat. */
  private async page(seat: string, body: BackupBody) {
    for (let tries = 0; tries < 40; tries++) {
      if (this.stopped || !this.io.member(seat)) return false;
      if (this.io.send(seat, body)) return true;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return false;
  }

  private async list(seat: string, index: Index) {
    const entries: Entry[] = [
      ...index.files.map(versionOf),
      ...index.previous.map(f => ({ ...versionOf(f), state: 'old' as const })),
      ...index.deleted.map(f => ({ ...versionOf(f), state: 'gone' as const, since: f.since })),
    ];
    const pages = Math.max(1, Math.ceil(entries.length / PAGE));
    for (let i = 0; i < pages; i++) {
      const files = entries.slice(i * PAGE, (i + 1) * PAGE);
      const sent = await this.page(seat, i < pages - 1 ? { op: 'index', i, files, more: true } : {
        op: 'index', i, files, limit: backupLimit(this.io.settings()),
        ...(this.io.settings()?.off ? { off: true as const } : {}),
      });
      // The seat asks again at its next look.
      if (!sent) return;
    }
  }

  private async handle(seat: string, m: BackupBody & { op: 'probe' | 'put' | 'drop' | 'request' }): Promise<void> {
    if (this.stopped || !this.io.member(seat)) return;
    const { folder } = this.io;
    const off = !!this.io.settings()?.off;
    const index = await this.load(seat);
    if (m.op === 'probe') return this.list(seat, index);

    if (m.op === 'request') {
      // What is kept can be fetched back also while the GM takes no new backups.
      const [from, area]: [Kept[], BackupArea] = m.state === 'old' ? [index.previous, 'previous-versions']
        : m.state === 'gone' ? [index.deleted, 'deleted-files'] : [index.files, ''];
      const kept = from.find(f => f.name === m.file.name && f.hash === m.file.hash);
      const blob = kept && await folder.read(seat, area, (kept as Gone).file ?? kept.name);
      if (!blob) return void this.send(seat, { op: 'no', why: 'failed', name: m.file.name });
      this.send(seat, { op: 'restore', request: m.request, file: m.file, token: this.transfers.offer(seat, blob) });
      return;
    }
    if (off) return void this.send(seat, { op: 'no', why: 'off' });

    if (m.op === 'drop') {
      const old = index.files.find(f => f.name === m.name);
      if (old?.hash === m.base) {
        const blob = await folder.read(seat, '', old.name);
        const since = Date.now();
        const file = `${since}-${old.name}`;
        if (blob) index.deleted.push({ ...old, since, file, disk: await folder.write(seat, 'deleted-files', file, blob) });
        await folder.remove(seat, '', old.name);
        // Its earlier version goes with it: the deleted file is what can be fetched back.
        await folder.remove(seat, 'previous-versions', old.name);
        index.files = index.files.filter(f => f !== old);
        index.previous = index.previous.filter(f => f.name !== old.name);
        for (const g of index.deleted.splice(0, Math.max(0, index.deleted.length - MAX_DELETED))) {
          await folder.remove(seat, 'deleted-files', g.file);
        }
        await this.save(seat, index);
      }
      return this.list(seat, index);
    }

    const { name, hash, bytes, at } = m.file;
    // One file on a disk that ignores letter case: never two entries for it.
    const old = index.files.find(f => sameName(f.name, name));
    if (old && old.name !== name) return void this.send(seat, { op: 'no', why: 'name', name });
    if (old?.hash !== m.base) return void this.send(seat, { op: 'no', why: 'changed', name });
    const limit = backupLimit(this.io.settings());
    const used = index.files.reduce((n, f) => n + f.bytes, 0);
    if ((!old && index.files.length >= limit.files) || used - (old?.bytes ?? 0) + bytes > limit.bytes) {
      return void this.send(seat, { op: 'no', why: 'space', name });
    }
    const blob = await this.transfers.fetch(seat, m.token, bytes, hash);
    if (this.stopped || !this.io.member(seat)) return;
    if (old) {
      // The version from before this change stays, one per file, without a word to anyone.
      const before = await folder.read(seat, '', old.name);
      if (before) {
        const disk = await folder.write(seat, 'previous-versions', old.name, before);
        index.previous = [...index.previous.filter(f => f.name !== old.name), { ...old, disk }];
        // Recorded at once: if the new version then fails to land, the index still tells the truth.
        await this.save(seat, index);
      }
    }
    const disk = await folder.write(seat, '', name, blob);
    index.files = [...index.files.filter(f => f !== old), { name, hash, bytes, at, disk }];
    index.last = Date.now();
    await this.save(seat, index);
    this.send(seat, { op: 'saved', file: m.file });
  }
}

// --- The player's side ---

interface ClientIO {
  /** The GM's ID while their checked connection is here. */
  gm(): string | null;
  send(id: string, body: BackupBody): boolean;
  ready(): boolean;
  savingData(): boolean;
  congested?(): boolean;
  list(): Promise<FileEntry[]>;
  read(name: string): Promise<Blob>;
  /** Saves as a new file, never over one. Answers the name it got. */
  save(name: string, blob: Blob): Promise<string>;
  /** Puts these bytes in place of the file of this name. */
  replace(name: string, blob: Blob): Promise<void>;
  changed(): void;
}
interface Choice { on: boolean; last?: number }
export interface Conflict { name: string; mine: Version; theirs: Version }
type Want = { entry: Entry; then: 'copy' | 'replace' | 'both' };
type Job = Want & { request: string; until?: number };

/** The player's choice on this device and the date of the last complete backup. On unless switched off. */
export function backupChoice(scope: string): { key: string; choice: Choice } {
  const key = 'table.backup.' + scope;
  let choice: Choice = { on: true };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Choice> | null;
    if (saved && typeof saved === 'object') {
      choice = { on: saved.on !== false, last: Number.isFinite(saved.last) ? saved.last : undefined };
    }
  } catch { /* Unreadable: the default. */ }
  return { key, choice };
}

export class Backup {
  readonly flags: Choice;
  status = '';
  error = '';
  /** The GM takes no backups in this game. What is already there can still be fetched. */
  off = false;
  limit?: Limit;
  /** Bytes of this device's files that the backup takes. */
  bytes = 0;
  /** Files the backup does not take: their kind or their size. */
  skipped: string[] = [];
  /**
   * Files the GM's side did not take, with the version that was refused: `space`, no room
   * left for the seat; `name`, the backup has this name in other letter case, and many
   * disks hold only one of the two.
   */
  readonly refused = new Map<string, { hash: string; why: 'space' | 'name' }>();
  /** Files that differ here and in the backup, and neither side is known to be the newer one. */
  conflicts: Conflict[] = [];
  /** In the backup and not on this device. */
  missing: Entry[] = [];
  /** Deleted by their owner, kept for 30 days. */
  gone: Entry[] = [];
  /** One version from before the last change of a file. */
  older: Entry[] = [];

  private readonly transfers: Transfers;
  private readonly bases: LocalData<string>;
  private readonly key: string;
  private versions: Version[] = [];
  private remote?: Entry[];
  private pages: Entry[] = [];
  private pending?: { file: Version; token: string };
  private job?: Job;
  private queue: Want[] = [];
  private scanAt = 0;
  private scanning = false;
  /** This device's files were read, and the backup was asked, since the last reset. */
  private scanned = false;
  private asked = false;
  private listedAt = 0;
  private comparing = false;
  private again = false;
  private once = 0;
  private generation = 0;
  private stopped = false;

  constructor(scope: string, private io: ClientIO) {
    const { key, choice } = backupChoice(scope);
    this.key = key;
    this.flags = choice;
    this.bases = new LocalData('backup-bases', scope);
    this.transfers = new Transfers((id, body) => this.live && id === io.gm() && io.send(id, body), io.congested);
  }

  private get live() { return !this.stopped && this.flags.on; }
  /** Low bandwidth mode: nothing goes up until the player says so. */
  get paused() { return this.io.savingData() && this.once <= Date.now(); }
  get busy() { return !!this.job || this.queue.length > 0; }
  /**
   * This device has a backup: it is on, the GM takes it, and it was complete at least once.
   * What it lacks right now (a change on its way, a file left out) is in `status`.
   */
  get covers() { return this.flags.on && !this.off && this.flags.last !== undefined; }

  private persist() {
    try { localStorage.setItem(this.key, JSON.stringify(this.flags)); }
    catch { this.error = 'Could not remember your backup choice on this device.'; }
  }
  set(on: boolean) {
    this.flags.on = on;
    this.reset();
    this.persist();
    this.tick();
    this.io.changed();
  }
  reset() {
    this.generation++;
    this.once = this.scanAt = this.listedAt = 0;
    this.scanned = this.asked = false;
    this.transfers.reset();
    this.remote = this.pending = this.job = this.limit = undefined;
    this.pages = [];
    this.queue = [];
    this.versions = [];
    this.conflicts = [];
    this.missing = this.gone = this.older = [];
    this.skipped = [];
    this.refused.clear();
    this.off = false;
    this.error = this.status = '';
  }
  stop() { this.stopped = true; this.reset(); }
  /**
   * The files now live in another place: this is a new device as far as the backup goes.
   * Without this, files that an empty new place does not have would count as deleted by
   * their owner and leave the backup.
   */
  moved() {
    this.reset();
    this.scanAt = Infinity;
    void this.bases.clear().catch(e => this.fail(e)).finally(() => { this.scanAt = 0; });
  }
  /** "Back up now" in Low bandwidth mode, "Check now" otherwise. */
  now() {
    if (this.io.savingData()) this.once = Date.now() + 600_000;
    this.error = '';
    this.refused.clear();
    this.scanAt = 0;
    this.tick();
    this.io.changed();
  }
  private fail(e: unknown) {
    this.error = e instanceof Error ? e.message : 'The backup failed. Your files are unchanged.';
    this.io.changed();
  }

  tick(now = Date.now()) {
    if (!this.live) return;
    this.transfers.tick(now);
    if (this.job?.until !== undefined && now >= this.job.until) this.finish(this.job, new Error('The GM’s device did not answer. Your files are unchanged.'));
    if (!this.io.ready() || this.scanning || now < this.scanAt) return;
    // Something happened that the backup must be asked about, not only the regular look.
    const forced = this.scanAt === 0;
    this.scanAt = now + 15_000;
    this.scanning = true;
    const generation = this.generation;
    void this.scan(generation, forced).catch(e => this.fail(e)).finally(() => { this.scanning = false; });
  }

  private async scan(generation: number, forced: boolean) {
    const files = await this.io.list();
    const taken = files.filter(eligible).slice(0, MOST_FILES);
    const versions: Version[] = [];
    for (const f of taken) {
      if (!this.live || generation !== this.generation) return;
      const cached = this.versions.find(v => v.name === f.name && v.bytes === f.bytes && v.at === f.at);
      versions.push(cached ?? { name: f.name, bytes: f.bytes, at: f.at, hash: await digest(await this.io.read(f.name)) });
    }
    if (!this.live || generation !== this.generation) return;
    const same = versions.length === this.versions.length && versions.every((v, i) => v === this.versions[i]);
    this.versions = versions;
    this.scanned = true;
    this.bytes = versions.reduce((n, v) => n + v.bytes, 0);
    this.skipped = files.filter(f => !taken.includes(f)).map(f => f.name);
    // A slow GM keeps an offer alive by asking for blocks. Offer again only once that stopped.
    if (this.pending && !this.transfers.offered(this.pending.token)) this.pending = undefined;
    const gm = this.io.gm();
    if (!gm) {
      this.remote = undefined;
      this.status = 'The backup runs while the GM is at the table.';
    } else if (forced || !same || !this.remote || Date.now() - this.listedAt >= RELIST_MS) {
      if (!this.remote) this.status = 'Checking the backup…';
      this.asked = true;
      this.io.send(gm, { op: 'probe' });
    } else {
      // Nothing new here: the listing at hand still holds. An offer that ran out is made again.
      await this.compare();
    }
    this.io.changed();
  }

  receive(from: string, m: BackupBody): void {
    if (!this.live || from !== this.io.gm()) return;
    void this.handle(from, m, this.generation).catch(e => this.fail(e));
  }

  private async handle(gm: string, m: BackupBody, generation: number): Promise<void> {
    const current = () => this.live && this.generation === generation && this.io.gm() === gm;
    if (m.op === 'read' || m.op === 'data') return this.transfers.receive(gm, m);
    if (m.op === 'index') {
      // A listing nobody asked for since the last reset is about another moment.
      if (!this.asked) return;
      if (m.i === 0) this.pages = [];
      else if (m.i !== Math.ceil(this.pages.length / PAGE) || this.pages.length % PAGE) return;
      this.pages.push(...m.files);
      if (m.more) return;
      this.remote = this.pages;
      this.pages = [];
      this.listedAt = Date.now();
      this.limit = m.limit;
      this.off = !!m.off;
      const sent = this.pending?.file;
      if (sent && this.remote.some(f => !f.state && f.name === sent.name && f.hash === sent.hash)) this.pending = undefined;
      return this.compare();
    }
    if (m.op === 'saved') {
      const sent = this.pending?.file;
      if (!sent || sent.name !== m.file.name || sent.hash !== m.file.hash || !this.remote) return;
      // The GM's side now holds this version, and the one it replaced as the earlier version.
      const was = this.remote.find(f => !f.state && f.name === sent.name);
      this.remote = [
        ...this.remote.filter(f => f.name !== sent.name || f.state === 'gone'), sent,
        ...(was ? [{ ...was, state: 'old' as const }] : this.remote.filter(f => f.state === 'old' && f.name === sent.name)),
      ];
      this.pending = undefined;
      this.refused.delete(sent.name);
      await this.bases.put(sent.name, sent.hash);
      if (current()) return this.compare();
      return;
    }
    if (m.op === 'no') {
      if (m.why === 'failed' && this.job && m.name === this.job.entry.name) {
        return this.finish(this.job, new Error('The GM’s device could not read that file from the backup.'));
      }
      const sent = this.pending?.file;
      this.pending = undefined;
      if (m.why === 'off') this.off = true;
      else if ((m.why === 'space' || m.why === 'name') && sent && m.name === sent.name) this.refused.set(sent.name, { hash: sent.hash, why: m.why });
      // Another device of this seat changed the backup: the next listing says what is there now.
      else if (m.why === 'changed') this.scanAt = 0;
      // The GM's folder did not take it. The next regular look tries again.
      else return this.fail(new Error('The GM’s device could not store the backup. It is tried again shortly.'));
      return this.compare();
    }
    const job = this.job;
    if (m.op !== 'restore' || job?.until === undefined || job.request !== m.request
        || job.entry.name !== m.file.name || job.entry.hash !== m.file.hash) return;
    // The first deadline covers the answer only. Transfers handles a stall per block.
    job.until = undefined;
    try {
      const blob = await this.transfers.fetch(gm, m.token, job.entry.bytes, job.entry.hash);
      if (!current() || this.job !== job || !this.io.ready()) return;
      const { name, hash, state } = job.entry;
      const saved = job.then === 'replace' ? (await this.io.replace(name, blob), name) : await this.io.save(name, blob);
      // What the backup holds under this name is now known here too: a later change may replace it there.
      if (current() && !state && (job.then !== 'copy' || saved === name)) await this.bases.put(name, hash);
      // The player's answer is carried out: the question goes at once, not at the next look.
      if (job.then !== 'copy') this.conflicts = this.conflicts.filter(c => c.name !== name);
      this.status = 'Restored ' + saved;
      this.finish(job);
    } catch (e) {
      this.finish(job, e);
    }
  }

  private finish(job: Job, problem?: unknown) {
    if (this.job !== job) return;
    this.job = undefined;
    this.scanAt = 0;
    if (problem) {
      this.queue = [];
      this.fail(problem);
    } else {
      this.next();
      this.io.changed();
    }
  }

  private next() {
    const gm = this.io.gm();
    const want = !this.job && this.queue.shift();
    if (!want) return;
    if (!gm) {
      this.queue = [];
      return this.fail(new Error('The GM is not at the table. Try again when they are.'));
    }
    this.job = { ...want, request: crypto.randomUUID(), until: Date.now() + 90_000 };
    this.io.send(gm, { op: 'request', file: versionOf(want.entry), request: this.job.request, ...(want.entry.state ? { state: want.entry.state } : {}) });
  }
  private want(...wants: Want[]) {
    if (!this.live || !this.io.ready()) return;
    const same = (a: Entry, b: Entry) => a.name === b.name && a.hash === b.hash && a.state === b.state;
    for (const w of wants) {
      if (![...this.queue, ...(this.job ? [this.job] : [])].some(q => same(q.entry, w.entry))) this.queue.push(w);
    }
    this.error = '';
    this.next();
    this.io.changed();
  }
  /** Fetches one file from the backup as a new file here. Nothing here is replaced. */
  restore(entry: Entry) { this.want({ entry, then: 'copy' }); }
  /** A new device: everything the backup has and this device does not. */
  restoreAll() { this.want(...this.missing.map(entry => ({ entry, then: 'copy' as const }))); }
  /** The player's answer for a file that differs here and in the backup. Nothing is decided without it. */
  async keep(name: string, which: 'mine' | 'theirs' | 'both') {
    const conflict = this.conflicts.find(c => c.name === name);
    if (!conflict || !this.live) return;
    if (which !== 'mine') return this.want({ entry: conflict.theirs, then: which === 'theirs' ? 'replace' : 'both' });
    // The backup's version is now the one this device agreed to replace. The GM's side keeps it as the earlier version.
    await this.bases.put(name, conflict.theirs.hash);
    this.conflicts = this.conflicts.filter(c => c !== conflict);
    this.scanAt = 0;
    this.tick();
    this.io.changed();
  }

  /** Compares this device with the last listing and sends the next thing due, one at a time. */
  private async compare(): Promise<void> {
    if (this.comparing) { this.again = true; return; }
    this.comparing = true;
    try {
      do {
        this.again = false;
        await this.step(this.generation);
      } while (this.again);
    } finally {
      this.comparing = false;
      this.io.changed();
    }
  }

  private async step(generation: number) {
    const gm = this.io.gm();
    const remote = this.remote;
    if (!remote || !gm || !this.scanned) return;
    const stale = () => !this.live || generation !== this.generation || this.remote !== remote;
    const live = remote.filter(f => !f.state);
    const conflicts: Conflict[] = [];
    const missing: Entry[] = [];
    const drops: Entry[] = [];
    let next: { file: Version; base?: string } | undefined;
    let waiting = 0;
    for (const file of this.versions) {
      const theirs = live.find(f => f.name === file.name);
      const agreed = await this.bases.get(file.name);
      // An agreement is written only about the files and the listing of this moment.
      if (stale()) return;
      if (theirs?.hash === file.hash) {
        if (agreed !== file.hash) await this.bases.put(file.name, file.hash);
        continue;
      }
      // Only the exact version this device last saw in agreement is replaced without a question.
      if (theirs && agreed !== theirs.hash) { conflicts.push({ name: file.name, mine: file, theirs }); continue; }
      if (this.refused.get(file.name)?.hash === file.hash) continue;
      waiting++;
      next ??= { file, base: theirs?.hash };
    }
    const absent = live.filter(f => !this.versions.some(v => v.name === f.name));
    if (absent.length) {
      // "Not here" is decided from the folder as it is now, never from an earlier look: a file
      // restored a moment ago, or one that grew too large for the backup, was not deleted.
      // The agreements are read first: one is written only after its file is in the folder.
      const agreed = new Map<string, string | undefined>();
      for (const f of absent) agreed.set(f.name, await this.bases.get(f.name));
      const listed = await this.io.list();
      if (stale()) return;
      // A folder with more files than a listing shows: nothing can be called absent.
      const here = listed.length >= MAX_LISTED ? undefined : listed.map(f => f.name);
      for (const theirs of absent) {
        // Also here under a name in other letter case: that file is named, not offered again.
        if (!here || here.some(name => sameName(name, theirs.name))) continue;
        // Agreed here before and not here now: the owner deleted it on this device.
        if (agreed.get(theirs.name) === theirs.hash) drops.push(theirs);
        else missing.push(theirs);
      }
    }
    for (const g of remote) {
      // The backup knows of the deletion: the agreement about that file is over. A file of
      // that name that is in the backup again has an agreement of its own.
      if (g.state !== 'gone' || live.some(f => f.name === g.name) || this.versions.some(v => v.name === g.name)
          || await this.bases.get(g.name) !== g.hash) continue;
      if (stale()) return;
      await this.bases.remove(g.name);
    }
    if (stale()) return;
    this.conflicts = conflicts;
    this.missing = missing;
    this.gone = remote.filter(f => f.state === 'gone' && !this.versions.some(v => v.name === f.name && v.hash === f.hash));
    this.older = remote.filter(f => f.state === 'old');
    waiting += drops.length;
    if (this.off) { this.status = 'The GM takes no backups in this game.'; return; }
    if (this.paused && waiting) {
      this.status = `${waiting} ${waiting === 1 ? 'change waits' : 'changes wait'}. Low bandwidth mode: choose Back up now.`;
      return;
    }
    for (const d of drops) this.io.send(gm, { op: 'drop', name: d.name, base: d.hash });
    if (this.pending) return;
    if (next) {
      const blob = await this.io.read(next.file.name);
      if (stale() || this.pending) return;
      // Changed since it was read for the comparison: the next look takes it.
      if (await digest(blob) !== next.file.hash) { this.scanAt = 0; return; }
      if (stale() || this.pending) return;
      this.pending = { file: next.file, token: this.transfers.offer(gm, blob) };
      this.status = 'Backing up ' + next.file.name + '…';
      this.io.send(gm, { op: 'put', token: this.pending.token, file: next.file, ...(next.base ? { base: next.base } : {}) });
      return;
    }
    if (drops.length) return;
    if (conflicts.length) {
      this.status = `${conflicts.length} ${conflicts.length === 1 ? 'file differs' : 'files differ'} from the backup. Choose which version to keep.`;
    } else if (this.refused.size) {
      const names = (why: 'space' | 'name') => [...this.refused].filter(([, r]) => r.why === why).map(([name]) => name).join(', ');
      this.status = [
        names('space') && 'The backup is full. Not backed up: ' + names('space'),
        names('name') && 'Not backed up, the backup has the same name in other capital letters: ' + names('name'),
      ].filter(Boolean).join('. ');
    } else {
      this.once = 0;
      this.status = this.skipped.length ? 'Your files are backed up, except those the backup does not take.'
        : this.versions.length ? 'All your files are backed up.' : 'No files to back up yet.';
      const now = Date.now();
      // The date shown is the last time everything agreed. Written at most once a minute.
      if (!this.flags.last || now - this.flags.last > 60_000) {
        this.flags.last = now;
        this.persist();
      }
    }
  }
}
