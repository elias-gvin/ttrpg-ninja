import { randomId } from '../protocol/link';
import { make, type AccessMsg, type GmProofMsg } from '../protocol/messages';
import { verifyGm } from './access';

/** Unanswered questions, one per two-second tick, before the page says so: half a minute. */
const SILENT_ASKS = 15;
/** After a refusal the page keeps asking, but slowly: the GM's page signs every answer. */
const REFUSED_EVERY = 5;

interface Options { room: string; gmId: string; id: string; pin: string }
interface IO {
  /** True when a channel took the question. */
  send(msg: AccessMsg, uuid: string): boolean;
  /** `trusts` or `refused` now answers differently. */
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
  /** `sent` counts questions a channel took, `ticks` the ticks since the first one. */
  private asked?: { uuid: string; nonce: string; sent: number; ticks: number };
  private _refused = false;

  constructor(private readonly opts: Options, private readonly io: IO) {}

  trusts(uuid: string): boolean { return this.trusted === uuid; }
  /**
   * The connection under the GM's ID answered with another key, or took SILENT_ASKS
   * questions without an answer. Either this link is out of date or that page is not the GM's.
   */
  get refused(): boolean { return this._refused; }
  private refuse(refused: boolean): void {
    if (this._refused === refused) return;
    this._refused = refused;
    this.io.changed();
  }

  /** Call on every tick with the connection that currently holds the GM's stream ID. */
  tick(uuid: string | undefined): void {
    if (uuid && uuid === this.trusted) return;
    this.trusted = undefined;
    if (this.asked?.uuid !== uuid) {
      this.asked = uuid ? { uuid, nonce: randomId(24), sent: 0, ticks: 0 } : undefined;
      this.refuse(false);
    }
    const asked = this.asked;
    if (!asked) return;
    if (asked.sent >= SILENT_ASKS) this.refuse(true);
    // Asked on every tick: a question can go out before the data channel is open.
    // Like SeatPeers, a nonce is used for three ticks at most.
    if (asked.ticks++ % (this._refused ? REFUSED_EVERY : 1)) return;
    if (asked.sent && asked.sent % 3 === 0) asked.nonce = randomId(24);
    if (this.io.send(make<AccessMsg>(this.opts.id, { t: 'challenge', nonce: asked.nonce }), asked.uuid)) asked.sent++;
  }

  async receive(msg: GmProofMsg, uuid: string): Promise<void> {
    const asked = this.asked;
    const { room, gmId, id, pin } = this.opts;
    if (!asked || asked.uuid !== uuid || asked.nonce !== msg.nonce || msg.from !== gmId) return;
    const genuine = await verifyGm(pin, room, gmId, id, asked.nonce, msg.signature);
    if (this.asked !== asked) return;
    if (!genuine) return this.refuse(true);
    this.trusted = uuid;
    this.asked = undefined;
    this._refused = false;
    this.io.changed();
  }
}
