// The middle of the table: the faces, and the shared screen when there is one.
// Sizes come from layout.ts, fed with the free space measured here.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { canPickSpeakers } from '../rtc/media';
import { FILL, lastRowOffset, phonePlan, place, plan, type LayoutPref } from './layout';

interface Props {
  /** The shared screen, if any. */
  share: MediaStream | null;
  /** Whose screen it is, for the label. */
  shareName: string;
  /** The GM's own page does not play the shared tab's sound back. */
  shareMuted: boolean;
  speakerId?: string;
  layout: LayoutPref;
  tiles: ReactElement[];
  /**
   * "Speaker big" (N6): the key of the tile to show big. While a screen or the board is
   * shown it gets a place of the same size beside it. Absent or not among the tiles: the first tile.
   */
  big?: string;
  /**
   * One muted line about the stage ("Nobody else is here yet."). It gets a strip of its own
   * at the bottom of the stage and the tiles are planned in the rest, so it never sits on a
   * tile's edge; with no tile at all it is centred in the stage (GM, 2026-12-19 09:13).
   */
  hint?: string | null;
  /**
   * The board (N10), shown where a shared screen would be; never together with one. It
   * fills the space the faces leave, since it has no picture size of its own.
   */
  board?: ReactNode;
  /** A player's page on a phone (N13): the faces fill the screen, a share sits on top of them. */
  phone?: boolean;
  /** A single speaking indicator replaces the grid in the phone's data-saving view. */
  voiceStrip?: boolean;
  /**
   * 📁 Files in the wide size (the GM, 2026-12-19): they take the middle, the faces go to a
   * strip on top. Given as the place to hold them (Table moves one element in, as the board
   * does here), so the open note keeps its state between the wide and the side size. A
   * shared screen or the board stays mounted under them, hidden: the board keeps its undo
   * and does not load again, and the shared tab's sound goes on.
   */
  files?: (el: HTMLDivElement | null) => void;
}

export function Stage({ share, shareName, shareMuted, speakerId, layout, tiles, big: bigKey, hint, board, phone, voiceStrip, files }: Props) {
  const box = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState(16 / 9);

  // The measured element is another one when the page switches between placed tiles
  // ("Speaker big") and the flex layout, e.g. a phone turned to the phone layout (N13).
  const placed = layout === 'speaker' && !phone;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [placed]);

  // "Speaker big" animates tiles that move, but not on the first render, when every size
  // is still 0 and they would fly in from the corner. Once the real places are in the DOM,
  // reading a size makes the browser take them as the start, and only then are moves animated.
  const [moving, setMoving] = useState(false);
  const measured = size.w > 0 && size.h > 0;
  useLayoutEffect(() => {
    if (!measured || moving || !box.current) return;
    void box.current.offsetWidth;
    setMoving(true);
  }, [measured, moving]);

  // The board is drawn into one element of its own that stays in the same place in React's
  // tree whatever the layout (a portal, the last child of <main> below); only that element
  // moves into the board's place on the page. Otherwise a change of layout would make a new
  // Excalidraw: the GM would lose undo and the board would load from disk again, and every
  // other page would ask the GM for the whole board again.
  const [boardHome] = useState(() => {
    const d = document.createElement('div');
    d.className = 'board-home';
    return d;
  });
  const holdBoard = useCallback((el: HTMLDivElement | null) => {
    if (el && boardHome.parentNode !== el) el.appendChild(boardHome);
  }, [boardHome]);
  const boardHere = !share && board ? createPortal(board, boardHome) : null;

  // The stage's line sits right under what the stage shows, not at the stage's foot far below
  // a tile in the middle. The tiles are planned above a strip as tall as the line, so there is
  // always room under them. Placed tiles move with an animation: their end place is in their style.
  const hintBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const line = hintBox.current;
    const inner = box.current;
    if (!line) return;
    if (!inner || line.classList.contains('alone')) { line.style.top = ''; return; }
    const top0 = inner.getBoundingClientRect().top;
    let bottom = 0;
    for (const el of inner.querySelectorAll<HTMLElement>(':scope > .slot, :scope > .share, :scope > .board, :scope > .files-slot, :scope > .faces > *')) {
      if (el.style.visibility === 'hidden' || el.style.display === 'none') continue;
      const t = parseFloat(el.style.top);
      const h = parseFloat(el.style.height);
      const b = el.parentElement === inner && !isNaN(t) && !isNaN(h) ? t + h : el.getBoundingClientRect().bottom - top0;
      if (b > bottom) bottom = b;
    }
    line.style.top = bottom > 0 ? `${Math.round(inner.offsetTop + Math.min(bottom, inner.clientHeight))}px` : '';
  });

  const shown = !!share || !!board;
  const wide = !!files && !phone;
  const alone = !shown && !wide && tiles.length === 0;
  const hintLine = hint ? <div className={'empty-line stage-hint' + (alone ? ' alone' : '')} ref={hintBox} data-stage-hint role="status"><span>{hint}</span></div> : null;
  const withHint = hint && !alone ? ' with-hint' : '';
  const shareAspect = share ? aspect : board ? FILL : 16 / 9;
  const p = phone ? phonePlan(shown, tiles.length, size.w, size.h, shareAspect, voiceStrip)
    // The files take whatever room the strip of faces on top leaves.
    : wide ? plan('top', true, tiles.length, size.w, size.h, FILL)
    : plan(layout, shown, tiles.length, size.w, size.h, shareAspect);
  /**
   * Where a shared screen or the board waits while the files are wide: laid out at the
   * stage's size, still playing, out of sight and out of reach. Excalidraw sets some of its
   * buttons visible and clickable itself, so hiding takes opacity and a place behind
   * everything as well as "visibility".
   */
  const hidden: CSSProperties = { position: 'absolute', left: 0, top: 0, width: Math.max(1, size.w), height: Math.max(1, size.h), visibility: 'hidden', opacity: 0, pointerEvents: 'none', zIndex: -1, overflow: 'hidden' };
  /** The middle: the shared screen, or the place of the board. */
  const middle = (style?: CSSProperties, tile?: boolean) => share
    ? <ShareView stream={share} name={shareName} muted={shareMuted} speakerId={speakerId} onAspect={setAspect} style={style} tile={tile} />
    : <div className={'board' + (tile ? ' tile' : '')} data-board-view={tile ? 'tile' : 'big'} style={style} ref={holdBoard} />;

  if (layout === 'speaker' && !phone) {
    // Every tile is placed by hand in one parent, so a tile that moves between the strip and
    // the big place stays the same element: its video and sound go on without a break.
    const bigTile = p.speaker ? (tiles.find((t) => t.key === bigKey) ?? tiles[0]) : undefined;
    const strip = bigTile ? tiles.filter((t) => t !== bigTile) : tiles;
    const at = place(p, strip.length, size.w, size.h);
    const rect = (r: { x: number; y: number; w: number; h: number } | undefined): CSSProperties =>
      r ? { left: r.x, top: r.y, width: r.w, height: r.h } : { display: 'none' };
    return (
      <main className="stage-area">
        <section className={'stage-inner placed ' + p.mode + (moving ? ' moving' : '') + withHint} ref={box} data-layout={p.mode} data-speaker={p.speaker ? '1' : undefined} data-pair={p.pair} data-cols={p.tile.cols} data-share={shown ? '1' : undefined} data-files-wide={wide ? '1' : undefined}>
          {shown && middle(wide ? hidden : rect(at.big))}
          {wide && <div className="files-slot" style={rect(at.big)} ref={files} />}
          {tiles.map((t) => {
            const i = strip.indexOf(t);
            const isBig = t === bigTile;
            return <div key={t.key} className="slot" data-slot={isBig ? 'big' : 'strip'} style={rect(isBig ? (p.pair ? at.second : at.big) : at.tiles[i])}>{t}</div>;
          })}
        </section>
        {hintLine}
        {boardHere}
      </main>
    );
  }

  const big = (shown || wide) && p.share;
  // Grid with a share (2026-12-19): a CSS grid, the share spanning `span` cells, the faces
  // flowing around it. The same elements as in the flex layout, so nothing is built anew.
  const span = shown && !big && p.span && p.span > 1 ? p.span : 0;
  const facesStyle = {
    width: p.faces.w,
    height: p.faces.h,
    '--tile-w': `${p.tile.w}px`,
    '--tile-h': `${p.tile.h}px`,
    '--cols2': p.tile.cols * 2,
    display: tiles.length === 0 && p.mode !== 'grid' ? 'none' : undefined,
  } as CSSProperties;
  const spanStyle: CSSProperties | undefined = span
    ? { gridColumn: `span ${span * 2}`, gridRow: `span ${span}`, width: span * p.tile.w + 10 * (span - 1), height: span * p.tile.h + 10 * (span - 1) }
    : undefined;
  // The grid runs in half cells, so a partial last row below the share can be centred by an
  // empty spacer in front of it, as the rows of the plain grid are. The tiles keep their keys,
  // so the spacer moves nothing that plays.
  const last = span ? lastRowOffset(tiles.length, p.tile.cols, span) : { count: 0, halves: 0 };
  const flowing = last.count
    ? [...tiles.slice(0, tiles.length - last.count), <div key="grid-spacer" className="grid-spacer" aria-hidden style={{ gridColumn: `span ${last.halves}` }} />, ...tiles.slice(tiles.length - last.count)]
    : tiles;

  return (
    <main className="stage-area">
      <section className={'stage-inner ' + p.mode + (phone ? ' phone' : '') + withHint} ref={box} data-layout={p.mode} data-cols={p.tile.cols} data-share={shown ? '1' : undefined} data-files-wide={wide ? '1' : undefined}>
        {shown && big && middle(wide ? hidden : { width: p.share!.w, height: p.share!.h })}
        {wide && big && <div className="files-slot" style={{ width: p.share!.w, height: p.share!.h }} ref={files} />}
        <div className={'faces' + (span ? ' grid-share' : '')} style={facesStyle} data-span={span || undefined}>
          {shown && !big && middle(spanStyle, true)}
          {flowing}
        </div>
      </section>
      {hintLine}
      {boardHere}
    </main>
  );
}

function ShareView(p: { stream: MediaStream; name: string; muted: boolean; speakerId?: string; onAspect: (a: number) => void; style?: CSSProperties; tile?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (el.srcObject !== p.stream) el.srcObject = p.stream;
    void el.play().catch(() => undefined);
  }, [p.stream]);

  // React sets "muted" only when the element is made; ☕ Away (N5) changes it later.
  useEffect(() => {
    if (video.current) video.current.muted = p.muted;
  }, [p.muted]);

  useEffect(() => {
    const el = video.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el && canPickSpeakers && p.speakerId && !p.muted) void el.setSinkId?.(p.speakerId).catch(() => undefined);
  }, [p.speakerId, p.muted]);

  const sized = () => {
    const el = video.current;
    if (el && el.videoWidth > 0 && el.videoHeight > 0) p.onAspect(el.videoWidth / el.videoHeight);
  };

  return (
    <div ref={frame} className={'share' + (p.tile ? ' tile' : '')} data-share-view={p.tile ? 'tile' : 'big'} style={p.style}>
      <video ref={video} autoPlay playsInline muted={p.muted} onLoadedMetadata={sized} onResize={sized} />
      <span className="nameplate">🖥 {p.name ? `${p.name}'s screen` : 'Shared screen'}</span>
      <button className="tile-menu share-full" title="Full screen" aria-label="Show the shared screen full screen" onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void frame.current?.requestFullscreen?.().catch(() => undefined);
      }}>⛶</button>
    </div>
  );
}
