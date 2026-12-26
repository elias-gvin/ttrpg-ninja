// How much audio and video each page sends to each viewer.
//
// Why caps per viewer: the room is a mesh, every person uploads one copy of their camera
// per viewer, so upload is what runs out first. All values are caps, never floors:
// browsers give no reliable floor. Pure functions, so they are unit-tested.

/** Microphone and shared-screen sound. The separate stereo music stream has its own cap. */
export const AUDIO_KBPS = { auto: undefined, voice: 24, high: 96 } as const;
export type AudioQuality = keyof typeof AUDIO_KBPS;
export const audioQuality = (value: unknown): AudioQuality =>
  value === 'voice' || value === 'high' ? value : 'auto';

/** Room video quality, a setting of the game that only the GM changes. */
export type Quality = 'auto' | 'low' | 'balanced' | 'high';
export const QUALITIES: { id: Quality; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
];
export const isQuality = (v: unknown): v is Quality => v === 'auto' || v === 'low' || v === 'balanced' || v === 'high';

/** Hints from a receiving page. Only an admitted recording page can request Best. */
export type VideoRequest = Exclude<Quality, 'auto'> | 'call' | 'best';
export function videoRequest(value: unknown): VideoRequest | undefined {
  return value === 'call' || value === 'best' || (isQuality(value) && value !== 'auto') ? value : undefined;
}

/** OBS uses a shared default, a preset in the link or a temporary GM override. */
export type RecordingQuality = Exclude<VideoRequest, 'high'>;
export const RECORDING_QUALITIES: { id: RecordingQuality; label: string }[] = [
  { id: 'call', label: 'Match call' }, { id: 'best', label: 'Best' },
  { id: 'balanced', label: 'Balanced' }, { id: 'low', label: 'Low' },
];

export function tighter(a?: VideoRequest, b?: VideoRequest): VideoRequest | undefined {
  if (!isQuality(b)) return a;
  if (!isQuality(a)) return b;
  return cameraCap(a, 1).kbps <= cameraCap(b, 1).kbps ? a : b;
}

/** A receiving page can reduce a limit. The publisher always has the last word. */
export function limitCap(cap: Cap, kind: 'camera' | 'screen', request?: VideoRequest): Cap {
  if (!isQuality(request)) return cap;
  const ceiling = capFor(kind, request, 1, false);
  const kbps = Math.min(cap.kbps, ceiling.kbps);
  return { kbps, fps: Math.min(cap.fps, ceiling.fps), ...(cap.keepSize && kbps >= KEEP_SIZE_FROM_KBPS ? {keepSize:true} : {}) };
}

export interface Cap {
  kbps: number;
  /**
   * Frames per second at most. Always set: with "no limit" the browser may report a
   * value of its own, and the cap would be set again and again.
   */
  fps: number;
  /**
   * Keep the camera's full picture size (1280×720) for this viewer, who draws the tile big:
   * the browser then gives up frames rather than size when the bitrate runs short
   * (degradationPreference "maintain-resolution"). Absent: the browser's own balance, which
   * at these caps sends 480×270 to 960×540 (measured 2026-12-19, DEV-PLAN).
   */
  keepSize?: true;
}

/** Cameras and screens rarely send more; a cap here costs nothing and keeps the check exact. */
const FPS = 30;

/** Auto: an upload budget shared by the viewers, within these bounds. */
const AUTO_BUDGET = 2500;
const AUTO_MIN = 250;
const AUTO_MAX = 800;

/** A camera, to one viewer, with this many viewers in all (recording pages not counted). */
export function cameraCap(q: Quality, viewers: number): Cap {
  switch (q) {
    case 'low': return { kbps: 250, fps: 15 };
    case 'balanced': return { kbps: 500, fps: FPS };
    case 'high': return { kbps: 1000, fps: FPS };
    default: return { kbps: Math.round(Math.min(AUTO_MAX, Math.max(AUTO_MIN, AUTO_BUDGET / Math.max(1, viewers)))), fps: FPS };
  }
}

/** The shared screen, to one viewer. Text must stay readable, so it gets more than a face. */
export function screenCap(q: Quality): Cap {
  switch (q) {
    case 'low': return { kbps: 1000, fps: FPS };
    case 'high': return { kbps: 2500, fps: FPS };
    default: return { kbps: 1500, fps: FPS };
  }
}

/** A recording page gets this for every source, whatever the room quality (decided 2026-12-17). */
export const RECORDING_CAP: Cap = { kbps: 2500, fps: FPS };

/**
 * Below this cap a camera is not kept at full size even for a big tile: too few bits for
 * 1280×720 at a smooth frame rate (measured 2026-12-19: at 500 kbps about 13 frames a
 * second, at 800 about 22, at 1000 30). So: High always, Auto up to 3 viewers (a table of
 * up to 4 people), Balanced and Low never, a recording page always.
 */
export const KEEP_SIZE_FROM_KBPS = 800;

/** Does this quality, with this many viewers, give a big tile the camera's full size? For the words in Game settings. */
export const bigTileFull = (q: Quality, viewers: number) => !!capFor('camera', q, viewers, false, true).keepSize;

/** What one connection gets. `big`: that viewer draws this camera big (see drawnBig). */
export function capFor(kind: 'camera' | 'screen', q: Quality, viewers: number, recorder: boolean, big = false): Cap {
  const cap = recorder ? RECORDING_CAP : kind === 'camera' ? cameraCap(q, viewers) : screenCap(q);
  // The screen keeps its size anyway ("detail"); only a camera needs telling.
  return kind === 'camera' && big && cap.kbps >= KEEP_SIZE_FROM_KBPS ? { ...cap, keepSize: true } : cap;
}

/** A tile drawn at least this wide (CSS pixels) asks for the full camera picture. */
export const BIG_TILE_PX = 640;
export const drawnBig = (widthCss: number) => widthCss >= BIG_TILE_PX;
/**
 * A viewer tells a sender "big" or "small" only once its tile has stayed so this long, so a
 * tile that grows and shrinks (a layout animation, a window being resized) does not flap.
 */
export const BIG_HOLD_MS = 3000;

/** Should a viewer tell the sender now? `told`: what the sender last heard; `want`/`since`: what the tile has been, since when. */
export function shouldTell(told: boolean, want: boolean, since: number, now: number): boolean {
  return told !== want && now - since >= BIG_HOLD_MS;
}
