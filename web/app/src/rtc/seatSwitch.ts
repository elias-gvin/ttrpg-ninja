import { signChallenge, verifyHolder } from '../state/access';

/**
 * What lets a second page take this page's place: a player's seat key, or the GM's key.
 * Both pages hold the secret; the page that leaves checks the other one against the public key.
 */
export interface SeatIdentity {
  publicKey: string;
  secret: string;
  /** What the page that takes over needs to carry on. Sent, signed, with the release. */
  handover?: () => string | undefined;
}

type Send = (data: object, uuid: string) => boolean;
const value = (nonce: string) => 'table/switch/1/' + nonce;
const handed = (nonce: string, state: string) => 'table/handover/1/' + nonce + '/' + state;
const token = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9-]{36}$/.test(x);
const signature = (x: unknown): x is string => typeof x === 'string' && x.length === 86;

// This channel is opened by a viewer which cannot publish under the occupied ID.
// Unlike a regular table message it cannot rely on a roster entry for the sender.
export class SeatSwitch {
  private issued = new Map<string, { nonce: string; until: number }>();
  private released = false;
  constructor(private seat: SeatIdentity) {}

  async receive(data: unknown, uuid: string, send: Send, release: () => void) {
    if (this.released || !data || typeof data !== 'object' || !('move' in data)) return;
    if (data.move === 'request') {
      for (const [id, c] of this.issued) if (c.until < Date.now()) this.issued.delete(id);
      if (this.issued.size >= 16) return;
      const nonce = crypto.randomUUID();
      this.issued.set(uuid, {nonce, until: Date.now() + 15000});
      send({move:'challenge', nonce}, uuid);
    } else if (data.move === 'confirm' && 'signature' in data && signature(data.signature)) {
      const c = this.issued.get(uuid);
      if (!c || c.until < Date.now()) return;
      this.issued.delete(uuid);
      const ok = await verifyHolder(this.seat.publicKey, value(c.nonce), data.signature);
      if (!ok || this.released || c.until < Date.now()) return;
      const state = this.seat.handover?.();
      const signed = state === undefined ? undefined : await signChallenge(this.seat.secret, handed(c.nonce, state));
      if (this.released) return;
      this.released = true;
      send({move:'released', nonce:c.nonce, ...(signed ? {state, signature:signed} : {})}, uuid);
      release();
    }
  }

  async confirm(data: unknown) {
    if (!data || typeof data !== 'object' || !('move' in data) || data.move !== 'challenge' ||
        !('nonce' in data) || !token(data.nonce)) return;
    return {move:'confirm', nonce:data.nonce, signature:await signChallenge(this.seat.secret, value(data.nonce))};
  }

  /** The state sent with a release, if the page that left signed it for this exchange with the same key. */
  async handedOver(data: unknown, nonce: string): Promise<string | undefined> {
    if (!data || typeof data !== 'object' || !('state' in data) || typeof data.state !== 'string' || data.state.length > 2000 ||
        !('signature' in data) || !signature(data.signature)) return;
    return await verifyHolder(this.seat.publicKey, handed(nonce, data.state), data.signature) ? data.state : undefined;
  }
}
