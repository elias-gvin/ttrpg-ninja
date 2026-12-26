import { MAX_ROLL, MAX_ROLL_DETAIL } from './dice';
import type { MusicEvent } from './musicTimeline';
// The chat: messages and dice rolls, and who is shown what.
//
// When the GM is present the GM sequences traffic and writes the session log.
// Authenticated permanent seats can also exchange text and public rolls directly.

export const MAX_TEXT = 2000;
export { MAX_ROLL };
/** Initial render window. Reveal and catch-up use the entire current session. */
export const CHAT_PAGE_SIZE = 300;

export interface Roll {
  /** What was asked for, for example "2d6+1". Absent when the GM rolled in secret. */
  expr?: string;
  /** Each die, for example "[3, 6]+1". Absent while the result is hidden from this page. */
  detail?: string;
  total?: number;
  /** Only the GM sees the result, until it is revealed. */
  blind?: boolean;
  revealed?: boolean;
}

/** Pictures the chat takes. No SVG: it can carry scripts. */
const imageExtensions = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'], ['image/gif', 'gif'],
]);
export const IMAGE_TYPES = [...imageExtensions.keys()];
export const imageExtension = (type: string) => imageExtensions.get(type);
/** The largest picture that is passed on. Stills are shrunk far below this before sending; a GIF goes as it is. */
export const MAX_IMAGE_BYTES = 3_200_000;
/** A picture travels in pieces of this many base64 characters; one data-channel message must stay small. */
export const PART_CHARS = 16_000;
const MAX_THUMB_CHARS = 30_000;

/** A picture in the chat. The message carries a small preview; the picture itself is fetched when someone opens it. */
export interface ChatImage {
  type: string;
  w: number;
  h: number;
  bytes: number;
  /** A small preview as a data URL. */
  thumb: string;
  /** File name under the game's media folder, on the GM's side. */
  file?: string;
}

/**
 * Any other file in the chat (N4), up to the same size as a picture. It is only ever
 * downloaded, never shown or opened by the page: an unknown file shown inside the page is
 * how a table gets attacked; a download leaves the choice to the person.
 */
export const MAX_FILE_BYTES = MAX_IMAGE_BYTES;
export const MAX_FILE_NAME = 120;
/** A file in the chat. Fetched in pieces, like a picture, when someone downloads it. */
export interface ChatFile {
  /** The name as the sender's file had it, made safe (safeFileName). */
  name: string;
  /** What the sender's browser said the file is; "application/octet-stream" when unknown. */
  type: string;
  bytes: number;
  /** File name under the game's media folder, on the GM's side. */
  file?: string;
}

const TYPE_RE = /^[A-Za-z0-9][\w.+-]{0,60}\/[\w.+-]{1,60}$/;
/** The file's type as sent: a plain "kind/subkind", else the type that means "just bytes". */
export function safeType(type: string): string {
  return TYPE_RE.test(type) ? type.toLowerCase() : 'application/octet-stream';
}

/**
 * A file name that is safe to show and to offer as a download name: no folders, no control,
 * line-separator or direction-changing characters (which can make "gpj.exe" read as
 * "exe.jpg"), no dots or spaces at either end (Windows drops trailing ones, so "a.exe."
 * would be saved as "a.exe"), at most MAX_FILE_NAME characters, keeping the extension when
 * shortened. Applying it twice gives the same name as once: validFile() relies on that.
 */
export function safeFileName(raw: string): string {
  const ends = (s: string) => s.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  let name = ends(raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/.*[\\/]/, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' '));
  if (name.length > MAX_FILE_NAME) {
    const ext = /\.[A-Za-z0-9]{1,10}$/.exec(name)?.[0] ?? '';
    let stem = name.slice(0, MAX_FILE_NAME - ext.length);
    // Do not leave half of a character that takes two UTF-16 units.
    if (/[\ud800-\udbff]$/.test(stem)) stem = stem.slice(0, -1);
    name = ends(ends(stem) + ext);
  }
  return name || 'file';
}

/** The extension the GM's page saves a chat file with: the name's own when plain, else "bin". */
export function safeExt(name: string): string {
  return /\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1].toLowerCase() ?? 'bin';
}

export function validFile(v: unknown): v is ChatFile {
  if (!v || typeof v !== 'object') return false;
  const f = v as Record<string, unknown>;
  return typeof f.name === 'string' && f.name.length > 0 && f.name === safeFileName(f.name)
    && typeof f.type === 'string' && f.type === safeType(f.type)
    && typeof f.bytes === 'number' && Number.isInteger(f.bytes) && f.bytes > 0 && f.bytes <= MAX_FILE_BYTES
    && (f.file === undefined || (typeof f.file === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(f.file)));
}

/** "12 kB", "1.4 MB": how big a chat file is, in words for the chip. */
export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1).replace(/\.0$/, '')} MB`;
}

export function validImage(v: unknown): v is ChatImage {
  if (!v || typeof v !== 'object') return false;
  const im = v as Record<string, unknown>;
  const size = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 20_000;
  return typeof im.type === 'string' && IMAGE_TYPES.includes(im.type)
    && size(im.w) && size(im.h)
    && typeof im.bytes === 'number' && im.bytes > 0 && im.bytes <= MAX_IMAGE_BYTES
    && typeof im.thumb === 'string' && im.thumb.length <= MAX_THUMB_CHARS && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(im.thumb)
    && (im.file === undefined || (typeof im.file === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(im.file)));
}

/** How many pieces a picture of this size travels in. */
export function partsFor(bytes: number): number {
  return Math.ceil((Math.ceil(bytes / 3) * 4) / PART_CHARS);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export interface ChatItem {
  spectators?: 'only' | 'gm';
  /** Created locally on Start and End. Never forwarded as a message. */
  boundary?: 'start' | 'end';
  id: string;
  at: number;
  /** Stream ID and shown name of the sender. */
  from: string;
  name: string;
  /** Private: only this person and the sender see it. */
  to?: string;
  toName?: string;
  text?: string;
  /** Sent directly between seats during a GM outage. The GM has no copy to retract. */
  peerOnly?: true;
  deleted?: true;
  roll?: Roll;
  image?: ChatImage;
  /** A file that is not a picture (N4): shown as a chip, only ever downloaded. */
  file?: ChatFile;
  /** A note from the GM's page to the sender only, for example an unreadable roll. */
  error?: boolean;
  /**
   * A private message between two players sent while the GM had "Show me private
   * messages" on (N9): the GM's chat shows it. Fixed when it is sent, so switching the
   * setting on later does not open up what was written under the promise of privacy.
   */
  gmSees?: true;
}

export type Draft =
  | { kind: 'text'; text: string }
  | { kind: 'roll'; expr: string; blind: boolean }
  | { kind: 'empty' }
  | { kind: 'help'; text: string };

/** What the person typed: a message, "/r 2d6+1" (a roll) or "/br d20" (a blind roll). */
export function parseInput(raw: string): Draft {
  const text = raw.trim();
  if (!text) return { kind: 'empty' };
  const m = /^\/(r|roll|br)(?:\s+(.*))?$/is.exec(text);
  if (m) {
    const expr = (m[2] ?? '').replace(/\s+/g, '');
    if (!expr) return { kind: 'help', text: 'Add the dice, for example /r 2d6+1' };
    if (expr.length > MAX_ROLL) return { kind: 'help', text: 'That roll is too long.' };
    return { kind: 'roll', expr, blind: m[1].toLowerCase() === 'br' };
  }
  if (/^\/[a-z]+(\s|$)/i.test(text)) return { kind: 'help', text: 'Unknown command. /r 2d6+1 rolls dice, /br rolls so that only the GM sees the result.' };
  return { kind: 'text', text: text.slice(0, MAX_TEXT) };
}

/**
 * The message as one person may see it, or null when it is not for them.
 * The GM's page keeps everything (for the log) but is shown private messages only when
 * the GM is one of the two people: players can talk privately as at a real table
 * (PRD §7.6). The exception is a message sent while the GM said, for everyone to see,
 * that the GM reads private messages (N9).
 */
export function viewFor(item: ChatItem, viewer: string, gmId: string): ChatItem | null {
  if (item.to && viewer !== item.to && viewer !== item.from && !(viewer === gmId && item.gmSees)) return null;
  const roll = item.roll;
  if (roll?.blind && !roll.revealed && viewer !== gmId) {
    // The numbers are not sent at all, so they cannot be read out of the page.
    const hidden: Roll = { blind: true };
    if (item.from !== gmId) hidden.expr = roll.expr;
    return { ...item, roll: hidden };
  }
  return item;
}

/** Filter before batching. Count serialized UTF-8 bytes and leave room for the envelope. */
export function* historyBatches(history: readonly ChatItem[], viewer: string, gm: string): Generator<ChatItem[]> {
  const encoder = new TextEncoder();
  let batch: ChatItem[] = [];
  let size = 0;
  for (const item of history) {
    if (item.error) continue;
    const view = viewFor(item, viewer, gm);
    if (!view) continue;
    const bytes = encoder.encode(JSON.stringify(view)).length + 1;
    if (batch.length && (batch.length >= 20 || size + bytes > 48_000)) {
      yield batch;
      batch = [];
      size = 0;
    }
    batch.push(view);
    size += bytes;
  }
  if (batch.length) yield batch;
}

/** Adds messages, or replaces ones already there (a revealed roll comes again). */
export function upsert(list: ChatItem[], items: ChatItem[]): ChatItem[] {
  if (items.length === 0) return list;
  const out = [...list];
  // Most traffic is one new line. Avoid allocating an index and sorting the
  // entire conversation for each new message.
  if (items.length === 1 && (!out.length || items[0].at >= out[out.length - 1].at)
      && !out.some(it => it.id === items[0].id)) {
    out.push(items[0]);
    return out;
  }
  const index = new Map(out.map((it, i) => [it.id, i]));
  for (const it of items) {
    const i = index.get(it.id);
    if (i === undefined) {
      index.set(it.id, out.length);
      out.push(it);
    } else if (!out[i].deleted && (!out[i].roll?.revealed || it.roll?.revealed)) {
      // A late history batch must not hide a result that has already been revealed.
      out[i] = it;
    }
  }
  out.sort((a, b) => a.at - b.at);
  return out;
}

export function validItem(v: unknown): v is ChatItem {
  if (!v || typeof v !== 'object') return false;
  const it = v as Record<string, unknown>;
  const str = (x: unknown, max: number) => typeof x === 'string' && x.length <= max;
  const opt = (x: unknown, max: number) => x === undefined || str(x, max);
  if (it.boundary !== undefined || it.spectators !== undefined) return false;
  if (!str(it.id, 120) || typeof it.at !== 'number' || !str(it.from, 120) || !str(it.name, 120)) return false;
  if (!opt(it.to, 120) || !opt(it.toName, 120) || !opt(it.text, MAX_TEXT + 200)) return false;
  if (it.peerOnly !== undefined && (it.peerOnly !== true || !it.to || it.file || it.image || it.roll)) return false;
  if (it.deleted !== undefined && (it.deleted !== true || it.text !== 'Message deleted'
    || it.file || it.image || it.roll || it.error)) return false;
  if (it.error !== undefined && typeof it.error !== 'boolean') return false;
  if (it.gmSees !== undefined && it.gmSees !== true) return false;
  if (it.roll !== undefined) {
    const r = it.roll as Record<string, unknown>;
    if (!r || typeof r !== 'object') return false;
    if (!opt(r.expr, MAX_ROLL) || !opt(r.detail, MAX_ROLL_DETAIL)) return false;
    if (r.total !== undefined && typeof r.total !== 'number') return false;
  }
  if (it.image !== undefined && !validImage(it.image)) return false;
  if (it.file !== undefined && !validFile(it.file)) return false;
  return it.text !== undefined || it.roll !== undefined || it.image !== undefined || it.file !== undefined;
}

// --- the log ---

/** One line of the session log (JSON Lines). "at" is added when the line is written. */
export type LogEvent =
  | { type: 'start' | 'end'; game: string }
  /** Previous GM heartbeat in milliseconds. There may be a gap until this event. */
  | { type: 'resume'; game: string; lastSeen?: number }
  | { type: 'join' | 'leave' | 'remove' | 'rename'; id: string; name: string; role?: string }
  /** The GM started (on) or stopped sharing a screen. */
  | { type: 'share'; on: boolean }
  /** on means published. hidden distinguishes private preparation from closing. */
  | { type: 'board'; on: boolean; hidden?: boolean }
  | { type: 'scene'; name: string }
  | { type: 'spectators'; item: ChatItem }
  | { type: 'speech'; id: string; on: boolean }
  | MusicEvent
  | { type: 'chat'; item: ChatItem; recovered?: true }
  | { type: 'reveal'; id: string; result?: ChatItem };

/** Reads the chat back out of a log, so a reload of the GM's page keeps the history. */
export function chatFromLog(text: string): ChatItem[] {
  const entries: ChatItem[] = [];
  const reveals = new Set<string>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let ev: { type?: string; item?: unknown; id?: unknown };
    try {
      ev = JSON.parse(line);
    } catch {
      continue; // a half-written last line after a crash
    }
    if (ev.type === 'chat' && validItem(ev.item)) entries.push(ev.item);
    else if (ev.type === 'reveal' && typeof ev.id === 'string') reveals.add(ev.id);
  }
  return upsert([], entries).map(it => reveals.has(it.id) && it.roll
    ? { ...it, roll: { ...it.roll, revealed: true } } : it);
}

/** Name of the log file for a session, from the moment it started (local time). */
export function logName(startedAt: number, legacy = false): string {
  const d = new Date(startedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  // Two consecutive starts in the same second must never share an archive.
  const fraction = legacy || !d.getMilliseconds() ? '' : '.' + String(d.getMilliseconds()).padStart(3, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}${fraction}.jsonl`;
}
