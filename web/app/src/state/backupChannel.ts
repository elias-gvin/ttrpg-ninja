import { PAGE, type BackupBody, type BackupControl, type Entry, type Version } from '../protocol/backup';
import { Transfers } from './transfer';

type Request = Extract<BackupControl, { op: 'probe' | 'put' | 'drop' | 'request' }>;
type Reply = Extract<BackupBody, { op: 'index' | 'saved' | 'restore' | 'no' }>;
type Pending = { request: Request & { call: string }; pages: Entry[]; until: number; resolve: (value: Reply) => void; reject: (e: Error) => void };
const matches = (a: Version, b: Version) => a.name === b.name && a.hash === b.hash;

/** One request at a time per seat, as on the GM. Block transfers can span many ticks. */
export class BackupChannel {
  private pending?: Pending;
  private readonly transfers: Transfers;
  constructor(private send: (id: string, message: BackupBody) => boolean, congested?: () => boolean) {
    this.transfers = new Transfers(send, congested);
  }

  async index(gm: string, drop?: Version) {
    const reply = await this.ask(gm, drop ? { op: 'drop', name: drop.name, base: drop.hash } : { op: 'probe' });
    if (reply.op !== 'index') throw new Error('Could not check the GM backup. Try again.');
    return reply;
  }

  put(gm: string, file: Version, blob: Blob, base?: string) {
    const token = this.transfers.offer(gm, blob);
    return this.ask(gm, { op: 'put', token, file, ...(base ? { base } : {}) });
  }

  async restore(gm: string, file: Version, state?: Entry['state']) {
    const reply = await this.ask(gm, { op: 'request', file, ...(state ? { state } : {}) });
    if (reply.op !== 'restore') throw new Error('The GM’s device could not read that file from the backup.');
    return this.transfers.fetch(gm, reply.token, file.bytes, file.hash);
  }

  private ask(gm: string, body: Request): Promise<Reply> {
    return new Promise((resolve, reject) => {
      if (this.pending) throw new Error('Another backup request is in progress.');
      const request = { ...body, call: crypto.randomUUID() };
      this.pending = { request, pages: [], until: Date.now() + 90_000, resolve, reject };
      try {
        if (this.send(gm, request)) return;
      } catch { /* Treat a closed connection like a failed send. */ }
      this.cancel('Could not reach the GM. Try again.');
    });
  }

  receive(gm: string, m: BackupBody) {
    if (m.op === 'data') return void this.transfers.receive(gm, m);
    const p = this.pending;
    if (!p) return;
    const r = p.request;
    if (m.op === 'read') {
      if (r.op === 'put' && r.token === m.token) { p.until = Date.now() + 90_000; void this.transfers.receive(gm, m); }
      return;
    }
    if (m.call !== r.call) return;
    switch (m.op) {
      case 'index':
        if (r.op !== 'probe' && r.op !== 'drop') return;
        if (m.i === 0) p.pages = [];
        if (m.i * PAGE !== p.pages.length) return;
        p.pages.push(...m.files);
        if (m.more) return;
        m = { ...m, files: p.pages };
        break;
      case 'saved':
        if (r.op !== 'put' || !matches(r.file, m.file)) return;
        break;
      case 'restore':
        if (r.op !== 'request' || !matches(r.file, m.file)) return;
        break;
      case 'no':
        if (m.name && m.name !== ('file' in r ? r.file.name : r.op === 'drop' ? r.name : undefined)) return;
        break;
      default: return;
    }
    if (r.op === 'put') this.transfers.reset(); // Release the blob as soon as the GM answers.
    this.pending = undefined;
    p.resolve(m);
  }

  tick(now: number) {
    this.transfers.tick(now);
    if (this.pending && now >= this.pending.until) this.cancel('The GM’s device did not answer. Try again.');
  }

  cancel(reason = 'Backup interrupted.') {
    this.pending?.reject(new Error(reason));
    this.pending = undefined;
    this.transfers.reset();
  }
}
