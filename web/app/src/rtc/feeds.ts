import { randomId } from '../protocol/link';

/** The second streams a person can send next to the camera and microphone. */
export type FeedKind = 'screen' | 'music';

const TOKEN = 10;

/**
 * The stream ID of one screen share or one music stream. It is new and unguessable each
 * time, and viewers fetch exactly the ID that the sharer's own page announced. A fixed
 * name could be taken beforehand by anyone in the room, who would then be shown in the
 * sharer's place.
 */
export function feedId(personId: string, kind: FeedKind): string {
  return `${personId}_${randomId(TOKEN)}_${kind}`;
}

/** Whether `id` is such a stream of this person. */
export function isFeed(id: unknown, personId: string, kind: FeedKind): id is string {
  if (typeof id !== 'string' || !id.startsWith(personId + '_') || !id.endsWith('_' + kind)) return false;
  return new RegExp(`^[a-z0-9]{${TOKEN}}$`).test(id.slice(personId.length + 1, -kind.length - 1));
}

/** Whether a stream ID is a person's screen or music, not the person. */
export const isAnyFeed = (id: string): boolean => id.endsWith('_screen') || id.endsWith('_music');
