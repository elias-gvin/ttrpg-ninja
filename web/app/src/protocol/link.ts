// What a join link carries. Everything sits in the fragment (after "#"), which browsers
// do not send to the web host, so the room password never reaches the host's logs
// (PRD §5.4).

import { videoRequest, type VideoRequest } from '../rtc/quality';
import { validRule, type SeatRule } from '../state/access';

/** What a recording page shows (N2). */
export type RecShow = 'all' | 'faces' | 'screen' | 'person' | 'sound' | 'music';
export interface RecChoices {
  show: RecShow;
  /** show "person": whose camera. */
  who?: string;
  /** Names on the tiles. */
  names: boolean;
  sound: boolean;
}
/**
 * What a page fetches from the room. Absent (every ordinary page): everyone's video and
 * sound, and the GM's screen. Each sending page then sends only what is asked for, and
 * caps only the video it really sends, so a recording page that shows one face does not
 * cost everyone else a full video upload (N2).
 */
export interface RoomWant {
  /** Whose camera video: everyone, nobody, or these stream IDs. */
  video: 'all' | 'none' | readonly string[];
  /** Whose sound (also what the speaking outline listens to). */
  audio: 'all' | 'none' | readonly string[];
  /** The GM's screen share: not at all, its sound only, or picture and sound. */
  screen: 'none' | 'audio' | 'full';
  /** The GM's music (N12); absent: fetched. */
  music?: boolean;
}

/** What a recording page needs for its choices; nothing it neither shows nor plays. */
export function recWant(rec: RecChoices): RoomWant {
  // The GM's music (N12) is played wherever sound is on, except for one person's own source.
  const sound = rec.sound;
  switch (rec.show) {
    case 'all':
      return { video: 'all', audio: 'all', screen: 'full', music: sound };
    case 'faces':
      // Sound off: the screen's sound is not played, and its picture is not shown.
      return { video: 'all', audio: 'all', screen: sound ? 'audio' : 'none', music: sound };
    case 'person': {
      const who = rec.who ? [rec.who] : [];
      // Only their sound is played (one OBS source per person, mixed in OBS); fetched also
      // with sound off, because the speaking outline listens to it.
      return { video: who, audio: who, screen: 'none', music: false };
    }
    case 'screen':
      return { video: 'none', audio: sound ? 'all' : 'none', screen: 'full', music: sound };
    case 'music':
      return { video: 'none', audio: 'none', screen: 'none', music: sound };
    case 'sound':
      return { video: 'none', audio: sound ? 'all' : 'none', screen: sound ? 'audio' : 'none', music: sound };
  }
}

const SHOWS: readonly RecShow[] = ['all', 'faces', 'screen', 'person', 'sound', 'music'];
export const isRecShow = (value: unknown): value is RecShow => SHOWS.includes(value as RecShow);
export const audioOnlySource = (show: RecShow) => show === 'sound' || show === 'music';

export interface JoinLink {
  /** Room name on the signalling server. */
  room: string;
  /** Room password; absent when the GM gives it separately. */
  password?: string;
  /** Game name shown in the top bar. */
  game?: string;
  /** Name the GM filled in for this player. */
  name?: string;
  /** Fixed player ID from a personal link; also that player's stream ID. */
  id?: string;
  /** Secret that proves the link is the current one for this player or guest link. */
  key?: string;
  /** The GM's public key. The page obeys only a GM page that proves it holds the matching secret. */
  pin?: string;
  /** Personal invitation only. Keep the signing secret off all peer messages. */
  proof?: SeatRule;
  seatSecret?: string;
  /** The GM's stream ID. With it, the GM's page decides who is let in. */
  gm?: string;
  /** Guest link ID. */
  guest?: string;
  /** Watch-only guests do not send camera or microphone. */
  role?: 'watch';
  /** A recording page for OBS: no join screen, no buttons, joins by itself (N2). */
  rec?: RecChoices;
  receive?: VideoRequest;
  saveData?: true;
  /** Development aids: fake devices, and join without the join screen. The address sets `auto` only with `fake`. */
  fake?: boolean;
  auto?: boolean;
}

/** The SDK replaces anything outside letters, digits and "_" in room and stream IDs. */
export function cleanId(text: string): string {
  return text.replace(/[^A-Za-z0-9_]/g, '_');
}

/** A link to one player's seat. Guest, spectator and recording links all name a guest link. */
const personal = (link: JoinLink) => !!(link.id && link.key && link.gm && !link.guest && !link.role && !link.rec);

/** What a page takes from its invitation to find the GM, check the GM's page and be admitted. */
export function credentials(link: JoinLink) {
  return { gmId: link.gm, key: link.key, guest: link.guest, pin: link.pin, proof: link.proof, seatSecret: link.seatSecret };
}

/** An address that names a room but does not parse: a damaged invitation, not the GM's side. */
export function damagedLink(hash: string): boolean {
  return !!new URLSearchParams(hash.replace(/^#/, '')).get('room') && !parseLink(hash);
}

export function parseLink(hash: string): JoinLink | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const room = p.get('room');
  if (!room) return null;
  const link: JoinLink = { room: cleanId(room) };
  const password = p.get('pass');
  if (password) link.password = password;
  const game = p.get('game');
  if (game) link.game = game;
  const name = p.get('name');
  if (name) link.name = name;
  const id = p.get('id');
  if (id) link.id = cleanId(id);
  const key = p.get('k');
  if (key) link.key = key;
  const gm = p.get('gm');
  if (gm) link.gm = cleanId(gm);
  const guest = p.get('guest');
  if (guest) link.guest = cleanId(guest);
  if (p.get('role') === 'watch') link.role = 'watch';
  if (p.get('rec') === '1') {
    const show = p.get('show');
    link.rec = {
      show: isRecShow(show) ? show : 'all',
      names: p.get('names') !== '0',
      sound: p.get('sound') !== '0',
    };
    const who = p.get('who');
    if (who) link.rec.who = cleanId(who);
  }
  const pin = p.get('pin');
  if (pin !== null && link.gm && (link.guest || personal(link))) {
    if (!/^[a-zA-Z0-9_-]{87}$/.test(pin)) return null;
    link.pin = pin;
    if (!link.guest) {
      const secret = p.get('secret');
      const proof = {
        id: link.id!, revision: Number(p.get('rev')), keyHash: p.get('kh'),
        publicKey: p.get('pk'), signature: p.get('sig'),
      };
      if (!secret || !/^[a-zA-Z0-9_-]{1,256}$/.test(secret) || !validRule(proof)) return null;
      link.proof = proof;
      link.seatSecret = secret;
    }
  }
  const receive = videoRequest(p.get('receive'));
  if (receive && (link.rec || (receive !== 'best' && receive !== 'call'))) link.receive = receive;
  if (!link.rec && p.get('data') === '1') link.saveData = true;
  if (p.get('fake') === '1') {
    link.fake = true;
    // An address may skip the join click only with synthetic devices. A link from a
    // stranger must never open a real microphone or camera on its own.
    if (p.get('auto') === '1') link.auto = true;
  }
  return link;
}

export function buildLink(base: string, link: JoinLink): string {
  const p = new URLSearchParams();
  p.set('room', link.room);
  if (link.password) p.set('pass', link.password);
  if (link.game) p.set('game', link.game);
  if (link.name) p.set('name', link.name);
  if (link.id) p.set('id', link.id);
  if (link.key) p.set('k', link.key);
  if (link.gm) p.set('gm', link.gm);
  if (link.guest) p.set('guest', link.guest);
  if (link.role) p.set('role', link.role);
  if (link.rec) {
    p.set('rec', '1');
    p.set('show', link.rec.show);
    if (link.rec.show === 'person' && link.rec.who) p.set('who', link.rec.who);
    if (!link.rec.names) p.set('names', '0');
    if (!link.rec.sound) p.set('sound', '0');
  }
  // A personal link is pinned only together with its seat's proof, a shared link by the key alone.
  const proof = personal(link) && link.seatSecret && link.proof?.keyHash && link.proof.id === link.id ? link.proof : undefined;
  if (link.pin && link.gm && (link.guest || proof)) p.set('pin', link.pin);
  if (link.pin && proof) {
    p.set('rev', String(proof.revision));
    p.set('kh', proof.keyHash!);
    p.set('pk', proof.publicKey);
    p.set('sig', proof.signature);
    p.set('secret', link.seatSecret!);
  }
  if (link.receive) p.set('receive', link.receive);
  if (link.saveData && !link.rec) p.set('data', '1');
  if (link.fake) p.set('fake', '1');
  if (link.fake && link.auto) p.set('auto', '1');
  return base.replace(/#.*$/, '') + '#' + p.toString();
}

export function randomId(length = 8): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
