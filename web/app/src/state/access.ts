// Invitations pin the GM's public key. Only signed public rules may be relayed.
// The signature domains keep apart: room admission policy, a seat's proof of possession
// and the GM's proof of possession. A device that takes a place over signs in the
// connection domain, under prefixes of its own (rtc/seatSwitch.ts).
import type { Game } from './game';

export interface SeatRule {
  id: string;
  revision: number;
  keyHash: string | null;
  publicKey: string;
  signature: string;
}

/** GM workspace only. Personal links get just one seat's secret and signed rule. */
export interface GameAccess {
  pin: string;
  privateKey: string;
  rules: SeatRule[];
  secrets: Record<string, string>;
}

const curve = { name: 'ECDSA', namedCurve: 'P-256' };
const algorithm = { name: 'ECDSA', hash: 'SHA-256' };
const bytes = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));
const encode = (raw: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(raw)))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decode = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const encoded = (s: unknown, length: number): s is string =>
  typeof s === 'string' && s.length === length && /^[a-zA-Z0-9_-]+$/.test(s);

export function validRule(x: unknown): x is SeatRule {
  if (!x || typeof x !== 'object') return false;
  const r = x as Partial<SeatRule>;
  return typeof r.id === 'string' && /^[a-zA-Z0-9_]{1,40}$/.test(r.id)
    && typeof r.revision === 'number' && Number.isSafeInteger(r.revision) && r.revision > 0
    && (r.keyHash === null ? r.publicKey === '' : encoded(r.keyHash, 43) && encoded(r.publicKey, 87))
    && encoded(r.signature, 86) && Object.keys(r).length === 5;
}

async function pair() {
  const keys = await crypto.subtle.generateKey(curve, true, ['sign', 'verify']);
  return {
    pin: encode(await crypto.subtle.exportKey('raw', keys.publicKey)),
    privateKey: encode(await crypto.subtle.exportKey('pkcs8', keys.privateKey)),
  };
}

async function sign(secret: string, data: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('pkcs8', decode(secret), curve, false, ['sign']);
  return encode(await crypto.subtle.sign(algorithm, key, data));
}

async function verify(pin: string, data: Uint8Array<ArrayBuffer>, signature: string) {
  if (!encoded(pin, 87) || !encoded(signature, 86)) return false;
  try {
    const key = await crypto.subtle.importKey('raw', decode(pin), curve, false, ['verify']);
    return await crypto.subtle.verify(algorithm, key, decode(signature), data);
  } catch {
    return false;
  }
}

const grant = (room: string, gm: string, r: Omit<SeatRule, 'signature'>) =>
  bytes(['table/access/1', room, gm, r.id, r.revision, r.keyHash, r.publicKey]);
const challengeData = (value: string) => bytes(['table/connection/1', value]);
const gmData = (room: string, gm: string, asker: string, nonce: string) => bytes(['table/gm/1', room, gm, asker, nonce]);
const hash = async (key: string, password: string) =>
  encode(await crypto.subtle.digest('SHA-256', bytes([key, password])));

export async function verifyRule(pin: string, room: string, gm: string, rule: SeatRule): Promise<boolean> {
  return validRule(rule) && rule.id !== gm && verify(pin, grant(room, gm, rule), rule.signature);
}

export async function matchesKey(rule: SeatRule, key: string, password: string): Promise<boolean> {
  return rule.keyHash !== null && rule.keyHash === await hash(key, password);
}

export function signChallenge(secret: string, challenge: string): Promise<string> {
  return sign(secret, challengeData(challenge));
}

export async function verifyChallenge(rule: SeatRule, challenge: string, signature: string): Promise<boolean> {
  return validRule(rule) && rule.keyHash !== null && verifyHolder(rule.publicKey, challenge, signature);
}

/** Whoever signed this challenge holds the secret half of the public key. */
export function verifyHolder(publicKey: string, challenge: string, signature: string): Promise<boolean> {
  return verify(publicKey, challengeData(challenge), signature);
}

/** The GM answers one page's fresh nonce with the key that signs the invitations. */
export function signGm(privateKey: string, room: string, gm: string, asker: string, nonce: string): Promise<string> {
  return sign(privateKey, gmData(room, gm, asker, nonce));
}

export function verifyGm(pin: string, room: string, gm: string, asker: string, nonce: string, signature: string): Promise<boolean> {
  return verify(pin, gmData(room, gm, asker, nonce), signature);
}

/** Issue credentials only on membership changes. Tombstones survive later saves and reloads. */
export async function prepareAccess(game: Game): Promise<Game> {
  const old = game.access;
  const authority = old ?? await pair();
  const previous = new Map(old?.rules.map(r => [r.id, r]));
  const players = new Map(game.players.map(p => [p.id, p]));
  const rules: SeatRule[] = [];
  const secrets: Record<string, string> = Object.create(null);
  let changed = !old;
  for (const id of new Set([...previous.keys(), ...players.keys()])) {
    const prior = previous.get(id);
    const player = players.get(id);
    const keyHash = player ? await hash(player.key, game.password) : null;
    if (prior && prior.keyHash === keyHash && (!player || old?.secrets[id])) {
      rules.push(prior);
      if (player) secrets[id] = old!.secrets[id];
      continue;
    }
    changed = true;
    const seat = player ? await pair() : null;
    if (seat) secrets[id] = seat.privateKey;
    const data = { id, revision: (prior?.revision ?? 0) + 1, keyHash, publicKey: seat?.pin ?? '' };
    const signature = await sign(authority.privateKey, grant(game.room, game.gmId, data));
    rules.push({ ...data, signature });
  }
  if (!changed) return game;
  return { ...game, access: { pin: authority.pin, privateKey: authority.privateKey, rules, secrets } };
}
