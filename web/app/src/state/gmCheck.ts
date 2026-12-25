import { randomId } from '../protocol/link';
import { make, type AccessMsg, type GmProofMsg } from '../protocol/messages';
import { verifyGm } from './access';

/** Ticks of two seconds without an answer before the page says so: about half a minute. */
const SILENT_ASKS = 15;

interface Options { room: string; gmId: string; id: string; pin: string }
interface IO {
  send(msg: AccessMsg, uuid: string): void;
  /** The connection was accepted, or gave a wrong answer. */
  changed(): void;
}

/**
 * Every link names the GM's stream ID, and whoever joins first under that ID gets it.
 * A personal link also carries the GM's public key. A page with such a link treats a
 * connection as the GM's only after it signed this page's fresh nonce with that key.
 * The check is per connection: a GM who reloads proves the key again.
 */
export class GmCheck {
  private trusted?: string;
  private asked?: { uuid: string; nonce: string; times: number };
  /**
   * The connection under the GM's ID answered with another key, or did not answer for
   * SILENT_ASKS questions. Either this link is out of date or that page is not the GM's.
   */
  refused = false;

  constructor(private readonly opts: Options, private readonly io: IO) {}

  trusts(uuid: string): boolean { return this.trusted === uuid; }

  /** Call on every tick with the connection that currently holds the GM's stream ID. */
  tick(uuid: string | undefined): void {
    if (uuid && uuid === this.trusted) return;
    this.trusted = undefined;
    if (this.asked?.uuid !== uuid) {
      this.asked = uuid ? { uuid, nonce: randomId(24), times: 0 } : undefined;
      if (this.refused) {
        this.refused = false;
        this.io.changed();
      }
    }
    const asked = this.asked;
    if (!asked) return;
    // Asked on every tick: a question can go out before the data channel is open.
    // Like SeatPeers, a nonce is used for three ticks at most.
    if (asked.times && asked.times % 3 === 0) asked.nonce = randomId(24);
    this.io.send(make<AccessMsg>(this.opts.id, { t: 'challenge', nonce: asked.nonce }), asked.uuid);
    if (++asked.times === SILENT_ASKS && !this.refused) {
      this.refused = true;
      this.io.changed();
    }
  }

  async receive(msg: GmProofMsg, uuid: string): Promise<void> {
    const asked = this.asked;
    const { room, gmId, id, pin } = this.opts;
    if (!asked || asked.uuid !== uuid || asked.nonce !== msg.nonce || msg.from !== gmId) return;
    const genuine = await verifyGm(pin, room, gmId, id, asked.nonce, msg.signature);
    if (this.asked !== asked) return;
    if (genuine) {
      this.trusted = uuid;
      this.asked = undefined;
    }
    this.refused = !genuine;
    this.io.changed();
  }
}
