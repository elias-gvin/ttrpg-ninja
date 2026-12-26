import { describe, expect, it } from 'vitest';
import { buildLink, credentials, damagedLink, parseLink } from '../protocol/link';
import { parse, PROTOCOL } from '../protocol/messages';
import { prepareAccess } from './access';
import { admit, guestLink, linksChanged, newGame, newGuestKey, newPlayer, normalize, playerLink, recordingLink, resetLinks, slug } from './game';

function game() {
  const g = newGame('Samosbor 2');
  const ivan = newPlayer('Ivan');
  const guest = g.guestLinks.find((x) => x.id === 'guest')!;
  const watch = g.guestLinks.find((x) => x.id === 'watch')!;
  return { g: { ...g, players: [ivan] }, ivan, guest, watch };
}

describe('game', () => {
  it('makes folder-safe names in any alphabet', () => {
    expect(slug('Samosbor 2!')).toBe('samosbor-2');
    expect(slug('  Самосбор / 2 ')).toBe('самосбор-2');
    expect(slug('???')).toBe('game');
  });

  it('a player link carries everything a page needs and survives a round trip', () => {
    const { g, ivan } = game();
    const link = parseLink(new URL(playerLink('https://t.example/app/', g, ivan)).hash)!;
    expect(link).toEqual({
      room: g.room, password: g.password, game: 'Samosbor 2', gm: g.gmId,
      id: ivan.id, key: ivan.key, name: 'Ivan',
    });
  });

  it('a watch-only guest link says so', () => {
    const { g, watch: guest } = game();
    const link = parseLink(new URL(guestLink('https://t.example/', g, guest)).hash)!;
    expect(link.role).toBe('watch');
    expect(link.guest).toBe(guest.id);
    expect(link.id).toBeUndefined();
  });
});

describe('the GM’s key in invitations', () => {
  const base = 'https://t.example/app/';
  const pinOf = (url: string) => parseLink(new URL(url).hash)?.pin;

  it('every kind of invitation carries the same key, and resetting links keeps it', async () => {
    const { g, ivan, guest, watch } = game();
    const ready = await prepareAccess(g);
    const pin = ready.access!.pin;
    const rec = { show: 'all' as const, names: true, sound: true };
    const links = (x: typeof ready) => [
      playerLink(base, x, x.players[0]), guestLink(base, x, x.guestLinks[0]), guestLink(base, x, x.guestLinks[1]), recordingLink(base, x, rec),
    ];
    expect(links(ready).map(pinOf)).toEqual([pin, pin, pin, pin]);
    // The table and the recording page both open their session with these.
    expect(links(ready).map(url => credentials(parseLink(new URL(url).hash)!)).map(c => [c.gmId, c.pin, c.guest]))
      .toEqual([[g.gmId, pin, undefined], [g.gmId, pin, 'guest'], [g.gmId, pin, 'watch'], [g.gmId, pin, 'rec']]);
    // A game that was never prepared has no key yet: its links work as before.
    expect([guestLink(base, g, guest), guestLink(base, g, watch), recordingLink(base, g, rec), playerLink(base, g, ivan)].map(pinOf))
      .toEqual([undefined, undefined, undefined, undefined]);
    // The key lives as long as the game: a reset replaces link secrets, never the key.
    const reset = await prepareAccess(resetLinks(ready));
    expect(links(reset).map(pinOf)).toEqual([pin, pin, pin, pin]);
    expect(pinOf(recordingLink(base, newGuestKey(ready, 'rec'), rec))).toBe(pin);
  });

  it('an older invitation keeps its video limit and GM key, and a damaged key makes the link invalid', async () => {
    const { g } = game();
    const ready = await prepareAccess(g);
    const url = guestLink(base, ready, ready.guestLinks[1]);
    const link = parseLink(new URL(url).hash)!;
    expect(link).toMatchObject({ guest: 'watch', role: 'watch', pin: ready.access!.pin });
    expect([link.proof, link.seatSecret]).toEqual([undefined, undefined]);
    const old = buildLink(url, { ...link, receive: 'low' });
    expect(parseLink(new URL(old).hash)).toMatchObject({ receive: 'low', pin: ready.access!.pin });
    // A link cut short in a chat is told apart from the GM's own address, which names no room.
    const cut = new URL(url.slice(0, -5)).hash;
    expect([parseLink(cut), damagedLink(cut), damagedLink(new URL(url).hash), damagedLink('#store=test')]).toEqual([null, true, false, false]);
    expect(parseLink(new URL(url.replace(/pin=[^&]{4}/, 'pin=!!!!')).hash)).toBeNull();
    const bare = parseLink(new URL(url.replace(/&pin=[^&]+/, '')).hash)!;
    expect([bare.guest, bare.pin]).toEqual(['watch', undefined]);
  });
});

describe('who is let in', () => {
  const none = new Set<string>();

  it('a player with the current link', () => {
    const { g, ivan } = game();
    expect(admit(g, none, { from: ivan.id, key: ivan.key, name: 'Vanya' }))
      .toEqual({ ok: true, name: 'Vanya', role: 'player', playerId: ivan.id });
  });
  it('keeps the saved name when the page sends none', () => {
    const { g, ivan } = game();
    expect(admit(g, none, { from: ivan.id, key: ivan.key, name: '  ' })).toMatchObject({ ok: true, name: 'Ivan' });
  });
  it('not with an old key (the GM made a new link)', () => {
    const { g, ivan } = game();
    const renewed = { ...g, players: [{ ...ivan, key: 'newkey' }] };
    expect(admit(renewed, none, { from: ivan.id, key: ivan.key, name: 'Ivan' })).toEqual({ ok: false, reason: 'link' });
  });
  it('not a stranger, and not with someone else\'s key', () => {
    const { g, ivan } = game();
    expect(admit(g, none, { from: 'p_unknown', key: ivan.key, name: 'X' })).toEqual({ ok: false, reason: 'link' });
  });
  it('not someone the GM removed from this session', () => {
    const { g, ivan } = game();
    expect(admit(g, new Set([ivan.id]), { from: ivan.id, key: ivan.key, name: 'Ivan' }))
      .toEqual({ ok: false, reason: 'removed' });
  });
  it('a guest player is let in and marked as a guest in the name', () => {
    const { g, guest } = game();
    expect(admit(g, none, { from: 'g_x1', key: guest.key, name: 'Gus', guest: guest.id }))
      .toEqual({ ok: true, name: 'Gus (Guest)', role: 'player' });
    expect(admit(g, none, { from: 'g_x1', key: guest.key, name: '', guest: guest.id }))
      .toEqual({ ok: true, name: 'Guest (Guest)', role: 'player' });
    expect(admit(g, none, { from: 'g_x1', key: guest.key, name: 'Gus (Guest)', guest: guest.id }))
      .toMatchObject({ name: 'Gus (Guest)' });
  });
  it('a spectator is let in as watch-only, whatever the page claims', () => {
    const { g, watch } = game();
    expect(admit(g, none, { from: 'g_x2', key: watch.key, name: '', guest: watch.id }))
      .toEqual({ ok: true, name: 'Spectator g_x2', role: 'watch' });
  });
  it('not a guest after the GM made a new guest link', () => {
    const { g, guest } = game();
    expect(admit(newGuestKey(g, 'guest'), none, { from: 'g_x1', key: guest.key, name: 'A', guest: guest.id }))
      .toEqual({ ok: false, reason: 'link' });
  });
  it('a guest link cannot be used to pose as a player or the GM', () => {
    const { g, ivan, guest } = game();
    expect(admit(g, none, { from: ivan.id, key: guest.key, name: 'A', guest: guest.id }).ok).toBe(false);
    expect(admit(g, none, { from: g.gmId, key: guest.key, name: 'A', guest: guest.id }).ok).toBe(false);
  });
  it('every game has exactly one guest link, one spectator link and a recording key, also when read from an older file', () => {
    const { g, guest } = game();
    expect(g.guestLinks.map((x) => x.id)).toEqual(['guest', 'watch', 'rec']);
    const old = { ...g, guestLinks: [{ id: 'abc123', key: 'k', role: 'player' as const }, guest] };
    const n = normalize(old);
    expect(n.guestLinks.map((x) => x.id)).toEqual(['guest', 'watch', 'rec']);
    expect(n.guestLinks[0].key).toBe(guest.key);
  });
  it('a game read from disk is saved exactly when normalize changed its links', () => {
    const { g } = game();
    // Saved before the recording key existed: must be saved, or the rec key differs after every reload.
    const before = { ...g, guestLinks: g.guestLinks.filter((x) => x.id !== 'rec') };
    expect(linksChanged(before, normalize(before))).toBe(true);
    expect(linksChanged({ ...g, guestLinks: undefined as never }, normalize({ ...g, guestLinks: undefined as never }))).toBe(true);
    // Already in the current shape: not rewritten on every load.
    expect(linksChanged(g, normalize(g))).toBe(false);
    // Once saved, the next load is stable.
    const saved = normalize(before);
    expect(linksChanged(saved, normalize(saved))).toBe(false);
    expect(normalize(saved).guestLinks).toEqual(saved.guestLinks);
  });
  it('a custom theme read from disk keeps two "#rrggbb" colours or is dropped (N7)', () => {
    const { g } = game();
    const good = { ...g, theme: 'dark' as const, themeCustom: { accent: '#4c8dff', tint: '#2d4a70' } };
    expect(normalize(good).themeCustom).toEqual(good.themeCustom);
    expect(normalize({ ...good, themeCustom: { accent: 'blue', tint: '#2d4a70' } }).themeCustom).toBeUndefined();
    expect(normalize({ ...good, themeCustom: 'x' as never }).themeCustom).toBeUndefined();
  });
  it('Reset all links changes the room secret and every key, and keeps the people', () => {
    const { g, ivan, guest, watch } = game();
    const r = resetLinks(g);
    expect(r.password).not.toBe(g.password);
    expect(r.room).toBe(g.room);
    expect(r.players.map((p) => [p.id, p.name])).toEqual([[ivan.id, ivan.name]]);
    expect(r.players[0].key).not.toBe(ivan.key);
    expect(r.guestLinks.map((x) => x.key)).not.toContain(guest.key);
    expect(r.guestLinks.map((x) => x.key)).not.toContain(watch.key);
    expect(admit(r, none, { from: ivan.id, key: ivan.key, name: '' }).ok).toBe(false);
    const rec = g.guestLinks.find((x) => x.id === 'rec')!;
    expect(admit(r, none, { from: 'g_rec_1', key: rec.key, name: 'Recording', guest: 'rec' }).ok).toBe(false);
  });

  it('a recording link carries its choices, and the GM knows it by its key, not by what it says', () => {
    const { g, ivan } = game();
    const url = recordingLink('https://t.example/app/', g, { show: 'person', who: ivan.id, names: false, sound: true });
    const link = parseLink(new URL(url).hash)!;
    expect(link).toMatchObject({ room: g.room, gm: g.gmId, guest: 'rec', role: 'watch', rec: { show: 'person', who: ivan.id, names: false, sound: true } });
    expect(admit(g, none, { from: 'g_rec_1', key: link.key!, name: 'Anything', guest: 'rec' }))
      .toEqual({ ok: true, name: 'Recording', role: 'watch', rec: true });
    // The spectator key does not make a recorder, and replacing the spectator link leaves recording links alone.
    const watch = g.guestLinks.find((x) => x.id === 'watch')!;
    expect(admit(g, none, { from: 'g_w_1', key: watch.key, name: 'Eve', guest: 'watch' })).toEqual({ ok: true, name: 'Eve', role: 'watch' });
    expect(admit(g, none, { from: 'g_rec_1', key: watch.key, name: 'Eve', guest: 'rec' }).ok).toBe(false);
    expect(admit(newGuestKey(g, 'watch'), none, { from: 'g_rec_1', key: link.key!, name: '', guest: 'rec' }).ok).toBe(true);
    expect(admit(newGuestKey(g, 'rec'), none, { from: 'g_rec_1', key: link.key!, name: '', guest: 'rec' }).ok).toBe(false);
  });

});

describe('GM messages', () => {
  it('accepts a roster and rejects a broken one', () => {
    const base = { app: 'table', v: PROTOCOL, from: 'gm_1', t: 'roster', closed: 0, startedAt: 1, gmName: 'GM' };
    expect(parse({ ...base, people: [{ id: 'p_1', name: 'Ivan', role: 'player' }] }).ok).toBe(true);
    expect(parse({ ...base, people: [{ id: 'p_1', name: 'Ivan', role: 'boss' }] }).ok).toBe(false);
    expect(parse({ ...base, people: 'everyone' }).ok).toBe(false);
  });
  it('keeps a known room quality and the recorder mark, drops anything else', () => {
    const base = { app: 'table', v: PROTOCOL, from: 'gm_1', t: 'roster', closed: 0, startedAt: 1, gmName: 'GM' };
    const people = [{ id: 'p_1', name: 'Ivan', role: 'player', rec: 'yes' }, { id: 'g_rec_1', name: 'Recording', role: 'watch', rec: true }];
    const r = parse({ ...base, people, quality: 'high', audioQuality: 'voice' });
    expect(r.ok && r.msg.t === 'roster' && r.msg).toMatchObject({ quality: 'high', audioQuality: 'voice', people: [{ id: 'p_1' }, { id: 'g_rec_1', rec: true }] });
    expect(r.ok && r.msg.t === 'roster' && 'rec' in r.msg.people[0]).toBe(false);
    const bad = parse({ ...base, people: [], quality: 'ultra', audioQuality: 'low' });
    expect(bad.ok && bad.msg.t === 'roster' && 'quality' in bad.msg).toBe(false);
    expect(bad.ok && bad.msg.t === 'roster' && 'audioQuality' in bad.msg).toBe(false);
  });
  it('accepts hello and denied', () => {
    expect(parse({ app: 'table', v: PROTOCOL, from: 'p_1', t: 'hello', key: 'k', name: 'Ivan' }).ok).toBe(true);
    expect(parse({ app: 'table', v: PROTOCOL, from: 'p_1', t: 'hello', name: 'Ivan' }).ok).toBe(false);
    expect(parse({ app: 'table', v: PROTOCOL, from: 'gm_1', t: 'denied', reason: 'removed' }).ok).toBe(true);
    expect(parse({ app: 'table', v: PROTOCOL, from: 'gm_1', t: 'denied', reason: 'because' }).ok).toBe(false);
  });
});
