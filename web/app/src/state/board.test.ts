import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PART_CHARS } from './chat';
import {
  BoardClient, BoardHost, cut, diff, differs, fileIdsOf, importedScene, MAX_BOARD_PARTS, merge, parsePayload, Pieces, scrollFor,
  SEND_MS, validBg, validBoardFile, validEl, ASK_MS, HIGH_WATER, viewChanged, viewOf, VIEW_MS, type BoardEl, type BoardFile, type BoardPiece, type BoardView,
} from './board';

const el = (id: string, version = 1, more: Partial<BoardEl> = {}): BoardEl => ({ id, type: 'rectangle', version, versionNonce: version * 7, index: `a${id}`, x: 0, y: 0, ...more });
const png = (id: string, chars = 8): BoardFile => ({ id, mimeType: 'image/png', dataURL: 'data:image/png;base64,' + 'A'.repeat(chars), created: 1 });

describe('board payloads', () => {
  it('isolates imported images from private pictures kept for undo', () => {
    const image = el('i', 1, { type: 'image', fileId: 'pic' });
    const old = { pic: png('pic') };
    const next = { pic: png('pic', 12) };
    const scene = importedScene([image, image], next, old);
    expect(scene.files).toHaveLength(1);
    expect(scene.files[0].dataURL).toBe(next.pic.dataURL);
    expect(scene.files[0].id).not.toBe('pic');
    expect(scene.elements.map(e => e.fileId)).toEqual([scene.files[0].id, scene.files[0].id]);
    expect(importedScene([image], {}, old).elements[0].fileId).toBeNull();
    expect(importedScene([image], old, old).files).toEqual([]);
  });

  it('cut and put back together, in any order', () => {
    const big = el('big', 3, { points: Array.from({ length: 4000 }, (_, i) => [i, i * 2]) });
    const pieces = cut({ k: 'els', els: [big, el('b')], full: true }, 'p1')!;
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) expect(p.data.length).toBeLessThanOrEqual(PART_CHARS);
    const at = new Pieces();
    const shuffled = [...pieces].reverse();
    let out = null;
    for (const p of shuffled) out = at.add(p) ?? out;
    expect(out).toMatchObject({ k: 'els', full: true });
    expect(out!.k === 'els' && out!.els.map((e) => e.id)).toEqual(['big', 'b']);
  });

  it('a piece twice, or of another length, changes nothing', () => {
    const pieces = cut({ k: 'els', els: [el('a')] }, 'x')!;
    const one: BoardPiece = { ...pieces[0], n: 2 };
    const at = new Pieces();
    expect(at.add(one)).toBeNull();
    expect(at.add(one)).toBeNull();
    expect(at.add({ ...one, n: 3, i: 1 })).toBeNull();
  });

  it('a payload whose pieces stop coming is dropped after a minute', () => {
    const pieces = cut({ k: 'els', els: [el('a', 1, { text: 'x'.repeat(PART_CHARS) })] }, 'y')!;
    const at = new Pieces();
    at.add(pieces[0], 0);
    // The rest arrives too late: the first piece is gone, so it never completes.
    expect(at.add(pieces[1], 61_000)).toBeNull();
  });

  it('a board too large to send is refused', () => {
    expect(cut({ k: 'els', els: [el('a', 1, { text: 'x'.repeat(PART_CHARS * MAX_BOARD_PARTS) })] }, 'z')).toBeNull();
  });

  it('background colours: what Excalidraw offers and takes, nothing that loads anything', () => {
    for (const ok of ['#fff', '#ffffff80', 'transparent', 'red', 'rgb(1, 2, 3)', 'rgba(1,2,3,.5)', 'hsl(120deg 50% 50% / 0.5)', 'hsla(1,2%,3%,1)']) expect(validBg(ok), ok).toBe(true);
    for (const bad of ['url(x)', 'var(--a)', 'red;x', 'rgb(a)', '#ggg', '', 'a'.repeat(41), 7]) expect(validBg(bad), String(bad)).toBe(false);
  });

  it('checks elements, pictures and the whole payload', () => {
    expect(validEl(el('a'))).toBe(true);
    expect(validEl({ ...el('a'), type: 'embeddable' })).toBe(false);
    expect(validEl({ ...el('a'), type: 'iframe' })).toBe(false);
    expect(validEl({ ...el('a'), id: 'a b' })).toBe(false);
    expect(validEl({ ...el('a'), version: 1.5 })).toBe(false);
    expect(validEl({ ...el('a'), fileId: '../x' })).toBe(false);
    expect(validEl([])).toBe(false);
    expect(validBoardFile(png('f1'))).toBe(true);
    expect(validBoardFile({ ...png('f1'), mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml;base64,AAAA' })).toBe(false);
    expect(validBoardFile({ ...png('f1'), dataURL: 'data:image/jpeg;base64,AAAA' })).toBe(false);
    expect(validBoardFile({ ...png('f1'), dataURL: 'data:image/png;base64,<script>' })).toBe(false);
    expect(validBoardFile(png('f1', 4_300_000))).toBe(false);
    expect(parsePayload('nonsense')).toBeNull();
    expect(parsePayload(JSON.stringify({ k: 'els', els: 'x' }))).toBeNull();
    // One element that is not taken is dropped alone; the rest of the payload stands.
    expect(parsePayload(JSON.stringify({ k: 'els', els: [el('a'), { id: 'b' }, { ...el('c'), type: 'embeddable' }] }))).toEqual({ k: 'els', els: [el('a')] });
    // A background that is not taken is left out, not the payload.
    expect(parsePayload(JSON.stringify({ k: 'els', els: [el('a')], bg: 'url(x)' }))).toEqual({ k: 'els', els: [el('a')] });
    expect(parsePayload(JSON.stringify({ k: 'els', els: [], gone: ['a', '../b'] }))).toEqual({ k: 'els', els: [], gone: ['a'] });
    expect(parsePayload(JSON.stringify({ k: 'els', els: [], gone: ['a'], bg: '#fff' }))).toEqual({ k: 'els', els: [], gone: ['a'], bg: '#fff' });
    // Only the known fields of a picture are kept.
    expect(parsePayload(JSON.stringify({ k: 'file', file: { ...png('f'), extra: 1 } }))).toEqual({ k: 'file', file: png('f') });
  });
});

describe('changes between the GM and a page', () => {
  it('diff: what changed since the last send, and what is gone', () => {
    const sent = new Map([['a', 1], ['b', 2], ['c', 1]]);
    const { changed, gone } = diff(sent, [el('a', 1), el('b', 3), el('d', 1)]);
    expect(changed.map((e) => e.id)).toEqual(['b', 'd']);
    expect(gone).toEqual(['c']);
  });

  it('merge: any other version wins (also a lower one: an older copy opened), gone ones go, order by index', () => {
    let have = merge([], { els: [el('b', 1), el('a', 1)], full: true });
    expect(have.map((e) => e.id)).toEqual(['a', 'b']);
    have = merge(have, { els: [el('a', 3, { x: 30 })] });
    expect(have.find((e) => e.id === 'a')!.x).toBe(30);
    have = merge(have, { els: [el('a', 2, { x: 20 })] });
    expect(have.find((e) => e.id === 'a')!.x).toBe(20);
    // The same version again changes nothing.
    const same = merge(have, { els: [el('a', 2, { x: 99 })] });
    expect(same.find((e) => e.id === 'a')!.x).toBe(20);
    have = merge(have, { els: [el('c', 1, { index: 'a0' })], gone: ['b'] });
    expect(have.map((e) => e.id)).toEqual(['c', 'a']);
    // A full scene replaces everything, without the deleted ones.
    expect(merge(have, { els: [el('z'), el('y', 2, { isDeleted: true })], full: true }).map((e) => e.id)).toEqual(['z']);
  });

  it('pictures in use: only those of visible image elements', () => {
    const ids = fileIdsOf([el('i1', 1, { type: 'image', fileId: 'f1' }), el('i2', 1, { type: 'image', fileId: 'f2', isDeleted: true }), el('r')]);
    expect([...ids]).toEqual(['f1']);
  });
});

describe('the view', () => {
  it('a page of another size sees the same part of the board, fitted', () => {
    // The GM: 1000 x 600 canvas at zoom 2, scrolled so that board point (100, 50) is in the middle.
    const gm = { zoom: 2, scrollX: 1000 / 2 / 2 - 100, scrollY: 600 / 2 / 2 - 50 };
    const v = viewOf(gm, 1000, 600)!;
    expect(v).toEqual({ x: 100, y: 50, w: 500, h: 300 });
    // A page half as wide: zoom halves, the centre stays.
    const s = scrollFor(v, 500, 600);
    expect(s.zoom).toBeCloseTo(1);
    expect(viewOf(s, 500, 600)!.x).toBeCloseTo(100);
    expect(viewOf(s, 500, 600)!.y).toBeCloseTo(50);
    // The same size: exactly the GM's scroll.
    const same = scrollFor(v, 1000, 600);
    expect(differs(same, gm)).toBe(false);
  });

  it('zoom stays within Excalidraw limits; nothing for a canvas of no size', () => {
    expect(scrollFor({ x: 0, y: 0, w: 1, h: 1 }, 1000, 1000).zoom).toBe(30);
    expect(scrollFor({ x: 0, y: 0, w: 1e6, h: 1e6 }, 100, 100).zoom).toBe(0.1);
    expect(viewOf({ zoom: 1, scrollX: 0, scrollY: 0 }, 0, 600)).toBeNull();
  });

  it('a move of a part of a pixel is not a move', () => {
    const a = { zoom: 1, scrollX: 10, scrollY: 10 };
    expect(differs(a, { ...a, scrollX: 10.2 })).toBe(false);
    expect(differs(a, { ...a, scrollX: 12 })).toBe(true);
    expect(differs(a, { ...a, zoom: 1.1 })).toBe(true);
    const v: BoardView = { x: 0, y: 0, w: 1000, h: 500 };
    expect(viewChanged(v, { ...v, x: 0.1 })).toBe(false);
    expect(viewChanged(v, { ...v, x: 5 })).toBe(true);
    expect(viewChanged(null, v)).toBe(true);
  });
});

describe('BoardHost and BoardClient', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A GM host wired to clients by connection, as the session does it. */
  function wire() {
    const clients = new Map<string, BoardClient>();
    const at = new Map<string, string>();
    const sent: { uuid: string; kind: 'piece' | 'view' }[] = [];
    const host = new BoardHost({
      piece: (uuid, p) => {
        sent.push({ uuid, kind: 'piece' });
        const seat = [...at].find(([, u]) => u === uuid);
        if (seat && clients.get(uuid)?.take(JSON.parse(JSON.stringify(p)))) host.ack(seat[0], uuid, p.id);
      },
      view: (uuid, v) => { sent.push({ uuid, kind: 'view' }); clients.get(uuid)?.takeView(v); },
      uuidOf: (id) => at.get(id),
    });
    const join = (id: string, uuid: string) => {
      const c = new BoardClient();
      clients.set(uuid, c);
      at.set(id, uuid);
      host.subscribe(id, uuid);
      return c;
    };
    return { host, join, at, sent };
  }
  const drain = async () => { for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(20); };

  it('isolates a stalled viewer and catches it up with the latest map, picture and view without another edit', async () => {
    const clients = { slow: new BoardClient(), fast: new BoardClient() };
    let stuck = false;
    const host = new BoardHost({
      uuidOf: id => id, buffered: id => stuck && id === 'slow' ? HIGH_WATER + 1 : 0,
      piece: (id, p) => {
        if (clients[id as keyof typeof clients].take(p)) host.ack(id, id, p.id);
      },
      view: (id, v) => clients[id as keyof typeof clients].takeView(v),
    });
    for (const id of Object.keys(clients)) host.subscribe(id, id);
    await drain();
    stuck = true;
    const grid = { gridModeEnabled: true, gridSize: 24, gridStep: 4 };
    const image = el('i', 1, { type: 'image', fileId: 'pic' });
    host.setScene([image], { pic: png('pic') }, '#fff', grid);
    await drain();
    expect(clients.fast.grid).toEqual(grid);
    expect(clients.slow.grid).toBeUndefined();
    await vi.advanceTimersByTimeAsync(31_000);
    host.setScene([image, el('r')], {}, '#fff', grid);
    host.setView({ x: 7, y: 1, w: 200, h: 100 });
    await drain();
    stuck = false;
    await vi.advanceTimersByTimeAsync(1500);
    expect(clients.slow.grid).toEqual(grid);
    expect(clients.slow.files.get('pic')).toEqual(png('pic'));
    expect(clients.slow.els).toEqual(clients.fast.els);
    expect(clients.slow.view?.x).toBe(7);
    host.reset();
  });

  it('recovers a dropped delta, rejecting late pieces and acks from another connection', async () => {
    const client = new BoardClient();
    let drop = false;
    let lost!: BoardPiece;
    const host = new BoardHost({
      uuidOf: () => 'u', buffered: () => 0, view() {},
      piece: (_, p) => {
        if (drop) { lost = p; host.ack('ann', 'other', p.id); }
        else if (client.take(p)) host.ack('ann', 'u', p.id);
      },
    });
    host.subscribe('ann', 'u');
    await drain();
    drop = true;
    host.setScene([el('lost')], {});
    await drain();
    drop = false;
    host.setScene([el('latest')], {});
    await vi.advanceTimersByTimeAsync(32_000);
    expect(client.els.map(e => e.id)).toEqual(['latest']);
    client.take(lost);
    expect(client.els.map(e => e.id)).toEqual(['latest']);
    host.reset();
  });

  it('shares grid-only edits and restores the current grid for new subscribers', async () => {
    const { host, join } = wire();
    const grid = { gridModeEnabled: true, gridSize: 24, gridStep: 4 };
    const player = join('player', 'p');
    await drain();
    host.setScene([], {}, '#fff', grid);
    await drain();
    const obs = join('rec', 'r');
    await drain();
    expect(obs.grid).toEqual(grid);
    expect(player.grid).toEqual(grid);
    host.setScene([], {}, '#fff', { ...grid, gridModeEnabled: false });
    await drain();
    expect(player.grid?.gridModeEnabled).toBe(false);
    expect(obs.grid?.gridModeEnabled).toBe(false);
    obs.reset();
    expect(obs.grid).toBeUndefined();
    expect(parsePayload(JSON.stringify({ k: 'els', els: [], grid: { ...grid, gridStep: 0 } }))).toMatchObject({ grid: undefined });
  });

  it('a page that asks gets the whole board, then only the changes, after a short pause', async () => {
    const { host, join, sent } = wire();
    host.setScene([el('a'), el('b')], {}, '#ffffff');
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    expect(ann.whole).toBe(true);
    expect(ann.els.map((e) => e.id)).toEqual(['a', 'b']);
    expect(ann.bg).toBe('#ffffff');
    const before = sent.length;
    host.setScene([el('a', 2, { x: 5 }), el('b')], {}, '#ffffff');
    host.setScene([el('a', 3, { x: 9 }), el('b')], {}, '#ffffff');
    await vi.advanceTimersByTimeAsync(SEND_MS - 20);
    expect(sent.length).toBe(before);
    await drain();
    // One small update with just "a".
    expect(sent.length).toBe(before + 1);
    expect(ann.els.find((e) => e.id === 'a')!.x).toBe(9);
    // An element removed from the scene altogether (a file loaded in its place) goes away.
    host.setScene([el('c')], {}, '#000000');
    await drain();
    expect(ann.els.map((e) => e.id)).toEqual(['c']);
    expect(ann.bg).toBe('#000000');
  });

  it('pictures go once per page, and not when they are too large', async () => {
    const { host, join, sent } = wire();
    const img = el('i', 1, { type: 'image', fileId: 'f1' });
    host.setScene([img], { f1: png('f1', 40_000) });
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    expect(ann.files.get('f1')?.dataURL.length).toBe(png('f1', 40_000).dataURL.length);
    const n = sent.length;
    host.setScene([img, el('r')], { f1: png('f1', 40_000) });
    await drain();
    // Only the new rectangle went, not the picture again.
    expect(sent.length).toBe(n + 1);
    host.setScene([img, el('i2', 1, { type: 'image', fileId: 'f2' })], { f1: png('f1'), f2: png('f2', 4_400_000) });
    await drain();
    expect(ann.files.has('f2')).toBe(false);
  });

  it('the GM view follows after it stops moving; a newcomer gets the last one', async () => {
    const { host, join } = wire();
    const ann = join('ann', 'u1');
    host.setView({ x: 1, y: 1, w: 100, h: 50 });
    host.setView({ x: 50, y: 1, w: 100, h: 50 });
    await vi.advanceTimersByTimeAsync(VIEW_MS + 10);
    await drain();
    expect(ann.view).toEqual({ x: 50, y: 1, w: 100, h: 50 });
    const bob = join('bob', 'u2');
    await drain();
    expect(bob.view).toEqual({ x: 50, y: 1, w: 100, h: 50 });
  });

  it('a page that left or came back on another connection gets nothing more on the old one', async () => {
    const { host, join, at, sent } = wire();
    join('ann', 'u1');
    await drain();
    at.set('ann', 'u9');
    const n = sent.length;
    host.setScene([el('a')], {});
    await drain();
    expect(sent.length).toBe(n);
    expect(host.watching).toBe(0);
  });

  it('the GM opens an older copy of the board: the pages take its lower versions', async () => {
    const { host, join } = wire();
    host.setScene([el('a', 9, { x: 9 })], {});
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    host.setScene([el('a', 4, { x: 4 })], {});
    await drain();
    expect(ann.els[0].x).toBe(4);
  });

  it('a web embed and an odd background are not sent; the rest is', async () => {
    const { host, join } = wire();
    host.setScene([el('a'), el('w', 1, { type: 'embeddable' }), el('f', 1, { type: 'iframe' })], {}, 'red');
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    expect(ann.els.map((e) => e.id)).toEqual(['a']);
    expect(ann.bg).toBe('red');
    host.setScene([el('a', 2)], {}, 'url(x)');
    await drain();
    expect(ann.els[0].version).toBe(2);
    expect(ann.bg).toBe('red');
  });

  it('asking for the whole board again within a few seconds, or while it is still queued, adds nothing', async () => {
    const { host, join, sent } = wire();
    host.setScene([el('a')], {});
    host.flush();
    join('ann', 'u1');
    host.subscribe('ann', 'u1');
    await drain();
    const n = sent.length;
    expect(n).toBe(1);
    host.subscribe('ann', 'u1');
    await drain();
    expect(sent.length).toBe(n);
    await vi.advanceTimersByTimeAsync(ASK_MS);
    host.subscribe('ann', 'u1');
    await drain();
    expect(sent.length).toBe(n + 1);
  });

  it('pictures the pages do not take (SVG, AVIF, BMP) are not sent', async () => {
    const { host, join } = wire();
    const svg: BoardFile = { id: 's1', mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml;base64,AAAA', created: 1 };
    host.setScene([el('i', 1, { type: 'image', fileId: 's1' }), el('j', 1, { type: 'image', fileId: 'p1' })], { s1: svg, p1: png('p1') });
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    expect([...ann.files.keys()]).toEqual(['p1']);
  });

  it('a change too large to send: the GM is told, it is not counted as sent, and goes once it is small again', async () => {
    const { host, join } = wire();
    host.setScene([el('a')], {});
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    let notes = 0;
    host.onNote = () => notes++;
    const huge = el('h', 1, { text: 'x'.repeat(PART_CHARS * MAX_BOARD_PARTS) });
    host.setScene([el('a'), huge], {});
    host.flush();
    await drain();
    expect(host.tooLarge).toBe(true);
    expect(notes).toBe(1);
    expect(ann.els.map((e) => e.id)).toEqual(['a']);
    // Made smaller: the same element, now small, goes.
    host.setScene([el('a'), el('h', 2)], {});
    host.flush();
    await drain();
    expect(host.tooLarge).toBe(false);
    expect(ann.els.map((e) => e.id)).toEqual(['a', 'h']);
  });

  it('a whole board too large to send: the GM is told, and the page may ask again', async () => {
    const { host, join } = wire();
    host.setScene([el('h', 1, { text: 'x'.repeat(PART_CHARS * MAX_BOARD_PARTS) })], {});
    host.flush();
    const ann = join('ann', 'u1');
    await drain();
    expect(host.tooLarge).toBe(true);
    expect(ann.whole).toBe(false);
    expect(host.watching).toBe(0);
    host.setScene([el('h', 2)], {});
    host.flush();
    host.subscribe('ann', 'u1');
    await drain();
    expect(ann.whole).toBe(true);
    expect(host.tooLarge).toBe(false);
  });

  it('closing the board drops what is still queued', async () => {
    const { host, join, sent } = wire();
    host.setScene([el('i', 1, { type: 'image', fileId: 'f1' })], { f1: png('f1', 400_000) });
    host.flush();
    join('ann', 'u1');
    await vi.advanceTimersByTimeAsync(20);
    const n = sent.length;
    expect(n).toBeGreaterThan(0);
    host.reset();
    await drain();
    await drain();
    expect(sent.length).toBe(n);
  });

  it('a slow uplink gets the time to flush a large scene before the answer counts as late', async () => {
    const client = new BoardClient();
    const sent: BoardPiece[] = [];
    let buffered = 0;
    const host = new BoardHost({
      uuidOf: () => 'u', buffered: () => buffered, view() {},
      piece: (_, p) => {
        sent.push(p);
        if (p.i < p.n - 1) return void client.take(p);
        // 900 kB still wait behind the last piece and leave at 80 kbit/s: 90 seconds.
        buffered = 900_000;
        const uplink = setInterval(() => {
          buffered -= 10_000;
          if (buffered > 0) return;
          clearInterval(uplink);
          if (client.take(p)) host.ack('ann', 'u', p.id);
        }, 1000);
      },
    });
    host.setScene([el('map')], {});
    host.subscribe('ann', 'u');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(client.els.map(e => e.id)).toEqual(['map']);
    expect(sent.filter(p => p.i === 0)).toHaveLength(1);
    host.reset();
  });

  it('waits while the data channel holds too much', async () => {
    let buffered = HIGH_WATER * 2;
    const got: BoardPiece[] = [];
    const host = new BoardHost({ piece: (_u, p) => got.push(p), view: () => undefined, uuidOf: () => 'u1', buffered: () => buffered });
    host.setScene([el('a')], {});
    host.flush();
    host.subscribe('ann', 'u1');
    await drain();
    expect(got.length).toBe(0);
    buffered = 0;
    await drain();
    expect(got.length).toBe(1);
  });

  it('a page ignores changes until it has the whole board, and starts over after reset', () => {
    const c = new BoardClient();
    for (const p of cut({ k: 'els', els: [el('a')] }, 'd1')!) c.take(p);
    expect(c.els).toEqual([]);
    for (const p of cut({ k: 'els', els: [el('b')], full: true }, 'd2')!) c.take(p);
    expect(c.els.map((e) => e.id)).toEqual(['b']);
    c.reset();
    expect(c.whole).toBe(false);
    expect(c.els).toEqual([]);
  });
});
