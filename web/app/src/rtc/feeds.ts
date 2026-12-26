import { randomId } from '../protocol/link';

/** The second streams a person can send next to the camera and microphone. */
export type FeedKind = 'screen' | 'music';
export const FEED_KINDS: FeedKind[] = ['screen', 'music'];

const NAME = 10;
const TOKEN = 20;

/**
 * The stream ID of one screen share or one music stream, new each time. The name only
 * says what to fetch. It proves nothing: any page in the room can send tracks under any
 * name. Which connection is believed is decided by FeedGate.
 */
export function feedId(personId: string, kind: FeedKind): string {
  return `${personId}_${randomId(NAME)}_${kind}`;
}

/** Whether `id` is such a stream of this person. */
export function isFeed(id: unknown, personId: string, kind: FeedKind): id is string {
  if (typeof id !== 'string' || !id.startsWith(personId + '_') || !id.endsWith('_' + kind)) return false;
  return new RegExp(`^[a-z0-9]{${NAME}}$`).test(id.slice(personId.length + 1, -kind.length - 1));
}

/** Whether a stream ID is a person's screen or music, not the person. */
export const isAnyFeed = (id: string): boolean => id.endsWith('_screen') || id.endsWith('_music');

/** What a sharing page tells each connection that opens its screen or music, on that connection. */
export const feedToken = (): string => randomId(TOKEN);
export const isFeedToken = (v: unknown): v is string => typeof v === 'string' && new RegExp(`^[a-z0-9]{${TOKEN}}$`).test(v);

const HELD = 8;

/**
 * The viewer's side of "whose screen is this". The sharing page gives every viewer its
 * own token twice: on the connection that carries the stream, and on the connection the
 * viewer already knows as that person (for the GM: after the key check). A stream is
 * shown only from the connection that said the token the person vouched for. Another
 * page in the room can send tracks under the same name, but it never learns this
 * viewer's token.
 */
export class FeedGate {
  /** Connection → the token it said on its own channel. */
  private said = new Map<string, string>();
  /** Kind → the token the sharing person's page vouched for. */
  private vouched = new Map<FeedKind, string>();
  /** Connection → tracks under a wanted name, kept until that connection is vouched for. */
  private held = new Map<string, { feed: string; tracks: MediaStreamTrack[] }>();

  /** A connection said its token on its own channel. */
  hear(uuid: string, token: string): void {
    this.said.set(uuid, token);
  }

  /** The sharing person's page vouched for the connection that says this token. */
  vouch(kind: FeedKind, token: string): void {
    this.vouched.set(kind, token);
  }

  /**
   * The connection to believe for this kind, once both halves arrived. A connection
   * already believed stays while it still says the token.
   */
  source(kind: FeedKind, believed: string | null): string | undefined {
    const token = this.vouched.get(kind);
    if (!token) return undefined;
    if (believed && this.said.get(believed) === token) return believed;
    for (const [uuid, said] of this.said) if (said === token) return uuid;
    return undefined;
  }

  /** Keep a track that came under a wanted name from a connection nobody vouched for yet. */
  hold(uuid: string, feed: string, track: MediaStreamTrack): void {
    let entry = this.held.get(uuid);
    if (!entry || entry.feed !== feed) {
      this.release(uuid);
      // Bounded: a page that sends many claims only pushes out the oldest.
      if (this.held.size >= HELD) this.release(this.held.keys().next().value!);
      this.held.set(uuid, entry = { feed, tracks: [] });
    }
    for (const old of entry.tracks) if (old.kind === track.kind) old.stop();
    entry.tracks = [...entry.tracks.filter(t => t.kind !== track.kind), track];
  }

  /** Hand over the tracks a connection that is now believed sent under this name. */
  take(uuid: string, feed: string): MediaStreamTrack[] {
    const entry = this.held.get(uuid);
    if (entry?.feed !== feed) return [];
    this.held.delete(uuid);
    return entry.tracks;
  }

  private release(uuid: string): void {
    for (const t of this.held.get(uuid)?.tracks ?? []) t.stop();
    this.held.delete(uuid);
  }

  /** The stream of this kind is no longer wanted under this name. */
  forget(kind: FeedKind, feed: string | null): void {
    this.vouched.delete(kind);
    for (const [uuid, entry] of this.held) if (entry.feed === feed) this.release(uuid);
  }

  /** A connection closed. */
  gone(uuid: string): void {
    this.said.delete(uuid);
    this.release(uuid);
  }

  reset(): void {
    for (const uuid of [...this.held.keys()]) this.release(uuid);
    this.said.clear();
    this.vouched.clear();
  }
}
