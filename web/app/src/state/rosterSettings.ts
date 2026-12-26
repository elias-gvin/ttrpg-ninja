import { features } from '../config';
import type { RosterSettings } from '../protocol/messages';
import { priority } from '../rtc/bandwidth';
import { audioQuality } from '../rtc/quality';
import type { Game } from './game';

/** Explicit public fields only, in a stable order for comparing broadcasts.
 * Saving the log is decided at Start, even if the game file changes later. */
export function rosterSettings(game: Game, saveLog: boolean): RosterSettings {
  const { theme, themeCustom, quality } = game;
  const audio = audioQuality(game.audioQuality);
  return {
    ...(theme && { theme }),
    ...(theme && themeCustom && { custom: { accent: themeCustom.accent, tint: themeCustom.tint } }),
    ...(game.bigAvatars && { big: true }),
    ...(quality && { quality }),
    ...(audio !== 'auto' && { audioQuality: audio }),
    ...(features.adaptiveBitrate && { priority: priority(game.priority) }),
    ...(game.recQuality && { recQuality: game.recQuality }),
    ...(game.showPrivate && { showPrivate: true }),
    ...(!saveLog && { noLog: true }),
    ...(saveLog && game.logSpectators && { logSpectators: true }),
  };
}
