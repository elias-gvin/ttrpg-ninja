import type { ChatAckMsg, ChatMsg, TableChatMsg } from '../protocol/messages';

type Packet = ChatMsg | TableChatMsg;
interface Pending {
  packet: Packet;
  since: number;
  retryAt: number;
}
interface Channel {
  id: string;
  uuid: string;
  pending: Map<number, Pending>;
  history?: { rest: Iterator<Packet>; next: Packet; since: number };
  timer?: ReturnType<typeof setTimeout>;
  pumping?: boolean;
}
interface Transport {
  connection(id: string): string | undefined;
  buffered(uuid: string): number;
  send(packet: Packet, uuid: string): boolean;
  name(id: string): string;
  changed(): void;
}

/** Keep retries local to one play session and connection. Only resend what this
 * recipient was already allowed to see. Never retry a roll command or file upload. */
export class ChatDelivery {
  readonly delayed = new Map<string, string>();
  private readonly channels = new Map<string, Channel>();
  private next = 0;

  constructor(private readonly io: Transport) {}

  private channel(id: string, uuid: string): Channel {
    const old = this.channels.get(id);
    if (old?.uuid === uuid) return old;
    if (old) this.drop(old);
    const ch: Channel = { id, uuid, pending: new Map() };
    this.channels.set(id, ch);
    return ch;
  }

  /** Live traffic can pass a slow history transfer. */
  live(id: string, uuid: string, packet: Packet): boolean {
    if (this.io.connection(id) !== uuid) return false;
    if (packet.period <= 0) return this.io.send(packet, uuid);
    const ch = this.channel(id, uuid);
    this.submit(ch, packet);
    this.schedule(ch);
    return true;
  }

  history(id: string, uuid: string, packets: Iterator<Packet>) {
    const first = packets.next();
    if (first.done) return;
    const ch = this.channel(id, uuid);
    ch.history = { rest: packets, next: first.value, since: Date.now() };
    this.pump(ch);
  }

  private submit(ch: Channel, packet: Packet) {
    const now = Date.now();
    const receipt = ++this.next;
    const message = { ...packet, receipt };
    // Install first. A local transport can deliver the receipt synchronously.
    ch.pending.set(receipt, { packet: message, since: now, retryAt: now + 2_000 });
    this.io.send(message, ch.uuid);
  }

  confirm(msg: ChatAckMsg, uuid: string) {
    const ch = this.channels.get(msg.from);
    if (!ch || ch.uuid !== uuid || ch.pending.get(msg.receipt)?.packet.period !== msg.period) return;
    ch.pending.delete(msg.receipt);
    if (!ch.pumping) this.pump(ch);
  }

  private pump(ch: Channel) {
    if (this.channels.get(ch.id) !== ch) return;
    if (this.io.connection(ch.id) !== ch.uuid) return this.drop(ch);
    ch.pumping = true;
    const now = Date.now();
    const ready = () => this.io.buffered(ch.uuid) <= 128_000;
    let budget = 4;
    for (const entry of ch.pending.values()) {
      if (now < entry.retryAt) continue;
      if (!budget || !ready()) break;
      budget--;
      entry.retryAt = now + Math.min(10_000, now - entry.since + 2_000);
      this.io.send(entry.packet, ch.uuid);
    }
    // Keep at most four history batches in flight. Backpressure applies only
    // to this connection. The iterator retains an immutable session snapshot.
    while (ch.history && ch.pending.size < 4 && ready()) {
      const { rest, next } = ch.history;
      this.submit(ch, next);
      const batch = rest.next();
      ch.history = batch.done ? undefined : { rest, next: batch.value, since: now };
    }
    ch.pumping = false;
    const oldest = Math.min(ch.pending.values().next().value?.since ?? Infinity, ch.history?.since ?? Infinity);
    const late = now - oldest >= 5_000;
    if (late && !this.delayed.has(ch.uuid)) {
      this.delayed.set(ch.uuid, this.io.name(ch.id));
      this.io.changed();
    } else if (!late && this.delayed.delete(ch.uuid)) {
      this.io.changed();
    }
    this.schedule(ch);
  }

  private schedule(ch: Channel) {
    if (this.channels.get(ch.id) !== ch) return;
    if (!ch.history && !ch.pending.size) return this.drop(ch);
    ch.timer ??= setTimeout(() => {
      ch.timer = undefined;
      this.pump(ch);
    }, 500);
  }

  private drop(ch: Channel) {
    clearTimeout(ch.timer);
    this.channels.delete(ch.id);
    if (this.delayed.delete(ch.uuid)) this.io.changed();
  }

  forget(id: string) {
    const ch = this.channels.get(id);
    if (ch) this.drop(ch);
  }

  reset() {
    for (const ch of this.channels.values()) this.drop(ch);
  }
}
