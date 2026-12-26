// GM storage. Each seat has a serialized queue and its own index on disk.
import { eligible, isHash, PAGE, versionOf, type BackupBody, type BackupControl, type Entry, type Limit, type Version } from '../protocol/backup';
import type { BackupArea, BackupFolder } from './backupFolder';
import { MAX_FILES, sameName } from './files';
import { cleanBackupSettings, type BackupSettings } from './game';
import { Transfers, digest } from './transfer';

export function backupLimit(s?: BackupSettings): Limit {
  return { bytes: (cleanBackupSettings(s)?.megabytes ?? 100) * 1_000_000, files: MAX_FILES };
}

/** A deleted file stays in the backup this long. */
export const KEEP_DELETED_MS = 30 * 86_400_000;
/** And no more than this many per seat: the oldest goes first. */
const MAX_DELETED = 100;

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
