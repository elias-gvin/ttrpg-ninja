import { GM_AWAY_MS } from '../state/tableClock';

// One GM tab owns the connection. A running session can survive reopening the browser.
// An idle table only reconnects on reload in its own tab or via an explicit takeover.
export const LIVE_KEY = 'table.gm.live';
const IDLE_TAB = 'table.gm.idle';
/** Session checks whether regulars kept the game alive after two minutes.
 * After thirty minutes without a GM there is no session to recover. */
export const STALE_MS = GM_AWAY_MS;
/** How often the tab that holds the session says it is still alive. */
export const ALIVE_EVERY_MS = 10 * 1000;

export interface LiveRecord {
  gameId: string;
  startedAt: number | null;
  view: 'settings' | 'table';
  saveLog?: boolean;
  /** Older running sessions keep their original second-resolution log name. */
  preciseLog?: boolean;
  board?: boolean | 'hidden';
  /** When the holding tab last wrote this; absent in records from before 2026-12-19. */
  aliveAt?: number;
  /** Music was playing: from an input (started again by itself, the input is in prefs.musicId) or from a tab. */
  music?: 'device' | 'tab';
  /** The GM was sharing the screen: a share cannot come back by itself, so the GM is told. */
  sharing?: boolean;
}

/** The record if it is one, and fresh enough to resume. */
export function resumable(v: unknown, now: number): LiveRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as LiveRecord;
  if (typeof r.gameId !== 'string' || (r.startedAt !== null && !Number.isFinite(r.startedAt))) return null;
  const alive = typeof r.aliveAt === 'number' ? r.aliveAt : r.startedAt;
  if (alive === null || !Number.isFinite(alive) || now - alive >= STALE_MS) return null;
  return r;
}

export function readLive(takingOver = false): LiveRecord | null {
  try {
    // A tab of the app from before this change kept it in the tab's own storage.
    const raw = localStorage.getItem(LIVE_KEY) ?? sessionStorage.getItem(LIVE_KEY);
    const record = resumable(JSON.parse(raw ?? 'null'), Date.now());
    if (record?.startedAt === null && !takingOver && sessionStorage.getItem(IDLE_TAB) !== record.gameId) return null;
    return record;
  } catch {
    return null;
  }
}

/**
 * What a GM page sends to the device that takes its table over: the running session.
 * The board, a screen share and music belong to this device and are started again there.
 */
export function handover(r: LiveRecord | null): string | undefined {
  if (!r) return undefined;
  return JSON.stringify({ gameId: r.gameId, startedAt: r.startedAt, saveLog: r.saveLog !== false, preciseLog: r.preciseLog === true });
}

/** The session to carry on with after a takeover; null when the other device had none running for this game. */
export function handedOver(state: string, gameId: string, now: number): LiveRecord | null {
  try {
    const r = JSON.parse(state) as LiveRecord | null;
    if (!r || typeof r !== 'object' || r.gameId !== gameId || typeof r.startedAt !== 'number' || !Number.isFinite(r.startedAt)) return null;
    // "Alive now": the other device answered a moment ago, whatever its clock says.
    return { gameId, startedAt: r.startedAt, view: 'table', saveLog: r.saveLog !== false, preciseLog: r.preciseLog === true, aliveAt: now };
  } catch {
    return null;
  }
}

export function writeLive(r: LiveRecord): void {
  try {
    if (r.startedAt === null) sessionStorage.setItem(IDLE_TAB, r.gameId);
    else sessionStorage.removeItem(IDLE_TAB);
    localStorage.setItem(LIVE_KEY, JSON.stringify({ ...r, aliveAt: Date.now() }));
  } catch {
    // A previous record may still say to publish a now-private board on reload.
    forgetLive();
  }
}

export function forgetLive(): void {
  try { localStorage.removeItem(LIVE_KEY); } catch { /* inaccessible */ }
  try {
    sessionStorage.removeItem(LIVE_KEY);
    sessionStorage.removeItem(IDLE_TAB);
  } catch { /* nothing to forget */ }
}

/** This tab holds the session; `lost` settles when another tab takes it over. */
export interface Hold {
  release(): void;
  lost: Promise<void>;
}

const LOCK = 'table.gm.session';
const never = new Promise<void>(() => undefined);

function request(steal: boolean): Promise<Hold | null> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  // Without the lock API (none of the GM's browsers lack it) there is no guard, only the record.
  if (!locks) return Promise.resolve({ release: () => undefined, lost: never });
  return new Promise((resolve) => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    let lose!: () => void;
    const lost = new Promise<void>((r) => { lose = r; });
    locks.request(LOCK, steal ? { steal: true } : { ifAvailable: true }, async (lock) => {
      if (!lock) return resolve(null);
      resolve({ release, lost });
      await held;
    }).catch(() => {
      // Taken over by another tab: the browser ends this hold with an AbortError.
      resolve(null);
      lose();
    });
  });
}

/**
 * Hold the session in this tab. Tried a few times: a reloaded page may ask before the page
 * it replaces has let go. Null when another tab holds it.
 */
export async function claim(tries = 4): Promise<Hold | null> {
  for (let i = 0; i < tries; i++) {
    const h = await request(false);
    if (h) return h;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

/** Take the session over from another tab of this browser. */
export const takeOver = (): Promise<Hold> => request(true).then((h) => h ?? { release: () => undefined, lost: never });
