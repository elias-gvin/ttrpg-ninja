import { make, type CopyBody, type CopyMsg } from '../protocol/messages';
import { base64ToBlob, blobToBase64, PART_CHARS } from './chat';
import type { CopyQueue, PendingCopy } from './copyQueue';
import { typeOf } from './files';

type Queue = Pick<CopyQueue, 'enqueue' | 'pending' | 'remove' | 'received' | 'confirm'>;
interface IO {
  send(to: string, msg: CopyMsg): boolean;
  online(id: string): boolean;
  ready(): boolean;
  save(name: string, blob: Blob): Promise<void>;
  changed(): void;
}

const CHUNK = PART_CHARS / 4 * 3; // whole base64 groups
const RETRY_MS = 8_000;
/** Senders whose file this page holds at one time: answered or not, one file each. */
const SENDERS = 12;
const EXPIRE_MS = 120_000;
interface Incoming {
  /** The receiver said yes. Until then no byte of the file is asked for. */
  accepted: boolean;
  id: string;
  name: string;
  bytes: number;
  parts: Blob[];
  at: number;
  busy: boolean;
  saved: boolean;
}

/** How many answers "no" a page remembers, to repeat one whose first telling was lost. */
const REFUSED = 100;

/**
 * A sent file waits for the receiver's answer (F19): Accept fetches it, Reject tells the
 * sender, who stops offering. One chunk per round trip. A repeated offer resumes at the
 * first missing chunk. Session validates membership and connection identity in both directions.
 */
export class Copies {
  pending: PendingCopy[] = [];
  error = '';
  readonly waiting = new Map<string, 'setup' | 'save' | 'answer'>();
  /** Copies of this page that their receiver rejected, shown until the sender has read them. */
  declined: { id: string; name: string; to: string }[] = [];
  private stopped = false;
  private refresh = 0;
  private incoming = new Map<string, Incoming>();
  /** Offers this page said no to (sender and copy), kept while the page is open. */
  private refused = new Set<string>();

  /** Files sent to this page that wait for its answer. `away`: the sender left, so the file cannot come now. */
  get offers() {
    return [...this.incoming].filter(([, job]) => !job.accepted).map(([from, job]) => ({
      from, id: job.id, name: job.name, bytes: job.bytes, away: !this.io.online(from),
    }));
  }
  accept(from: string, id: string) {
    const job = this.incoming.get(from);
    if (!job || job.accepted || job.id !== id || !this.io.online(from)) return;
    job.accepted = true;
    job.at = Date.now();
    this.io.changed();
    // An offer being looked at right now goes on by itself: it reads the answer after its wait.
    if (!job.busy) void this.guarded(from, id, () => this.step(from, job));
  }
  /** The sender is told now, or at their next offer when they are away. */
  reject(from: string, id: string) {
    const job = this.incoming.get(from);
    if (!job || job.accepted || job.id !== id) return;
    this.incoming.delete(from);
    if (this.refused.size >= REFUSED) this.refused.delete(this.refused.values().next().value!);
    this.refused.add(JSON.stringify([from, id]));
    this.send(from, id, { op: 'reject' });
    this.io.changed();
  }
  dismiss(id: string) {
    this.declined = this.declined.filter(c => c.id !== id);
    this.io.changed();
  }
  private offered = new Map<string, number>();
  private sending = new Set<string>();

  constructor(private self: string, private queue: Queue, private io: IO) {}

  async start(): Promise<void> {
    const refresh = ++this.refresh;
    try {
      const items = await this.queue.pending();
      if (this.stopped || refresh !== this.refresh) return;
      this.pending = items;
      this.io.changed();
      this.tick();
    } catch (e) {
      this.fail(e);
    }
  }

  async enqueue(name: string, blob: Blob, to: string[]): Promise<void> {
    if (this.stopped || to.includes(this.self)) throw new Error('Choose another participant.');
    await this.queue.enqueue(name, blob, to);
    await this.start();
  }

  async cancel(id: string): Promise<void> {
    await this.queue.remove(id);
    this.offered.delete(id);
    this.waiting.delete(id);
    await this.start();
  }

  stop(): void {
    this.stopped = true;
    this.incoming.clear();
    this.offered.clear();
    this.waiting.clear();
    this.pending = [];
    this.declined = [];
  }

  private send(to: string, id: string, body: CopyBody): boolean {
    return !this.stopped && this.io.online(to) && this.io.send(to, make<CopyMsg>(this.self, { t: 'copy', id, ...body }));
  }

  private fail(e: unknown): void {
    if (this.stopped) return;
    this.error = e instanceof Error ? e.message : 'File transfer failed.';
    this.io.changed();
  }

  tick(): void {
    if (this.stopped) return;
    const now = Date.now();
    for (const [from, job] of this.incoming) {
      if (job.busy || now - job.at <= EXPIRE_MS) continue;
      this.incoming.delete(from);
      this.io.changed();
    }
    const seen = new Set<string>();
    for (const { id, to, name, blob } of this.pending) {
      if (seen.has(to)) continue;
      seen.add(to);
      if (!this.io.online(to)) {
        this.offered.delete(id);
        continue;
      }
      if ((this.offered.get(id) ?? 0) > now) continue;
      this.offered.set(id, now + RETRY_MS);
      if (!this.send(to, id, { op: 'offer', name, bytes: blob.size })) this.offered.delete(id);
    }
  }

  receive(msg: CopyMsg): void {
    if (this.stopped || msg.from === this.self || !this.io.online(msg.from)) return;
    if (msg.op === 'offer' || msg.op === 'part') void this.guarded(msg.from, msg.id, () => this.take(msg));
    else void this.reply(msg).catch(e => this.fail(e));
  }

  /** Receiving work: a failure is shown here and the sender is told to try again later. */
  private guarded(from: string, id: string, work: () => Promise<void>): Promise<void> {
    return work().catch(e => {
      this.fail(e);
      this.send(from, id, { op: 'wait', reason: 'save' });
    });
  }

  /**
   * One piece of work per incoming file at a time: `allowed` says whether the file may go on,
   * then it is saved when complete. The next piece is asked for only after the work is over,
   * so its answer never meets a file that still looks busy.
   */
  private async step(from: string, job: Incoming, allowed?: () => Promise<boolean>): Promise<void> {
    job.busy = true;
    try {
      if (allowed && !await allowed()) return;
      if (job.parts.length * CHUNK >= job.bytes) return await this.finish(from, job);
    } finally {
      job.busy = false;
    }
    this.send(from, job.id, { op: 'get', i: job.parts.length });
  }

  private async finish(from: string, job: Incoming): Promise<void> {
    if (!job.saved) {
      await this.io.save(job.name, new Blob(job.parts, { type: typeOf(job.name) }));
      job.saved = true;
    }
    await this.queue.confirm(from, job.id);
    this.incoming.delete(from);
    this.error = '';
    this.send(from, job.id, { op: 'ack' });
    this.io.changed();
  }

  private async reply(msg: CopyMsg & { op: 'get' | 'ack' | 'wait' | 'reject' }): Promise<void> {
    const { id, from } = msg;
    const copy = this.pending.find(item => item.id === id && item.to === from);
    if (!copy || !this.offered.has(id)) return;
    if (msg.op === 'wait') {
      this.waiting.set(id, msg.reason);
      this.io.changed();
      return;
    }
    if (this.waiting.delete(id)) this.io.changed();
    if (msg.op === 'reject') this.declined = [...this.declined, { id, name: copy.name, to: from }];
    if (msg.op === 'ack' || msg.op === 'reject') {
      await this.cancel(id);
      return;
    }
    const begin = msg.i * CHUNK;
    if (this.sending.has(id) || begin >= copy.blob.size) return;
    this.sending.add(id);
    this.offered.set(id, Date.now() + RETRY_MS);
    let data: string;
    try {
      data = await blobToBase64(copy.blob.slice(begin, begin + CHUNK));
    } finally {
      this.sending.delete(id);
    }
    if (this.offered.has(id)) this.send(from, id, { op: 'part', i: msg.i, data });
  }

  private async take(msg: CopyMsg & { op: 'offer' | 'part' }): Promise<void> {
    const { from, id } = msg;
    if (this.refused.has(JSON.stringify([from, id]))) {
      if (msg.op === 'offer') this.send(from, id, { op: 'reject' });
      return;
    }
    if (!this.io.ready()) {
      if (msg.op === 'offer') this.send(from, id, { op: 'wait', reason: 'setup' });
      return;
    }
    let job = this.incoming.get(from);
    if (job?.busy) return;
    if (msg.op === 'offer') {
      if (!job && this.incoming.size >= SENDERS) return;
      if (job?.id !== id) {
        job = { accepted: false, id, name: msg.name, bytes: msg.bytes, parts: [], at: Date.now(), busy: false, saved: false };
        this.incoming.set(from, job);
      }
    } else {
      if (!job?.accepted || job.id !== id || msg.i !== job.parts.length) return;
      const piece = base64ToBlob(msg.data, typeOf(job.name));
      if (piece.size !== Math.min(CHUNK, job.bytes - msg.i * CHUNK)) return;
      job.parts.push(piece);
    }
    job.at = Date.now();
    await this.step(from, job, async () => {
      if (msg.op === 'offer' && await this.queue.received(from, id)) {
        this.incoming.delete(from);
        this.send(from, id, { op: 'ack' });
        return false;
      }
      if (this.stopped || !this.io.online(from) || !this.io.ready()) return false;
      if (!job.accepted) {
        this.send(from, id, { op: 'wait', reason: 'answer' });
        this.io.changed();
      }
      return job.accepted;
    });
  }
}
