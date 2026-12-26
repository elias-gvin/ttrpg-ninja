// Player backup and recovery. Only a verified GM can receive an upload.
import { eligible, versionOf, type BackupBody, type Entry, type Limit, type Version } from '../protocol/backup';
import { BackupChannel } from './backupChannel';
import { compareFiles, emptyComparison, listing, sameVersion, type Collection, type Conflict } from './backupPlan';
import { MAX_FILES, MAX_LISTED, sameName, type FileEntry } from './files';
import { LocalData } from './localData';
import { digest } from './transfer';

/** With nothing new on this device, the backup is listed again this often: another device may have changed it. */
const RELIST_MS = 120_000;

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

  // A local edit invalidates just that file's hash. Other confirmed rows stay marked during the next scan.
  isBackedUp(file: FileEntry) {
    const local = this.versions.get(file.name);
    return !!local && local.at === file.at && local.bytes === file.bytes && this.connection === this.io.gm()
      && sameVersion(local, this.remote.files.get(file.name));
  }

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
    if (this.off) return 'GM has paused new backups';
    if (this.covers) return 'All local files backed up';
    if (this.report.kind === 'uploading') return 'Backup in progress';
    if (this.report.kind === 'partial') return 'Backup incomplete';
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
      this.report = { kind: 'idle', detail: 'No files on this device.' };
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
