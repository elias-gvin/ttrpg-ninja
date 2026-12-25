// The board (N10): an Excalidraw drawing the GM shows in the "players see" slot instead
// of a screen share (OPEN-QUESTIONS 73). This file is the part without Excalidraw in it,
// so it is unit-tested and the table does not load Excalidraw until a board is opened.
//
// How it travels: the GM's page is the only one that draws, and it sends the board to
// every page that asked for it ("bget"), through the data channels, like everything else
// (M2). A change goes out as the elements whose version changed since the last acknowledgement,
// about 150 ms after the GM stops for a moment. A page that opens the board (a late
// joiner, a reload) asks once and gets the whole scene. Everything is sent as JSON text
// cut into pieces of PART_CHARS, as chat pictures are, because one data-channel message
// must stay small and one drawn stroke can be longer than that. Pictures on the board
// (Excalidraw "files") go the same way, once per picture and page.
//
// Following the GM's view: the GM's page sends what part of the board it shows (the
// centre and the visible width and height, in board units). Each page fits that part
// into its own space, so a smaller window sees the same part, smaller.

import { MAX_IMAGE_BYTES, PART_CHARS } from './chat';

/** After a change, the GM's page waits this long for the next one before it sends (ms). */
export const SEND_MS = 150;
/** The GM's view is sent this long after it stops moving (ms). */
export const VIEW_MS = 200;
/** The most pieces one payload may have: about 10 MB of text, a very large board. */
export const MAX_BOARD_PARTS = 640;
/** A picture on the board is sent only up to the size of a chat picture. */
export const MAX_BOARD_FILE_BYTES = MAX_IMAGE_BYTES;
/** A payload whose pieces stop coming for this long is thrown away (ms). */
const STALE_MS = 60_000;
/** A page that asked for the whole board is not served again within this time (ms): asking costs the GM a whole copy. */
export const ASK_MS = 5000;
/** While this much is still waiting in a page's data channel, the next piece waits (bytes). */
export const HIGH_WATER = 1_000_000;
/**
 * Without a way to see the data channel's queue, a pause after every piece that keeps the
 * board to about 2 MB/s (ms per piece).
 */
export const PIECE_MS = Math.ceil(PART_CHARS / 2000);
/** A piece that cannot go for this long (the channel is stuck) gives up the rest of its payload (ms). */
const STUCK_MS = 30_000;

/**
 * Element types a viewing page takes. Not "embeddable" or "iframe": those make every
 * viewer's browser load a web page somebody chose (the same reason chat links get no
 * previews, N4).
 */
const TYPES = new Set(['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'image', 'frame', 'magicframe', 'selection']);
/** Pictures a viewing page takes; no SVG, as in the chat (it can carry scripts). */
const FILE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
/** A picture the others can be sent: of a type they take, and not too large. */
export const sendableFile = (f: BoardFile) => FILE_TYPES.has(f.mimeType) && fileBytes(f) <= MAX_BOARD_FILE_BYTES;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** One Excalidraw element, as plain JSON. Only the fields this file reads are named. */
export interface BoardEl {
  id: string;
  type: string;
  version: number;
  versionNonce?: number;
  isDeleted?: boolean;
  /** Excalidraw's fractional index: the order of elements, bottom to top. */
  index?: string | null;
  fileId?: string | null;
  [k: string]: unknown;
}

/** A picture on the board, as Excalidraw keeps it (BinaryFileData). */
export interface BoardFile { id: string; mimeType: string; dataURL: string; created: number }

/** Excalidraw keeps old pictures for undo. A replacement must never inherit one
 * by accident, even if its file reuses an ID or omits the corresponding bytes. */
export function importedScene<E extends { type: string; fileId?: string | null }, F extends BoardFile>(
  elements: readonly E[], incoming: Record<string, F>, existing: Record<string, F>,
) {
  const ids = new Map<string, string>();
  const files: F[] = [];
  const scene = elements.map(el => {
    if (el.type !== 'image' || !el.fileId) return el;
    const id = el.fileId;
    const file = incoming[id];
    if (!file || file.id !== id) return { ...el, fileId: null };
    if (!ids.has(id)) {
      const collision = existing[id] && existing[id].dataURL !== file.dataURL;
      const next = collision ? crypto.randomUUID() : id;
      ids.set(id, next);
      if (!existing[next]) files.push({ ...file, id: next });
    }
    return { ...el, fileId: ids.get(id)! };
  });
  return { elements: scene, files };
}

/** The part of the board the GM's page shows: its centre and size, in board units. */
export interface BoardView { x: number; y: number; w: number; h: number }

/**
 * What travels in pieces. "els": elements that changed (or all of them, with `full`), the
 * IDs of elements that are gone from the GM's scene altogether (a scene loaded from a
 * file replaces everything), and the background colour. "file": one picture.
 */
export interface BoardGrid { gridModeEnabled: boolean; gridSize: number; gridStep: number }

export function boardGrid(value: unknown): BoardGrid | undefined {
  if (!value || typeof value !== 'object') return;
  const { gridModeEnabled, gridSize, gridStep } = value as BoardGrid;
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 100;
  if (typeof gridModeEnabled === 'boolean' && valid(gridSize) && valid(gridStep))
    return { gridModeEnabled, gridSize, gridStep };
}

export type BoardPayload =
  | { k: 'els'; els: BoardEl[]; full?: true; gone?: string[]; bg?: string; grid?: BoardGrid }
  | { k: 'file'; file: BoardFile };

/** One piece of a payload, as it goes into a "board" message. */
export interface BoardPiece { id: string; i: number; n: number; data: string }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function validEl(x: unknown): x is BoardEl {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const e = x as Record<string, unknown>;
  return typeof e.id === 'string' && ID.test(e.id)
    && typeof e.type === 'string' && TYPES.has(e.type)
    && finite(e.version) && Number.isInteger(e.version) && e.version >= 0
    && (e.index === undefined || e.index === null || (typeof e.index === 'string' && e.index.length <= 100))
    && (e.fileId === undefined || e.fileId === null || (typeof e.fileId === 'string' && ID.test(e.fileId)));
}

export function validBoardFile(x: unknown): x is BoardFile {
  if (!x || typeof x !== 'object') return false;
  const f = x as Record<string, unknown>;
  if (typeof f.id !== 'string' || !ID.test(f.id) || typeof f.mimeType !== 'string' || !FILE_TYPES.has(f.mimeType) || !finite(f.created)) return false;
  if (typeof f.dataURL !== 'string') return false;
  const head = `data:${f.mimeType};base64,`;
  if (!f.dataURL.startsWith(head)) return false;
  const body = f.dataURL.length - head.length;
  return body > 0 && body <= Math.ceil(MAX_BOARD_FILE_BYTES / 3) * 4 && /^[A-Za-z0-9+/]*={0,2}$/.test(f.dataURL.slice(head.length));
}

const BIG = 1e7;
export function validView(x: unknown): x is BoardView {
  if (!x || typeof x !== 'object') return false;
  const v = x as Record<string, unknown>;
  return finite(v.x) && finite(v.y) && finite(v.w) && finite(v.h)
    && Math.abs(v.x) <= BIG && Math.abs(v.y) <= BIG && v.w > 0 && v.h > 0 && v.w <= BIG && v.h <= BIG;
}

/**
 * A background colour as Excalidraw lets the GM pick or type it: hex, rgb()/hsl() with
 * numbers, or a colour name ("red", "transparent"). Nothing that could be url() or var().
 */
const COLOR = /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\((?:[0-9.,%\s/+-]|deg)*\)|[A-Za-z]+)$/;
export const validBg = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && COLOR.test(v);

/**
 * A whole payload, checked; null when its shape is wrong. Elements that are not taken
 * (a web embed, a bad ID) are dropped one by one, and a background colour that is not
 * taken is left out, so one odd thing on the board does not stop everything else.
 */
export function parsePayload(text: string): BoardPayload | null {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  if (!d || typeof d !== 'object') return null;
  if (d.k === 'file') return validBoardFile(d.file) ? { k: 'file', file: { id: d.file.id, mimeType: d.file.mimeType, dataURL: d.file.dataURL, created: d.file.created } } : null;
  if (d.k !== 'els' || !Array.isArray(d.els)) return null;
  if (d.gone !== undefined && !Array.isArray(d.gone)) return null;
  const gone = Array.isArray(d.gone) ? d.gone.filter((g): g is string => typeof g === 'string' && ID.test(g)) : [];
  return {
    k: 'els',
    els: d.els.filter(validEl),
    ...(d.full === true ? { full: true as const } : {}),
    ...(gone.length ? { gone } : {}),
    grid: boardGrid(d.grid),
    ...(validBg(d.bg) ? { bg: d.bg } : {}),
  };
}

/** Cuts a payload into pieces; null when it is too large to send at all. */
export function cut(payload: BoardPayload, id: string): BoardPiece[] | null {
  return cutText(JSON.stringify(payload), id);
}

function cutText(text: string, id: string): BoardPiece[] | null {
  const n = Math.max(1, Math.ceil(text.length / PART_CHARS));
  if (n > MAX_BOARD_PARTS) return null;
  const out: BoardPiece[] = [];
  for (let i = 0; i < n; i++) out.push({ id, i, n, data: text.slice(i * PART_CHARS, (i + 1) * PART_CHARS) });
  return out;
}

/**
 * Puts pieces back together. Several payloads may be on their way at once; one whose
 * pieces stop coming is dropped after a minute, and at most 16 are held.
 */
export class Pieces {
  private readonly open = new Map<string, { parts: string[]; got: number; at: number }>();

  /** A piece arrived; returns the payload once it is whole and valid. */
  add(p: BoardPiece, now = Date.now()): BoardPayload | null {
    for (const [id, o] of this.open) if (now - o.at > STALE_MS) this.open.delete(id);
    let o = this.open.get(p.id);
    if (!o) {
      if (this.open.size >= 16) this.open.delete(this.open.keys().next().value!);
      o = { parts: new Array<string>(p.n), got: 0, at: now };
      this.open.set(p.id, o);
    }
    if (o.parts.length !== p.n || o.parts[p.i] !== undefined) return null;
    o.parts[p.i] = p.data;
    o.at = now;
    if (++o.got < p.n) return null;
    this.open.delete(p.id);
    return parsePayload(o.parts.join(''));
  }

  clear(): void {
    this.open.clear();
  }
}

/** The elements whose version differs from what was sent last, and the IDs that are gone since. */
export function diff(sent: ReadonlyMap<string, number>, els: readonly BoardEl[]): { changed: BoardEl[]; gone: string[] } {
  const changed: BoardEl[] = [];
  const here = new Set<string>();
  for (const e of els) {
    here.add(e.id);
    if (sent.get(e.id) !== e.version) changed.push(e);
  }
  const gone = [...sent.keys()].filter((id) => !here.has(id));
  return { changed, gone };
}

/** Bottom to top, by Excalidraw's fractional index; elements without one keep their place at the end. */
function ordered(els: BoardEl[]): BoardEl[] {
  return els
    .map((e, at) => ({ e, at }))
    .sort((a, b) => {
      const x = a.e.index;
      const y = b.e.index;
      if (typeof x === 'string' && typeof y === 'string' && x !== y) return x < y ? -1 : 1;
      if (typeof x === 'string' && typeof y !== 'string') return -1;
      if (typeof x !== 'string' && typeof y === 'string') return 1;
      return a.at - b.at;
    })
    .map((o) => o.e);
}

/**
 * A viewing page's scene after a payload: any version other than the one held wins, also
 * a lower one (the GM opened an older copy of the board, whose versions start lower).
 * Payloads come from the GM's page alone, in the order it made them, so the last one is
 * the GM's. Gone IDs are dropped, and a full scene replaces everything.
 */
export function merge(have: readonly BoardEl[], p: { els: BoardEl[]; full?: true; gone?: string[] }): BoardEl[] {
  if (p.full) return ordered(p.els.filter((e) => !e.isDeleted));
  const byId = new Map(have.map((e) => [e.id, e]));
  for (const e of p.els) {
    const old = byId.get(e.id);
    if (!old || e.version !== old.version) byId.set(e.id, e);
  }
  for (const id of p.gone ?? []) byId.delete(id);
  return ordered([...byId.values()]);
}

/** The pictures the visible elements of a scene use. */
export function fileIdsOf(els: readonly BoardEl[]): Set<string> {
  const out = new Set<string>();
  for (const e of els) if (!e.isDeleted && e.type === 'image' && typeof e.fileId === 'string') out.add(e.fileId);
  return out;
}

/** About how many bytes a picture's data URL holds. */
export const fileBytes = (f: BoardFile) => Math.floor(((f.dataURL.length - f.dataURL.indexOf(',') - 1) * 3) / 4);

// --- the view ---

/** What Excalidraw says about its view: the scroll, the zoom and the size of its canvas, in pixels. */
export interface Scroll { scrollX: number; scrollY: number; zoom: number }

/**
 * The part of the board a page shows. Excalidraw turns a point on the canvas into board
 * units as x / zoom - scrollX, so the centre of a canvas of width W is W / 2 / zoom - scrollX.
 */
export function viewOf(s: Scroll, width: number, height: number): BoardView | null {
  if (!(width > 0 && height > 0 && s.zoom > 0)) return null;
  return { x: width / 2 / s.zoom - s.scrollX, y: height / 2 / s.zoom - s.scrollY, w: width / s.zoom, h: height / s.zoom };
}

/** Excalidraw's zoom limits. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;

/** The scroll and zoom that show the GM's part of the board whole, centred, in a canvas of this size. */
export function scrollFor(v: BoardView, width: number, height: number): Scroll {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(width / v.w, height / v.h)));
  return { zoom, scrollX: width / 2 / zoom - v.x, scrollY: height / 2 / zoom - v.y };
}

/** True when two views differ by more than rounding: a part of a pixel, or a thousandth of zoom. */
export function differs(a: Scroll, b: Scroll): boolean {
  return Math.abs(a.zoom - b.zoom) > 1e-3 || Math.abs((a.scrollX - b.scrollX) * a.zoom) > 0.5 || Math.abs((a.scrollY - b.scrollY) * a.zoom) > 0.5;
}

/** True when two views of the GM differ enough to be worth sending. */
export function viewChanged(a: BoardView | null, b: BoardView): boolean {
  if (!a) return true;
  const tol = Math.max(a.w, a.h) / 2000;
  return Math.abs(a.x - b.x) > tol || Math.abs(a.y - b.y) > tol || Math.abs(a.w - b.w) > tol || Math.abs(a.h - b.h) > tol;
}

// --- the GM's side ---

export interface HostIo {
  /** Send one piece to one connection. */
  piece(uuid: string, p: BoardPiece): void;
  /** Send the GM's view to one connection. */
  view(uuid: string, v: BoardView): void;
  /** The connection a page is on now; undefined when it left. */
  uuidOf(id: string): string | undefined;
  /**
   * How much is still waiting in the data channel to this connection (bytes); undefined
   * when that cannot be seen. Pieces wait while it is high, so a big board does not pile
   * up in the browser while the voices wait behind it.
   */
  buffered?(uuid: string): number | undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The GM's page: holds the board as the GM's Excalidraw last reported it, and keeps every
 * page that asked for it up to date. Excalidraw itself lives in the board component; this
 * only gets plain copies, so it can be tested without a browser.
 */
export class BoardHost {
  els: BoardEl[] = [];
  files = new Map<string, BoardFile>();
  bg: string | undefined;
  grid?: BoardGrid;
  view: BoardView | null = null;
  /** The board, or one change of it, was too large to send: the GM's board says so. */
  tooLarge = false;
  /** Called when `tooLarge` changes. */
  onNote: () => void = () => undefined;
  private readonly subs = new Map<string, Viewer>();
  private sendTimer?: ReturnType<typeof setTimeout>;
  private viewTimer?: ReturnType<typeof setTimeout>;
  private nextPiece = 0;
  private seq = 0;
  private readonly tag = Math.random().toString(36).slice(2, 8);

  constructor(private readonly io: HostIo) {}

  /**
   * The GM's Excalidraw changed. Sent SEND_MS after the last change. Elements the others
   * do not take (web embeds) and a background they do not take are not sent; the GM's
   * board says so (Board.tsx).
   */
  setScene(els: readonly BoardEl[], files: Record<string, BoardFile>, bg?: string, grid?: BoardGrid): void {
    this.grid = boardGrid(grid);
    this.els = els.filter(validEl);
    for (const f of Object.values(files)) this.files.set(f.id, f);
    if (bg === undefined || validBg(bg)) this.bg = bg;
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = setTimeout(() => this.flush(), SEND_MS);
  }

  /** The GM's view moved. Sent VIEW_MS after it stops. */
  setView(v: BoardView): void {
    if (!viewChanged(this.view, v)) return;
    this.view = v;
    if (this.viewTimer) clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => this.notifyViewers(), VIEW_MS);
  }

  subscribe(id: string, uuid: string, now = Date.now()): void {
    const old = this.subs.get(id);
    if (old?.uuid === uuid && (now - old.at < ASK_MS || !old.versions)) return;
    old?.ack?.finish(false);
    const sub: Viewer = { id, uuid, at: now, files: new Set(), busy: false, pending: false };
    this.subs.set(id, sub);
    this.schedule(sub);
  }

  ack(id: string, uuid: string, packet: string) {
    const sub = this.subs.get(id);
    if (sub?.uuid === uuid && sub.ack?.packet === packet) sub.ack.finish(true);
  }

  /** Stop pending deliveries without throwing away the GM's working scene. */
  disconnectViewers(): void {
    clearTimeout(this.sendTimer);
    clearTimeout(this.viewTimer);
    for (const sub of this.subs.values()) sub.ack?.finish(false);
    this.subs.clear();
  }

  reset(): void {
    this.disconnectViewers();
    this.els = [];
    this.files.clear();
    this.bg = this.grid = undefined;
    this.view = null;
    this.nextPiece = 0;
    this.note(false);
  }

  viewers() {
    return [...this.subs.values()].filter(s => this.current(s)).map(s => s.uuid);
  }

  get watching(): number { return this.viewers().length; }

  flush(): void {
    clearTimeout(this.sendTimer);
    this.notifyViewers();
  }

  private notifyViewers() {
    for (const sub of this.subs.values()) this.schedule(sub);
  }

  private current(sub: Viewer) {
    if (this.subs.get(sub.id) !== sub) return false;
    if (this.io.uuidOf(sub.id) === sub.uuid) return true;
    this.subs.delete(sub.id);
    sub.ack?.finish(false);
    return false;
  }

  private note(on: boolean) {
    if (this.tooLarge === on) return;
    this.tooLarge = on;
    this.onNote();
  }

  // At most one work item and one in-flight payload per viewer. Edits arriving
  // during a slow transfer fold into the next diff against its confirmed scene.
  private schedule(sub: Viewer) {
    if (!this.current(sub)) return;
    sub.pending = true;
    if (sub.busy) return;
    sub.busy = true;
    void this.drain(sub).catch(error => console.warn('Board delivery failed', error))
      .finally(() => {
        sub.busy = false;
        if (sub.pending) this.schedule(sub);
      });
  }

  private async drain(sub: Viewer) {
    while (this.current(sub) && sub.pending) {
      sub.pending = false;
      const live = this.els.filter(e => !e.isDeleted);
      const full = !sub.versions;
      const { changed, gone } = diff(sub.versions ?? new Map(), live);
      const bg = this.bg;
      const grid = this.grid;
      if (full || changed.length || gone.length || bg !== sub.bg || JSON.stringify(grid) !== JSON.stringify(sub.grid)) {
        const versions = new Map(live.map(e => [e.id, e.version]));
        const payload: BoardPayload = { k: 'els', els: changed, bg, grid,
          ...(full ? { full: true } : {}), ...(gone.length ? { gone } : {}) };
        const sent = await this.deliver(sub, payload);
        if (sent === null) {
          this.note(true);
          if (full && this.current(sub)) this.subs.delete(sub.id);
          return;
        }
        if (!sent) continue;
        this.note(false);
        sub.versions = versions;
        sub.bg = bg;
        sub.grid = grid;
      }
      if (!this.current(sub)) return;
      if (this.view && viewChanged(sub.view ?? null, this.view)) {
        sub.view = this.view;
        this.io.view(sub.uuid, this.view);
      }
      for (const id of fileIdsOf(live)) {
        if (sub.pending) break;
        const file = this.files.get(id);
        if (sub.files.has(id) || !file || !sendableFile(file)) continue;
        if (!await this.deliver(sub, { k: 'file', file })) break;
        sub.files.add(id);
      }
    }
  }

  // false means retry from the latest scene, null means the payload cannot fit.
  private async deliver(sub: Viewer, payload: BoardPayload): Promise<boolean | null> {
    const packet = this.tag + '_' + ++this.seq;
    const pieces = cut(payload, packet);
    if (!pieces) return null;
    for (const piece of pieces) {
      if (!await this.room(sub) || !this.current(sub)) return false;
      const ack = piece.i === piece.n - 1 && this.answer(sub, packet);
      try {
        this.io.piece(sub.uuid, piece);
      } catch {
        sub.ack?.finish(false);
        sub.versions = undefined;
        sub.pending = true;
        await sleep(1000);
        return false;
      }
      if (ack && !await ack) {
        sub.versions = undefined;
        sub.pending = true;
        return false;
      }
    }
    return true;
  }

  /**
   * The viewer's answer to the last piece of a payload. It can only come once that piece
   * has left this device, so the answer is late only after two checks in a row saw
   * nothing leave the channel: a slow uplink gets the time it needs, a dead one does not.
   */
  private answer(sub: Viewer, packet: string) {
    return new Promise<boolean>(resolve => {
      let least = Infinity;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        sub.ack = undefined;
        resolve(ok);
      };
      const check = () => {
        const left = this.io.buffered?.(sub.uuid) ?? 0;
        if (left >= least) return finish(false);
        least = left;
        timer = setTimeout(check, STUCK_MS / 2);
      };
      sub.ack = { packet, finish };
      timer = setTimeout(check, STUCK_MS / 2);
    });
  }

  private async room(sub: Viewer) {
    const start = Date.now();
    while ((this.io.buffered?.(sub.uuid) ?? 0) > HIGH_WATER) {
      if (!this.current(sub)) return false;
      if (Date.now() - start >= STUCK_MS) {
        sub.versions = undefined;
        sub.pending = true;
        return false;
      }
      await sleep(50);
    }
    // Reserve bandwidth only once this connection is ready. A blocked peer
    // must not hold up the others or build an unbounded queue of old scenes.
    const now = Date.now();
    this.nextPiece = Math.max(this.nextPiece, now) + PIECE_MS;
    await sleep(this.nextPiece - now);
    return true;
  }
}

interface Viewer {
  id: string;
  uuid: string;
  at: number;
  busy: boolean;
  pending: boolean;
  versions?: Map<string, number>;
  bg?: string;
  grid?: BoardGrid;
  view?: BoardView;
  files: Set<string>;
  ack?: { packet: string; finish(ok: boolean): void };
}

// --- a viewing page ---

/**
 * A page that shows the GM's board: puts the pieces together and keeps the scene. The
 * board component reads `els`, `files`, `bg` and `view`, and redraws when `rev` goes up.
 */
export class BoardClient {
  els: BoardEl[] = [];
  readonly files = new Map<string, BoardFile>();
  bg: string | undefined;
  grid?: BoardGrid;
  view: BoardView | null = null;
  /** The whole scene has arrived at least once since the board was opened. */
  whole = false;
  /** Goes up at every change, so a component knows when to redraw. */
  rev = 0;
  private readonly pieces = new Pieces();
  onChange: () => void = () => undefined;

  private lastPacket?: { tag: string; seq: number };

  take(p: BoardPiece): boolean {
    const [tag, number] = p.id.split('_');
    const seq = Number(number);
    if (this.lastPacket?.tag === tag && seq <= this.lastPacket.seq) return false;
    const payload = this.pieces.add(p);
    if (!payload) return false;
    if (payload.k === 'file') {
      this.files.set(payload.file.id, payload.file);
    } else {
      // Changes that arrive before the whole scene would be wiped by it anyway.
      if (!payload.full && !this.whole) return false;
      this.els = merge(this.els, payload);
      if (payload.full) this.whole = true;
      if (payload.grid || payload.full) this.grid = payload.grid;
      if (payload.bg !== undefined || payload.full) this.bg = payload.bg;
    }
    if (Number.isSafeInteger(seq)) this.lastPacket = { tag, seq };
    this.rev++;
    this.onChange();
    return true;
  }

  takeView(v: BoardView): void {
    this.view = v;
    this.rev++;
    this.onChange();
  }

  reset(): void {
    this.els = [];
    this.files.clear();
    this.bg = undefined;
    this.grid = undefined;
    this.view = null;
    this.whole = false;
    this.lastPacket = undefined;
    this.pieces.clear();
    this.rev++;
    this.onChange();
  }
}
