import { randomId } from '../protocol/link';
import { make, type AccessMsg, type GmProofMsg } from '../protocol/messages';
import { verifyGm } from './access';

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
  private asked?: { uuid: string; nonce: string; tick: number };
  private ticks = 0;
  /** The connection under the GM's ID answered with another key. A new link is needed. */
  refused = false;

  constructor(private readonly opts: Options, private readonly io: IO) {}

  trusts(uuid: string): boolean { return this.trusted === uuid; }

  /** Call on every tick with the connection that currently holds the GM's stream ID. */
  tick(uuid: string | undefined): void {
    this.ticks++;
    if (uuid && uuid === this.trusted) return;
    this.trusted = undefined;
    if (this.asked?.uuid !== uuid && this.refused) {
      this.refused = false;
      this.io.changed();
    }
    if (!uuid) return void (this.asked = undefined);
    // Ask again now and then: the first question may have gone out before the channel opened.
    if (this.asked?.uuid === uuid && this.ticks - this.asked.tick < 3) return;
    this.asked = { uuid, nonce: randomId(24), tick: this.ticks };
    this.io.send(make<AccessMsg>(this.opts.id, { t: 'challenge', nonce: this.asked.nonce }), uuid);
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
