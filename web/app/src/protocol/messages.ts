// Every message the pages send each other over the peer-to-peer data channels.
// Nothing here ever goes through the signalling server (its usage rules, PRD §5.2).
//
// PROTOCOL is raised when a message changes in a way older pages cannot read, so that
// pages on different versions of the site can warn instead of failing silently
// (PRD §12, "version mismatch").

import { nowPlaying, type NowPlaying } from './nowPlaying';
import { isRecShow, type RecShow } from './link';
import { channelId } from '../rtc/relay';
import { isFeed, isFeedToken, type FeedKind } from '../rtc/feeds';
import { INK_CHUNK, INK_PARTS, validEdit, type Edit } from '../state/marks';
import { validBackup, type BackupBody } from '../state/backup';
import { validCapture, type CaptureBody } from '../state/capture';
import { validRule, type SeatRule } from '../state/access';
import { MAX_ROLL, MAX_TEXT, PART_CHARS, partsFor, validFile, validImage, validItem, type ChatFile, type ChatImage, type ChatItem } from '../state/chat';
import { priority, type Priority } from '../rtc/bandwidth';
import { audioQuality, isQuality, videoRequest, type AudioQuality, type VideoRequest, type Quality } from '../rtc/quality';
import { validAvatar } from '../ui/avatar';
import { LARGE_MAX_PARTS, validKey } from '../state/bigPicture';
import { isHex } from '../ui/colors';
import { MAX_BOARD_PARTS, validView, type BoardView } from '../state/board';
import { allowed, FILE_ERRORS, kindOf, MAX_LISTED, MAX_PICTURE_BYTES, sentMax, validEntry, validName, type FileEntry, type FileError } from '../state/files';

// 5 (N4): a chat message can be a file. A page from before would drop a whole batch of
// chat messages with one in it, so it is told to reload instead.
// 6 (N10): the board. A page from before would show an empty middle while the GM thinks
// everyone sees the board, so it is told to reload instead.
// 7 (N11): files and notes. An older GM page would drop every file request, and the player's
// files panel would wait in vain with no hint to reload, so pages are told to reload instead.
// 8: seat files are local. Only legacy imports use the GM's file service.
// 9: presence and an active session are independent. Never interpret idle as live play.
// 11: the archive feed carries versioned music observations instead of inferred replays.
// 12: a page whose invitation carries the GM's key greets the GM only after the GM's page proved it.
//     An older GM page would never answer, and the player would wait with no hint to reload.
//     The roster also names the streams of the GM's screen and music, and the GM's page vouches
//     for the connections that carry them. An older page would show neither.
//     A sent file waits for the receiver's answer, and files are backed up to the GM only.
export const PROTOCOL = 12;

interface Base {
  /** Marks the message as ours; other SDK traffic on the channel is ignored. */
  app: 'table';
  v: number;
  /** Stream ID of the sender. */
  from: string;
}

/** Microphone and camera state, so others can show the avatar and the muted badge. */
export interface MediaMsg extends Base {
  t: 'media'; mic: boolean; cam: boolean; name: string;
  /** Small picture as a data URL, shown when the camera is off. */ avatar?: string;
  /**
   * This page has a large version of that picture, with this key (2026-12-19): a page that
   * draws the tile big asks for it with "pget". An older page ignores it and shows the small one.
   */
  pic?: string;
  /** ☕ Away (N5): the person stepped away; every page shows it on their tile. */
  away?: true;
}
/** "I am leaving": lets others drop the tile at once instead of after a timeout. */
export interface ByeMsg extends Base { t: 'bye' }
/** Heartbeat, so a vanished peer is noticed in seconds. */
export interface PingMsg extends Base { t: 'ping' }

/** Player to GM only: "let me in", with the secret from the link. */
export interface HelloMsg extends Base {
  t: 'hello'; visit?: string; resume?: number; key: string; name: string; guest?: string; chatReceipts?: true;
  /** Display only. The recording key still determines admission. */
  show?: RecShow;
  who?: string;
}
export interface RosterEntry {
  id: string; name: string; role: 'player' | 'watch';
  /** A recording page (OBS): a spectator nobody sees or counts, sent the recording quality. */
  rec?: true;
  liveVideo?: VideoRequest;
  guest?: true;
}
/** Public game settings carried with a roster. Omitted switches restore defaults. */
export interface RosterSettings {
  logSpectators?: true;
  /** The theme the GM set for everyone in this game; absent: each person's own. */
  theme?: 'dark' | 'light';
  /**
   * The GM's custom theme over that base (N7): accent colour and background tint, each
   * exactly "#rrggbb". An older page ignores it and still gets the base theme.
   */
  custom?: { accent: string; tint: string };
  /** The GM switched on big pictures for tiles whose camera is off. */
  big?: boolean;
  /** Room quality set by the GM. Omitted values restore Auto. */
  quality?: Exclude<Quality, 'auto'>;
  audioQuality?: Exclude<AudioQuality, 'auto'>;
  /** Recording pages get the call's quality, not the fixed recording quality (GM, 2026-12-18). An older page ignores it and sends them the best. */
  recCall?: true;
  /** Fixed lower presets. Keep the existing recCall flag for older peers. */
  recQuality?: 'balanced' | 'low';
  priority?: Priority;
  /** The GM reads private messages between players (N9): every chat says so. */
  showPrivate?: true;
  /** This session writes no log (the GM's "Save full game log" was off when it started, N3). */
  noLog?: true;
}

/** GM to everyone: who is at the table, and when the session started. */
export interface RosterMsg extends Base, RosterSettings {
  /** Only request receipts from pages that advertise them. */
  chatReceipts?: true;
  t: 'roster'; startedAt: number | null; closed?: number; closedAt?: number; gmName: string; people: RosterEntry[];
  /** The GM is sharing a screen: fetch the stream `screenFeed` and show it. */
  screen?: boolean;
  /** The stream ID of this screen share (rtc/feeds.ts). Always with `screen`. */
  screenFeed?: string;
  relay?: string;
  /** The GM shows the board (N10): ask for it with "bget" and show it in the middle. Never with `screen`. */
  board?: true;
  /** A placeholder only. Older viewers see no board and cannot subscribe. */
  boardHidden?: true;
  /** Changes on reveal so even a viewer that missed the pause requests a full scene. */
  boardId?: string;
  ink?: string;
  /** The GM sends music (N12): fetch the stream `musicFeed` and play it. */
  music?: true;
  /** The stream ID of this music (rtc/feeds.ts). Always with `music`. */
  musicFeed?: string;
  musicId?: string;
  trackRevision?: number;
}
export interface TrackRequest extends Base { t: 'trackGet' }
export interface TrackMsg extends Base {
  t: 'track';
  source: string;
  revision: number;
  /** Absent clears the previous details without stopping playback. */
  track?: NowPlaying;
}
/** GM to one page: not let in (stale link), or disconnected by the GM. */
export interface ApprovalMsg extends Base { t: 'approval'; waiting: boolean }
export interface DeniedMsg extends Base { t: 'denied'; reason: 'link' | 'removed' | 'declined' }
/** GM to everyone: the session is over. */
export interface EndMsg extends Base { t: 'end'; startedAt: number; at: number }
/** A seat proves its own invite. Only public, GM-signed grants are forwarded. */
export type AccessMsg = Base & (
  | { t: 'challenge'; nonce: string }
  | { t: 'proof'; nonce: string; signature: string; rule: SeatRule; name: string }
  | { t: 'rules'; rules: SeatRule[] }
);
/** The GM's answer to a challenge: the nonce signed by the key that invitations carry. */
export interface GmProofMsg extends Base { t: 'gmProof'; nonce: string; signature: string }
/** The GM's page vouches for the connection that carries its screen or music: that connection said this token (rtc/feeds.ts). */
export interface FeedMsg extends Base { t: 'feed'; kind: FeedKind; token: string }
export interface TableState { startedAt: number | null; closed: number; gmAt: number }
export interface PresenceMsg extends Base, TableState { t: 'presence'; name: string; chatReceipts?: true }
/** Period is the session start time, or the negative of the last session ID between games. */
export interface TableChatMsg extends Base { t: 'tableChat'; period: number; items: ChatItem[]; history?: true; receipt?: number }
/** Acknowledges one already filtered batch on this connection, never a request to roll. */
export interface ChatAckMsg extends Base { t: 'chatAck'; period: number; receipt: number }
import { validRecord, type RecordLine } from '../state/archive';
export interface ArchiveMsg extends Base { t: 'archive'; line: RecordLine }
export interface DeleteMsg extends Base { t:'deleteChat'; period:number; id:string }
export interface SpectatorMsg extends Base {
  t: 'spectators'; period: number; text: string; includeGm: boolean; logged: boolean;
  post?: { id: string; from: string; name: string; at: number; deleted?:true };
}
/**
 * GM to everyone, or to one page (N5): play the bell. Pages act on it only when it comes
 * over the connection of the GM page that let them in. An older page ignores it as unknown.
 * `all` (optional, review of N5): the ring is for everyone, so the page's banner can say
 * "calling everyone back" rather than "calling you". Older pages ignore it.
 */
export interface RingMsg extends Base { t: 'ring'; all?: true }
/** GM to one page (N5): "turn your microphone off". The person can turn it on again. */
export interface MuteMsg extends Base { t: 'mute' | 'cameraOff' }

/**
 * To the GM only: a chat message, or a roll to make. "id" is the sender's own number for
 * it, so a message sent twice is shown once.
 */
export interface SayMsg extends Base {
  caption?: string;
  t: 'say'; period: number; id: string; to?: string; text?: string; roll?: string; blind?: boolean;
  /** A picture: this announces it, its pieces follow as "part" messages with the same id. */
  image?: ChatImage;
  /** A file that is not a picture (N4): announced like a picture, its pieces follow. */
  file?: ChatFile;
  /**
   * A private message whose sender's chat showed "the GM can read private messages" when
   * it was sent (N9). The GM's page shows it to the GM only when this is set and its own
   * setting was on when the message arrived, so a race can only keep a message private.
   */
  gmReads?: true;
}
/**
 * One piece of a picture or file, as base64 text. To the GM: a piece of the picture announced by
 * "say" with this id. From the GM: a piece of the picture of the chat message with this id.
 */
export interface PartMsg extends Base { t: 'part'; id: string; i: number; n: number; data: string }
/** To the GM only: "send me the picture of this chat message". */
export interface GetMsg extends Base { t: 'get'; id: string }
/**
 * GM to one page: "I cannot send the picture of this chat message" (unknown here, not
 * yours to see, or no longer kept, e.g. after a reload with the log off). A page from
 * before this message treats it as malformed and ignores it.
 */
export interface GoneMsg extends Base { t: 'gone'; id: string }
/**
 * GM to one page (N10): one piece of a board payload (changed elements, the whole scene, or
 * one picture on the board; see state/board.ts), as JSON text cut into pieces.
 */
export interface BoardMsg extends Base { t: 'board'; id: string; i: number; n: number; data: string }
/** GM to one page (N10): the part of the board the GM looks at, in board units (centre, width, height). */
export interface BoardViewMsg extends Base, BoardView { t: 'bview' }
/** To the GM only (N10): "send me the whole board, and its changes from now on". */
export interface BoardAckMsg extends Base { t: 'boardAck'; id: string }
export interface BoardGetMsg extends Base { t: 'bget' }
/** Sent only to permanent seats, including destinations currently offline. */
export interface SeatsMsg extends Base { t: 'seats'; seats: { id: string; name: string; uuid?: string }[] }
/** Import a previous file. The connection determines whose folder to read. */
export interface FileReqMsg extends Base {
  t: 'freq'; id: string; op: 'list' | 'read'; name?: string;
}
/** GM to one page (N11): the answer to "freq". After a read that went through, `entry.bytes` arrive as "fpart" pieces. */
export interface FileResMsg extends Base {
  t: 'fres'; id: string; ok: boolean; error?: FileError; files?: FileEntry[]; entry?: FileEntry;
  /** A list cut at MAX_LISTED: how many more files the folder has (optional; older pages ignore it). */
  more?: number;
}
/** One piece of a file's bytes, as base64 text (N11): from the GM during import. */
export interface FilePartMsg extends Base { t: 'fpart'; id: string; i: number; n: number; data: string }
/**
 * To one person's page (2026-12-19): "send me the large version of your picture", named by
 * the key from that page's "media" message. Any page may ask any other, peer to peer, as the
 * small picture goes to every page too. An older page drops it, and the small one stays.
 */
export interface PicGetMsg extends Base { t: 'pget'; key: string }
/** The answer to "pget": one piece of the large picture (a data URL cut into pieces). */
export interface PicPartMsg extends Base { t: 'ppart'; key: string; i: number; n: number; data: string }
/**
 * To one person's page (2026-12-19): "I draw your camera big" (on) or "small again" (off),
 * so that page keeps its full picture size in the copy for this page only. An older page
 * drops it, and its camera comes as before.
 */
export interface BigMsg extends Base { t: 'big'; on: boolean; receive?: VideoRequest }
/** GM to one page: messages and rolls this page may see (new ones, or the history). */
export interface ChatMsg extends Base { t: 'chat'; period: number; items: ChatItem[]; receipt?: number }

/** One directed handout. Only the receiver requests the next piece, and only after their yes. */
export type CopyBody =
  | { op: 'offer'; name: string; bytes: number }
  | { op: 'get'; i: number }
  | { op: 'part'; i: number; data: string }
  /** Not yet: Files are not set up, the save failed, or the receiver has not answered. */
  | { op: 'wait'; reason: 'setup' | 'save' | 'answer' }
  | { op: 'ack' }
  /** The receiver does not want this file. The sender stops offering it. */
  | { op: 'reject' };
export type CopyMsg = Base & { t: 'copy'; id: string } & CopyBody;

/** Backup to the GM (F17): between a permanent player's page and the GM's page only. */
export type BackupMsg = Base & { t: 'backup' } & BackupBody;
export type CaptureMsg = Base & { t: 'capture' } & CaptureBody;
export interface MarksMsg extends Base { t:'marks'; ink:string; i:number; n:number; data:string }
export interface InkRequest extends Base { t:'mget' }
export interface EditMsg extends Base { t:'mark'; scene:string; edit:Edit }
export interface RelayMsg extends Base { t:'relay'; channel:string; ready:boolean }
export type Msg = GmProofMsg | FeedMsg | TrackRequest | TrackMsg | DeleteMsg | InkRequest | RelayMsg | MarksMsg | EditMsg | CaptureMsg | BackupMsg | SpectatorMsg | ArchiveMsg | AccessMsg | PresenceMsg | TableChatMsg | ChatAckMsg | CopyMsg | MediaMsg | ByeMsg | PingMsg | HelloMsg | ApprovalMsg | SeatsMsg | RosterMsg | DeniedMsg | EndMsg | SayMsg | ChatMsg | PartMsg | GetMsg | GoneMsg | RingMsg | MuteMsg | BoardMsg | BoardViewMsg | BoardAckMsg | BoardGetMsg | FileReqMsg | FileResMsg | FilePartMsg | PicGetMsg | PicPartMsg | BigMsg;
type Body<M extends Msg> = M extends Msg ? Omit<M, 'app' | 'v' | 'from'> : never;

export function make<M extends Msg>(from: string, body: Body<M>): M {
  return { app: 'table', v: PROTOCOL, from, ...body } as M;
}

export type Parsed =
  | { ok: true; msg: Msg }
  | { ok: false; reason: 'not-ours' | 'newer-version' | 'older-version' | 'malformed' };

export function parse(data: unknown): Parsed {
  if (!data || typeof data !== 'object') return { ok: false, reason: 'not-ours' };
  const d = data as Record<string, unknown>;
  if (d.app !== 'table') return { ok: false, reason: 'not-ours' };
  if (typeof d.v !== 'number' || typeof d.from !== 'string' || typeof d.t !== 'string') {
    return { ok: false, reason: 'malformed' };
  }
  if (d.v < PROTOCOL) return { ok: false, reason: 'older-version' };
  if (d.v > PROTOCOL) return { ok: false, reason: 'newer-version' };
  const bad = { ok: false, reason: 'malformed' } as const;
  const time = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
  if ((d.t === 'chat' || d.t === 'tableChat') && d.receipt !== undefined && (!positive(d.receipt) || !positive(d.period))) return bad;
  if ((d.t === 'say' || d.t === 'chat') && !Number.isSafeInteger(d.period)) return bad;
  switch (d.t) {
    case 'relay':
      return channelId(d.channel) && typeof d.ready === 'boolean' ? {ok:true,msg:d as unknown as RelayMsg} : bad;
    case 'marks':
      return typeof d.ink === 'string' && d.ink.length <= 40 && positive(d.n) && d.n <= INK_PARTS
        && time(d.i) && d.i < d.n && typeof d.data === 'string' && d.data.length <= INK_CHUNK ? {ok:true, msg:d as unknown as MarksMsg} : bad;
    case 'mark':
      return typeof d.scene === 'string' && d.scene.length <= 80 && validEdit(d.edit as Edit)
        ? {ok:true, msg:d as unknown as EditMsg} : bad;
    case 'capture':
      return validCapture(d as unknown as CaptureBody) ? { ok: true, msg: d as unknown as CaptureMsg } : bad;
    case 'backup':
      return validBackup(d as unknown as BackupBody) ? { ok: true, msg: d as unknown as BackupMsg } : bad;
    case 'deleteChat':
      return Number.isSafeInteger(d.period) && typeof d.id === 'string' && d.id.length <= 120 ? {ok:true,msg:d as unknown as DeleteMsg} : bad;
    case 'spectators': {
      if (!positive(d.period) || typeof d.text !== 'string' || !d.text.trim() || d.text.length > MAX_TEXT ||
          typeof d.includeGm !== 'boolean' || typeof d.logged !== 'boolean') return bad;
      const p = d.post as SpectatorMsg['post'];
      if (p !== undefined && (!p || !positive(p.at) || ![p.id, p.from, p.name].every(v => typeof v === 'string' && v.length <= 120))) return bad;
      return { ok: true, msg: d as unknown as SpectatorMsg };
    }
    case 'archive':
      if (!validRecord(d.line) || JSON.stringify(d.line).length > 32_000) return bad;
      return { ok: true, msg: d as unknown as ArchiveMsg };
    case 'chatAck':
      if (!positive(d.period) || !positive(d.receipt)) return bad;
      return { ok: true, msg: d as unknown as ChatAckMsg };
    case 'feed':
      if ((d.kind !== 'screen' && d.kind !== 'music') || !isFeedToken(d.token)) return bad;
      return { ok: true, msg: d as unknown as FeedMsg };
    case 'gmProof':
      if (typeof d.nonce !== 'string' || !/^[a-z0-9]{24}$/.test(d.nonce)
        || typeof d.signature !== 'string' || d.signature.length !== 86) return bad;
      return { ok: true, msg: d as unknown as GmProofMsg };
    case 'challenge':
    case 'proof': {
      if (typeof d.nonce !== 'string' || !/^[a-z0-9]{24}$/.test(d.nonce)) return bad;
      if (d.t === 'proof' && (!validRule(d.rule) || d.rule.id !== d.from || typeof d.signature !== 'string'
        || d.signature.length !== 86 || typeof d.name !== 'string' || d.name.length > 120)) return bad;
      return { ok: true, msg: d as unknown as AccessMsg };
    }
    case 'rules':
      if (!Array.isArray(d.rules) || d.rules.length > 24 || !d.rules.every(validRule)) return bad;
      return { ok: true, msg: d as unknown as AccessMsg };
    case 'presence':
      if ((d.startedAt !== null && !time(d.startedAt)) || !time(d.closed) || !time(d.gmAt)
        || (typeof d.startedAt === 'number' && d.startedAt <= (d.closed as number))
        || typeof d.name !== 'string' || d.name.length > 120) return bad;
      return { ok: true, msg: d as unknown as PresenceMsg };
    case 'tableChat':
      if (!Number.isSafeInteger(d.period) || !Array.isArray(d.items) || !d.items.length || d.items.length > 100
        || (d.history !== undefined && d.history !== true)) return bad;
      // One bad line does not take the others with it.
      d.items = d.items.filter(validItem);
      if (!(d.items as unknown[]).length) return bad;
      return { ok: true, msg: d as unknown as TableChatMsg };
    case 'end':
      if (!time(d.startedAt) || !time(d.at)) return bad;
      return { ok: true, msg: d as unknown as EndMsg };
    case 'media':
      if (typeof d.mic !== 'boolean' || typeof d.cam !== 'boolean' || typeof d.name !== 'string') {
        return { ok: false, reason: 'malformed' };
      }
      // A picture that is too big or not an image is dropped; the rest still counts.
      if (d.avatar !== undefined && !validAvatar(d.avatar)) delete d.avatar;
      if (d.away !== true) delete d.away;
      if (d.pic !== undefined && (!validKey(d.pic) || d.avatar === undefined)) delete d.pic;
      return { ok: true, msg: d as unknown as MediaMsg };
    case 'ring':
      if (d.all !== true) delete d.all;
      return { ok: true, msg: d as unknown as RingMsg };
    case 'bye':
    case 'ping':
    case 'cameraOff':
    case 'mute':
    case 'trackGet':
    case 'mget':
    case 'bget':
      return { ok: true, msg: d as unknown as Msg };
    case 'approval':
      return typeof d.waiting === 'boolean' ? { ok: true, msg: d as unknown as ApprovalMsg } : bad;
    case 'hello':
      if (d.visit !== undefined && (typeof d.visit !== 'string' || d.visit.length !== 36)) return bad;
      if (d.resume !== undefined && !time(d.resume)) return bad;
      if (typeof d.key !== 'string' || typeof d.name !== 'string' || (d.guest !== undefined && typeof d.guest !== 'string')) {
        return { ok: false, reason: 'malformed' };
      }
      if (!isRecShow(d.show)) delete d.show;
      if (d.show !== 'person' || typeof d.who !== 'string' || !/^[a-zA-Z0-9_]{1,128}$/.test(d.who)) delete d.who;
      return { ok: true, msg: d as unknown as HelloMsg };
    case 'track':
      if (typeof d.source !== 'string' || d.source.length !== 36 || !positive(d.revision)) return bad;
      return { ok: true, msg: make<TrackMsg>(d.from, {
        t: 'track', source: d.source, revision: d.revision, track: nowPlaying(d.track),
      }) };
    case 'roster':
      if (typeof d.ink !== 'string' || d.ink.length > 40) delete d.ink; {
      const people = d.people;
      const good = Array.isArray(people) && people.every((p) =>
        p && typeof p === 'object' && typeof (p as RosterEntry).id === 'string'
        && typeof (p as RosterEntry).name === 'string'
        && ((p as RosterEntry).role === 'player' || (p as RosterEntry).role === 'watch'));
      if (!good || (d.startedAt !== null && !time(d.startedAt)) || (d.closed !== undefined && !time(d.closed))
        || (d.closedAt !== undefined && !time(d.closedAt)) || typeof d.gmName !== 'string') {
        return { ok: false, reason: 'malformed' };
      }
      if (d.startedAt === null && (d.screen || d.music || d.board || d.boardHidden)) return bad;
      if (typeof d.screen !== 'boolean') delete d.screen;
      // A screen or music without the name of its stream cannot be fetched.
      if (d.screen && !isFeed(d.screenFeed, d.from, 'screen')) return bad;
      if (d.music === true && !isFeed(d.musicFeed, d.from, 'music')) return bad;
      if (!d.screen) delete d.screenFeed;
      if (d.music !== true) delete d.musicFeed;
      if (d.theme !== 'dark' && d.theme !== 'light') delete d.theme;
      // Colours from another page go into the page's style: only two plain "#rrggbb" values.
      const c = d.custom as Record<string, unknown> | undefined;
      if (d.theme && c && typeof c === 'object' && isHex(c.accent) && isHex(c.tint)) d.custom = { accent: c.accent, tint: c.tint };
      else delete d.custom;
      if (d.big !== true) delete d.big;
      if (d.showPrivate !== true) delete d.showPrivate;
      if (d.noLog !== true) delete d.noLog;
      if (d.logSpectators !== true) delete d.logSpectators;
      if (!isQuality(d.quality) || d.quality === 'auto') delete d.quality;
      if (audioQuality(d.audioQuality) === 'auto') delete d.audioQuality;
      if (priority(d.priority) === 'proportional') delete d.priority;
      if (!channelId(d.relay)) delete d.relay;
      if (d.recCall !== true) delete d.recCall;
      if (d.recCall || (d.recQuality !== 'balanced' && d.recQuality !== 'low')) delete d.recQuality;
      if (d.boardHidden !== true || d.screen) delete d.boardHidden;
      if (d.board !== true || d.screen || d.boardHidden) delete d.board;
      if (!d.board || typeof d.boardId !== 'string' || d.boardId.length !== 36) delete d.boardId;
      if (d.music !== true) delete d.music;
      if (!d.music || typeof d.musicId !== 'string' || d.musicId.length !== 36) delete d.musicId;
      if (!d.musicId || !positive(d.trackRevision)) delete d.trackRevision;
      for (const p of people as Record<string, unknown>[]) {
        if (p.rec !== true) delete p.rec;
        if (!p.rec || !videoRequest(p.liveVideo)) delete p.liveVideo;
        if (p.guest !== true) delete p.guest;
      }
      return { ok: true, msg: d as unknown as RosterMsg };
    }
    case 'denied':
      if (d.reason !== 'link' && d.reason !== 'removed' && d.reason !== 'declined') return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as DeniedMsg };
    case 'say': {
      const text = typeof d.text === 'string' && d.text.length > 0 && d.text.length <= MAX_TEXT;
      const roll = typeof d.roll === 'string' && d.roll.length > 0 && d.roll.length <= MAX_ROLL;
      const image = d.image !== undefined;
      if (image && !validImage(d.image)) return { ok: false, reason: 'malformed' };
      const file = d.file !== undefined;
      if (file && !validFile(d.file)) return { ok: false, reason: 'malformed' };
      if (d.caption !== undefined && (!(image || file) || typeof d.caption !== 'string' || d.caption.length > MAX_TEXT))
        return { ok:false, reason:'malformed' };
      // Exactly one of: a text, a roll, a picture, a file.
      if (typeof d.id !== 'string' || d.id.length > 40 || [text, roll, image, file].filter(Boolean).length !== 1) return { ok: false, reason: 'malformed' };
      if ((d.to !== undefined && typeof d.to !== 'string') || (d.blind !== undefined && typeof d.blind !== 'boolean')) {
        return { ok: false, reason: 'malformed' };
      }
      if (d.gmReads !== true) delete d.gmReads;
      return { ok: true, msg: d as unknown as SayMsg };
    }
    case 'part': {
      const n = d.n;
      const i = d.i;
      const good = typeof d.id === 'string' && d.id.length <= 200
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= partsFor(4_000_000)
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      return good ? { ok: true, msg: d as unknown as PartMsg } : { ok: false, reason: 'malformed' };
    }
    case 'get':
      if (typeof d.id !== 'string' || d.id.length > 200) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as GetMsg };
    case 'gone':
      if (typeof d.id !== 'string' || d.id.length > 200) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as GoneMsg };
    case 'boardAck':
      return typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 40
        ? { ok: true, msg: d as unknown as BoardAckMsg } : bad;
    case 'board': {
      const n = d.n;
      const i = d.i;
      const good = typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 40
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_BOARD_PARTS
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      return good ? { ok: true, msg: d as unknown as BoardMsg } : { ok: false, reason: 'malformed' };
    }
    case 'bview':
      // Rebuilt, so nothing else rides along.
      if (!validView(d)) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'bview', x: d.x, y: d.y, w: d.w, h: d.h } as BoardViewMsg };
    case 'seats': {
      if (!Array.isArray(d.seats) || d.seats.length > 1000) return { ok: false, reason: 'malformed' };
      const seats: SeatsMsg['seats'] = [];
      for (const seat of d.seats) {
        if (typeof seat?.id !== 'string' || !/^p_[a-zA-Z0-9_-]{1,38}$/.test(seat.id)
          || typeof seat.name !== 'string' || seat.name.length > 256) return { ok: false, reason: 'malformed' };
        if (seat.uuid !== undefined && (typeof seat.uuid !== 'string' || seat.uuid.length > 128)) return { ok: false, reason: 'malformed' };
        seats.push({ id: seat.id, name: seat.name, ...(seat.uuid ? { uuid: seat.uuid } : {}) });
      }
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'seats', seats } };
    }
    case 'freq': {
      if (typeof d.id !== 'string' || !d.id.length || d.id.length > 40
        || (d.op !== 'list' && d.op !== 'read')) return { ok: false, reason: 'malformed' };
      const out: FileReqMsg = { app: 'table', v: d.v, from: d.from, t: 'freq', id: d.id, op: d.op };
      if (d.op === 'read') {
        if (!validName(d.name)) return { ok: false, reason: 'malformed' };
        out.name = d.name;
      }
      return { ok: true, msg: out };
    }
    case 'fres': {
      if (typeof d.id !== 'string' || d.id.length === 0 || d.id.length > 40 || typeof d.ok !== 'boolean') return { ok: false, reason: 'malformed' };
      const out: FileResMsg = { app: 'table', v: d.v, from: d.from, t: 'fres', id: d.id, ok: d.ok };
      if (!d.ok) {
        if (!FILE_ERRORS.includes(d.error as FileError)) return { ok: false, reason: 'malformed' };
        out.error = d.error as FileError;
      }
      if (d.files !== undefined) {
        if (!Array.isArray(d.files) || d.files.length > MAX_LISTED || !d.files.every(validEntry)) return { ok: false, reason: 'malformed' };
        out.files = (d.files as FileEntry[]).map((e) => ({ name: e.name, bytes: e.bytes, at: e.at }));
      }
      if (d.more !== undefined) {
        if (typeof d.more !== 'number' || !Number.isInteger(d.more) || d.more < 0) return { ok: false, reason: 'malformed' };
        out.more = d.more;
      }
      if (d.entry !== undefined) {
        if (!validEntry(d.entry)) return { ok: false, reason: 'malformed' };
        const e = d.entry;
        out.entry = { name: e.name, bytes: e.bytes, at: e.at };
      }
      return { ok: true, msg: out };
    }
    case 'copy': {
      const bad = { ok: false, reason: 'malformed' } as const;
      if (typeof d.id !== 'string' || !/^[a-z0-9]{20}$/.test(d.id)) return bad;
      const base = { app: 'table', v: d.v, from: d.from, t: 'copy', id: d.id } as const;
      if (d.op === 'wait' && (d.reason === 'setup' || d.reason === 'save' || d.reason === 'answer')) {
        return { ok: true, msg: { ...base, op: 'wait', reason: d.reason } };
      }
      if (d.op === 'ack' || d.op === 'reject') return { ok: true, msg: { ...base, op: d.op } };
      if (d.op === 'offer') {
        if (typeof d.name !== 'string' || !allowed(d.name, false) || typeof d.bytes !== 'number'
          || !Number.isInteger(d.bytes) || d.bytes < 0 || d.bytes > sentMax(kindOf(d.name)!)) return bad;
        return { ok: true, msg: { ...base, op: 'offer', name: d.name, bytes: d.bytes } };
      }
      if (typeof d.i !== 'number' || !Number.isInteger(d.i) || d.i < 0 || d.i >= partsFor(MAX_PICTURE_BYTES)) return bad;
      if (d.op === 'get') return { ok: true, msg: { ...base, op: 'get', i: d.i } };
      if (d.op !== 'part' || typeof d.data !== 'string' || !d.data.length || d.data.length > PART_CHARS
        || d.data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.data)) return bad;
      return { ok: true, msg: { ...base, op: 'part', i: d.i, data: d.data } };
    }
    case 'fpart': {
      const n = d.n;
      const i = d.i;
      const good = typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 40
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= partsFor(MAX_PICTURE_BYTES)
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      if (!good) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'fpart', id: d.id as string, i, n, data: d.data as string } as FilePartMsg };
    }
    case 'big':
      if (typeof d.on !== 'boolean') return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'big', on: d.on, ...(videoRequest(d.receive) ? {receive: d.receive} : {}) } as BigMsg };
    case 'pget':
      if (!validKey(d.key)) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'pget', key: d.key } as PicGetMsg };
    case 'ppart': {
      const n = d.n;
      const i = d.i;
      const good = validKey(d.key)
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= LARGE_MAX_PARTS
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      if (!good) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'ppart', key: d.key as string, i, n, data: d.data as string } as PicPartMsg };
    }
    case 'chat': {
      if (!Array.isArray(d.items)) return { ok: false, reason: 'malformed' };
      // One bad line does not take the others with it: a history batch holds up to 20.
      const lines = d.items.filter(validItem);
      if (d.items.length && !lines.length) return { ok: false, reason: 'malformed' };
      d.items = lines;
      return { ok: true, msg: d as unknown as ChatMsg };
    }
    default:
      return { ok: false, reason: 'malformed' };
  }
}
