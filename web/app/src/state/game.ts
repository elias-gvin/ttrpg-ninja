// A game as it is saved in the GM's storage folder, and the rules for who may join it.
// Pure data and functions; no browser APIs, so everything here is unit-tested.

import type { GameAccess } from './access';
import { buildLink, randomId, type JoinLink, type RecChoices } from '../protocol/link';
import type { AudioQuality, Quality, RecordingQuality } from '../rtc/quality';
import { isHex } from '../ui/colors';

/**
 * Version of the file layout in the storage folder. Raised on any change older code
 * cannot read. Why it exists (GM, 2026-12-16): so future breaking changes can be
 * detected and old games upgraded instead of corrupted (PRD §5.10).
 */
export const FORMAT_VERSION = 1;

/** What the GM may choose per game. By default each seat gets 100 MB. */
export interface BackupSettings { off?: true; megabytes?: number }
export const BACKUP_MEGABYTES = [50, 100, 250, 500, 1000];
/** A game file edited by hand keeps only choices the app offers. */
export function cleanBackupSettings(s: unknown): BackupSettings | undefined {
  if (!s || typeof s !== 'object') return undefined;
  const { off, megabytes } = s as BackupSettings;
  const out: BackupSettings = {};
  if (off === true) out.off = true;
  if (BACKUP_MEGABYTES.includes(megabytes ?? 0)) out.megabytes = megabytes;
  return Object.keys(out).length ? out : undefined;
}

export interface Player {
  /** Fixed ID; also the player's stream ID, so OBS and the GM address them the same way every session. */
  id: string;
  /** Secret in the personal link. "New link" changes it, which stops the old link. */
  key: string;
  name: string;
  /** ISO time the player was last let into a session. */
  lastSeen?: string;
}

/**
 * A link several people can share. Every game has exactly two (GM, 2026-12-16): one for
 * guest players and one for spectators. They work until the GM makes a new one. A third,
 * 'rec', is the key of the recording links (N2): those are spectator links underneath,
 * with their own key so that replacing a leaked spectator link does not break OBS.
 */
export interface GuestLink {
  /** 'guest', 'watch' or 'rec'. */
  id: string;
  key: string;
  /** player: talks and is seen, named "Name (Guest)". watch: a spectator, watches and can use spectator chat. */
  role: 'player' | 'watch';
}

export interface Game {
  /** Optional for existing games until the first writable open. Never send this object. */
  access?: GameAccess;
  formatVersion: number;
  /** Folder name inside the storage folder. */
  id: string;
  name: string;
  room: string;
  password: string;
  /** The GM's stream ID. Player links carry it, so pages know whose word counts. */
  gmId: string;
  /** How the GM is shown in this game; a GM may go by another name in each game. */
  gmName?: string;
  /** The GM's picture for when the camera is off (a small data URL). */
  gmAvatar?: string;
  /**
   * The theme the GM set for everyone at this table (GM, 2026-12-17, OPEN-QUESTIONS 64).
   * Absent: each person keeps the theme of their own device.
   */
  theme?: 'dark' | 'light';
  /**
   * The GM's custom theme (N7): with `theme` as its base, an accent colour and a background
   * tint, both "#rrggbb". Absent: the plain dark or light theme (or none).
   */
  themeCustom?: { accent: string; tint: string };
  /**
   * Being tried (GM, 2026-12-17, not decided): with the camera off a person's picture
   * fills most of their tile instead of a small circle.
   */
  bigAvatars?: boolean;
  priority?: import('../rtc/bandwidth').Priority;
  /** Backups of the players' files in this game's folder (F17). By default each seat gets 100 MB. */
  backup?: BackupSettings;
  /** Per-viewer video and call audio limits. Older games use Auto for both. */
  quality?: Exclude<Quality, 'auto'>;
  audioQuality?: Exclude<AudioQuality, 'auto'>;
  /**
   * The picture recording links get (GM, 2026-12-18). Absent: the best every camera can
   * send, whatever the call quality. 'call': the same as everyone at the table gets, for
   * when upload is short (every recording link is one more viewer of every camera).
   */
  recQuality?: Exclude<RecordingQuality, 'best'>;
  /**
   * "Save full game log" (N3, GM item 69): false = nothing of a session is written to the
   * folder, no log and no chat pictures. Absent (older game files too) = saved. Read when
   * a session starts; a change during a session counts from the next one.
   */
  saveLog?: false;
  logSpectators?: true;
  approveGuests?: true;
  /**
   * "Show me private messages" (N9, left open in M3): the GM's chat also shows messages
   * between players, those sent while this is on. Every page is told. Absent: off.
   */
  showPrivate?: true;
  players: Player[];
  guestLinks: GuestLink[];
  createdAt: string;
  /**
   * When this game was found on disk without its key and got a new one. Links sent with
   * the earlier key do not accept this page as the GM, so the GM is told until dismissed.
   */
  rekeyed?: string;
}

/** Folder-safe name: letters and digits of any alphabet, the rest becomes "-". */
export function slug(name: string): string {
  const s = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return (s || 'game').slice(0, 40);
}

export function newGame(name: string, now = new Date()): Game {
  return {
    formatVersion: FORMAT_VERSION,
    id: `${slug(name)}-${randomId(4)}`,
    name: name.trim(),
    room: 'table_' + randomId(10),
    password: randomId(12),
    gmId: 'gm_' + randomId(8),
    showPrivate: true,
    players: [],
    guestLinks: commonLinks([]),
    createdAt: now.toISOString(),
  };
}

export function newPlayer(name: string): Player {
  return { id: 'p_' + randomId(8), key: randomId(12), name: name.trim() };
}

/** The shared links of a game (and the recording key); keys of links that already exist are kept. */
export function commonLinks(existing: readonly GuestLink[]): GuestLink[] {
  const key = (id: string) => existing.find((g) => g.id === id)?.key ?? randomId(12);
  return [
    { id: 'guest', key: key('guest'), role: 'player' },
    { id: 'watch', key: key('watch'), role: 'watch' },
    { id: 'rec', key: key('rec'), role: 'watch' },
  ];
}
/** The guest link ID of recording pages. */
export const REC = 'rec';
/**
 * A game read from a game.json that came from another machine (G27). Throws when the text
 * is not a game of this app. The ID becomes a folder name, so it is checked as one.
 */
export function gameFromFile(text: string): Game {
  const text_ = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200;
  let g: Game | null = null;
  try { g = JSON.parse(text) as Game; } catch { /* not JSON */ }
  const good = !!g && typeof g === 'object' && Number.isSafeInteger(g.formatVersion)
    && typeof g.id === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}-]{0,59}$/u.test(g.id)
    && [g.name, g.room, g.password, g.gmId, g.createdAt].every(text_)
    && Array.isArray(g.players) && g.players.every(p => p && [p.id, p.key].every(text_) && typeof p.name === 'string')
    && (g.guestLinks === undefined || Array.isArray(g.guestLinks));
  if (!good) throw new Error('This file is not a game.json of this app.');
  return g!;
}

/** Whether sessions of this game write their log (absent = yes). */
export const savesLog = (game: Pick<Game, 'saveLog'>): boolean => game.saveLog !== false;
/** Brings a game read from disk to the current shape. */
export function normalize(game: Game): Game {
  const out = { ...game, guestLinks: commonLinks(game.guestLinks ?? []) };
  // A custom theme edited by hand into something that is not two "#rrggbb" colours is dropped.
  const c = out.themeCustom;
  if (c !== undefined && !(isHex(c?.accent) && isHex(c?.tint))) delete out.themeCustom;
  const backup = cleanBackupSettings(out.backup);
  if (backup) out.backup = backup;
  else delete out.backup;
  return out;
}
/**
 * Whether normalize() changed the shared links of a game read from disk, so the file must
 * be saved once: a new key that is not saved is a different key after every reload, and
 * links handed out (the OBS page's above all) would stop working. Compares the links
 * themselves, not a fixed list, so a game already in the current shape is not rewritten.
 */
export function linksChanged(read: Pick<Game, 'guestLinks'>, current: Pick<Game, 'guestLinks'>): boolean {
  const shape = (links: readonly GuestLink[] | undefined) =>
    JSON.stringify((links ?? []).map((g) => [g.id, g.key, g.role]));
  return shape(read.guestLinks) !== shape(current.guestLinks);
}
/**
 * "Reset all links": a new room secret and new keys for everyone, so every link handed
 * out before stops working at once. The room secret is the `pass` part of the links.
 * The GM never sees or types it (GM, 2026-12-16: games should not need a password);
 * it exists because the room's address on the signalling server is derived from it,
 * which makes this reset the hard stop even for someone with their own client.
 */
export function resetLinks(game: Game): Game {
  return {
    ...game,
    password: randomId(12),
    players: game.players.map((p) => ({ ...p, key: randomId(12) })),
    guestLinks: commonLinks([]),
  };
}
export function newGuestKey(game: Game, id: string): Game {
  return { ...game, guestLinks: game.guestLinks.map((g) => (g.id === id ? { ...g, key: randomId(12) } : g)) };
}
/** How a guest player is shown to everyone, so nobody takes them for a listed player. */
export const guestName = (name: string): string => `${name || 'Guest'} (Guest)`;

/** Every invitation names the GM and carries the GM's public key, so its page can check who answers as the GM. */
function common(game: Game): JoinLink {
  return { room: game.room, password: game.password, game: game.name, gm: game.gmId, pin: game.access?.pin };
}

export function playerLink(base: string, game: Game, p: Player): string {
  const proof = game.access?.rules.find(r => r.id === p.id && r.keyHash !== null);
  const seatSecret = game.access?.secrets[p.id];
  return buildLink(base, {
    ...common(game), id: p.id, key: p.key, name: p.name,
    ...(proof && seatSecret ? { proof, seatSecret } : {}),
  });
}

export function guestLink(base: string, game: Game, g: GuestLink): string {
  return buildLink(base, { ...common(game), guest: g.id, key: g.key, role: g.role === 'watch' ? 'watch' : undefined });
}

/**
 * A recording link for OBS (N2). Every choice gives a different link with the same key,
 * so the GM can add as many OBS sources as he likes; all die with "Reset all links".
 */
export function recordingLink(base: string, game: Game, rec: RecChoices): string {
  const g = game.guestLinks.find((x) => x.id === REC);
  return buildLink(base, { ...common(game), guest: REC, key: g?.key ?? '', role: 'watch', rec });
}

/** The link the GM's own page joins with. */
export function gmLink(game: Game, fallbackName: string): JoinLink {
  return { room: game.room, password: game.password, game: game.name, id: game.gmId, name: game.gmName || fallbackName };
}

export interface Hello {
  /** Stream ID of the page that asks to be let in. */
  from: string;
  key: string;
  name: string;
  /** Guest link ID, when the page came through a guest link. */
  guest?: string;
}

export type Admission =
  | { ok: true; name: string; role: 'player' | 'watch'; playerId?: string; rec?: true }
  | { ok: false; reason: 'link' | 'removed' };

/**
 * The GM's page decides who is let in. A personal link must match a player's ID and
 * current key. A guest link must exist and match its key. A kick only blocks the old connection.
 */
export function admit(game: Game, removed: Pick<ReadonlySet<string>, 'has'>, hello: Hello): Admission {
  if (removed.has(hello.from)) return { ok: false, reason: 'removed' };
  const name = hello.name.trim().slice(0, 40);
  if (hello.guest) {
    const g = game.guestLinks.find((x) => x.id === hello.guest && x.key === hello.key);
    // A guest's stream ID must not be a player's or the GM's.
    if (!g || hello.from === game.gmId || game.players.some((p) => p.id === hello.from)) {
      return { ok: false, reason: 'link' };
    }
    // The GM's page knows a recording page by its key, not by anything the page claims.
    if (g.id === REC) return { ok: true, name: 'Recording', role: 'watch', rec: true };
    return { ok: true, name: g.role === 'watch' ? name || 'Spectator ' + hello.from.slice(-4) : guestName(name.replace(/\s*\(Guest\)$/i, '')), role: g.role };
  }
  const p = game.players.find((x) => x.id === hello.from && x.key === hello.key);
  if (!p) return { ok: false, reason: 'link' };
  return { ok: true, name: name || p.name, role: 'player', playerId: p.id };
}


