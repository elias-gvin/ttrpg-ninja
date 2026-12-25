import { allowed, kindOf, sentMax, type FileEntry } from './files';
import { LocalData } from './localData';
import { Transfers, digest, validBlock, type Block } from './transfer';

interface Version extends FileEntry { hash: string }
interface Replica extends Version { blob: Blob }
export type SyncBody = Block | { op: 'probe' | 'full' }
  | { op: 'index'; files: Version[] }
  | { op: 'put'; file: Version; token: string; base?: string }
  | { op: 'saved'; file: Version }
  | { op: 'request'; file: Version; request: string }
  | { op: 'restore'; file: Version; request: string; token: string };

const hash = (x: unknown) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
function eligible(f: FileEntry) {
  return f && allowed(f.name, false) && Number.isSafeInteger(f.bytes) && f.bytes >= 0
    && f.bytes <= sentMax(kindOf(f.name)!) && Number.isSafeInteger(f.at) && f.at >= 0;
}
const version = (f: Version) => !!eligible(f) && hash(f.hash) && Object.keys(f).length === 4;
export function validSync(b: SyncBody) {
  switch (b.op) {
    case 'probe': case 'full': return true;
    case 'read': case 'data': return validBlock(b);
    case 'index': return Array.isArray(b.files) && b.files.length <= 100 && b.files.every(version);
    case 'put': return version(b.file) && (b.base === undefined || hash(b.base))
      && typeof b.token === 'string' && b.token.length === 36;
    case 'request': case 'restore':
      return version(b.file) && typeof b.request === 'string' && b.request.length === 36
        && (b.op === 'request' || (typeof b.token === 'string' && b.token.length === 36));
    case 'saved': return version(b.file);
    default: return false;
  }
}

interface IO {
  peers(): string[];
  send(id: string, body: SyncBody): boolean;
  ready(): boolean;
  savingData(): boolean;
  congested?(): boolean;
  list(): Promise<FileEntry[]>;
  read(name: string): Promise<Blob>;
  save(name: string, blob: Blob): Promise<string>;
  changed(): void;
}
const QUOTA = 100_000_000;
/** `pending` is the one file on its way to this peer, with the token of its offer. */
type Peer = { files: Version[]; at: number; pending?: { file: Version; token: string } };
interface Flags { mine: boolean; host: boolean; last?: number }
type SyncRole = 'gm' | 'player';

function storedSyncChoices(key: string): Partial<Flags> {
  const off = { mine: false, host: false };
  const saved = localStorage.getItem(key);
  if (saved === null) return {};
  try {
    const value = JSON.parse(saved);
    if (!value || typeof value !== 'object' || !Object.keys(value).length) return off;
    for (const [name, field] of Object.entries(value)) {
      if (name === 'last' && Number.isFinite(field)) continue;
      if ((name === 'mine' || name === 'host') && typeof field === 'boolean') continue;
      return off;
    }
    return value;
  } catch { return off; }
}

// Changing one checkbox or confirming a copy must not save the other defaults
// as explicit choices. Merge with the latest choices, including from other tabs.
export function saveSyncPreferences(key: string, change: Partial<Flags>) {
  localStorage.setItem(key, JSON.stringify({ ...storedSyncChoices(key), ...change }));
}

export function syncPreferences(scope: string, role: SyncRole, mobile = false) {
  const key = 'table.sync.' + scope;
  let stored: Partial<Flags> = { mine: false, host: false };
  try {
    stored = storedSyncChoices(key);
  } catch { /* Unreadable preferences must not start sharing files. */ }
  const flags: Flags = {
    mine: stored.mine ?? (role === 'player'),
    host: !mobile && (stored.host ?? (role === 'gm')),
    last: stored.last,
  };
  return { flags, key };
}


/** A peer can list and recover only the data stored under its own authenticated seat.
 * The app never writes into an owner's collection without an explicit Restore action. */
export class Replicas {
  private readonly transfers: Transfers;
  private readonly peers = new Map<string, Peer>();
  private readonly uploads = new Set<string>();
  private readonly receiving = new Set<string>();
  private readonly bases: LocalData<string>;
  private readonly settings: string;
  private scanAt = 0;
  private scanning = false;
  private once = 0;
  private generation = 0;
  private stopped = false;
  private versions: Version[] = [];
  private requested?: { peer: string; file: Version; request: string; until?: number };
  readonly flags: Flags;
  status = '';
  error = '';
  skipped = 0;
  bytes = 0;

  constructor(private scope: string, role: SyncRole, readonly mobile: boolean, private io: IO) {
    const prefs = syncPreferences(scope, role, mobile);
    this.settings = prefs.key;
    this.flags = prefs.flags;
    this.bases = new LocalData('replica-bases', scope);
    this.transfers = new Transfers((id, body) => this.active && io.send(id, body), io.congested);
  }
  private copies(owner: string) { return new LocalData<Replica>('replicas', JSON.stringify([this.scope, owner])); }
  private base(peer: string, file: Version) { return JSON.stringify([peer, file.name]); }
  get paused() { return this.io.savingData() && this.once <= Date.now(); }
  private get active() { return !this.stopped && !this.paused && (this.flags.mine || this.flags.host); }
  get available() {
    return [...this.peers].flatMap(([peer, p]) => p.files
      .filter(f => !this.versions.some(v => v.name === f.name && v.hash === f.hash))
      .map(file => ({ peer, file, conflict: this.versions.some(v => v.name === file.name) })));
  }
  get busy() { return !!this.requested; }
  private persist(change: Partial<Flags>) {
    try { saveSyncPreferences(this.settings, change); }
    catch { this.error = 'Could not remember sync choices on this device.'; }
  }
  set(option: 'mine' | 'host', on: boolean) {
    if (this.mobile && option === 'host') return;
    this.flags[option] = on;
    this.reset();
    this.persist({ [option]: on });
    this.tick();
    this.io.changed();
  }
  reset() {
    this.generation++;
    this.once = this.scanAt = 0;
    this.transfers.reset();
    this.peers.clear();
    this.requested = undefined;
    this.versions = [];
    this.error = this.status = '';
  }
  stop() { this.stopped = true; this.reset(); }
  retry() {
    if (this.io.savingData()) this.once = Date.now() + 60_000;
    this.error = '';
    this.scanAt = 0;
    this.tick();
    this.io.changed();
  }
  private fail(e: unknown) {
    this.error = e instanceof Error ? e.message : 'Sync failed. Local files are unchanged.';
    this.io.changed();
  }
  tick(now = Date.now()) {
    if (this.once && now >= this.once) { this.reset(); this.io.changed(); }
    if (!this.active) return;
    this.transfers.tick(now);
    if (this.requested?.until !== undefined && now >= this.requested.until) {
      this.requested = undefined;
      this.fail(new Error('Restore timed out. Your files are unchanged.'));
    }
    if (!this.flags.mine || !this.io.ready() || this.scanning || now < this.scanAt) return;
    this.scanAt = now + 15_000;
    this.scanning = true;
    const generation = this.generation;
    void this.scan(now, generation).catch(e => this.fail(e)).finally(() => { this.scanning = false; });
  }
  private async scan(now: number, generation: number) {
    const versions: Version[] = [];
    const files = await this.io.list();
    for (const f of files.filter(eligible).slice(0, 100)) {
      if (!this.active || generation !== this.generation) return;
      const cached = this.versions.find(v => v.name === f.name && v.bytes === f.bytes && v.at === f.at);
      versions.push(cached ?? { name: f.name, bytes: f.bytes, at: f.at, hash: await digest(await this.io.read(f.name)) });
    }
    if (!this.active || generation !== this.generation) return;
    this.bytes = versions.reduce((n, v) => n + v.bytes, 0);
    this.skipped = files.length - versions.length;
    this.versions = versions;
    const online = this.io.peers();
    for (const [id, peer] of this.peers) {
      if (!online.includes(id) || now - peer.at > 35_000) this.peers.delete(id);
      // A slow peer keeps its offer alive by asking for blocks. Offer again only once it stopped.
      else if (peer.pending && !this.transfers.offered(peer.pending.token)) peer.pending = undefined;
    }
    this.status = this.peers.size ? 'Checking copies…' : 'No backup peers available. Files are local only.';
    for (const id of online) this.io.send(id, { op: 'probe' });
    this.io.changed();
  }
  private async push(id: string, peer: Peer) {
    if (peer.pending || this.uploads.has(id)) return;
    this.uploads.add(id);
    try {
      let conflicts = 0;
      for (const file of this.versions) {
        const other = peer.files.find(f => f.name === file.name);
        if (other?.hash === file.hash) {
          const key = this.base(id, file);
          if (await this.bases.get(key) !== file.hash) await this.bases.put(key, file.hash);
          continue;
        }
        // Only replace the exact version this device last saw in agreement.
        if (other && await this.bases.get(this.base(id, file)) !== other.hash) { conflicts++; continue; }
        const blob = await this.io.read(file.name);
        if (await digest(blob) !== file.hash || this.peers.get(id) !== peer || !this.active || !this.flags.mine) return;
        peer.pending = { file, token: this.transfers.offer(id, blob) };
        this.status = 'Sending ' + file.name + '…';
        this.io.send(id, { op: 'put', token: peer.pending.token, file, base: other?.hash });
        return;
      }
      if (this.peers.get(id) !== peer) return;
      if (conflicts) this.status = 'Different copies found. Restore to keep both versions.';
      else if (!this.versions.length) this.status = 'No local files to sync.';
      else {
        this.flags.last = Date.now();
        this.persist({ last: this.flags.last });
        this.status = 'Peer confirmed a copy of eligible files.';
      }
    } finally { this.uploads.delete(id); this.io.changed(); }
  }
  restore(peer: string, file: Version) {
    if (!this.flags.mine || this.busy || !this.io.ready() || !this.active) return;
    const request = crypto.randomUUID();
    this.requested = { peer, file, request, until: Date.now() + 90_000 };
    this.error = '';
    this.io.send(peer, { op: 'request', file, request });
    this.io.changed();
  }
  receive(id: string, msg: SyncBody) {
    if (this.active) void this.handle(id, msg, this.generation).catch(e => this.fail(e));
  }
  private async handle(id: string, m: SyncBody, generation: number) {
    const current = () => this.active && this.generation === generation && this.io.peers().includes(id);
    if (m.op === 'read' || m.op === 'data') return this.transfers.receive(id, m);
    if (m.op === 'probe' || m.op === 'request' || m.op === 'put') {
      if (!this.flags.host) return;
      const copies = this.copies(id);
      if (m.op === 'probe') {
        const files = (await copies.list()).map(({ name, at, bytes, hash }) => ({ name, at, bytes, hash }));
        if (current()) this.io.send(id, { op: 'index', files });
        return;
      }
      if (m.op === 'request') {
        const file = await copies.get(m.file.name);
        if (current() && file && file.hash === m.file.hash) this.io.send(id, {
          op: 'restore', request: m.request, file: m.file, token: this.transfers.offer(id, file.blob),
        });
        return;
      }
      if (m.op !== 'put' || this.receiving.has(id)) return;
      this.receiving.add(id);
      try {
        const all = await copies.list();
        const old = all.find(f => f.name === m.file.name);
        if (old?.hash !== m.base || (!old && all.length >= 100) ||
            all.reduce((n,f) => n + f.bytes, 0) - (old?.bytes ?? 0) + m.file.bytes > QUOTA) {
          this.io.send(id, { op: 'full' });
          return;
        }
        if (!current()) return;
        const blob = await this.transfers.fetch(id, m.token, m.file.bytes, m.file.hash);
        if (!current()) return;
        const { name, hash, bytes, at } = m.file;
        await copies.put(name, { name, hash, bytes, at, blob });
        if (current()) this.io.send(id, { op: 'saved', file: m.file });
      } catch (e) {
        if (current()) this.io.send(id, { op: 'full' });
        throw e;
      } finally { this.receiving.delete(id); }
      return;
    }
    if (!this.flags.mine || !this.io.ready()) return;
    if (m.op === 'index') {
      const peer = this.peers.get(id) ?? { files: [], at: 0 };
      peer.files = m.files;
      peer.at = Date.now();
      const sent = peer.pending?.file;
      if (sent && m.files.some(f => f.name === sent.name && f.hash === sent.hash)) peer.pending = undefined;
      this.peers.set(id, peer);
      return this.push(id, peer);
    }
    const peer = this.peers.get(id);
    if (m.op === 'full' && peer) {
      peer.pending = undefined;
      this.fail(new Error('A peer could not store the file. Check space or conflicting versions.'));
    }
    if (m.op === 'saved' && peer?.pending?.file.name === m.file.name && peer.pending.file.hash === m.file.hash) {
      peer.files = peer.files.filter(f => f.name !== m.file.name).concat(m.file);
      peer.pending = undefined;
      await this.bases.put(this.base(id, m.file), m.file.hash);
      if (current()) return this.push(id, peer);
    }
    const job = this.requested;
    if (m.op !== 'restore' || job?.until === undefined || job.request !== m.request || id !== job.peer ||
        job.file.name !== m.file.name || job.file.hash !== m.file.hash) return;
    // The initial deadline covers the offer only. Transfers handles stalls per block.
    job.until = undefined;
    try {
      const blob = await this.transfers.fetch(id, m.token, job.file.bytes, job.file.hash);
      if (!current() || this.requested !== job || !this.io.ready()) return;
      const name = await this.io.save(job.file.name, blob);
      // The peer's version is now kept here too, so the next push may replace it there.
      await this.bases.put(this.base(id, job.file), job.file.hash);
      if (this.requested !== job) return;
      this.status = 'Restored ' + name;
      this.scanAt = 0;
    } catch (e) {
      if (this.requested === job) this.fail(e);
    } finally {
      if (this.requested === job) {
        this.requested = undefined;
        this.io.changed();
      }
    }
  }
}
