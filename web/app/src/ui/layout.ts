// Where the faces and the shared screen go, worked out from the free space.
//
// Why from the space and not from the head count (GM, 2026-12-17, OPEN-QUESTIONS 74):
// when the chat is dragged wider or the window is small, the tiles must move and
// shrink so that everyone stays fully visible. Pure functions, so they are unit-tested.

export const GAP = 10;
const ASPECT = 16 / 9;

export interface Fit {
  cols: number;
  rows: number;
  /** Size of one tile, in whole pixels. */
  w: number;
  h: number;
}

/** The largest 16:9 tiles so that all n fit into the box, in rows of equal length. */
export function fitGrid(n: number, boxW: number, boxH: number, gap = GAP, aspect = ASPECT): Fit {
  if (n <= 0 || boxW <= 0 || boxH <= 0) return { cols: 1, rows: 1, w: 0, h: 0 };
  let best: Fit = { cols: 1, rows: n, w: 0, h: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (boxW - gap * (cols - 1)) / cols;
    let h = w / aspect;
    const maxH = (boxH - gap * (rows - 1)) / rows;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    if (w > best.w) best = { cols, rows, w, h };
  }
  return { ...best, w: Math.max(0, Math.floor(best.w)), h: Math.max(0, Math.floor(best.h)) };
}

/**
 * Grid with a shared screen or the board (2026-12-19, the assistant's choice, the GM has not
 * chosen): the shared thing takes a place GRID_SHARE_SPAN cells wide and high, the faces
 * flow around it. 1 puts it back to one cell like a face (as before).
 */
export const GRID_SHARE_SPAN: number = 2;

/**
 * The largest 16:9 cells for n faces and the shared thing spanning `span` cells each way
 * (top left), the faces filling the cells beside it first, then whole rows below.
 */
export function fitGridShare(n: number, boxW: number, boxH: number, span = GRID_SHARE_SPAN, gap = GAP, aspect = ASPECT): Fit {
  if (span <= 1) return fitGrid(n + 1, boxW, boxH, gap, aspect);
  if (boxW <= 0 || boxH <= 0) return { cols: span, rows: span, w: 0, h: 0 };
  let best: Fit = { cols: span, rows: span, w: 0, h: 0 };
  for (let cols = span; cols <= n + span; cols++) {
    const beside = (cols - span) * span;
    const rows = span + Math.ceil(Math.max(0, n - beside) / cols);
    let w = (boxW - gap * (cols - 1)) / cols;
    let h = w / aspect;
    const maxH = (boxH - gap * (rows - 1)) / rows;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    if (w > best.w) best = { cols, rows, w, h };
  }
  return { ...best, w: Math.max(0, Math.floor(best.w)), h: Math.max(0, Math.floor(best.h)) };
}

/**
 * Grid with a share: the faces of a partial last row below the share (`count` of them),
 * and by how many half cells they move right to be centred. Zero when the last row is full
 * or the faces end beside the share.
 */
export function lastRowOffset(n: number, cols: number, span = GRID_SHARE_SPAN): { count: number; halves: number } {
  const below = n - (cols - span) * span;
  const m = below > 0 ? below % cols : 0;
  return m === 0 ? { count: 0, halves: 0 } : { count: m, halves: cols - m };
}

/** The person's choice in Settings. */
export type LayoutPref = 'auto' | 'side' | 'top' | 'grid' | 'speaker';
export const LAYOUTS: { id: LayoutPref; label: string; what: string }[] = [
  { id: 'auto', label: 'Auto', what: 'Fit faces around the board or shared screen' },
  { id: 'side', label: 'Side', what: 'Show faces beside the board or shared screen when space allows' },
  { id: 'top', label: 'Top', what: 'Show faces above the board or shared screen when space allows' },
  { id: 'grid', label: 'Grid', what: GRID_SHARE_SPAN > 1 ? 'Give the board or shared screen a larger tile' : 'Give every tile the same size' },
  { id: 'speaker', label: 'Speaker', what: 'Enlarge the active speaker alongside any board or shared screen' },
];

export interface Plan {
  /** grid: only tiles (the share, if any, is one of them). side / top: the share is big, the faces sit in a strip. */
  mode: 'grid' | 'side' | 'top';
  /** The strip's box (or the whole stage in grid mode). */
  faces: { w: number; h: number };
  tile: Fit;
  /** The picture of the shared screen, when it is shown big (or the speaker's tile, see below). */
  share?: { w: number; h: number };
  /** Grid with a share: the share spans this many cells each way (GRID_SHARE_SPAN), top left. */
  span?: number;
  /** "Speaker big": one person's tile is big. Without a share it takes the big box (N6). */
  speaker?: true;
  /**
   * "Speaker big" with a shared screen or the board (GM, 2026-12-19: "let's make board and
   * talking person an equal size"): two boxes of the size "share", the shared thing and the
   * speaker's tile, beside each other ("row") or one above the other ("col").
   */
  pair?: 'row' | 'col';
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The share's aspect for something that takes whatever room it gets: the board (N10) has
 * no picture size of its own, so it fills the space the strip leaves.
 */
export const FILL = 0;

function contain(boxW: number, boxH: number, aspect: number): { w: number; h: number } {
  if (boxW <= 0 || boxH <= 0) return { w: 0, h: 0 };
  if (!(aspect > 0)) return { w: Math.floor(boxW), h: Math.floor(boxH) };
  const w = Math.min(boxW, boxH * aspect);
  return { w: Math.floor(w), h: Math.floor(w / aspect) };
}

/**
 * The share (or the speaker's tile) big, the faces in a strip beside it or above it.
 * 2026-12-19, after measuring with the chat dragged wide: the strip starts at a modest
 * size (a fifth of the width at the side, a little over a fifth of the height on top),
 * and then takes every pixel the big picture cannot use, because the picture keeps its
 * shape: a 16:9 screen in a wide stage leaves room at its sides, and that room now goes
 * to bigger faces instead of an empty band. The board (FILL) uses any room, so its
 * strip stays at the modest size.
 */
function withStrip(mode: 'side' | 'top', n: number, W: number, H: number, shareAspect: number): Plan {
  if (n === 0) return { mode, faces: { w: 0, h: 0 }, tile: fitGrid(0, 0, 0), share: contain(W, H, shareAspect) };
  if (mode === 'side') {
    let room = clamp(W * 0.2, 150, 300);
    if (shareAspect > 0) room = Math.max(room, W - GAP - Math.min(W - room - GAP, H * shareAspect));
    const tile = fitGrid(n, room, H);
    // The strip takes only what its tiles use; the rest goes to the share.
    const used = tile.cols * tile.w + GAP * (tile.cols - 1);
    return { mode, faces: { w: used, h: H }, tile, share: contain(W - used - GAP, H, shareAspect) };
  }
  let room = clamp(H * 0.22, 90, 190);
  if (shareAspect > 0) room = Math.max(room, H - GAP - Math.min(H - room - GAP, W / shareAspect));
  const tile = fitGrid(n, W, room);
  const used = tile.rows * tile.h + GAP * (tile.rows - 1);
  return { mode, faces: { w: W, h: used }, tile, share: contain(W, H - used - GAP, shareAspect) };
}

/**
 * The least part of the stage the big picture should get in a strip layout (2026-12-19):
 * with the faces at the side, half the stage's height; with the faces on top, half its
 * width. Below that the strip is in the wrong place for this stage (a side strip in a
 * narrow stage leaves a short, letterboxed screen: 348 px wide in the measuring of
 * 2026-12-19), and the strip goes to the other place. Half and not more, so that a chosen
 * layout holds on ordinary screens and does not flip back and forth while the chat is
 * dragged a little.
 */
export const MIN_SHARE_PART = 0.5;
export const sensible = (p: Plan, W: number, H: number): boolean =>
  !p.share || (p.mode === 'side' ? p.share.h >= MIN_SHARE_PART * H - 1 : p.share.w >= MIN_SHARE_PART * W - 1);

/** "Faces at the side" or "on top", or the other place when the chosen one is not sensible here and the other is (or shows the share larger). */
function chosenStrip(mode: 'side' | 'top', n: number, W: number, H: number, aspect: number): Plan {
  const p = withStrip(mode, n, W, H, aspect);
  if (sensible(p, W, H)) return p;
  const q = withStrip(mode === 'side' ? 'top' : 'side', n, W, H, aspect);
  return sensible(q, W, H) || area(q) > area(p) ? q : p;
}

const area = (p: Plan) => (p.share?.w ?? 0) * (p.share?.h ?? 0);

/**
 * n faces in a stage of W by H pixels. Without a share it is always the grid. With one,
 * "auto" takes the strip place that leaves the share's picture larger.
 */
export function plan(pref: LayoutPref, hasShare: boolean, n: number, W: number, H: number, shareAspect = ASPECT): Plan {
  // "Speaker big" (N6): without a share, one of the n tiles takes the share's place and the
  // other n - 1 sit in the strip (one tile alone is just the grid). With a share, the
  // speaker's tile and the shared thing get two places of the same size.
  if (pref === 'speaker' && !hasShare && n >= 2) return { ...bestStrip(n - 1, W, H, ASPECT), speaker: true };
  if (pref === 'speaker' && hasShare && n >= 1) return pairPlan(n - 1, W, H, shareAspect);
  if (!hasShare) return { mode: 'grid', faces: { w: W, h: H }, tile: fitGrid(n, W, H) };
  if (pref === 'grid') {
    if (GRID_SHARE_SPAN > 1) return { mode: 'grid', faces: { w: W, h: H }, tile: fitGridShare(n, W, H), span: GRID_SHARE_SPAN };
    return { mode: 'grid', faces: { w: W, h: H }, tile: fitGrid(n + 1, W, H) };
  }
  if (pref === 'side' || pref === 'top') return chosenStrip(pref, n, W, H, shareAspect);
  return bestStrip(n, W, H, shareAspect);
}

/**
 * The shared thing and the speaker's tile as two boxes of one size, the other k faces in a
 * strip. Of the four ways (strip at the side or on top, the two boxes in a row or a column)
 * the one that shows the speaker's 16:9 picture largest wins.
 */
function pairPlan(k: number, W: number, H: number, shareAspect: number): Plan {
  let best: Plan | null = null;
  let score = -1;
  for (const mode of ['side', 'top'] as const) {
    // The strip as withStrip makes it; the room it leaves is split in two.
    const strip = withStrip(mode, k, W, H, FILL);
    const room = strip.share!;
    for (const pair of ['row', 'col'] as const) {
      const halfW = pair === 'row' ? (room.w - GAP) / 2 : room.w;
      const halfH = pair === 'col' ? (room.h - GAP) / 2 : room.h;
      const box = contain(halfW, halfH, shareAspect);
      const face = contain(box.w, box.h, ASPECT);
      const s = face.w * face.h;
      if (s > score) {
        score = s;
        best = { mode, faces: strip.faces, tile: strip.tile, share: box, speaker: true, pair };
      }
    }
  }
  return best!;
}

/** The strip at the side or on top, whichever leaves the big picture larger. */
function bestStrip(n: number, W: number, H: number, aspect: number): Plan {
  const side = withStrip('side', n, W, H, aspect);
  const top = withStrip('top', n, W, H, aspect);
  // By area: the same as by width for a fixed aspect, and right for FILL too.
  return area(top) > area(side) ? top : side;
}

export interface Rect { x: number; y: number; w: number; h: number }

/**
 * Where everything goes, as boxes inside the W by H stage, for a page that places its
 * tiles itself ("Speaker big"): the big box, if the plan has one, and one box per tile of
 * the strip (or of the grid), in order. The same places the flex layout gives the other
 * modes: everything centred, rows of the strip centred, the strip left of or above the big box.
 * Why boxes: "Speaker big" moves a tile between the strip and the big place, and a tile
 * that moved to another parent element would be built anew, its sound cut for a moment.
 */
export function place(p: Plan, k: number, W: number, H: number): { big?: Rect; second?: Rect; tiles: Rect[] } {
  const { w, h, cols } = p.tile;
  const grid = (fx: number, fy: number, fw: number, fh: number): Rect[] => {
    const out: Rect[] = [];
    const rows = Math.ceil(k / cols);
    const gh = rows * h + GAP * (rows - 1);
    const gy = fy + (fh - gh) / 2;
    for (let r = 0; r < rows; r++) {
      const m = Math.min(cols, k - r * cols);
      const rx = fx + (fw - (m * w + GAP * (m - 1))) / 2;
      for (let c = 0; c < m; c++) out.push({ x: Math.round(rx + c * (w + GAP)), y: Math.round(gy + r * (h + GAP)), w, h });
    }
    return out;
  };
  if (p.span && p.span > 1) {
    // The share at the top left over span × span cells, the k faces in the free cells row by row
    // (as CSS grid places them with "dense"); the whole grid centred in the stage.
    const S = p.span;
    const gw = cols * w + GAP * (cols - 1);
    const gh = p.tile.rows * h + GAP * (p.tile.rows - 1);
    const x0 = (W - gw) / 2;
    const y0 = (H - gh) / 2;
    const big = { x: Math.round(x0), y: Math.round(y0), w: S * w + GAP * (S - 1), h: S * h + GAP * (S - 1) };
    const out: Rect[] = [];
    const last = lastRowOffset(k, cols, S);
    for (let i = 0; out.length < k; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      if (r < S && c < S) continue;
      // The partial last row below the share is centred, as rows are in the plain grid.
      const shift = out.length >= k - last.count ? last.halves * (w + GAP) / 2 : 0;
      out.push({ x: Math.round(x0 + c * (w + GAP) + shift), y: Math.round(y0 + r * (h + GAP)), w, h });
    }
    return { big, tiles: out };
  }
  if (p.mode === 'grid' || !p.share) return { tiles: k ? grid(0, 0, W, H) : [] };
  const s = p.share;
  const strip = k > 0;
  if (p.pair) {
    // Two boxes of one size: the shared thing first, the speaker's tile after it.
    const pw = p.pair === 'row' ? 2 * s.w + GAP : s.w;
    const ph = p.pair === 'col' ? 2 * s.h + GAP : s.h;
    const side = p.mode === 'side';
    const x0 = side ? (W - ((strip ? p.faces.w + GAP : 0) + pw)) / 2 : 0;
    const y0 = side ? 0 : (H - ((strip ? p.faces.h + GAP : 0) + ph)) / 2;
    const px = side ? x0 + (strip ? p.faces.w + GAP : 0) : (W - pw) / 2;
    const py = side ? (H - ph) / 2 : y0 + (strip ? p.faces.h + GAP : 0);
    const big = { x: Math.round(px), y: Math.round(py), w: s.w, h: s.h };
    const second = p.pair === 'row' ? { ...big, x: big.x + s.w + GAP } : { ...big, y: big.y + s.h + GAP };
    return { big, second, tiles: strip ? (side ? grid(x0, 0, p.faces.w, H) : grid(0, y0, W, p.faces.h)) : [] };
  }
  if (p.mode === 'side') {
    const total = (strip ? p.faces.w + GAP : 0) + s.w;
    const x0 = (W - total) / 2;
    const big = { x: Math.round(x0 + (strip ? p.faces.w + GAP : 0)), y: Math.round((H - s.h) / 2), w: s.w, h: s.h };
    return { big, tiles: strip ? grid(x0, 0, p.faces.w, H) : [] };
  }
  const total = (strip ? p.faces.h + GAP : 0) + s.h;
  const y0 = (H - total) / 2;
  const big = { x: Math.round((W - s.w) / 2), y: Math.round(y0 + (strip ? p.faces.h + GAP : 0)), w: s.w, h: s.h };
  return { big, tiles: strip ? grid(0, y0, W, p.faces.h) : [] };
}

/**
 * A phone (N13): n tiles that fill the box, in the number of columns that makes them
 * closest to square. Tiles are not kept at 16:9 here: the video is cropped to the tile,
 * and on a small screen a bigger face is worth more than the whole picture. A tall box
 * (a phone held upright) gets one or two columns, a wide one (held sideways) one or two rows.
 */
export function fillGrid(n: number, W: number, H: number, gap = GAP): Fit {
  if (n <= 0 || W <= 0 || H <= 0) return { cols: 1, rows: 1, w: 0, h: 0 };
  const tall = H >= W;
  let best: Fit | null = null;
  let score = Infinity;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    if (tall ? cols > 2 : rows > 2) continue;
    // A column or row left empty would only waste room.
    if (cols > 1 && rows * cols - n >= rows) continue;
    const w = (W - gap * (cols - 1)) / cols;
    const h = (H - gap * (rows - 1)) / rows;
    if (w <= 0 || h <= 0) continue;
    const s = Math.abs(Math.log(w / h));
    if (s < score) {
      score = s;
      best = { cols, rows, w: Math.floor(w), h: Math.floor(h) };
    }
  }
  return best ?? { cols: 1, rows: n, w: Math.floor(W), h: Math.max(0, Math.floor((H - gap * (n - 1)) / n)) };
}

/**
 * The phone layout (N13), for players' pages on a narrow screen. Nothing shared: the faces
 * fill the stage. A shared screen or the board: on top of the faces when the phone is held
 * upright (the faces fill what is left below), at the left when it is held sideways (the
 * faces in a column beside it). The person's own layout choice does not apply here: a
 * phone has room for one way only.
 */
export function phonePlan(hasShare: boolean, n: number, W: number, H: number, shareAspect = ASPECT, voiceStrip = false): Plan {
  if (!hasShare) return { mode: 'grid', faces: { w: W, h: H }, tile: fillGrid(n, W, H) };
  if (n === 0) return { mode: 'top', faces: { w: 0, h: 0 }, tile: fillGrid(0, 0, 0), share: contain(W, H, shareAspect) };
  if (voiceStrip) {
    const h = Math.min(44, H);
    const share = contain(W, Math.max(0, H - h - GAP), shareAspect);
    return { mode: 'top', faces: { w: W, h }, tile: fillGrid(1, W, h), share };
  }
  if (H >= W) {
    // Upright: the share's picture as wide as the screen, at most 60 % of the height
    // (the board takes 55 %), so the faces keep a useful size below it.
    const share = contain(W, Math.floor(H * (shareAspect > 0 ? 0.6 : 0.55)), shareAspect);
    const left = Math.max(0, H - share.h - GAP);
    return { mode: 'top', faces: { w: W, h: left }, tile: fillGrid(n, W, left), share };
  }
  // Sideways: the faces in one column (two with many people), about a quarter of the width.
  const cols = n > 3 ? 2 : 1;
  const stripW = Math.floor(clamp(W * (cols === 2 ? 0.34 : 0.24), 110, 320));
  const rows = Math.ceil(n / cols);
  const tile = { cols, rows, w: Math.floor((stripW - GAP * (cols - 1)) / cols), h: Math.max(0, Math.floor((H - GAP * (rows - 1)) / rows)) };
  return { mode: 'side', faces: { w: stripW, h: H }, tile, share: contain(W - stripW - GAP, H, shareAspect) };
}
