// Backup to the GM (F17). A permanent player's files are copied to the GM's game folder,
// and only there. The player's page (Backup) decides what goes up and never changes its
// own files without the player's word. The GM's page (BackupHost) keeps what it is given,
// one earlier version of each file, and deleted files for 30 days.
//
// Both sides talk only over the connection the session checked: the player's page with the
// GM it proved, the GM's page with a seat of the game.

import { MAX_FILES, MAX_LISTED, MAX_SHARED_BYTES, allowed, sameName, type FileEntry } from './files';
import type { BackupArea, BackupFolder } from './backupFolder';
import { BackupChannel, PAGE } from './backupChannel';
import { compareFiles, emptyComparison, listing, type Collection, type Conflict } from './backupPlan';
import { LocalData } from './localData';
import { Transfers, digest, validBlock, type Block } from './transfer';

export interface Version extends FileEntry { hash: string }
/** A file in the backup. `old`: the version from before its last change. `gone`: deleted by its owner at `since`. */
export interface Entry extends Version { state?: 'old' | 'gone'; since?: number }
export interface Limit { bytes: number; files: number }
/** Why the GM's page did not do what was asked. */
type Refusal = 'off' | 'space' | 'name' | 'changed' | 'failed';

export type BackupControl =
  | { op: 'probe' }
  /** The backup of the asking seat, in pages. Page 0 starts a new listing; the last one has no `more`. */
  | { op: 'index'; i: number; files: Entry[]; more?: true; limit?: Limit; off?: true }
  /** `base`: the version the sender believes is in the backup now; absent when it believes there is none. */
  | { op: 'put'; file: Version; token: string; base?: string }
  | { op: 'saved'; file: Version }
  /** The owner deleted this file. The backup sets it aside. */
  | { op: 'drop'; name: string; base: string }
  | { op: 'no'; why: Refusal; name?: string }
  | { op: 'request'; file: Version; state?: 'old' | 'gone' }
  | { op: 'restore'; file: Version; token: string };
export type BackupBody = Block | (BackupControl & { call: string });

/** What the GM may choose per game. By default each seat gets 100 MB. */
export interface BackupSettings { off?: true; megabytes?: number }
export const BACKUP_MEGABYTES = [50, 100, 250, 500, 1000];
export function backupLimit(s?: BackupSettings): Limit {
  return {
    bytes: (BACKUP_MEGABYTES.includes(s?.megabytes ?? 0) ? s!.megabytes! : 100) * 1_000_000,
    files: MAX_FILES,
  };
}
/** A game file edited by hand keeps only choices the app offers. */
export function cleanBackupSettings(s: unknown): BackupSettings | undefined {
  if (!s || typeof s !== 'object') return undefined;
  const { off, megabytes } = s as BackupSettings;
  const out: BackupSettings = {};
  if (off === true) out.off = true;
  if (BACKUP_MEGABYTES.includes(megabytes ?? 0)) out.megabytes = megabytes;
  return Object.keys(out).length ? out : undefined;
}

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
    && Number.isSafeInteger(f.bytes) && f.bytes >= 0 && f.bytes <= MAX_SHARED_BYTES
    && Number.isSafeInteger(f.at) && f.at >= 0;
}
const isVersion = (f: Version, keys = 4) => eligible(f) && isHash(f.hash) && Object.keys(f).length === keys;
const isEntry = (f: Entry) => f?.state === undefined ? isVersion(f)
  : f.state === 'old' ? isVersion(f, 5)
  : f.state === 'gone' && Number.isSafeInteger(f.since) && isVersion(f, 6);
/** Only what travels: a kept file without the GM's own bookkeeping. */
const versionOf = ({ name, bytes, at, hash }: Version): Version => ({ name, bytes, at, hash });

export function validBackup(b: BackupBody): boolean {
  if (b?.op !== 'read' && b?.op !== 'data' && !isId(b?.call)) return false;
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
      return isVersion(b.file) && (b.state === undefined || b.state === 'old' || b.state === 'gone');
    case 'restore': return isVersion(b.file) && isId(b.token);
    default: return false;
  }
}

// --- The GM's side ---

interface Kept extends Version { disk: number }
interface Gone extends Kept { since: number; file: string }
interface Index { files: Kept[]; previous: Kept[]; deleted: Gone[]; last?: number }
const INDEX = 'backup-index.json';

function readIndex(text: string | undefined): Index {
  if (text === undefined) return { files: [], previous: [], deleted: [] };
  // A damaged index must never give permission to overwrite an existing backup.
  const raw = JSON.parse(text) as Index;
  const kept = (list: Kept[], limit: number) => Array.isArray(list) && list.length <= limit &&
    list.every(f => eligible(f) && isHash(f.hash) && Number.isFinite(f.disk));
  if (!kept(raw.files, MAX_FILES) || !kept(raw.previous, MAX_FILES) || !kept(raw.deleted, MAX_DELETED) ||
      !raw.deleted.every(f => Number.isSafeInteger(f.since) && typeof f.file === 'string')) {
    throw new Error('The backup index is damaged.');
  }
  return raw;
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

type Reply = (body: BackupControl) => boolean;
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
    this.transfers = new Transfers((id, body) => this.send(id, body), io.congested);
  }
  stop() { this.stopped = true; this.transfers.reset(); }
  tick(now = Date.now()) { if (!this.stopped) this.transfers.tick(now); }

  receive(seat: string, m: BackupBody): void {
    if (this.stopped || !this.io.member(seat)) return;
    if (m.op === 'read' || m.op === 'data') return void this.transfers.receive(seat, m);
    if (m.op !== 'probe' && m.op !== 'put' && m.op !== 'drop' && m.op !== 'request') return;
    // Serialize app writes per seat. External changes still need a check at commit.
    const turn = this.turns.get(seat) ?? { last: Promise.resolve(), waiting: 0 };
    if (turn.waiting >= 8) return;
    const reply: Reply = body => this.send(seat, { ...body, call: m.call });
    turn.waiting++;
    turn.last = turn.last.then(() => this.handle(seat, m, reply)).catch(() => {
      reply({ op: 'no', why: 'failed', ...('file' in m ? { name: m.file.name } : {}) });
    }).finally(() => { turn.waiting--; });
    this.turns.set(seat, turn);
  }

  private send(seat: string, body: BackupBody) {
    return !this.stopped && this.io.member(seat) && this.io.send(seat, body);
  }

  /** Reconcile the entire folder for listings. Other requests check only their target. */
  private async load(seat: string, reconcile: boolean): Promise<Index> {
    const { folder } = this.io;
    const index = readIndex(await (await folder.read(seat, '', INDEX))?.text());
    if (!reconcile) return index;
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

  /** The disk decides. If the bytes differ, force reconciliation on the next
   * listing even when a coarse timestamp hid the edit. A missing file is null. */
  private async readCurrent(seat: string, index: Index, old: Kept) {
    const blob = await this.io.folder.read(seat, '', old.name);
    if (!blob || await digest(blob) === old.hash) return blob;
    old.disk = -1;
    await this.save(seat, index);
    return 'changed' as const;
  }

  /** A page goes out when the connection has room for it. A listing with a hole is of no use to the seat. */
  private async page(seat: string, reply: Reply, body: BackupControl) {
    for (let tries = 0; tries < 40; tries++) {
      if (this.stopped || !this.io.member(seat)) return false;
      if (reply(body)) return true;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return false;
  }

  private async list(seat: string, index: Index, reply: Reply) {
    const entries: Entry[] = [
      ...index.files.map(versionOf),
      ...index.previous.map(f => ({ ...versionOf(f), state: 'old' as const })),
      ...index.deleted.map(f => ({ ...versionOf(f), state: 'gone' as const, since: f.since })),
    ];
    const pages = Math.max(1, Math.ceil(entries.length / PAGE));
    for (let i = 0; i < pages; i++) {
      const files = entries.slice(i * PAGE, (i + 1) * PAGE);
      const sent = await this.page(seat, reply, i < pages - 1 ? { op: 'index', i, files, more: true } : {
        op: 'index', i, files, limit: backupLimit(this.io.settings()),
        ...(this.io.settings()?.off ? { off: true as const } : {}),
      });
      // The seat asks again at its next look.
      if (!sent) return;
    }
  }

  private async handle(seat: string, m: BackupBody & { op: 'probe' | 'put' | 'drop' | 'request' }, reply: Reply): Promise<void> {
    if (this.stopped || !this.io.member(seat)) return;
    const { folder } = this.io;
    const index = await this.load(seat, m.op === 'probe' || m.op === 'drop');
    if (m.op === 'probe') return this.list(seat, index, reply);

    if (m.op === 'request') {
      // What is kept can be fetched back also while the GM takes no new backups.
      const [from, area]: [(Kept | Gone)[], BackupArea] = m.state === 'old' ? [index.previous, 'previous-versions']
        : m.state === 'gone' ? [index.deleted, 'deleted-files'] : [index.files, ''];
      const kept = from.find(f => f.name === m.file.name && f.hash === m.file.hash);
      const blob = kept && (!('since' in kept) || Date.now() - kept.since <= KEEP_DELETED_MS)
        && await folder.read(seat, area, 'file' in kept ? kept.file : kept.name);
      if (!blob || await digest(blob) !== m.file.hash) return void reply({ op: 'no', why: 'failed', name: m.file.name });
      reply({ op: 'restore', file: m.file, token: this.transfers.offer(seat, blob) });
      return;
    }
    const writable = () => {
      if (this.stopped || !this.io.member(seat)) return false;
      if (!this.io.settings()?.off) return true;
      reply({ op: 'no', why: 'off' });
      return false;
    };
    if (!writable()) return;

    if (m.op === 'drop') {
      const old = index.files.find(f => f.name === m.name);
      if (old?.hash !== m.base) return this.list(seat, index, reply);
      const blob = await this.readCurrent(seat, index, old);
      if (!(blob instanceof Blob)) return void reply({ op: 'no', why: 'changed', name: old.name });
      const since = Date.now(), file = `${since}-${old.name}`;
      const disk = await folder.write(seat, 'deleted-files', file, blob);
      const next = { ...index, files: index.files.filter(f => f !== old),
        previous: index.previous.filter(f => f.name !== old.name), deleted: [...index.deleted, { ...old, since, file, disk }] };
      const expired = next.deleted.splice(0, Math.max(0, next.deleted.length - MAX_DELETED));
      // Publish the recovery path before removing anything referenced by the previous index.
      if (!writable()) return folder.remove(seat, 'deleted-files', file);
      await this.save(seat, next).catch(async error => {
        await folder.remove(seat, 'deleted-files', file).catch(() => undefined);
        throw error;
      });
      // If it already disappeared, the staged copy is all that remains.
      const current = await this.readCurrent(seat, index, old);
      if (current === 'changed') {
        await folder.remove(seat, 'deleted-files', file);
        return void reply({ op: 'no', why: 'changed', name: old.name });
      }
      if (current) await folder.remove(seat, '', old.name);
      await folder.remove(seat, 'previous-versions', old.name);
      for (const g of expired) await folder.remove(seat, 'deleted-files', g.file);
      return this.list(seat, next, reply);
    }

    const { name, hash, bytes, at } = m.file;
    // One file on a disk that ignores letter case: never two entries for it.
    const old = index.files.find(f => sameName(f.name, name));
    if (old && old.name !== name) return void reply({ op: 'no', why: 'name', name });
    if (old?.hash !== m.base) return void reply({ op: 'no', why: 'changed', name });
    const limit = backupLimit(this.io.settings());
    const used = index.files.reduce((n, f) => n + f.bytes, 0);
    if ((!old && index.files.length >= limit.files) || used - (old?.bytes ?? 0) + bytes > limit.bytes) {
      return void reply({ op: 'no', why: 'space', name });
    }
    const blob = await this.transfers.fetch(seat, m.token, bytes, hash);
    if (!writable()) return;
    // Only the listing walks the whole folder. Check the actual target after
    // transfer, before rotating history or replacing a file edited outside the app.
    if (old) {
      const before = await this.readCurrent(seat, index, old);
      if (!(before instanceof Blob)) return void reply({ op: 'no', why: 'changed', name });
      const disk = await folder.write(seat, 'previous-versions', old.name, before);
      index.previous = [...index.previous.filter(f => f.name !== old.name), { ...old, disk }];
      await this.save(seat, index);
      if (!(await this.readCurrent(seat, index, old) instanceof Blob)) return void reply({ op: 'no', why: 'changed', name });
    } else {
      // Retry an identical write after an interrupted index save.
      const existing = await folder.read(seat, '', name);
      if (existing && (existing.size !== bytes || await digest(existing) !== hash)) throw new Error('Untracked backup file');
    }
    if (!writable()) return;
    const disk = await folder.write(seat, '', name, blob);
    index.files = [...index.files.filter(f => f !== old), { name, hash, bytes, at, disk }];
    index.last = Date.now();
    await this.save(seat, index);
    reply({ op: 'saved', file: m.file });
  }
}

// --- The player's side ---

interface ClientIO {
  /** The verified connection UUID changes even when the GM seat stays the same. */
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
  replace(name: string, blob: Blob, base: number): Promise<void>;
  changed(): void;
}
interface Choice { on: boolean; last?: number }
type Want = { entry: Entry } & ({ then: 'copy' } | { then: 'both'; conflict?: Conflict } | { then: 'replace'; expected: Version });
type Scan = 'auto' | 'check' | 'upload';
type Progress = { kind: 'idle' | 'waiting' | 'checking' | 'uploading' | 'restoring' | 'partial' | 'complete'; detail: string };

/** The player's choice on this device and the date of the last complete backup. On unless switched off. */
export function backupChoice(scope: string): { key: string; choice: Choice } {
  const key = 'table.backup.' + scope;
  let choice: Choice = { on: false };
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) {
      const legacy = localStorage.getItem('table.sync.' + scope);
      choice.on = legacy === null || JSON.parse(legacy)?.mine === true;
    } else {
      const saved = JSON.parse(raw);
      choice = { on: saved?.on === true, last: Number.isFinite(saved?.last) ? saved.last : undefined };
    }
  } catch { /* An unreadable preference must not start sharing files. */ }
  return { key, choice };
}

export class Backup {
  private last?: number;
  private location?: string;
  private connection?: string | null;
  private visitChoice?: boolean;
  get flags(): Choice {
    return { on: this.visitChoice ?? backupChoice(this.scope).choice.on, last: this.last };
  }
  private readonly key: string;
  private readonly channel: BackupChannel;
  private bases: LocalData<string>;
  private versions = new Map<string, Version>();
  private scanAt = 0;
  private listedAt = 0;
  private revision = 0;
  private stopped = false;

  // One operation owns the channel. A user request arriving during an upload
  // runs after the current file, ahead of the next automatic scan.
  private active?: object;
  private requested?: Scan;
  private recovery: Want[] = [];
  private report: Progress = { kind: 'idle', detail: '' };
  private preferenceError = '';
  private scanError = '';
  private actionError = '';
  get error() { return [this.preferenceError, this.actionError, this.scanError].filter(Boolean).join(' '); }
  off = false;
  limit?: Limit;
  private remote = listing([]);
  private approved = new Map<string, Conflict>();
  get bytes() { return this.comparison.bytes; }
  get skipped() { return this.comparison.skipped; }
  get older() { return this.comparison.older; }
  private get total() { return this.comparison.total; }
  readonly refused = new Map<string, 'space' | 'name' | 'failed'>();
  private comparison = emptyComparison();
  get conflicts() { return this.comparison.conflicts; }
  get missing() { return this.comparison.missing; }
  get gone() { return this.comparison.gone; }
  get confirmed() { return this.comparison.confirmed; }

  constructor(private scope: string, private io: ClientIO) {
    this.key = backupChoice(scope).key;
    this.last = this.lastConfirmation();
    this.bases = new LocalData('backup-bases', scope);
    this.channel = new BackupChannel((id, body) => !this.stopped && id === io.gm()
      && (body.op === 'probe' || body.op === 'request' || body.op === 'read' || this.flags.on)
      && io.send(id, body), io.congested);
  }

  get canUpload() { return this.flags.on && !this.off; }
  get paused() { return this.io.savingData(); }
  get busy() { return this.recovery.length > 0; }
  get restoreSlots() { return Math.max(0, MAX_FILES - this.total); }
  get covers() { return this.report.kind === 'complete' && !this.error && this.canUpload && this.io.gm() === this.connection; }
  get status() {
    return this.connection && this.connection !== this.io.gm() ? 'Waiting for GM.' : this.report.detail;
  }
  get summary() {
    if (this.error) return 'Backup needs attention';
    if (this.report.kind === 'restoring') return this.status;
    if (!this.flags.on) return 'Backup off on this device';
    if (this.off) return 'GM backup unavailable';
    if (this.covers) return 'Backed up to GM ✓';
    if (this.report.kind === 'uploading' || this.report.kind === 'partial') return `${this.confirmed} of ${this.total} backed up`;
    return this.paused ? 'Backup paused · Low bandwidth mode' : this.status || 'Checking GM backup…';
  }

  // The only writer of consent is the checkbox. A scan completing in a second
  // tab must never turn backup back on, even if it started before an opt-out.
  set(on: boolean) {
    this.reset();
    this.preferenceError = '';
    this.visitChoice = undefined;
    try {
      localStorage.setItem(this.key, JSON.stringify({ on }));
    } catch {
      this.visitChoice = on;
      this.preferenceError = on ? 'Could not save your backup preference on this device.'
        : 'Backup is off for this visit only. Your browser could not save this choice. Uploads may resume on reload.';
    }
    this.tick();
    this.io.changed();
  }

  private lastConfirmation() {
    try {
      const row = JSON.parse(localStorage.getItem(this.key + '.last') ?? 'null');
      if (row?.location === this.location && Number.isFinite(row?.at)) return row.at as number;
    } catch { /* No confirmation for this location. */ }
    if (!this.location) return backupChoice(this.scope).choice.last;
  }

  reset() {
    if (this.busy) this.actionError = 'Recovery interrupted. Try again.';
    this.active = this.requested = undefined;
    this.connection = undefined;
    this.channel.cancel();
    this.recovery = [];
    this.versions.clear();
    this.refused.clear();
    this.scanAt = this.listedAt = 0;
    this.limit = undefined;
    this.comparison = emptyComparison();
    this.remote = listing([]);
    this.approved.clear();
    this.off = false;
    this.scanError = '';
    this.report = { kind: 'idle', detail: '' };
  }
  stop() { this.stopped = true; this.reset(); }

  /** Legacy locations keep their original keys. Each new selection starts with
   * its own agreements, even if cleanup failed or the browser closed mid-switch. */
  useLocation(id: string | undefined, changed: boolean) {
    const previous = this.bases;
    this.reset();
    this.actionError = '';
    this.bases = new LocalData('backup-bases', id ? JSON.stringify([this.scope, id]) : this.scope);
    this.location = id;
    this.last = changed ? undefined : this.lastConfirmation();
    if (changed) void previous.clear().catch(() => { /* Unreferenced metadata only. */ });
  }

  localChange(...names: string[]) {
    for (const name of names) this.versions.delete(name);
    this.revision++;
    this.listedAt = this.scanAt = 0;
    this.comparison = emptyComparison();
    if (this.flags.on) this.report = { kind: 'checking', detail: 'Checking the backup…' };
    this.io.changed();
  }

  /** Checking can never grant upload permission, even if the GM's policy changed. */
  check() { this.requested = 'check'; void this.start(); }
  backUpNow() {
    if (!this.flags.on) return;
    this.requested = 'upload';
    void this.start();
  }

  tick(now = Date.now()) {
    if (this.stopped) return;
    if (this.connection !== undefined && this.connection !== this.io.gm()) {
      this.reset();
      this.io.changed();
    }
    this.channel.tick(now);
    if (!this.active && now >= this.scanAt && this.io.ready() && this.flags.on) {
      this.requested = 'auto';
      void this.start(now);
    }
  }

  receive(from: string, m: BackupBody) {
    if (this.stopped || from !== this.io.gm()) return;
    this.channel.receive(from, m);
  }

  private async start(now = Date.now()) {
    if (this.active || this.stopped) return;
    const mode = this.busy ? undefined : this.requested;
    if (!mode && !this.busy) return;
    const token = this.active = {};
    const gm = this.connection = this.io.gm();
    const connected = () => this.active === token && this.io.gm() === gm && this.io.ready();
    if (mode) this.requested = undefined;
    else this.actionError = '';
    this.scanAt = now + 15_000;
    try {
      if (!gm) {
        this.limit = undefined;
        this.comparison = emptyComparison();
        this.listedAt = 0;
        if (!mode) throw new Error('The GM is not at the table. Try again when they are.');
        this.report = { kind: 'waiting', detail: 'Waiting for GM.' };
        return;
      }
      if (!this.io.ready()) throw new Error('File storage is busy. Try again.');
      if (mode) return await this.scan(gm, mode, connected);
      try {
        for (const job of this.recovery) {
          if (!connected()) throw new Error('Recovery interrupted. Try again.');
          await this.restoreOne(gm, job, connected);
        }
      } finally {
        // Even a partially completed restore changes the folder. Refresh once,
        // without another GM request or granting any upload permission.
        if (connected()) {
          const revision = this.revision;
          const current = () => connected() && revision === this.revision;
          const local = await this.localFiles(current);
          if (local && current()) this.compare(local);
        }
      }
    } catch (e) {
      if (this.active !== token) return;
      this.listedAt = 0;
      const error = e instanceof Error ? e.message : 'Backup interrupted. Try again.';
      this.report = { kind: 'idle', detail: '' };
      if (mode) this.scanError = error;
      else this.actionError = error;
    } finally {
      if (this.active === token) {
        if (!mode) {
          this.recovery = [];
          this.listedAt = this.scanAt = 0;
        }
        this.active = undefined;
        this.io.changed();
        void this.start();
      }
    }
  }

  private async localFiles(current: () => boolean) {
    const files = await this.io.list();
    const versions = new Map<string, Version>();
    for (const f of files) {
      if (!current()) return;
      if (!eligible(f) || versions.size >= MAX_FILES) continue;
      const cached = this.versions.get(f.name);
      versions.set(f.name, cached && cached.at === f.at && cached.bytes === f.bytes
        ? cached : { ...f, hash: await digest(await this.io.read(f.name)) });
    }
    if (!current()) return;
    const unchanged = files.length === this.total && versions.size === this.versions.size &&
      [...versions].every(([name, v]) => this.versions.get(name) === v);
    this.versions = versions;
    return { files, versions, unchanged };
  }

  private compare(local: Collection, bases?: ReadonlyMap<string, string>) {
    const plan = compareFiles(local, this.remote, bases, this.approved);
    this.approved = plan.approved;
    this.comparison = plan.result;
    return plan;
  }

  private async scan(gm: string, mode: Scan, connected: () => boolean) {
    const revision = this.revision;
    const current = () => connected() && revision === this.revision && !this.busy;
    const local = await this.localFiles(current);
    if (!local || !current()) return;
    if (mode === 'auto' && local.unchanged && Date.now() - this.listedAt < RELIST_MS) return;
    this.scanError = '';
    this.listedAt = 0;
    this.report = { kind: 'checking', detail: 'Checking the backup…' };
    this.refused.clear();
    this.io.changed();
    const reply = await this.channel.index(gm);
    if (!current()) return;
    this.limit = reply.limit;
    this.off = !!reply.off;
    this.remote = listing(reply.files);
    const writable = mode !== 'check' && this.canUpload;
    const bases = this.bases;
    const agreements = writable ? await bases.snapshot() : undefined;
    if (!current()) return;
    const plan = this.compare(local, agreements);
    for (const [name, hash] of plan.agreements) {
      if (!current()) return;
      if (hash) await bases.put(name, hash);
      else await bases.remove(name);
    }
    const waiting = plan.uploads.length + plan.drops.length;
    if (!current()) return;
    if (!writable) {
      this.listedAt = this.off ? Date.now() : 0;
      this.report = { kind: 'idle', detail: this.off ? 'The GM takes no backups in this game.'
        : this.remote.files.size ? 'Checked the GM backup.' : 'No current files in the GM backup.' };
      return;
    }
    if (mode !== 'upload' && this.paused && waiting) {
      this.listedAt = Date.now();
      this.report = { kind: 'waiting', detail: `${waiting} ${waiting === 1 ? 'change waits' : 'changes wait'}. Low bandwidth mode: choose Back up now.` };
      return;
    }

    for (const f of plan.drops) {
      if (!current() || this.requested) return;
      // A restore or external edit could have filled the gap since the scan.
      const here = await this.io.list();
      if (!current() || here.length >= MAX_LISTED || here.some(v => sameName(v.name, f.name))) return;
      this.report = { kind: 'uploading', detail: 'Updating the backup…' };
      const answer = await this.channel.index(gm, f);
      if (!current()) return;
      const updated = listing(answer.files);
      if (updated.files.has(f.name)) { this.listedAt = this.scanAt = 0; return; }
      this.remote = updated;
      await bases.remove(f.name);
    }
    for (const { file, base } of plan.uploads) {
      if (!current() || this.requested) return;
      const ack = await this.upload(gm, file, base, current);
      // A newer edit invalidates the plan, but the GM still saved this version.
      if (ack?.op === 'saved' && bases === this.bases) {
        this.approved.delete(file.name);
        await bases.put(file.name, file.hash);
      }
      if (!ack || !current()) return;
      if (ack.op === 'no') {
        if (ack.why === 'off') { this.off = true; return; }
        if (ack.why === 'changed') { this.listedAt = this.scanAt = 0; return; }
        this.refused.set(file.name, ack.why);
        continue;
      }
      if (ack.op !== 'saved') return;
      const previous = this.remote.files.get(file.name);
      if (previous) this.remote.older.set(file.name, { ...previous, state: 'old' });
      this.remote.files.set(file.name, file);
    }
    if (!current()) return;
    if (waiting) this.compare(local, agreements);
    this.finishScan();
  }

  private async upload(gm: string, file: Version, base: string | undefined, current: () => boolean) {
    const blob = await this.io.read(file.name);
    if (!current()) return;
    const hash = await digest(blob);
    if (!current()) return;
    if (hash !== file.hash) {
      this.versions.delete(file.name);
      this.scanAt = 0;
      return;
    }
    this.report = { kind: 'uploading', detail: 'Backing up ' + file.name + '…' };
    this.io.changed();
    return this.channel.put(gm, file, blob, base);
  }

  private finishScan() {
    this.listedAt = Date.now();
    if (this.refused.size) {
      const names = (why: string) => [...this.refused].filter(([, reason]) => reason === why).map(([name]) => name).join(', ');
      const failed = names('failed');
      if (failed) {
        this.listedAt = 0;
        this.scanError = 'Could not back up ' + failed + '. Retrying shortly.';
      }
      this.report = { kind: 'partial', detail: [
        names('space') && 'The backup is full. Not backed up: ' + names('space'),
        names('name') && 'Not backed up, the backup has the same name in other capital letters: ' + names('name'),
      ].filter(Boolean).join('. ') };
    } else if (this.conflicts.length) {
      const n = this.conflicts.length;
      this.report = { kind: 'partial', detail: `${n} ${n === 1 ? 'file differs' : 'files differ'} from the backup. Choose which version to keep.` };
    } else if (this.confirmed < this.total) {
      this.report = { kind: 'partial', detail: this.confirmed + ' of ' + this.total + ' files backed up.' };
    } else if (!this.total) {
      this.report = { kind: 'idle', detail: 'No files to back up yet.' };
    } else {
      this.report = { kind: 'complete', detail: 'All your files are backed up.' };
      const now = Date.now();
      if (!this.last || now - this.last > 60_000) {
        this.last = now;
        try { localStorage.setItem(this.key + '.last', JSON.stringify({ location: this.location, at: now })); }
        catch { /* The copy is confirmed even if the date cannot survive a reload. */ }
      }
    }
  }

  private async restoreOne(gm: string, job: Want, connected: () => boolean) {
    const { name, hash, state } = job.entry;
    this.report = { kind: 'restoring', detail: 'Restoring ' + name + '…' };
    this.io.changed();
    const blob = await this.channel.restore(gm, versionOf(job.entry), state);
    if (job.then === 'replace' && await digest(await this.io.read(name)) !== job.expected.hash) {
      throw new Error(name + ' changed during recovery. Review both versions again.');
    }
    if (!connected()) throw new Error('Recovery interrupted. Try again.');
    const saved = job.then === 'replace' ? (await this.io.replace(name, blob, job.expected.at), name) : await this.io.save(name, blob);
    if (!connected()) return;
    this.versions.delete(saved);
    if (job.then === 'both') {
      await this.bases.remove(name);
      if (connected() && job.conflict && this.canUpload) this.approved.set(name, job.conflict);
    } else if (!state && saved === name) {
      await this.bases.put(name, hash);
    }
    if (!connected()) return;
    this.report = { kind: 'idle', detail: 'Restored ' + saved };
  }

  restore(entry: Entry) { this.want({ entry, then: 'copy' }); }
  restoreAll() {
    if (this.missing.length > this.restoreSlots) {
      this.actionError = 'Choose individual files. Only ' + this.restoreSlots + ' more fit here.';
      this.io.changed();
      return;
    }
    this.want(...this.missing.map(entry => ({ entry, then: 'copy' as const })));
  }
  private want(...jobs: Want[]) {
    if (this.busy || this.stopped) return;
    this.recovery = jobs;
    this.io.changed();
    void this.start();
  }
  keep(name: string, which: 'mine' | 'theirs' | 'both') {
    const conflict = this.conflicts.find(c => c.name === name);
    if (!conflict || this.stopped || this.busy) return;
    if (which === 'theirs') return this.want({ entry: conflict.theirs, then: 'replace', expected: conflict.mine });
    if (which === 'both') return this.want({ entry: conflict.theirs, then: 'both', conflict: this.canUpload ? conflict : undefined });
    if (!this.canUpload) return;
    this.approved.set(name, conflict);
    this.localChange(name);
    this.requested ??= 'auto';
    void this.start();
  }
}
