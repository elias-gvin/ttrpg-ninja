import { describe, expect, it } from 'vitest';
import { buildLink, cleanId, parseLink, recWant } from './link';
import { make, parse, PROTOCOL, type BoardMsg, type BoardViewMsg, type GoneMsg, type MediaMsg, type MuteMsg, type RingMsg, type RosterMsg, type SayMsg, type TrackMsg } from './messages';

describe('join link', () => {
  it('reads room, password, game and name from the fragment', () => {
    expect(parseLink('#room=samosbor_2&pass=s3cret&game=SAMOSBOR+2&name=Ivan')).toEqual({
      room: 'samosbor_2', password: 's3cret', game: 'SAMOSBOR 2', name: 'Ivan',
    });
  });
  it('a recording link: choices with defaults, unknown values fall back', () => {
    expect(parseLink('#room=r&rec=1')?.rec).toEqual({ show: 'all', names: true, sound: true });
    expect(parseLink('#room=r&rec=1&show=bogus&names=0&sound=0')?.rec).toEqual({ show: 'all', names: false, sound: false });
    expect(parseLink('#room=r&show=faces')?.rec).toBeUndefined();
    const rec = { show: 'person' as const, who: 'p_1', names: true, sound: false };
    expect(parseLink(new URL(buildLink('https://x.example/', { room: 'r', rec })).hash)?.rec).toEqual(rec);
  });
  it('a recording page fetches only what its choices show or play', () => {
    const r = (show: 'all' | 'faces' | 'screen' | 'person' | 'sound', sound: boolean) => recWant({ show, who: 'p_1', names: true, sound });
    expect(r('all', true)).toEqual({ video: 'all', audio: 'all', screen: 'full', music: true });
    expect(r('all', false)).toEqual({ video: 'all', audio: 'all', screen: 'full', music: false });
    expect(r('faces', true)).toEqual({ video: 'all', audio: 'all', screen: 'audio', music: true });
    expect(r('faces', false)).toEqual({ video: 'all', audio: 'all', screen: 'none', music: false });
    expect(r('person', true)).toEqual({ video: ['p_1'], audio: ['p_1'], screen: 'none', music: false });
    expect(r('screen', true)).toEqual({ video: 'none', audio: 'all', screen: 'full', music: true });
    expect(r('screen', false)).toEqual({ video: 'none', audio: 'none', screen: 'full', music: false });
    expect(r('sound', true)).toEqual({ video: 'none', audio: 'all', screen: 'audio', music: true });
    expect(r('sound', false)).toEqual({ video: 'none', audio: 'none', screen: 'none', music: false });
  });
  it('round-trips an isolated OBS music source with no mic, camera or screen', () => {
    const rec = { show: 'music' as const, names: false, sound: true };
    const link = parseLink(new URL(buildLink('https://x.example/', { room: 'r', rec })).hash);
    expect(link?.rec).toEqual(rec);
    expect(recWant(link!.rec!)).toEqual({ video: 'none', audio: 'none', screen: 'none', music: true });
  });
  it('an address skips the join click only with fake devices', () => {
    expect(parseLink('#room=r&auto=1')).toEqual({ room: 'r' });
    expect(parseLink('#room=r&fake=1&auto=1')).toEqual({ room: 'r', fake: true, auto: true });
    expect(buildLink('https://x.example/', { room: 'r', auto: true })).toBe('https://x.example/#room=r');
    expect(buildLink('https://x.example/', { room: 'r', fake: true, auto: true })).toContain('fake=1&auto=1');
  });

  it('returns null without a room', () => {
    expect(parseLink('')).toBeNull();
    expect(parseLink('#pass=x')).toBeNull();
  });
  it('cleans IDs the way the SDK does', () => {
    expect(cleanId('ivan-7f3a')).toBe('ivan_7f3a');
    expect(parseLink('#room=my-room&id=ivan-7f3a')).toMatchObject({ room: 'my_room', id: 'ivan_7f3a' });
  });
  it('round-trips through buildLink, with special characters in the password', () => {
    const link = { room: 'r1', password: 'a&b#c %20', game: 'Гра', id: 'p1' };
    const url = buildLink('https://table.example/app/#old', link);
    expect(url.startsWith('https://table.example/app/#')).toBe(true);
    expect(parseLink(new URL(url).hash)).toEqual(link);
  });
});

describe('messages', () => {
  it('only accepts receipts for a specific batch of an active session', () => {
    const ack = { app: 'table', v: PROTOCOL, from: 'p', t: 'chatAck', receipt: 1, period: 42 };
    expect(parse(ack)).toEqual({ ok: true, msg: ack });
    for (const bad of [0, -1, 0.5, '1', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
      expect(parse({ ...ack, receipt: bad }).ok).toBe(false);
      expect(parse({ ...ack, period: bad }).ok).toBe(false);
    }
    const chat = { ...ack, t: 'chat', items: [{ id: 'p:1', name: 'Ann', from: 'p', at: 1, text: 'hello' }] };
    expect(parse(chat).ok).toBe(true);
    expect(parse({ ...chat, period: -1 }).ok).toBe(false);
    expect(parse({ ...chat, t: 'tableChat', receipt: -1 }).ok).toBe(false);
    expect(parse({ ...chat, period: 0, receipt: undefined }).ok).toBe(true);
  });
  it('one chat line that cannot be shown does not take the lines sent with it', () => {
    const base = { app: 'table', v: PROTOCOL, from: 'gm' };
    const line = (id: string, more = {}) => ({ id, name: 'Ann', from: 'p', at: 1, text: 'hello', ...more });
    const tooLong = { id: 'p:2', name: 'Ann', from: 'p', at: 2, roll: { expr: '999d1000', detail: 'x'.repeat(4001), total: 1 } };
    for (const packet of [{ ...base, t: 'chat', period: 5, items: [line('p:1'), tooLong, line('p:3')] },
      { ...base, t: 'tableChat', period: 5, items: [line('p:1'), tooLong, line('p:3')] }]) {
      const parsed = parse(packet);
      expect(parsed.ok && 'items' in parsed.msg && parsed.msg.items.map(item => item.id)).toEqual(['p:1', 'p:3']);
    }
    // Nothing left to show: the packet is refused as before.
    expect(parse({ ...base, t: 'chat', period: 5, items: [tooLong] }).ok).toBe(false);
    expect(parse({ ...base, t: 'tableChat', period: 5, items: [tooLong] }).ok).toBe(false);
  });

  it('a say may carry a file instead of a text, a roll or a picture (N4)', () => {
    const file = { name: 'map.pdf', type: 'application/pdf', bytes: 1000 };
    expect(parse(make<SayMsg>('u1', { t: 'say', period: 0, id: 'x', file })).ok).toBe(true);
    expect(parse(make<SayMsg>('u1', { t: 'say', period: 0, id: 'x', file, text: 'hi' })).ok).toBe(false);
    expect(parse(make<SayMsg>('u1', { t: 'say', period: 0, id: 'x', file: { ...file, name: 'a/b.pdf' } })).ok).toBe(false);
    expect(parse(make<SayMsg>('u1', { t: 'say', period: 0, id: 'x', file: { ...file, bytes: 9_000_000 } })).ok).toBe(false);
  });

  it('round-trips a media message', () => {
    const m = make<MediaMsg>('u1', { t: 'media', mic: true, cam: false, name: 'Ivan' });
    expect(parse(JSON.parse(JSON.stringify(m)))).toEqual({ ok: true, msg: m });
  });
  it('ignores traffic that is not ours', () => {
    expect(parse({ info: { label: 'x' } })).toEqual({ ok: false, reason: 'not-ours' });
    expect(parse('hello')).toEqual({ ok: false, reason: 'not-ours' });
    expect(parse(null)).toEqual({ ok: false, reason: 'not-ours' });
  });
  it('refuses a newer protocol version instead of guessing', () => {
    expect(parse({ app: 'table', v: PROTOCOL + 1, from: 'u1', t: 'bye' }))
      .toEqual({ ok: false, reason: 'newer-version' });
  });
  it('flags the previous single-layer annotation packet before decoding the new format', () => {
    const packet = { app: 'table', v: 9, from: 'gm', t: 'marks', layer: [] };
    expect(parse(packet)).toEqual({ ok: false, reason: 'older-version' });
    expect(parse({ ...packet, v: PROTOCOL })).toEqual({ ok: false, reason: 'malformed' });
  });
  it('rejects malformed messages', () => {
    expect(parse({ app: 'table', v: PROTOCOL, from: 'u1', t: 'media', mic: 'yes', cam: true, name: 'x' }))
      .toEqual({ ok: false, reason: 'malformed' });
    expect(parse({ app: 'table', v: PROTOCOL, from: 'u1', t: 'nope' })).toEqual({ ok: false, reason: 'malformed' });
    expect(parse({ app: 'table', v: 1, t: 'bye' })).toEqual({ ok: false, reason: 'malformed' });
  });
  it('"gone" for a picture: well formed or dropped', () => {
    const m = make<GoneMsg>('gm', { t: 'gone', id: 'p_1:abc' });
    expect(parse(JSON.parse(JSON.stringify(m)))).toEqual({ ok: true, msg: m });
    expect(parse({ app: 'table', v: PROTOCOL, from: 'gm', t: 'gone' }).ok).toBe(false);
  });
  it('a private message keeps the sender\'s "the GM reads" mark only as true', () => {
    const m = make<SayMsg>('p_1', { t: 'say', period: 0, id: 'a1', to: 'p_2', text: 'hi', gmReads: true });
    expect(parse(JSON.parse(JSON.stringify(m)))).toEqual({ ok: true, msg: m });
    const r = parse({ ...m, gmReads: 'yes' });
    expect(r.ok && (r.msg as SayMsg).gmReads).toBeUndefined();
  });
  it('away rides on the media message, only as true; ring and mute are well formed (N5)', () => {
    const m = make<MediaMsg>('u1', { t: 'media', mic: false, cam: false, name: 'Ivan', away: true });
    expect(parse(JSON.parse(JSON.stringify(m)))).toEqual({ ok: true, msg: m });
    const r = parse({ ...m, away: 'yes' });
    expect(r.ok && (r.msg as MediaMsg).away).toBeUndefined();
    expect(parse(make<RingMsg>('gm', { t: 'ring' })).ok).toBe(true);
    // "For everyone" is kept only as exactly true.
    const all = parse(make<RingMsg>('gm', { t: 'ring', all: true }));
    expect(all.ok && all.msg.t === 'ring' && all.msg.all).toBe(true);
    const odd = parse({ ...make<RingMsg>('gm', { t: 'ring' }), all: 'yes' });
    expect(odd.ok && odd.msg.t === 'ring' && 'all' in odd.msg).toBe(false);
    expect(parse(make<MuteMsg>('gm', { t: 'mute' })).ok).toBe(true);
  });
  it('a custom theme in the roster: two strict "#rrggbb" colours over a base, or nothing (N7)', () => {
    const base = { t: 'roster' as const, closed: 0, startedAt: 1, gmName: 'GM', people: [] };
    const ok = parse(make<RosterMsg>('gm', { ...base, theme: 'dark', custom: { accent: '#4C8DFF', tint: '#2d4a70' } }));
    expect(ok.ok && (ok.msg as RosterMsg).custom).toEqual({ accent: '#4C8DFF', tint: '#2d4a70' });
    for (const custom of [{ accent: 'red', tint: '#2d4a70' }, { accent: '#4c8dff', tint: '#2d4a7' }, { accent: '#4c8dff;x', tint: '#2d4a70' }, { accent: '#4c8dff' }, 'x']) {
      const r = parse({ ...make<RosterMsg>('gm', { ...base, theme: 'dark' }), custom });
      expect(r.ok && (r.msg as RosterMsg).custom).toBeUndefined();
      expect(r.ok && (r.msg as RosterMsg).theme).toBe('dark');
    }
    // Without a base there is nothing to go over; extra fields are not passed on.
    const r = parse({ ...make<RosterMsg>('gm', base), custom: { accent: '#4c8dff', tint: '#2d4a70' } });
    expect(r.ok && (r.msg as RosterMsg).custom).toBeUndefined();
    const extra = parse({ ...make<RosterMsg>('gm', { ...base, theme: 'light' }), custom: { accent: '#4c8dff', tint: '#2d4a70', x: 'url(a)' } });
    expect(extra.ok && (extra.msg as RosterMsg).custom).toEqual({ accent: '#4c8dff', tint: '#2d4a70' });
  });
  it('the board (N10): pieces, the view and "bget" are checked strictly', () => {
    const piece = make<BoardMsg>('gm', { t: 'board', id: 'ab1', i: 0, n: 2, data: '{"k":' });
    expect(parse(JSON.parse(JSON.stringify(piece)))).toEqual({ ok: true, msg: piece });
    for (const bad of [{ i: 2 }, { n: 0 }, { n: 100_000 }, { i: 0.5 }, { data: '' }, { data: 'x'.repeat(20_000) }, { id: '' }, { id: 'x'.repeat(41) }]) {
      expect(parse({ ...piece, ...bad }).ok).toBe(false);
    }
    const view = make<BoardViewMsg>('gm', { t: 'bview', x: 10, y: -5, w: 800, h: 450 });
    expect(parse(JSON.parse(JSON.stringify(view)))).toEqual({ ok: true, msg: view });
    for (const bad of [{ w: 0 }, { h: -1 }, { x: 'a' }, { y: 1e9 }, { w: null }]) expect(parse({ ...view, ...bad }).ok).toBe(false);
    // Nothing else rides along on a view.
    const extra = parse({ ...view, html: '<b>' });
    expect(extra.ok && 'html' in extra.msg).toBe(false);
    expect(parse(make('p1', { t: 'bget' })).ok).toBe(true);
  });
  it('the roster says "board" only as true, and never together with a screen', () => {
    const base = { t: 'roster' as const, closed: 0, startedAt: 1, gmName: 'GM', people: [] };
    const on = parse(make<RosterMsg>('gm', { ...base, board: true }));
    expect(on.ok && (on.msg as RosterMsg).board).toBe(true);
    const both = parse(make<RosterMsg>('gm', { ...base, board: true, screen: true, screenFeed: 'gm_abcdefghij_screen' }));
    expect(both.ok && (both.msg as RosterMsg).board).toBeUndefined();
    const boardId = crypto.randomUUID();
    const live = parse(make<RosterMsg>('gm', { ...base, board: true, boardId }));
    expect(live.ok && (live.msg as RosterMsg).boardId).toBe(boardId);
    const hidden = parse(make<RosterMsg>('gm', { ...base, board: true, boardId, boardHidden:true }));
    expect(hidden.ok && (hidden.msg as RosterMsg).boardHidden).toBe(true);
    expect(hidden.ok && (hidden.msg as RosterMsg).board).toBeUndefined();
    expect(hidden.ok && (hidden.msg as RosterMsg).boardId).toBeUndefined();
    const odd = parse({ ...make<RosterMsg>('gm', base), board: 'yes' });
    expect(odd.ok && (odd.msg as RosterMsg).board).toBeUndefined();
  });
  it('bounds music metadata, strips remote art and validates source and revision', () => {
    const msg = make<TrackMsg>('gm', { t: 'track', source: crypto.randomUUID(), revision: 1 });
    const read = (track: unknown) => {
      const result = parse({ ...msg, track });
      return result.ok && (result.msg as TrackMsg).track;
    };
    expect(read({ title: '  title\n', artist: 'a'.repeat(200), url: 'private', artwork: 'https://example.test/cover' }))
      .toEqual({ title: 'title', artist: 'a'.repeat(160) });
    expect(read({ artwork: 'data:image/jpeg;base64,/9j/' + 'a'.repeat(8192) })).toBeUndefined();
    expect(read({ artwork: 'data:image/svg+xml;base64,/9j/AAAA' })).toBeUndefined();
    expect(parse({ ...msg, revision: -1 }).ok).toBe(false);
    expect(parse({ ...msg, source: '' }).ok).toBe(false);
  });

  it('the roster says "music" only as true (N12)', () => {
    const base = { t: 'roster' as const, closed: 0, startedAt: 1, gmName: 'GM', people: [] };
    const feeds = { screenFeed: 'gm_abcdefghij_screen', musicFeed: 'gm_abcdefghij_music' };
    const on = parse(make<RosterMsg>('gm', { ...base, music: true, screen: true, ...feeds }));
    expect(on.ok && (on.msg as RosterMsg).music).toBe(true);
    const odd = parse({ ...make<RosterMsg>('gm', base), music: 1 });
    expect(odd.ok && (odd.msg as RosterMsg).music).toBeUndefined();
  });

  it('a vouch for a screen or music connection carries a kind and a token of the right shape', () => {
    const read = (body: object) => parse({ ...make<RosterMsg>('gm', { t: 'roster', closed: 0, startedAt: 1, gmName: 'GM', people: [] }), ...body, people: undefined }).ok;
    expect(read({ t: 'feed', kind: 'screen', token: 'a'.repeat(20) })).toBe(true);
    expect(read({ t: 'feed', kind: 'music', token: 'a1'.repeat(10) })).toBe(true);
    for (const body of [{ kind: 'camera', token: 'a'.repeat(20) }, { kind: 'screen', token: 'a'.repeat(19) }, { kind: 'screen', token: 'A'.repeat(20) }, { kind: 'screen' }]) {
      expect(read({ t: 'feed', ...body })).toBe(false);
    }
  });

  it('a roster names the stream of a screen share and of music, and only the GM\'s own', () => {
    const base = { t: 'roster' as const, closed: 0, startedAt: 1, gmName: 'GM', people: [] };
    const read = (extra: object) => {
      const r = parse(make<RosterMsg>('gm', { ...base, ...extra }));
      return r.ok ? [(r.msg as RosterMsg).screenFeed, (r.msg as RosterMsg).musicFeed] : 'refused';
    };
    expect(read({ screen: true, screenFeed: 'gm_abcdefghij_screen' })).toEqual(['gm_abcdefghij_screen', undefined]);
    expect(read({ music: true, musicFeed: 'gm_abcdefghij_music' })).toEqual([undefined, 'gm_abcdefghij_music']);
    // No name, a fixed name, a name of someone else, or the name of the other kind: nothing to fetch.
    for (const screenFeed of [undefined, 'gm_screen', 'p1_abcdefghij_screen', 'gm_abcdefghij_music', 'gm_abc_screen', 'gm_ABCDEFGHIJ_screen']) {
      expect(read({ screen: true, screenFeed })).toBe('refused');
    }
    expect(read({ music: true })).toBe('refused');
    // A name without its screen or music is dropped.
    expect(read({ screenFeed: 'gm_abcdefghij_screen', musicFeed: 'gm_abcdefghij_music' })).toEqual([undefined, undefined]);
  });
});

describe('file messages (N11)', () => {
  const base = { app: 'table', v: PROTOCOL, from: 'p_1' };
  it('takes a well-formed request and rebuilds it from checked fields only', () => {
    const r = parse({ ...base, t: 'freq', id: 'f1', op: 'read', name: 'Sheet.md', person: 'gm', extra: 'x' });
    expect(r).toEqual({ ok: true, msg: { ...base, t: 'freq', id: 'f1', op: 'read', name: 'Sheet.md' } });
    expect(parse({ ...base, t: 'freq', id: 'f1', op: 'list', name: '../x.md' })).toEqual({ ok: true, msg: { ...base, t: 'freq', id: 'f1', op: 'list' } });
  });
  it('the directory contains only seat IDs and display names', () => {
    const seat = { id: 'p_abc', name: 'Pat' };
    expect(parse({ ...base, t: 'seats', seats: [{ ...seat, key: 'secret' }] })).toEqual({ ok: true, msg: { ...base, t: 'seats', seats: [seat] } });
    for (const bad of [null, { ...seat, id: 'gm' }, { ...seat, name: 7 }]) expect(parse({ ...base, t: 'seats', seats: [bad] }).ok).toBe(false);
  });
  it('refuses names with folders, unknown kinds, unknown operations and oversized writes', () => {
    for (const bad of [
      { op: 'read', name: '../gm/secret.md' },
      { op: 'read', name: 'a/b.md' },
      { op: 'read', name: 'page.html' },
      { op: 'read' },
      { op: 'rename', name: 'a.md', to: '..\\b.md' },
      { op: 'chmod', name: 'a.md' },
      { op: 'delete', name: 'a.md' },
      { op: 'rename', name: 'a.md', to: 'b.md' },
      { op: 'write', name: 'a.md', bytes: 1 },
      { op: 'write', name: 'a.md', bytes: 99_000_000 },
      { op: 'write', name: 'a.md' },
      { op: 'write', name: 'a.md', bytes: 1, base: 'x' },
      // More than a note may be (review of N11): refused before any bytes come.
      { op: 'write', name: 'a.md', bytes: 200_001 },
    ]) expect(parse({ ...base, t: 'freq', id: 'f1', ...bad })).toEqual({ ok: false, reason: 'malformed' });
  });
  it('checks answers and pieces', () => {
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: true, files: [{ name: 'a.md', bytes: 1, at: 2 }] }).ok).toBe(true);
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: false, error: 'changed', entry: { name: 'a.md', bytes: 1, at: 2 } }).ok).toBe(true);
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: false, error: 'nope' }).ok).toBe(false);
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: true, files: [{ name: '../a.md', bytes: 1, at: 2 }] }).ok).toBe(false);
    // A list cut at 1000 says how many more (review of N11).
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: true, files: [], more: 5 })).toMatchObject({ ok: true, msg: { more: 5 } });
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: true, files: [], more: -1 }).ok).toBe(false);
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: false, error: 'busy' }).ok).toBe(true);
    expect(parse({ ...base, t: 'fres', id: 'f1', ok: true, files: Array.from({ length: 1001 }, (_, i) => ({ name: `n${i}.md`, bytes: 1, at: 2 })) }).ok).toBe(false);
    expect(parse({ ...base, t: 'fpart', id: 'f1', i: 0, n: 2, data: 'AAAA' }).ok).toBe(true);
    expect(parse({ ...base, t: 'fpart', id: 'f1', i: 2, n: 2, data: 'AAAA' }).ok).toBe(false);
    expect(parse({ ...base, t: 'fpart', id: 'f1', i: 0, n: 100_000, data: 'AAAA' }).ok).toBe(false);
  });
});

describe('table periods', () => {
  const base = { app: 'table', v: PROTOCOL, from: 'p_1' };
  it('accepts idle and active periods, rejects missing periods and fabricated dividers', () => {
    const say = { ...base, t: 'say', id: 'm', text: 'test' };
    expect(parse(say).ok).toBe(false);
    for (const period of [-123, 0, 123]) expect(parse({ ...say, period }).ok).toBe(true);
    const item = { id: 'p_1:m', from: 'p_1', name: 'A', at: 1, text: 'test' };
    const batch = { ...base, t: 'tableChat', period: 123, items: [item] };
    expect(parse(batch).ok).toBe(true);
    expect(parse({ ...batch, period: 1.5 }).ok).toBe(false);
    expect(parse({ ...batch, items: [{ ...item, boundary: 'start' }] }).ok).toBe(false);
  });

  it('requires consistent presence and idle rosters', () => {
    const presence = { ...base, t: 'presence', startedAt: 123, gmAt: 130, closed: 1, name: 'A' };
    expect(parse(presence).ok).toBe(true);
    expect(parse({ ...presence, closed: 123 }).ok).toBe(false);
    expect(parse({ ...presence, startedAt: null, gmAt: -1 }).ok).toBe(false);
    const roster = { ...base, t: 'roster', closed: 0, startedAt: null, gmName: 'GM', people: [] };
    expect(parse(roster).ok).toBe(true);
    expect(parse({ ...roster, closed: undefined }).ok).toBe(false);
    expect(parse({ ...roster, startedAt: 123, closed: 123 }).ok).toBe(false);
    for (const k of ['board', 'screen', 'music']) expect(parse({ ...roster, [k]: true }).ok).toBe(false);
  });
});
