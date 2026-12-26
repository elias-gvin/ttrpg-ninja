import { signChallenge, verifyHolder } from '../state/access';

/**
 * What lets a second page take this page's place: a player's seat key, or the GM's key.
 * Both pages hold the secret; the page that leaves checks the other one against the public key.
 */
export interface SeatIdentity {
  publicKey: string;
  secret: string;
  /** A GM must have a valid session or idle record for this game. */
  gameId?: string;
  canResume?(startedAt: number): boolean;
  handover?: () => string | undefined;
}

type Send = (data: object, uuid: string) => boolean;
const value = (nonce: string) => 'table/switch/1/' + nonce;
const handed = (nonce: string, state: string) => 'table/handover/1/' + nonce + '/' + state;
const token = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9-]{36}$/.test(x);
const signature = (x: unknown): x is string => typeof x === 'string' && x.length === 86;

export const RELEASE_MS = 900;

/** Only these values travel. A device's board, media and folder stay local. */
export interface Handover { gameId: string; closed: number; startedAt: number | null; saveLog: boolean; preciseLog: boolean }
export function readHandover(state: string, gameId: string): Handover | undefined {
  try {
    const r = JSON.parse(state);
    const closed = r?.closed;
    if (r?.gameId === gameId && Number.isSafeInteger(closed) && closed >= 0 &&
        typeof r.saveLog === 'boolean' && typeof r.preciseLog === 'boolean' &&
        (r.startedAt === null || (Number.isSafeInteger(r.startedAt) && r.startedAt > closed))) {
      return { gameId, closed, startedAt: r.startedAt as number | null, saveLog: r.saveLog, preciseLog: r.preciseLog };
    }
  } catch { /* Invalid offer. */ }
}

// This channel is opened by a viewer which cannot publish under the occupied ID.
// Unlike a regular table message it cannot rely on a roster entry for the sender.
export class SeatSwitch {
  private issued = new Map<string, { nonce: string; until: number }>();
  private pending?: { uuid: string; nonce: string; until: number; state?: string };
  private released = false;
  constructor(private seat: SeatIdentity) {}

  async receive(data: unknown, uuid: string, send: Send, release: () => void) {
    if (this.released || !data || typeof data !== 'object' || !('move' in data)) return;
    if (data.move === 'request') {
      for (const [id, c] of this.issued) if (c.until < Date.now()) this.issued.delete(id);
      if (this.issued.size >= 16) return;
      const nonce = crypto.randomUUID();
      this.issued.set(uuid, {nonce, until: Date.now() + 15000});
      if (!send({move:'challenge', nonce}, uuid)) this.issued.delete(uuid);
    } else if (data.move === 'received' && 'nonce' in data) {
      const p = this.pending;
      if (!p || p.uuid !== uuid || p.nonce !== data.nonce) return;
      this.pending = undefined;
      // The session may have ended while the other device checked the offer.
      if (p.until < Date.now() || p.state !== this.seat.handover?.()) {
        send({move:'cancelled', nonce:p.nonce}, uuid);
        return;
      }
      if (!send({move:'released', nonce:p.nonce}, uuid)) return;
      this.released = true;
      release();
    } else if (data.move === 'confirm' && 'signature' in data && signature(data.signature)) {
      const c = this.issued.get(uuid);
      if (!c || c.until < Date.now()) return;
      this.issued.delete(uuid);
      const ok = await verifyHolder(this.seat.publicKey, value(c.nonce), data.signature);
      if (!ok || this.released || c.until < Date.now()) return;
      const state = this.seat.handover?.();
      if (this.seat.handover && state === undefined) return;
      const signed = state === undefined ? undefined : await signChallenge(this.seat.secret, handed(c.nonce, state));
      if (this.released || c.until < Date.now()) return;
      const offer = {nonce:c.nonce, ...(signed ? {state, signature:signed} : {})};
      this.pending = {uuid, ...c, state};
      if (!send({move:'ready', ...offer}, uuid)) this.pending = undefined;
    }
  }

  async confirm(data: unknown) {
    if (!data || typeof data !== 'object' || !('move' in data) || data.move !== 'challenge' ||
        !('nonce' in data) || !token(data.nonce)) return;
    return {move:'confirm', nonce:data.nonce, signature:await signChallenge(this.seat.secret, value(data.nonce))};
  }

  /** Check the intended game before a receipt lets the original host leave. */
  accept(state: string | undefined): Handover | 'player' | undefined {
    if (!this.seat.gameId) return !this.seat.handover && state === undefined ? 'player' : undefined;
    const record = state && readHandover(state, this.seat.gameId);
    if (!record || (record.startedAt !== null && this.seat.canResume?.(record.startedAt) === false)) return;
    return record;
  }

  /** The state signed for this exchange with the same key. */
  async handedOver(data: unknown, nonce: string): Promise<string | undefined> {
    if (!data || typeof data !== 'object' || !('state' in data) || typeof data.state !== 'string' || data.state.length > 2000 ||
        !('signature' in data) || !signature(data.signature)) return;
    return await verifyHolder(this.seat.publicKey, handed(nonce, data.state), data.signature) ? data.state : undefined;
  }
}

interface RequestIO {
  send: Send;
  close(): void;
  changed(): void;
  released(state: Handover | 'player'): void;
  claim(): Promise<unknown>;
  uuid(): string | null;
}

type Proof = { nonce: string; uuid: string };
type Attempt =
  | { phase: 'asking' | 'released' | 'closed' }
  | ({ phase: 'confirming' } & Proof)
  | ({ phase: 'waiting' | 'retry' | 'claiming'; state: Handover | 'player'; until: number } & Proof);

/** The request owns its deadline and UI status, including a lost final release. */
export class SeatRequest {
  private step: Attempt = { phase: 'asking' };
  private timer = setTimeout(() => {
    if (this.step.phase !== 'waiting' || this.step.state === 'player') return this.fail();
    this.step.phase = 'retry';
    this.timer = setTimeout(() => this.fail(), 45000);
    this.io.changed();
  }, 12000);

  constructor(private seat: SeatSwitch, private io: RequestIO) {}

  get canRecover() { return this.step.phase === 'retry'; }
  get status() { return this.canRecover || this.step.phase === 'closed' ? 'retry' : 'switching'; }
  get asking() { return this.step.phase === 'asking'; }

  close() {
    const { phase } = this.step;
    this.step = { phase: 'closed' };
    clearTimeout(this.timer);
    if (phase !== 'closed' && phase !== 'released') this.io.close();
  }

  fail() {
    if (this.step.phase === 'closed' || this.step.phase === 'released') return;
    this.close();
    this.io.changed();
  }

  open(uuid: string) {
    if (!this.asking) return;
    try {
      if (!this.io.send({move:'request'}, uuid)) this.fail();
    } catch { this.fail(); }
  }

  async message(data: unknown, uuid: string) {
    if (!data || typeof data !== 'object' || !('move' in data)) return;
    const step = this.step;
    if (step.phase === 'asking') {
      const answer = await this.seat.confirm(data);
      if (step !== this.step || !answer) return;
      this.step = {phase:'confirming', nonce:answer.nonce, uuid};
      if (!this.io.send(answer, uuid)) this.fail();
      return;
    }
    if (!('nonce' in step) || uuid !== step.uuid || !('nonce' in data) || data.nonce !== step.nonce) return;
    if (data.move === 'cancelled') return this.fail();
    if (step.phase !== 'confirming') {
      if (step.phase === 'waiting' && data.move === 'released') this.finish(step.state);
      return;
    }
    if (data.move !== 'ready') return;
    const raw = await this.seat.handedOver(data, step.nonce);
    if (step !== this.step) return;
    const state = this.seat.accept(raw);
    if (!state || (raw === undefined && 'state' in data)) return this.fail();
    this.step = {...step, phase:'waiting', state, until:Date.now() + 60000};
    if (!this.io.send({move:'received', nonce:step.nonce}, uuid)) this.fail();
  }

  // A queued receipt proves neither delivery nor that the publisher left.
  // Only the server's announcement on the other connection proves ownership.
  async recover() {
    if (this.step.phase !== 'retry') return;
    if (this.step.until < Date.now()) return this.fail();
    this.step.phase = 'claiming';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail(), 12000);
    this.io.changed();
    try { await this.io.claim(); } catch { this.fail(); }
  }

  publisher(uuid?: string) {
    const step = this.step;
    if (!('state' in step)) return;
    if (step.phase === 'claiming' && uuid && uuid === this.io.uuid() && step.until >= Date.now()) {
      this.finish(step.state);
    } else this.fail();
  }

  private finish(state: Handover | 'player') {
    this.step = { phase: 'released' };
    clearTimeout(this.timer);
    this.io.close();
    // A GM must persist the offer before a reload. Only the player republishes here.
    if (state === 'player') this.timer = setTimeout(() => this.io.released(state), RELEASE_MS);
    else this.io.released(state);
  }
}
