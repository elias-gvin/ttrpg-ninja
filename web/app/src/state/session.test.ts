// The GM's page as the hub of the chat, checked with pages wired together in memory
// instead of over the network.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config',async importReal => {
  const mod = await importReal<typeof import('../config')>();
  return {...mod,features:{...mod.features,boardAnnotations:true,musicExtension:true}};
});

vi.mock('../rtc/media', () => ({
  captureScreen: async () => ({ getVideoTracks: () => [{ addEventListener: () => undefined }] }),
}));

vi.mock('../rtc/room', () => {
  type Handler = (msg: unknown, uuid: string) => void;
  const rooms = new Map<string, Map<string, FakeRoom>>();
  class FakeRoom {
    peers = new Map<string, { id: string; uuid: string; name: string }>();
    status = 'connecting';
    onChange = () => undefined;
    onMessage: Handler = () => undefined;
    onTick = () => undefined;
    constructor(readonly opts: { room: string; id: string; name: string }) {}
    get uuid() { return 'u-' + this.opts.id; }
    async join() {
      const members = rooms.get(this.opts.room) ?? new Map<string, FakeRoom>();
      rooms.set(this.opts.room, members);
      for (const other of members.values()) {
        other.peers.set(this.opts.id, { id: this.opts.id, uuid: this.uuid, name: this.opts.name });
        this.peers.set(other.opts.id, { id: other.opts.id, uuid: other.uuid, name: other.opts.name });
        other.onChange();
      }
      members.set(this.opts.id, this);
      this.status = 'connected';
      this.onChange();
    }
    async leave() {
      const members = rooms.get(this.opts.room);
      members?.delete(this.opts.id);
      for (const other of members?.values() ?? []) {
        other.peers.delete(this.opts.id);
        other.onChange();
      }
    }
    setProfile(name: string) { this.opts.name = name; }
    // Video caps: the fake keeps what it was told last.
    caps: { quality: string; recorders: string[] } = { quality: 'auto', recorders: [] };
    recQuality = 'best';
    setCaps(quality: string, recorders: Set<string>, recQuality: string) {
      this.caps = { quality, recorders: [...recorders] };
      this.recQuality = recQuality;
    }
    // Screen share: the fake keeps only who shares and who watches whom.
    localScreen: unknown = null;
    localScreenId: string | null = null;
    screen: unknown = null;
    watching: string | null = null;
    /** A new stream name in the shape of rtc/feeds.ts. */
    private feed(kind: string) { return `${this.opts.id}_${String(++FakeRoom.feeds).padStart(10, 'x')}_${kind}`; }
    static feeds = 0;
    private sharer(feed: string | null, id: 'localScreenId' | 'localMusicId') {
      return feed ? [...rooms.get(this.opts.room)?.values() ?? []].find(r => r[id] === feed) : undefined;
    }
    async shareScreen(stream: unknown) {
      this.localScreen = stream;
      this.localScreenId = this.feed('screen');
      this.onChange();
    }
    async stopScreen() { this.localScreen = this.localScreenId = null; this.onChange(); }
    /** Tokens the GM's page vouched for, as the real room would be told. */
    vouched: [string, string][] = [];
    vouchFeed(kind: string, token: string) { this.vouched.push([kind, token]); }
    watchScreen(feed: string | null) {
      if (feed === this.watching) return;
      this.watching = feed;
      this.screen = this.sharer(feed, 'localScreenId')?.localScreen ?? null;
      this.onChange();
    }
    // Music (N12): the same, for the music stream.
    localMusic: unknown = null;
    localMusicId: string | null = null;
    music: unknown = null;
    musicWatching: string | null = null;
    musicFails = false;
    async shareMusic(stream: unknown) {
      if (this.musicFails) throw new Error('no room');
      this.localMusic = stream;
      this.localMusicId = this.feed('music');
      this.onChange();
    }
    async stopMusic() { this.localMusic = this.localMusicId = null; this.onChange(); }
    watchMusic(feed: string | null) {
      if (feed === this.musicWatching) return;
      this.musicWatching = feed;
      this.music = this.sharer(feed, 'localMusicId')?.localMusic ?? null;
      this.onChange();
    }
    buffered() { return 0; }
    trySend(msg: unknown, uuid: string) {
      this.send(msg, uuid);
      return true;
    }
    send(msg: unknown, uuid?: string) {
      // As the real room does: what the parser refuses never arrives, and each receiver gets its own parsed copy.
      const text = JSON.stringify(msg);
      const first = parse(JSON.parse(text));
      if (!first.ok) {
        dropped.push(`${(msg as { t?: string }).t}: ${first.reason}`);
        return;
      }
      // The parser takes single chat lines out of a batch: that is a refusal too.
      const lines = (m: unknown) => (m as { items?: unknown[] }).items?.length ?? 0;
      if (lines(first.msg) !== lines(msg)) dropped.push(`${(msg as { t?: string }).t}: ${lines(msg) - lines(first.msg)} chat lines taken out`);
      for (const other of rooms.get(this.opts.room)?.values() ?? []) {
        if (other === this || (uuid && other.uuid !== uuid)) continue;
        const parsed = parse(JSON.parse(text));
        if (parsed.ok) other.onMessage(parsed.msg, this.uuid);
      }
    }
  }
  /** Messages the parser refused. A test that sends one on purpose takes it from here; any other is a bug. */
  const dropped: string[] = [];
  return { Room: FakeRoom, __reset: () => rooms.clear(), __dropped: dropped };
});

import type { Handover, SeatIdentity } from '../rtc/seatSwitch';
import { make, parse, PROTOCOL, type BackupMsg, type FeedMsg, type SayMsg, type ChatMsg, type GmProofMsg, type PresenceMsg, type RosterMsg } from '../protocol/messages';
import * as roomModule from '../rtc/room';
import { chatFromLog, upsert, PART_CHARS, type ChatImage, type ChatItem, type LogEvent } from './chat';
import { prepareAccess } from './access';
import { readArchive, validRecord } from './archive';
import { parseLink } from '../protocol/link';
import { CHECK_MOST_MS, CHECK_MS, EMPTY_MS, GM_AWAY_MS } from './tableClock';
import { guestLink, newGame, newPlayer, playerLink, recordingLink, type Game } from './game';
import { BELL_TEXT, FileProblem, MEDIA_TIMEOUT_MS, Session } from './session';
import { memoryDisk, FilesHost, MAX_FILES } from './files';
import { memoryBackups } from './backupFolder';

const settle = () => new Promise((r) => setTimeout(r, 30));
/** The stream name a page's screen share or music goes out under now. */
const feedOf = (s: Session, kind: 'screen' | 'music') =>
  (s.room as unknown as Record<string, string | null>)[kind === 'screen' ? 'localScreenId' : 'localMusicId'];
const tick = (...all: Session[]) => { for (const s of all) (s.room as unknown as { onTick(): void }).onTick(); };

let game: Game;
let log: LogEvent[];
let seen: [string, string, boolean][];
async function table(extra: Partial<Game> = {}, start = true) {
  game = { ...newGame('Test'), showPrivate: undefined };
  const ann = newPlayer('Ann');
  const bob = newPlayer('Bob');
  game = { ...game, ...extra, players: [ann, bob] };
  log = [];
  seen = [];
  const base = { room: game.room, password: game.password };
  const gm = new Session({ ...base, id: game.gmId, name: 'Greg', start, gm: { game: () => game, seen: (p, n, l) => { seen.push([p, n, l]); }, log: (_t, e) => log.push(e) } });
  const page = (id: string, key: string, name: string, more = {}) => new Session({ ...base, id, name, gmId: game.gmId, key, ...more });
  const a = page(ann.id, ann.key, 'Ann');
  const b = page(bob.id, bob.key, 'Bob');
  const watchLink = game.guestLinks.find((g) => g.role === 'watch')!;
  const w = page('w1', watchLink.key, 'Wendy', { guest: watchLink.id, watch: true });
  const all = [gm, a, b, w];
  for (const s of all) await (s.room as unknown as { join(): Promise<void> }).join();
  tick(...all); tick(...all);
  await settle();
  return { gm, a, b, w, ann, bob };
}
/** Gives the GM's page a media folder in memory, as GmApp gives it the game folder. */
function folder(gm: Session): Map<string, Blob> {
  const saved = new Map<string, Blob>();
  Object.assign((gm as unknown as { opts: { gm: object } }).opts.gm, {
    saveMedia: async (f: string, b: Blob) => { saved.set(f, b); },
    loadMedia: async (f: string) => saved.get(f) ?? null,
  });
  return saved;
}
it('deletes only an author’s own current messages and preserves audience and history markers', async () => {
  const {a,b,gm,w,bob} = await table();
  a.say({kind:'text',text:'private'},bob.id);
  await settle();
  const original = a.chat[0];
  expect(b.deleteMessage(b.chat[0])).toBe(false);
  b.room.send(make(bob.id,{t:'deleteChat',period:gm.startedAt!,id:original.id}));
  await settle();
  expect(a.chat[0].text).toBe('private');
  expect(a.deleteMessage(original)).toBe(true);
  await settle();
  expect(texts(b)).toEqual(['Message deleted']);
  expect(texts(a)).toEqual(texts(b));
  expect(texts(gm)).toEqual([]);
  expect(texts(w)).toEqual([]);
  expect(a.chat[0].deleted).toBe(true);
  expect(a.deleteMessage(original)).toBe(false);
  w.comment('comment',true);
  await settle();
  expect(w.deleteMessage(w.chatView()[0])).toBe(true);
  await settle();
  expect(texts(gm)).toEqual(['Message deleted']);
  expect(texts(w)).toEqual(['Message deleted']);
  gm.say({kind:'roll',expr:'1d6',blind:false});
  await settle();
  expect(gm.deleteMessage(gm.chat.at(-1)!)).toBe(false);
});

it('deletes an attachment with its caption, including from the history replayed after reload', async () => {
  const {a,b,gm} = await table();
  gm.sayFile(new Blob(['hello']), 'note.txt', undefined, 'caption');
  await settle();
  expect(a.chat[0].text).toBe('caption');
  expect(gm.deleteMessage(gm.chat[0])).toBe(true);
  await settle();
  expect(b.chat[0].file).toBeUndefined();
  expect(b.chat[0].text).toBe('Message deleted');
  expect(gm.mediaOf(gm.chat[0].id)).toBeUndefined();
  const recovered = chatFromLog(log.map(e=>JSON.stringify(e)).join('\n'));
  expect(recovered[0].deleted).toBe(true);
  expect(upsert(recovered,[{...recovered[0],deleted:undefined,text:'old'}])[0].deleted).toBe(true);
});

const texts = (s: Session) => s.chatView().map((i: ChatItem) => i.text ?? `roll:${i.roll?.total ?? 'hidden'}`);

describe('optional GM approval for shared links', () => {
  async function shared(guest: 'guest' | 'rec') {
    const link = game.guestLinks.find(g => g.id === guest)!;
    const page = new Session({ room: game.room, password: game.password, gmId: game.gmId, id: 'g_' + guest,
      name: 'Guest', key: link.key, guest, watch: guest === 'rec' });
    await (page.room as unknown as { join(): Promise<void> }).join();
    tick(page);
    return page;
  }

  it('keeps waiting guests out of the roster and chat, deduplicates, admits and declines independently', async () => {
    const { gm, a, w } = await table({ approveGuests: true });
    const guest = await shared('guest');
    const rec = await shared('rec');
    tick(gm, w, guest, w);
    expect([a.phase, rec.phase, w.phase, guest.phase]).toEqual(['in', 'in', 'waiting', 'waiting']);
    expect(w.awaitingApproval && guest.awaitingApproval).toBe(true);
    expect(gm.joinRequests.map(p => p.role)).toEqual(['watch', 'player']);
    expect(gm.roster.has('g_guest')).toBe(false);
    gm.say({ kind: 'text', text: 'playing' });
    await settle();
    expect(guest.chat).toHaveLength(0);
    const [watch, player] = gm.joinRequests;
    gm.decideJoin(player, true);
    gm.decideJoin(watch, false);
    expect(guest.phase).toBe('in');
    expect(guest.awaitingApproval).toBe(false);
    expect(w.phase).toBe('declined');
    tick(guest, gm, guest);
    expect(gm.joinRequests).toEqual([]);
  });

  it('rechecks revoked invitations and can turn off approval while someone waits', async () => {
    const { gm, w } = await table({ approveGuests: true });
    const guest = await shared('guest');
    const [stale] = gm.joinRequests;
    game.guestLinks = game.guestLinks.filter(g => g.id !== 'watch');
    gm.recheck();
    gm.decideJoin(stale, true);
    expect(w.phase).toBe('denied');
    expect(gm.joinRequests).toHaveLength(1);
    game.approveGuests = undefined;
    gm.recheck();
    expect(guest.phase).toBe('in');
    expect(gm.joinRequests).toHaveLength(0);
  });

  it('keeps approval across a brief disconnect, clears requests at End and asks again next session', async () => {
    const { gm, w } = await table({ approveGuests: true });
    const guest = await shared('guest');
    gm.decideJoin(gm.joinRequests[0], true);
    await w.room.leave();
    await (w.room as unknown as { join(): Promise<void> }).join();
    tick(w, w, w, w, w);
    expect(gm.roster.has('w1')).toBe(true);
    expect(gm.joinRequests).toHaveLength(1);
    await gm.end();
    expect(gm.joinRequests).toEqual([]);
    expect(guest.awaitingApproval).toBe(false);
    gm.start();
    tick(guest);
    expect(guest.awaitingApproval).toBe(true);
  });
});

beforeEach(() => (roomModule as unknown as { __reset(): void }).__reset());
/** What the parser refused since the last call. Without this call in a test, a refused message fails it. */
const refused = () => (roomModule as unknown as { __dropped: string[] }).__dropped.splice(0);
afterEach(() => expect(refused(), 'messages the parser refused').toEqual([]));

it('offers a camera relay only to admitted seats and accepts acknowledgements only for the current channel', async () => {
  const { gm, a, b, w, ann } = await table();
  const channel = 'a'.repeat(32);
  const usingRelay = vi.fn();
  const relay = { publishing: true, channel, stop() { this.publishing = false; } };
  Object.assign(gm.room, { relay, usingRelay });
  gm.room.onRelay();
  expect(a.relayOffer).toBe(channel);
  expect(b.relayOffer).toBe(channel);
  expect(w.relayOffer).toBeUndefined();
  const ack = { t:'relay' as const, channel, ready:true };
  w.room.send(make('w1', ack));
  a.room.send(make(ann.id, { ...ack, channel:'b'.repeat(32) }));
  expect(usingRelay).not.toHaveBeenCalled();
  a.room.send(make(ann.id, ack));
  expect(usingRelay).toHaveBeenCalledWith('u-' + ann.id, true);
  await gm.end();
  expect(relay.publishing).toBe(false);
  expect(a.relayOffer).toBeUndefined();
});

describe('chat through the GM', () => {
  it('records overlapping speech exactly once per boundary and closes it at End', async () => {
    const { gm, ann, bob } = await table();
    gm.speech(new Set([ann.id]));
    gm.speech(new Set([ann.id, bob.id, 'w1']));
    gm.speech(new Set([bob.id]));
    gm.speech(new Set([bob.id]));
    await gm.end();
    gm.speech(new Set([ann.id]));
    expect(log.filter(e => e.type === 'speech').map(e => [e.id, e.on])).toEqual([
      [ann.id, true], [bob.id, true], [ann.id, false], [bob.id, false],
    ]);
  });

  it('only logs a successful scene load, without its content', async () => {
    const { gm } = await table();
    gm.boardLoad = { name: 'failed.excalidraw', text: 'data', seq: 1 };
    gm.finishBoardLoad(1, false);
    gm.boardLoad = { name: 'map.excalidraw', text: 'data', seq: 2 };
    gm.finishBoardLoad(2);
    gm.finishBoardLoad(2);
    expect(log.filter(e => e.type === 'scene')).toEqual([{ type: 'scene', name: 'map.excalidraw' }]);
  });

  it('keeps archive copies separate from live audiences and hides blind totals until reveal', async () => {
    const { gm, a, b, w, ann } = await table();
    const save = vi.spyOn(b.archive!, 'save');
    expect(w.archive).toBeUndefined();
    gm.say({ kind: 'text', text: 'only Ann live' }, ann.id);
    expect(texts(b)).toEqual([]);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ audience: 'direct', type: 'chat' }));
    a.say({ kind: 'roll', expr: '1d6', blind: true });
    await settle();
    const row = save.mock.calls.at(-1)![0];
    if (row.type !== 'chat') throw new Error('Expected roll');
    expect(row.item.roll?.total).toBeUndefined();
    gm.reveal(row.item.id);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ type: 'reveal', id: row.item.id }));
    await gm.end();
    expect(save.mock.calls.at(-1)![0].type).toBe('end');
    save.mockClear();
    gm.say({ kind: 'text', text: 'idle' });
    expect(save).not.toHaveBeenCalled();
  });

  it('never sends archive events with logging off', async () => {
    const { gm, a } = await table({ saveLog: false });
    const save = vi.spyOn(a.archive!, 'save');
    gm.say({ kind: 'text', text: 'no archive' });
    await gm.end();
    expect(save).not.toHaveBeenCalled();
  });

  it('enables GM visibility in new games and preserves the old opt-out', () => {
    expect(newGame('New').showPrivate).toBe(true);
  });

  it('refuses to send text or attachments to an absent person but rolls keep their audience', async () => {
    const t = await table();
    await t.b.room.leave();
    expect(t.a.say({ kind: 'text', text: 'secret' }, t.bob.id)).toBe(false);
    expect(t.a.sayFile(new Blob(['secret']), 'letter.txt', t.bob.id)).toBe(false);
    expect(t.a.say({ kind: 'roll', expr: 'd6', blind: false }, t.bob.id)).toBe(true);
    await settle();
    expect(t.w.chatView()).toHaveLength(1);
    expect(t.w.chatView()[0].roll).toBeDefined();
  });

  it('returns failure when the channel disappeared after admission', async () => {
    const t = await table();
    vi.spyOn(t.a.room, 'trySend').mockReturnValue(false);
    expect(t.a.say({ kind: 'text', text: 'keep this draft' })).toBe(false);
    expect(t.a.sayFile(new Blob(['test']), 'file.txt')).toBe(false);
    expect(t.gm.chatView()).toHaveLength(0);
  });

  it('a message to everyone reaches players and spectators, with the name from the GM', async () => {
    const t = await table();
    expect(t.a.phase).toBe('in');
    expect(t.a.say({ kind: 'text', text: 'hello' })).toBe(true);
    await settle();
    for (const s of [t.gm, t.a, t.b, t.w]) expect(texts(s)).toEqual(['hello']);
    expect(t.b.chatView()[0].name).toBe('Ann');
    expect(log.some((e) => e.type === 'chat')).toBe(true);
  });

  it('a private message is seen by its two people; the GM logs it without showing it', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'psst' }, t.bob.id);
    await settle();
    expect(texts(t.a)).toEqual(['psst']);
    expect(texts(t.b)).toEqual(['psst']);
    expect(t.b.chatView()[0].toName).toBe('Bob');
    expect(texts(t.gm)).toEqual([]);
    expect(texts(t.w)).toEqual([]);
    expect(log.filter((e) => e.type === 'chat')).toHaveLength(1);
  });

  it('keeps spectator comments out of ordinary chat, DMs and archives by default', async () => {
    const { gm, a, b, w } = await table();
    expect(w.comment('quiet', false)).toBe(true);
    expect(w.comment('question', true)).toBe(true);
    expect(gm.comment('answer', true)).toBe(true);
    expect(a.comment('no', false)).toBe(false);
    expect(texts(w)).toEqual(['quiet', 'question', 'answer']);
    expect(texts(gm)).toEqual(['question', 'answer']);
    expect(texts(a)).toEqual([]);
    expect(texts(b)).toEqual([]);
    expect(log.some(e => e.type === 'spectators')).toBe(false);
    expect(gm.spectators().map(s => s.name)).toEqual(['Wendy']);
  });

  it('only archives spectator commentary when explicitly enabled, even then outside live GM chat', async () => {
    const { gm, w, a } = await table({ logSpectators: true });
    const save = vi.spyOn(a.archive!, 'save');
    expect(w.logsSpectators).toBe(true);
    w.comment('quiet', false);
    expect(texts(gm)).toEqual([]);
    expect(log.at(-1)?.type).toBe('spectators');
    expect(save).not.toHaveBeenCalled();
  });

  it('a spectator cannot post publicly or receive ordinary DMs', async () => {
    const t = await table();
    expect(t.w.canSay).toBe(false);
    // Even a page that skips its own check is ignored by the GM.
    (t.w as unknown as { opts: { watch: boolean } }).opts.watch = false;
    t.w.say({ kind: 'text', text: 'boo' });
    t.a.say({ kind: 'text', text: 'to nobody' }, 'w1');
    await settle();
    expect(texts(t.gm)).toEqual([]);
    expect(texts(t.a)).toEqual([]);
  });

  it('an open roll shows the same result to everyone', async () => {
    const t = await table();
    t.b.say({ kind: 'roll', expr: '2d6+1', blind: false });
    await settle();
    const total = t.gm.chatView()[0].roll?.total;
    expect(typeof total).toBe('number');
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll?.total).toBe(total);
  });

  it('a blind roll shows its result to the GM only, until the GM reveals it', async () => {
    const t = await table();
    t.a.say({ kind: 'roll', expr: 'd20', blind: true });
    await settle();
    const it0 = t.gm.chatView()[0];
    expect(typeof it0.roll?.total).toBe('number');
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll).toEqual({ blind: true, expr: 'd20' });
    t.gm.reveal(it0.id);
    await settle();
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll?.total).toBe(it0.roll?.total);
    expect(t.a.chatView()).toHaveLength(1);
    expect(log.some((e) => e.type === 'reveal')).toBe(true);
  });

  it('a roll too long to show is refused to its sender, and the chat of the others goes on', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'before' });
    t.a.say({ kind: 'roll', expr: '999d1000', blind: false });
    await settle();
    t.b.say({ kind: 'text', text: 'after' });
    await settle();
    // Only Ann is told. Nobody holds a line that another page would refuse, and history still arrives.
    expect(texts(t.a)).toEqual(['before', '"999d1000" has too many dice to show every one. Roll fewer at a time.', 'after']);
    for (const s of [t.gm, t.b, t.w]) expect(texts(s)).toEqual(['before', 'after']);
  });

  it('a GM page that goes quiet for some seconds keeps its screen, its music and the chat', async () => {
    const { gm, a } = await table();
    await gm.startShare();
    await gm.startMusic({ id: 'm' } as unknown as MediaStream, 'device');
    await settle();
    tick(gm, a);
    await settle();
    const room = a.room as unknown as { peers: Map<string, { link?: string }>; watching: string | null; musicWatching: string | null; onChange(): void };
    a.say({ kind: 'text', text: 'before' });
    await settle();
    expect(a.canDelete(a.chat[0])).toBe(true);
    const state = () => [a.gmPresent, a.canAskGm, !!room.watching, !!room.musicWatching];
    const link = (now: string) => {
      room.peers.get(gm.gmId!)!.link = now;
      room.onChange();
    };
    expect(state()).toEqual([true, true, true, true]);
    // What the room does after six seconds without a word: a badge on the GM's tile.
    link('recovering');
    expect(state()).toEqual([true, true, true, true]);
    // Nothing is sent into the silence: the chat box says so and keeps the text.
    expect([a.gmQuiet, a.canSay, a.say({ kind: 'text', text: 'into the silence' })]).toEqual([true, false, false]);
    expect([a.canAnnotate, a.canDelete(a.chat[0])]).toEqual([false, false]);
    link('ok');
    expect([a.gmQuiet, a.canSay, a.say({ kind: 'text', text: 'heard again' })]).toEqual([false, true, true]);
    await settle();
    expect(texts(gm)).toEqual(['before', 'heard again']);
    // A silence so long that the room calls the connection lost: the same as gone.
    link('lost');
    expect(state()).toEqual([false, false, false, false]);
    link('ok');
    tick(a);
    await settle();
    tick(gm, a);
    await settle();
    expect(state()).toEqual([true, true, true, true]);
    // Gone for real: the room dropped the connection.
    await gm.close();
    expect(state()).toEqual([false, false, false, false]);
  });

  it('a seat the GM page lost sight of for a moment gets back on the roster by itself', async () => {
    const { gm, a, ann } = await table();
    const room = gm.room as unknown as { peers: Map<string, unknown>; onChange(): void };
    const seen = room.peers.get(ann.id);
    // One-sided: the GM's page drops Ann and sees her again on the same connection. Ann's page noticed nothing.
    room.peers.delete(ann.id);
    room.onChange();
    room.peers.set(ann.id, seen);
    room.onChange();
    expect(gm.roster.has(ann.id)).toBe(false);
    for (let i = 0; i < 6; i++) {
      tick(gm, a);
      await settle();
    }
    expect(gm.roster.has(ann.id)).toBe(true);
    a.say({ kind: 'text', text: 'still here' });
    await settle();
    expect(texts(gm)).toEqual(['still here']);
  });

  it("the GM's secret roll hides even the dice", async () => {
    const t = await table();
    t.gm.say({ kind: 'roll', expr: 'd20+3', blind: true });
    await settle();
    expect(t.gm.chatView()[0].roll?.expr).toBe('d20+3');
    expect(t.a.chatView()[0].roll).toEqual({ blind: true });
  });

  it('dice that cannot be read are told to the sender only', async () => {
    const t = await table();
    t.a.say({ kind: 'roll', expr: '2d6+', blind: false });
    await settle();
    expect(t.a.chatView()[0].error).toBe(true);
    expect(t.b.chatView()).toHaveLength(0);
    expect(t.gm.chatView()).toHaveLength(0);
    expect(log.some((e) => e.type === 'chat')).toBe(false);
  });

  it('keeps a blind result revealable after 300 messages, even without disk logging', async () => {
    const t = await table({ saveLog: false });
    t.gm.say({ kind: 'roll', expr: 'd20', blind: true });
    await settle();
    const first = t.gm.chatView()[0];
    for (let i = 0; i < 305; i++) t.gm.say({ kind: 'text', text: String(i) });
    expect(t.a.chatView()[0].roll).toEqual({ blind: true });
    t.gm.reveal(first.id);
    expect(t.a.chatView()[0].roll?.total).toBe(first.roll?.total);
    const guest = game.guestLinks.find(g => g.role === 'player')!;
    const late = new Session({ room: game.room, password: game.password, id: 'later', name: 'Late', gmId: game.gmId, key: guest.key, guest: guest.id });
    await (late.room as unknown as { join(): Promise<void> }).join();
    tick(late);
    expect(late.chatView()).toHaveLength(306);
    expect(late.chatView()[0]).toEqual(t.a.chatView()[0]);
    expect(log).toHaveLength(0);
  });

  it.each(['resume', 'remove', 'replace connection', 'long pause'])('paces catch-up on a slow channel: %s', async action => {
    const t = await table();
    for (let i = 0; i < 21; i++) t.gm.say({ kind: 'text', text: String(i) });
    t.a.say({ kind: 'text', text: 'direct' }, t.bob.id);
    const guest = game.guestLinks.find(g => g.role === 'player')!;
    const late = new Session({ room: game.room, password: game.password, id: 'later', name: 'Late', gmId: game.gmId, key: guest.key, guest: guest.id });
    await (late.room as unknown as { join(): Promise<void> }).join();
    // Archive traffic for existing seats uses different channels from this guest.
    let first = true;
    const buffered = vi.spyOn(t.gm.room, 'buffered').mockImplementation(uuid => {
      if (uuid === t.gm.room.peers.get('later')?.uuid && first) { first = false; return 0; }
      return 500_000;
    });
    vi.useFakeTimers();
    try {
      tick(late);
      expect(late.chatView()).toHaveLength(20);
      t.gm.say({ kind: 'text', text: 'live' });
      expect(texts(late).at(-1)).toBe('live');
      const send = vi.spyOn(t.gm.room, 'trySend');
      if (action === 'remove') t.gm.remove('later');
      if (action === 'replace connection') t.gm.room.peers.get('later')!.uuid = 'replacement';
      const resumed = action === 'resume' || action === 'long pause';
      if (action === 'long pause') {
        await vi.advanceTimersByTimeAsync(35_000);
        expect([...t.gm.delayedHistory.values()]).toEqual(['Late (Guest)']);
      }
      buffered.mockReturnValue(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect(t.gm.delayedHistory.size).toBe(0);
      expect(send).toHaveBeenCalledTimes(resumed ? 1 : 0);
      expect(texts(late).includes('20')).toBe(resumed);
      expect(texts(late)).not.toContain('direct');
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns when a roll request has no answer and reconciles a late result without retrying the command', async () => {
    const { gm, a } = await table();
    const send = a.room.trySend.bind(a.room);
    const outgoing = vi.spyOn(a.room, 'trySend').mockReturnValueOnce(true);
    vi.useFakeTimers();
    try {
      expect(a.say({ kind: 'roll', expr: 'd20', blind: true })).toBe(true);
      await vi.advanceTimersByTimeAsync(6_000);
      tick(a);
      expect(a.unconfirmedChat).toContain('Check before rolling again');
      expect(outgoing.mock.calls.filter(([p]) => p.t === 'say')).toHaveLength(1);
      const request = outgoing.mock.calls[0];
      send(...request);
      send(...request); // duplicate even before the async roll finishes
      await vi.waitFor(() => expect(a.unconfirmedChat).toBe(''));
      expect(gm.chat).toHaveLength(1);
      expect(log.filter(e => e.type === 'chat')).toHaveLength(1);
      expect(a.chat[0].roll).toEqual({ blind: true, expr: 'd20' });
    } finally { vi.useRealTimers(); }
  });

  it('retries a lost Reveal on the same connection without rolling or logging twice', async () => {
    const { gm, a, b, ann } = await table();
    a.say({ kind: 'roll', expr: 'd20', blind: true });
    await settle();
    const result = gm.chat[0];
    const send = gm.room.trySend.bind(gm.room);
    const target = gm.room.peers.get(ann.id)!.uuid;
    let attempts = 0;
    vi.spyOn(gm.room, 'trySend').mockImplementation((packet, uuid) => {
      if (uuid === target && packet.t === 'chat' && ++attempts === 1) return true;
      return send(packet, uuid);
    });
    vi.useFakeTimers();
    try {
      gm.reveal(result.id);
      expect(a.chat[0].roll?.total).toBeUndefined();
      expect(b.chat[0].roll?.total).toBe(result.roll?.total);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(attempts).toBe(2);
      expect(a.chat).toEqual(gm.chat);
      expect(log.filter(e => e.type === 'reveal')).toHaveLength(1);
      expect(log.filter(e => e.type === 'chat')).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it('losing a receipt repeats only the unconfirmed batch, with one visible copy', async () => {
    const { gm, a, ann, bob } = await table();
    const send = a.room.send.bind(a.room);
    let lost = 0;
    vi.spyOn(a.room, 'send').mockImplementation((msg, uuid) => {
      if (msg.t === 'chatAck' && lost++ < 2) return;
      send(msg, uuid);
    });
    const sent = vi.spyOn(gm.room, 'trySend');
    vi.useFakeTimers();
    try {
      gm.say({ kind: 'text', text: 'first' }, ann.id);
      gm.say({ kind: 'text', text: 'second' }, bob.id);
      await vi.advanceTimersByTimeAsync(5_500);
      expect([...gm.delayedHistory.values()]).toEqual(['Ann']);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(gm.delayedHistory.size).toBe(0);
      expect(texts(a)).toEqual(['first']);
      const targets = sent.mock.calls.filter(([p]) => p.t === 'chat').map(([, u]) => u);
      expect(targets).toEqual([ann, bob, ann, ann].map(p => gm.room.peers.get(p.id)!.uuid));
    } finally { vi.useRealTimers(); }
  });

  it.each(['end', 'kick', 'replacement'])('cancels retries across %s', async action => {
    const { gm, ann } = await table();
    const target = gm.room.peers.get(ann.id)!;
    const sent = vi.spyOn(gm.room, 'trySend').mockReturnValue(true);
    vi.useFakeTimers();
    try {
      gm.say({ kind: 'text', text: 'old secret' }, ann.id);
      if (action === 'end') { await gm.end(); gm.start(); }
      if (action === 'kick') gm.remove(ann.id);
      if (action === 'replacement') target.uuid = 'other';
      await vi.advanceTimersByTimeAsync(15_000);
      expect(sent.mock.calls.filter(([p]) => p.t === 'chat')).toHaveLength(1);
      expect(gm.delayedHistory.size).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('someone who joins later gets what they may see of the chat so far', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'one' });
    t.a.say({ kind: 'text', text: 'for the GM' }, game.gmId);
    await settle();
    const guest = game.guestLinks.find((g) => g.role === 'player')!;
    const late = new Session({ room: game.room, password: game.password, id: 'g9', name: 'Lena', gmId: game.gmId, key: guest.key, guest: guest.id });
    await (late.room as unknown as { join(): Promise<void> }).join();
    tick(late);
    await settle();
    expect(late.phase).toBe('in');
    expect(texts(late)).toEqual(['one']);
    expect(texts(t.gm)).toEqual(['one', 'for the GM']);
  });

  it('a new GM name during the session reaches everyone at once and is used for new messages', async () => {
    const t = await table();
    t.gm.setProfile('Morgana', undefined);
    await settle();
    expect(t.a.gmName).toBe('Morgana');
    expect(t.gm.selfName).toBe('Morgana');
    t.gm.say({ kind: 'text', text: 'as the new me' });
    await settle();
    expect(t.b.chatView()[0].name).toBe('Morgana');
  });

  it('a GM page that comes back with the history from the log passes it on', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'before the reload' });
    await settle();
    const history = t.gm.chat;
    await (t.gm.room as unknown as { leave(): Promise<void> }).leave();
    const gm2 = new Session({ room: game.room, password: game.password, id: game.gmId, name: 'Greg', startedAt: t.gm.startedAt!, history, gm: { game: () => game, seen: () => undefined, log: (_t, e) => log.push(e) } });
    await (gm2.room as unknown as { join(): Promise<void> }).join();
    tick(gm2, t.a, t.b); tick(gm2, t.a, t.b); tick(gm2, t.a, t.b);
    await settle();
    expect(texts(gm2)).toEqual(['before the reload']);
    expect(texts(t.b)).toEqual(['before the reload']);
    expect(log.some((e) => e.type === 'resume')).toBe(true);
  });
});

describe('music (N12)', () => {
  const musicWatching = (s: Session) => (s.room as unknown as { musicWatching: string | null }).musicWatching;
  const feed = feedOf;
  const fakeStream = {} as MediaStream;

  it('the GM starts music: the roster says so, every page fetches it, and lets go when it stops', async () => {
    const t = await table();
    expect(t.a.musicStream).toBeNull();
    expect(await t.gm.startMusic(fakeStream, 'device')).toBe(true);
    await settle();
    expect(t.gm.musicOn).toBe(true);
    expect(t.gm.musicSource).toBe('device');
    expect(t.gm.musicStream).toBe(fakeStream);
    for (const s of [t.a, t.b, t.w]) {
      expect(s.musicOn).toBe(true);
      expect(musicWatching(s)).toBe(feed(t.gm, 'music'));
      expect(s.musicStream).toBe(fakeStream);
    }
    // Switching the source keeps the music on and is not a new start in the log.
    // The new stream has a new name, and the pages follow it.
    const first = feed(t.gm, 'music');
    expect(await t.gm.startMusic(fakeStream, 'tab')).toBe(true);
    expect(t.gm.musicSource).toBe('tab');
    await settle();
    expect(feed(t.gm, 'music')).not.toBe(first);
    expect([t.a, t.b, t.w].map(musicWatching)).toEqual(Array(3).fill(feed(t.gm, 'music')));
    expect(log).toContainEqual({ type: 'music', version: 2, action: 'switch', source: 'tab' });
    await t.gm.stopMusic();
    await settle();
    for (const s of [t.a, t.b, t.w]) {
      expect(s.musicOn).toBe(false);
      expect(musicWatching(s)).toBeNull();
      expect(s.musicStream).toBeNull();
    }
    expect(log.filter((e) => e.type === 'music')).toEqual([
      { type: 'music', version: 2, action: 'start', source: 'device' },
      { type: 'music', version: 2, action: 'switch', source: 'tab' },
      { type: 'music', version: 2, action: 'end' },
    ]);
  });

  it('shares the current tab’s metadata once per connection and forgets it on source changes', async () => {
    const { gm, a, b, w } = await table();
    const track = { title: 'Moonrise', artist: 'Example', album: 'Album', artwork: 'data:image/jpeg;base64,/9j/AAAA' };
    await gm.startMusic(fakeStream, 'tab');
    const sent = vi.spyOn(gm.room, 'send');
    gm.tracks!.update(fakeStream, { ...track, url: 'https://private.example' });
    gm.tracks!.update(fakeStream, track);
    a.tracks!.update(fakeStream, { title: 'Spoofed' });
    expect(sent.mock.calls.some(([msg]) => msg.t === 'roster')).toBe(false);
    tick(gm); tick(gm);
    for (const listener of [gm, a, b, w]) expect(listener.tracks?.current).toEqual(track);
    expect(sent.mock.calls.filter(([msg]) => msg.t === 'track')).toHaveLength(3);
    expect(log).toContainEqual({ type: 'music', version: 2, action: 'observe', state: 'unknown', track: { title: track.title, artist: track.artist, album: track.album } });
    const next = {} as MediaStream;
    await gm.startMusic(next, 'tab');
    gm.tracks!.update(fakeStream, track);
    expect(a.tracks?.current).toBeUndefined();
    gm.tracks!.update(next, { title: 'Next song' });
    expect(a.tracks?.current).toEqual({ title: 'Next song' });
    await gm.stopMusic();
    for (const listener of [gm, a, b, w]) expect(listener.tracks?.current).toBeUndefined();
  });

  it('archives music observations without guessing repeats or logging progress and cover updates', async () => {
    const { gm, a } = await table();
    const save = vi.spyOn(a.archive!, 'save');
    const period = gm.startedAt!;
    await gm.startMusic(fakeStream, 'device');
    const now = vi.spyOn(Date, 'now');
    const track = { title: 'Moonrise', artist: 'Example', album: 'Album' };
    const playing = { ...track, state: 'playing' };
    const sample = (ms: number, value: unknown) => {
      now.mockReturnValue(period + ms);
      gm.tracks!.update(fakeStream, value);
    };
    try {
      sample(1000, { ...playing, url: 'https://private.example', positionMs: 80200 });
      sample(2000, { ...playing, positionMs: 81200, artwork: 'data:image/jpeg;base64,/9j/AAAA' });
      const seek = { ...playing, movement: 'seek', signal: 'first', previousPositionMs: 81200, positionMs: 0 };
      sample(3000, seek);
      sample(3001, { ...seek, artwork: 'data:image/jpeg;base64,/9j/AAAA' });
      sample(3100, { ...seek, signal: 'second' });
      sample(4000, { ...track, state: 'paused', positionMs: 900 });
      sample(5000, { ...playing, positionMs: 900 });
      sample(5300, { state: 'stopped' });
      sample(5400, { state: 'stopped' });
      sample(5500, { ...playing, positionMs: 0 });
      sample(6000, null);
      sample(6100, {});
      sample(6200, { ...playing, movement: 'jump', signal: 'third', positionMs: 50 });
      sample(6300, { ...playing, movement: 'item', signal: 'fourth' });
      expect(gm.musicStream).toBe(fakeStream);
      const next = {} as MediaStream;
      await gm.startMusic(next, 'tab');
      sample(6500, { title: 'Stale' });
      now.mockReturnValue(period + 7200);
      gm.tracks!.update(next, { title: 'x'.repeat(200), positionMs: -1 });
      await gm.stopMusic();
      gm.tracks!.update(next, track);
    } finally { now.mockRestore(); }
    const rows = save.mock.calls.map(([row]) => row).filter(row => row.type === 'music' && row.action === 'observe');
    expect(rows.map(row => row.offsetMs)).toEqual([1000,3000,3100,4000,5000,5300,5500,6000,6200,6300,7200]);
    expect(rows[0]).toMatchObject({ version: 2, track, state: 'playing', positionMs: 80200 });
    expect(rows[1]).toMatchObject({ movement: 'seek', previousPositionMs: 81200, positionMs: 0 });
    expect(rows[3]).toMatchObject({ state: 'paused', positionMs: 900 });
    expect(rows[5]).toMatchObject({ state: 'stopped', track: null });
    expect(rows[7]).toMatchObject({ state: 'unknown', track: null });
    expect(rows[8]).toMatchObject({ movement: 'jump', positionMs: 50 });
    expect(rows[9]).toMatchObject({ movement: 'item' });
    expect(rows[10]).toMatchObject({ track: { title: 'x'.repeat(160) } });
    expect(rows[10]).not.toHaveProperty('positionMs');
    expect(JSON.stringify(rows)).not.toMatch(/repeat|artwork|private|signal/);
    expect(rows.every(row => row.actor === game.gmId && row.period === period)).toBe(true);
    expect(readArchive(rows.map(row => JSON.stringify(row)).join('\n'))).toEqual(rows);
    expect(rows.every(validRecord)).toBe(true);
    for (const bad of [{version:1}, {state:'maybe'}, {movement:'repeat'}, {positionMs:-1}, {repeat:true},
      {track:{artwork:'image'}}, {track:{title:'x'.repeat(161)}}, {type:'music-track'}]) {
      expect(validRecord({ ...rows[0], ...bad })).toBe(false);
    }
  });

  it('still shows track details with session logging turned off', async () => {
    const { gm, a } = await table({ saveLog: false });
    const save = vi.spyOn(a.archive!, 'save');
    await gm.startMusic(fakeStream, 'device');
    gm.tracks!.update(fakeStream, { title: 'Moonrise' });
    expect(a.tracks?.current?.title).toBe('Moonrise');
    expect(log).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  it('recovers lost metadata, clears without stopping audio and rejects late or forged packets', async () => {
    const { gm, a, b } = await table();
    await gm.startMusic(fakeStream, 'device');
    const sent = vi.spyOn(gm.room, 'send').mockImplementationOnce(() => {});
    gm.tracks!.update(fakeStream, { title: 'Song' });
    const first = sent.mock.calls[0][0];
    if (first.t !== 'track') throw Error('expected track');
    expect([a,b].some(s => !s.tracks?.current)).toBe(true);
    tick(gm); tick(gm);
    expect(a.tracks?.current?.title).toBe('Song');
    expect(b.tracks?.current?.title).toBe('Song');
    sent.mockImplementationOnce(() => {});
    gm.tracks!.update(fakeStream, null);
    tick(gm); tick(gm);
    expect(b.tracks?.current).toBeUndefined();
    const deliver = (msg: typeof first, id = game.gmId) => a.room.onMessage(msg, 'u-' + id);
    deliver(first);
    deliver({ ...first, revision: 99 }, 'wrong');
    expect(a.tracks?.current).toBeUndefined();
    expect(a.musicStream).toBe(fakeStream);
    gm.tracks!.update(fakeStream, { title: 'Recovered' });
    expect(a.tracks?.current?.title).toBe('Recovered');
    await gm.startMusic({} as MediaStream, 'tab');
    deliver({ ...first, revision: 99 });
    expect(a.tracks?.current).toBeUndefined();
  });

  it('replays a track to a waiting spectator only after admission and clears it when the GM ends play', async () => {
    const { gm, w } = await table({ approveGuests: true });
    await gm.startMusic(fakeStream, 'device');
    gm.tracks!.update(fakeStream, { title: 'Private song' });
    expect(w.tracks?.current).toBeUndefined();
    const request = gm.joinRequests.find(r => r.role === 'watch')!;
    gm.decideJoin(request, true);
    expect(w.tracks?.current).toEqual({ title: 'Private song' });
    await gm.end();
    expect(gm.tracks?.current).toBeUndefined();
    gm.tracks!.update(fakeStream, { title: 'Delayed' });
    expect(gm.tracks?.current).toBeUndefined();
  });

  it('only the GM can start or stop music', async () => {
    const t = await table();
    expect(await t.a.startMusic(fakeStream, 'device')).toBe(false);
    await settle();
    expect(t.b.musicOn).toBe(false);
    await t.gm.startMusic(fakeStream, 'device');
    await t.a.stopMusic();
    await settle();
    expect(t.b.musicOn).toBe(true);
  });

  it('Stop or another source while the music is connecting: the late start does not turn it on (review of N12)', async () => {
    const t = await table();
    const room = t.gm.room as unknown as { localMusic: unknown; shareMusic: (s: unknown) => Promise<void> };
    const plain = room.shareMusic;
    let release = () => undefined as void;
    room.shareMusic = async (s: unknown) => {
      room.localMusic = s;
      await new Promise<void>((r) => { release = r; });
    };
    const late = t.gm.startMusic(fakeStream, 'device');
    await t.gm.stopMusic();
    release();
    expect(await late).toBe(false);
    expect(t.gm.musicOn).toBe(false);
    expect(t.gm.musicProblem).toBeUndefined();
    // The room's own word for it: the start was cancelled. Nothing to report either.
    room.shareMusic = async () => { throw Object.assign(new Error('stopped'), { name: 'MusicCancelled' }); };
    expect(await t.gm.startMusic(fakeStream, 'device')).toBe(false);
    expect(t.gm.musicProblem).toBeUndefined();
    room.shareMusic = plain;
    await settle();
    expect(t.a.musicOn).toBe(false);
    expect(log.filter((e) => e.type === 'music')).toEqual([]);
  });

  it('a room that refuses the stream leaves the music off with a reason', async () => {
    const t = await table();
    (t.gm.room as unknown as { musicFails: boolean }).musicFails = true;
    expect(await t.gm.startMusic(fakeStream, 'device')).toBe(false);
    await settle();
    expect(t.gm.musicOn).toBe(false);
    expect(t.gm.musicProblem).toMatch(/Could not send the music/);
    expect(t.a.musicOn).toBe(false);
  });

  it('someone who joins during the music gets it; ending the session ends it in the log', async () => {
    const t = await table();
    await t.gm.startMusic(fakeStream, 'device');
    const guestLink = game.guestLinks.find((g) => g.role === 'player')!;
    const late = new Session({ room: game.room, password: game.password, id: 'g_late', name: 'Lena', gmId: game.gmId, key: guestLink.key, guest: guestLink.id });
    await (late.room as unknown as { join(): Promise<void> }).join();
    tick(t.gm, late); tick(t.gm, late);
    await settle();
    expect(late.musicStream).toBe(fakeStream);
    await t.gm.end();
    expect(log.filter((e) => e.type === 'music').map(e => e.action)).toEqual(['start', 'end']);
  });
});

describe('screen share, theme and names during the game', () => {
  const watching = (s: Session) => (s.room as unknown as { watching: string | null }).watching;
  const feed = feedOf;

  it('the GM shares: players and spectators fetch the GM screen, and let go when it stops', async () => {
    const t = await table();
    expect(t.a.screenStream).toBeNull();
    await t.gm.startShare();
    await settle();
    expect(t.gm.screenOn).toBe(true);
    expect(t.gm.screenStream).not.toBeNull();
    for (const s of [t.a, t.b, t.w]) {
      expect(s.screenOn).toBe(true);
      expect(watching(s)).toBe(feed(t.gm, 'screen'));
      expect(s.screenStream).not.toBeNull();
    }
    await t.gm.stopShare();
    await settle();
    for (const s of [t.a, t.b, t.w]) {
      expect(s.screenOn).toBe(false);
      expect(watching(s)).toBeNull();
      expect(s.screenStream).toBeNull();
    }
    expect(log.filter((e) => e.type === 'share').map((e) => (e as { on: boolean }).on)).toEqual([true, false]);
  });

  it('the GM\'s page vouches for its screen and music to each member on the connection that member checked, and to nobody else', async () => {
    const t = await table();
    const told = (s: Session) => (s.room as unknown as { vouched: [string, string][] }).vouched;
    const connection = (s: Session) => (s.room as unknown as { uuid: string }).uuid;
    const viewer = (t.gm.room as unknown as { opts: { onFeedViewer(kind: string, uuid: string, token: string): void } }).opts.onFeedViewer;
    // Ann's page opened the screen and Bob's the music. Each hears only its own token.
    viewer('screen', connection(t.a), 'a'.repeat(20));
    viewer('music', connection(t.b), 'b'.repeat(20));
    // A connection that is nobody at this table gets no answer.
    const sent = vi.spyOn(t.gm.room, 'send');
    viewer('screen', 'u-stranger', 'c'.repeat(20));
    expect(sent).not.toHaveBeenCalled();
    await settle();
    expect([told(t.a), told(t.b), told(t.w)]).toEqual([[['screen', 'a'.repeat(20)]], [['music', 'b'.repeat(20)]], []]);
    // Only the GM's connection can vouch: Bob's changed page says the same words in the GM's name, and Ann's page ignores it.
    t.b.room.send(make<FeedMsg>(game.gmId, { t: 'feed', kind: 'screen', token: 'd'.repeat(20) }), connection(t.a));
    await settle();
    expect(told(t.a)).toEqual([['screen', 'a'.repeat(20)]]);
  });

  it('only the GM can share', async () => {
    const t = await table();
    await t.a.startShare();
    await settle();
    expect(t.a.screenOn).toBe(false);
    expect(t.b.screenOn).toBe(false);
  });

  it('someone who joins during a share gets it at once', async () => {
    const t = await table();
    await t.gm.startShare();
    const guestLink = game.guestLinks.find((g) => g.role === 'player')!;
    const late = new Session({ room: game.room, password: game.password, id: 'g_late', name: 'Lena', gmId: game.gmId, key: guestLink.key, guest: guestLink.id });
    await (late.room as unknown as { join(): Promise<void> }).join();
    tick(t.gm, late); tick(t.gm, late);
    await settle();
    expect(late.phase).toBe('in');
    expect(late.screenStream).not.toBeNull();
  });

  it('ending the session ends the share in the log', async () => {
    const t = await table();
    await t.gm.startShare();
    await t.gm.end();
    expect(log.filter((e) => e.type === 'share').length).toBe(2);
  });

  it('a reply to one returning player does not suppress a settings change for the others', async () => {
    const { gm, a, b, w, ann } = await table();
    game = { ...game, showPrivate: true, audioQuality: 'voice' };
    // A repeat hello can arrive between saving the game and the settings effect.
    a.room.send(make(ann.id, { t: 'hello', name: ann.name, key: ann.key }), 'u-' + game.gmId);
    expect(a.showPrivate).toBe(true);
    gm.recheck();
    for (const page of [gm, a, b, w]) {
      expect(page.showPrivate).toBe(true);
      expect(page.room.audioQuality).toBe('voice');
    }
    const send = vi.spyOn(gm.room, 'send');
    gm.recheck();
    expect(send).not.toHaveBeenCalled();
  });

  it('a theme the GM sets for everyone reaches every page, and goes away again', async () => {
    const t = await table();
    expect(t.a.enforcedTheme).toBeUndefined();
    game = { ...game, theme: 'light' };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.w]) expect(s.enforcedTheme).toBe('light');
    game = { ...game, theme: undefined };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.w]) expect(s.enforcedTheme).toBeUndefined();
  });

  it('a custom theme reaches every page with its colours, and goes back to plain (N7)', async () => {
    const t = await table();
    game = { ...game, theme: 'light', themeCustom: { accent: '#1d5fcc', tint: '#b4c6e0' } };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.w]) {
      expect(s.enforcedTheme).toBe('light');
      expect(s.customTheme).toEqual({ accent: '#1d5fcc', tint: '#b4c6e0' });
    }
    // A new colour alone is enough to tell the table.
    game = { ...game, themeCustom: { accent: '#ff0000', tint: '#b4c6e0' } };
    t.gm.recheck();
    await settle();
    expect(t.a.customTheme?.accent).toBe('#ff0000');
    game = { ...game, themeCustom: undefined };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.w]) expect([s.enforcedTheme, s.customTheme]).toEqual(['light', undefined]);
  });

  it('the GM\'s switch for big pictures reaches every page, and goes away again', async () => {
    const t = await table();
    expect(t.a.bigAvatars).toBe(false);
    game = { ...game, bigAvatars: true };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.w]) expect(s.bigAvatars).toBe(true);
    game = { ...game, bigAvatars: false };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.w]) expect(s.bigAvatars).toBe(false);
  });

  it('a player who changes their name in Settings is renamed for everyone, without joining again', async () => {
    const t = await table();
    const joins = log.filter((e) => e.type === 'join').length;
    t.a.setProfile('Annika', undefined);
    await settle();
    expect(t.a.selfName).toBe('Annika');
    expect(t.gm.roster.get(t.ann.id)?.name).toBe('Annika');
    expect(t.b.roster.get(t.ann.id)?.name).toBe('Annika');
    expect(log.filter((e) => e.type === 'join').length).toBe(joins);
    expect(log.some((e) => e.type === 'rename')).toBe(true);
    t.a.say({ kind: 'text', text: 'new name' });
    await settle();
    expect(t.b.chatView().at(-1)?.name).toBe('Annika');
  });
});

describe('room quality and the recording page (N1, N2)', () => {
  const caps = (s: Session) => (s.room as unknown as { caps: { quality: string; recorders: string[] } }).caps;
  async function withRecorder() {
    const t = await table();
    const key = game.guestLinks.find((g) => g.id === 'rec')!.key;
    const rec = new Session({ room: game.room, password: game.password, id: 'g_rec_1', name: 'Recording', gmId: game.gmId, key, guest: 'rec', watch: true,
      rec: { show: 'person', who: game.gmId, names: false, sound: true } });
    await (rec.room as unknown as { join(): Promise<void> }).join();
    tick(t.gm, rec); tick(t.gm, rec);
    await settle();
    return { ...t, rec };
  }

  it('the quality the GM sets reaches every sending page, and goes back to auto', async () => {
    const t = await table();
    for (const s of [t.gm, t.a, t.b]) expect(caps(s).quality).toBe('auto');
    game = { ...game, quality: 'low' };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.b, t.w]) {
      expect(s.quality).toBe('low');
      expect(caps(s).quality).toBe('low');
    }
    game = { ...game, quality: undefined };
    t.gm.recheck();
    await settle();
    for (const s of [t.gm, t.a, t.b]) expect(caps(s).quality).toBe('auto');
  });

  it('shares all OBS defaults with senders and keeps the selected camera private to the GM', async () => {
    const t = await withRecorder();
    expect(t.gm.recordingSource('g_rec_1')).toEqual({ show: 'person', who: game.gmId });
    expect(t.a.recordingSource('g_rec_1')).toBeUndefined();
    for (const recQuality of ['call', 'balanced', 'low', undefined] as const) {
      game = { ...game, recQuality };
      t.gm.recheck();
      await settle();
      for (const s of [t.gm, t.a, t.b]) {
        expect((s.room as unknown as { recQuality: string }).recQuality).toBe(recQuality ?? 'best');
        expect(caps(s).quality).toBe('auto');
      }
    }
  });

  it('changes call audio live, independently of camera and recording video quality', async () => {
    const t = await withRecorder();
    for (const audioQuality of ['voice', 'high', undefined] as const) {
      game = { ...game, audioQuality };
      t.gm.recheck();
      await settle();
      for (const s of [t.gm, t.a, t.b, t.rec]) {
        expect(s.room.audioQuality).toBe(audioQuality ?? 'auto');
        expect(caps(s)).toEqual({ quality: 'auto', recorders: ['g_rec_1'] });
      }
    }
  });

  it('a recording page is let in, not shown, not counted, and every sender knows it records', async () => {
    const t = await withRecorder();
    expect(t.rec.phase).toBe('in');
    expect(t.gm.roster.get('g_rec_1')).toEqual({ id: 'g_rec_1', name: 'Recording', role: 'watch', guest: true, rec: true });
    for (const s of [t.gm, t.a, t.b]) {
      expect(s.watchers()).toBe(1); // the spectator, not the recorder
      expect(s.visible().map((p) => p.id)).not.toContain('g_rec_1');
      expect(caps(s).recorders).toEqual(['g_rec_1']);
    }
    // It sees the people the players see, with the GM's names.
    expect(t.rec.visible().map((p) => p.name).sort()).toEqual(['Ann', 'Bob', 'Greg']);
  });

  it('a recording page gets no chat', async () => {
    const t = await withRecorder();
    t.a.say({ kind: 'text', text: 'hello' });
    await settle();
    expect(texts(t.w)).toEqual(['hello']);
    expect(texts(t.rec)).toEqual([]);
  });

  it('a spectator cannot pass for a recording page', async () => {
    const t = await table();
    const watchKey = game.guestLinks.find((g) => g.id === 'watch')!.key;
    const fake = new Session({ room: game.room, password: game.password, id: 'g_rec_2', name: 'Recording', gmId: game.gmId, key: watchKey, guest: 'rec', watch: true });
    await (fake.room as unknown as { join(): Promise<void> }).join();
    tick(t.gm, fake); tick(t.gm, fake);
    await settle();
    expect(fake.phase).toBe('denied');
    expect(caps(t.a).recorders).toEqual([]);
  });
});

describe('rolls never follow "To" (GM, 2026-12-17)', () => {
  it('an open roll with a person chosen in "To" is still seen by everyone', async () => {
    const t = await table();
    t.a.say({ kind: 'roll', expr: '2d6', blind: false }, t.bob.id);
    await settle();
    await settle();
    for (const s of [t.gm, t.a, t.b, t.w]) {
      expect(s.chatView().length).toBe(1);
      expect(typeof s.chatView()[0].roll?.total).toBe('number');
      expect(s.chatView()[0].to).toBeUndefined();
    }
  });

  it('a blind roll with a person chosen in "To" shows its result to the GM only; the others see that it was made', async () => {
    const t = await table();
    t.a.say({ kind: 'roll', expr: 'd20', blind: true }, t.bob.id);
    await settle();
    expect(typeof t.gm.chatView()[0].roll?.total).toBe('number');
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll).toEqual({ blind: true, expr: 'd20' });
  });
});

describe('pictures in the chat', () => {
  const THUMB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==';
  // Larger than one piece, so the picture really travels in several.
  const bytes = new Uint8Array(40_000).map((_, i) => (i * 31) % 251);
  const picture = () => new Blob([bytes], { type: 'image/png' });
  const meta = (): ChatImage => ({ type: 'image/png', w: 800, h: 600, bytes: bytes.length, thumb: THUMB });
  const same = async (url: string | undefined) => {
    if (!url) return false;
    const got = new Uint8Array(await (await fetch(url)).arrayBuffer());
    return got.length === bytes.length && got.every((b, i) => b === bytes[i]);
  };
  const long = () => new Promise((r) => setTimeout(r, 150));

  it('a player sends a picture: everyone gets the message with its preview, the GM keeps the file', async () => {
    const t = await table();
    const saved = folder(t.gm);
    expect(bytes.length * 4 / 3).toBeGreaterThan(PART_CHARS);
    expect(t.a.sayImage(picture(), meta())).toBe(true);
    await long();
    for (const s of [t.gm, t.a, t.b, t.w]) {
      expect(s.chatView().length).toBe(1);
      expect(s.chatView()[0].image?.thumb).toBe(THUMB);
      expect(s.chatView()[0].name).toBe('Ann');
    }
    expect(saved.size).toBe(1);
    const file = [...saved.keys()][0];
    expect(file).toMatch(/^[A-Za-z0-9_-]+\.png$/);
    const logged = log.find((e) => e.type === 'chat') as { item: ChatItem };
    expect(logged.item.image?.file).toBe(file);
  });

  it('people already present can open an idle attachment after Start, a late guest cannot', async () => {
    const { gm, a, w } = await table({}, false);
    const saved = folder(gm);
    gm.sayImage(picture(), meta());
    await long();
    const id = a.chat[0].id;
    expect(saved.size).toBe(0);
    gm.start();
    tick(w);
    expect(w.phase).toBe('in');
    expect(w.chatView()).toEqual([]);
    const send = vi.spyOn(gm.room, 'send');
    w.room.send({ app: 'table', v: PROTOCOL, t: 'get', from: 'w1', id });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ t: 'gone', id }), 'u-w1');
    a.openMedia(id);
    await long();
    expect(await same(a.mediaOf(id)?.url)).toBe(true);
  });

  it('does not reopen a picture when a folder read finishes after disposal', async () => {
    const { gm } = await table();
    folder(gm);
    gm.sayImage(picture(), meta());
    await settle();
    const id = gm.chat[0].id;
    gm.openMedia(id);
    gm.dispose();
    await settle();
    expect(gm.mediaOf(id)).toBeUndefined();
  });

  it('stops serving a picture if the GM removes the viewer during the folder read', async () => {
    const { gm, a } = await table();
    folder(gm);
    gm.sayImage(picture(), meta());
    await settle();
    const id = gm.chat[0].id;
    const send = vi.spyOn(gm.room, 'send');
    a.openMedia(id);
    gm.remove(a.author);
    await long();
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ t: 'part', id }), 'u-' + a.author);
  });

  it('fails the pending picture immediately when the GM disconnects', async () => {
    const { gm, a } = await table();
    gm.sayImage(picture(), meta());
    await settle();
    const id = a.chat[0].id;
    a.openMedia(id);
    expect(a.mediaOf(id)?.state).toBe('loading');
    await gm.room.leave();
    expect(a.mediaOf(id)?.state).toBe('failed');
  });

  it('the full picture is fetched from the GM when someone opens it, and arrives whole', async () => {
    const t = await table();
    t.a.sayImage(picture(), meta());
    await long();
    const id = t.b.chatView()[0].id;
    expect(t.b.mediaOf(id)).toBeUndefined();
    t.b.openMedia(id);
    expect(t.b.mediaOf(id)?.state).toBe('loading');
    await long();
    expect(t.b.mediaOf(id)?.state).toBe('ready');
    expect(await same(t.b.mediaOf(id)?.url)).toBe(true);
    // The GM's page (no folder here) keeps it in memory. The sender let go of its copy
    // once the message came back, and fetches it like anyone else (review of N4).
    t.gm.openMedia(id);
    expect(t.gm.mediaOf(id)?.state).toBe('ready');
    expect(await same(t.gm.mediaOf(id)?.url)).toBe(true);
    t.a.openMedia(id);
    expect(t.a.mediaOf(id)?.state).toBe('loading');
    await long();
    expect(await same(t.a.mediaOf(id)?.url)).toBe(true);
  });

  it('with a folder, the GM keeps no copy in memory: it serves and shows the picture from the saved file (review of N4)', async () => {
    const t = await table();
    const saved = folder(t.gm);
    t.a.sayImage(picture(), meta());
    await long();
    const id = t.gm.chatView()[0].id;
    expect(saved.size).toBe(1);
    expect(t.gm.mediaOf(id)).toBeUndefined();
    t.b.openMedia(id);
    await long();
    expect(await same(t.b.mediaOf(id)?.url)).toBe(true);
    // The GM's own lightbox reads it back from the folder, and lets go when it closes.
    t.gm.openMedia(id);
    await long();
    expect(t.gm.mediaOf(id)?.state).toBe('ready');
    expect(await same(t.gm.mediaOf(id)?.url)).toBe(true);
    t.gm.doneWith(id);
    expect(t.gm.mediaOf(id)).toBeUndefined();
    // A player's page keeps what it fetched.
    t.b.doneWith(id);
    expect(t.b.mediaOf(id)?.state).toBe('ready');
  });

  it('a save that fails leaves the picture in the GM\'s memory, not named in the log', async () => {
    const t = await table();
    Object.assign((t.gm as unknown as { opts: { gm: object } }).opts.gm, {
      saveMedia: async () => { throw new Error('disk full'); },
      loadMedia: async () => null,
    });
    t.a.sayImage(picture(), meta());
    await long();
    const id = t.gm.chatView()[0].id;
    expect(t.gm.chatView()[0].image?.file).toBeUndefined();
    t.b.openMedia(id);
    await long();
    expect(await same(t.b.mediaOf(id)?.url)).toBe(true);
  });

  it('a private picture reaches its two people only, and nobody else can fetch it', async () => {
    const t = await table();
    t.a.sayImage(picture(), meta(), t.bob.id);
    await long();
    expect(t.b.chatView().length).toBe(1);
    expect(t.w.chatView().length).toBe(0);
    expect(t.gm.chatView().length).toBe(0);
    const id = t.b.chatView()[0].id;
    // A page that was not sent the message asks for its picture anyway.
    const send = vi.spyOn(t.gm.room, 'send');
    t.w.room.send({ app: 'table', v: PROTOCOL, from: 'w1', t: 'get', id }, 'u-' + game.gmId);
    await long();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ t: 'gone', id }), 'u-w1');
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ t: 'part', id }), 'u-w1');
  });

  it('a fetch that hears nothing turns from loading into failed, so it can be tried again', async () => {
    const t = await table();
    t.a.sayImage(picture(), meta());
    await long();
    const id = t.b.chatView()[0].id;
    // The request is lost on the way.
    (t.b.room as unknown as { send(): void }).send = () => undefined;
    vi.useFakeTimers();
    try {
      t.b.openMedia(id);
      vi.advanceTimersByTime(MEDIA_TIMEOUT_MS - 1000);
      expect(t.b.mediaOf(id)?.state).toBe('loading');
      vi.advanceTimersByTime(2000);
      expect(t.b.mediaOf(id)?.state).toBe('failed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a spectator cannot send a picture', async () => {
    const t = await table();
    expect(t.w.sayImage(picture(), meta())).toBe(false);
    await long();
    expect(t.gm.chat.length).toBe(0);
  });

  it('the GM sends a picture; a GM page that comes back serves it from the saved file', async () => {
    const t = await table();
    const saved = new Map<string, Blob>();
    const side = { game: () => game, seen: () => undefined, log: (_t: number, e: LogEvent) => { log.push(e); }, saveMedia: async (f: string, b: Blob) => { saved.set(f, b); }, loadMedia: async (f: string) => saved.get(f) ?? null };
    Object.assign((t.gm as unknown as { opts: { gm: object } }).opts.gm, side);
    t.gm.sayImage(picture(), meta());
    await long();
    expect(t.a.chatView()[0].image).toBeDefined();
    const history = t.gm.chat;
    await (t.gm.room as unknown as { leave(): Promise<void> }).leave();
    const gm2 = new Session({ room: game.room, password: game.password, id: game.gmId, name: 'Greg', startedAt: t.gm.startedAt!, history, gm: side });
    await (gm2.room as unknown as { join(): Promise<void> }).join();
    tick(gm2, t.a, t.b); tick(gm2, t.a, t.b); tick(gm2, t.a, t.b);
    await settle();
    const id = t.b.chatView()[0].id;
    t.b.openMedia(id);
    await long();
    expect(t.b.mediaOf(id)?.state).toBe('ready');
    expect(await same(t.b.mediaOf(id)?.url)).toBe(true);
    gm2.openMedia(id);
    await long();
    expect(gm2.mediaOf(id)?.state).toBe('ready');
  });
});

describe('files in the chat (N4)', () => {
  // Larger than one piece, like the picture above.
  const bytes = new Uint8Array(30_000).map((_, i) => (i * 17) % 253);
  const doc = (type = 'application/pdf') => new Blob([bytes], { type });
  const same = async (blob: Blob | undefined) => {
    if (!blob) return false;
    const got = new Uint8Array(await blob.arrayBuffer());
    return got.length === bytes.length && got.every((b, i) => b === bytes[i]);
  };
  const long = () => new Promise((r) => setTimeout(r, 150));

  it('a player sends a file: everyone gets a chip, the GM keeps it as media/<id>.<ext>.bin and logs it', async () => {
    const t = await table();
    const saved = folder(t.gm);
    expect(t.a.sayFile(doc(), 'rules/Map v2.PDF')).toBe(true);
    await long();
    for (const s of [t.gm, t.a, t.b, t.w]) {
      expect(s.chatView()).toHaveLength(1);
      expect(s.chatView()[0].file).toMatchObject({ name: 'Map v2.PDF', type: 'application/pdf', bytes: bytes.length });
      expect(s.chatView()[0].image).toBeUndefined();
    }
    expect([...saved.keys()]).toHaveLength(1);
    const file = [...saved.keys()][0];
    expect(file).toMatch(/^[A-Za-z0-9_-]+\.pdf\.bin$/);
    expect(await same(saved.get(file))).toBe(true);
    const logged = log.find((e) => e.type === 'chat') as { item: ChatItem };
    expect(logged.item.file?.file).toBe(file);
  });

  it('a file of no known type or extension is kept as .bin and fetched whole on request', async () => {
    const t = await table();
    folder(t.gm);
    t.a.sayFile(doc(''), 'notes');
    await long();
    expect(t.gm.chatView()[0].file?.file).toMatch(/^[A-Za-z0-9_-]+\.bin$/);
    expect(t.gm.chatView()[0].file?.file).not.toMatch(/\.bin\.bin$/);
    const item = t.b.chatView()[0];
    expect(item.file?.type).toBe('application/octet-stream');
    t.b.openMedia(item.id);
    expect(t.b.mediaOf(item.id)?.state).toBe('loading');
    await long();
    expect(t.b.mediaOf(item.id)?.state).toBe('ready');
    expect(await same(t.b.mediaBlob(item.id))).toBe(true);
    // A spectator may download it too, like a picture.
    t.w.openMedia(item.id);
    await long();
    expect(await same(t.w.mediaBlob(item.id))).toBe(true);
  });

  it('a private file reaches its two people only; others asking for it get "gone"', async () => {
    const t = await table();
    t.a.sayFile(doc(), 'secret.txt', t.bob.id);
    await long();
    expect(t.b.chatView()[0].file?.name).toBe('secret.txt');
    expect(t.w.chatView()).toHaveLength(0);
    expect(t.gm.chatView()).toHaveLength(0);
    const id = t.b.chatView()[0].id;
    const send = vi.spyOn(t.gm.room, 'send');
    t.w.room.send({ app: 'table', v: PROTOCOL, from: 'w1', t: 'get', id }, 'u-' + game.gmId);
    await long();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ t: 'gone', id }), 'u-w1');
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ t: 'part', id }), 'u-w1');
  });

  it('log off: the file reaches everyone from memory and nothing is saved', async () => {
    const t = await table({ saveLog: false });
    const saved: string[] = [];
    (t.gm as unknown as { opts: { gm: { saveMedia: unknown } } }).opts.gm.saveMedia = async (file: string) => { saved.push(file); };
    t.gm.sayFile(doc(), 'handout.pdf');
    await long();
    const item = t.a.chatView()[0];
    expect(item.file?.file).toBeUndefined();
    t.a.openMedia(item.id);
    await long();
    expect(await same(t.a.mediaBlob(item.id))).toBe(true);
    expect(saved).toEqual([]);
    expect(log).toEqual([]);
  });

  it('a file is held as plain bytes with no page address, whatever its sender called it (review of N4)', async () => {
    const t = await table();
    const saved = folder(t.gm);
    t.a.sayFile(doc('text/html'), 'notes.html');
    await long();
    const item = t.b.chatView()[0];
    // The chip still says what the sender's browser called it.
    expect(item.file?.type).toBe('text/html');
    expect(item.file?.file).toMatch(/\.html\.bin$/);
    expect([...saved.values()][0].type).toBe('application/octet-stream');
    t.b.openMedia(item.id);
    await long();
    expect(t.b.mediaOf(item.id)?.state).toBe('ready');
    expect(t.b.mediaOf(item.id)?.url).toBeUndefined();
    expect(t.b.mediaBlob(item.id)?.type).toBe('application/octet-stream');
  });

  it('an extension that could run is saved behind ".bin"', async () => {
    const t = await table();
    const saved = folder(t.gm);
    t.a.sayFile(doc('application/x-msdownload'), 'map.exe');
    await long();
    expect([...saved.keys()][0]).toMatch(/^[A-Za-z0-9_-]+\.exe\.bin$/);
    expect(t.b.chatView()[0].file?.name).toBe('map.exe');
  });

  it('downloads: several at once, handed over whole, then let go; the GM reads its own from the folder', async () => {
    const t = await table();
    folder(t.gm);
    t.a.sayFile(doc(), 'one.pdf');
    await long();
    t.a.sayFile(doc(), 'two.pdf');
    await long();
    const [one, two] = t.b.chatView().map((it) => it.id);
    const got: string[] = [];
    const blobs: Blob[] = [];
    const deliver = (blob: Blob, name: string) => { got.push(name); blobs.push(blob); };
    t.b.fetchFile(one, deliver);
    t.b.fetchFile(two, deliver);
    expect(t.b.mediaOf(one)?.state).toBe('loading');
    expect(t.b.mediaOf(two)?.state).toBe('loading');
    await long();
    expect(got.sort()).toEqual(['one.pdf', 'two.pdf']);
    for (const b of blobs) expect(await same(b)).toBe(true);
    // Not kept after the download: the chip shows "Download" again.
    expect(t.b.mediaOf(one)).toBeUndefined();
    // The GM's page keeps none in memory and reads its own download from the folder.
    expect(t.gm.mediaOf(one)).toBeUndefined();
    const gmGot: Blob[] = [];
    t.gm.fetchFile(one, (b) => gmGot.push(b));
    await long();
    expect(gmGot).toHaveLength(1);
    expect(await same(gmGot[0])).toBe(true);
  });

  it('log off: a download on the GM\'s page keeps its only copy', async () => {
    const t = await table({ saveLog: false });
    t.a.sayFile(doc(), 'one.pdf');
    await long();
    const id = t.gm.chatView()[0].id;
    let n = 0;
    t.gm.fetchFile(id, () => n++);
    expect(n).toBe(1);
    t.b.fetchFile(id, () => n++);
    await long();
    expect(n).toBe(2);
  });

  it('the sender lets go of what it sent once the GM passes the message back', async () => {
    const t = await table();
    t.a.sayFile(doc(), 'one.pdf');
    await long();
    const id = t.a.chatView()[0].id;
    expect(t.a.mediaBlob(id)).toBeUndefined();
    const send = vi.spyOn(t.a.room, 'send');
    const deliver = vi.fn();
    t.a.fetchFile(id, deliver);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ t: 'get', id }), 'u-' + game.gmId);
    await long();
    expect(deliver).toHaveBeenCalledOnce();
    expect(await same(deliver.mock.calls[0][0])).toBe(true);
    expect(t.a.mediaBlob(id)).toBeUndefined();
  });

  it('an empty or too large file, or one from a spectator, is not sent', async () => {
    const t = await table();
    expect(t.a.sayFile(new Blob([]), 'empty.txt')).toBe(false);
    expect(t.a.sayFile(new Blob([new Uint8Array(3_200_001)]), 'big.zip')).toBe(false);
    expect(t.w.sayFile(doc(), 'x.pdf')).toBe(false);
    await long();
    expect(t.gm.chat).toHaveLength(0);
  });
});

describe('"Save full game log" (N3)', () => {
  const THUMB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==';
  const picture = () => new Blob([new Uint8Array(5000).fill(7)], { type: 'image/png' });
  const meta = (): ChatImage => ({ type: 'image/png', w: 80, h: 60, bytes: 5000, thumb: THUMB });
  const long = () => new Promise((r) => setTimeout(r, 150));

  it('a game file without the field saves the log', async () => {
    const t = await table();
    expect(t.gm.saveLog).toBe(true);
    expect(log[0].type).toBe('start');
    expect([t.gm, t.a, t.b, t.w].map((s) => s.logSaved)).toEqual([true, true, true, true]);
  });

  it('off: every chat is told nothing is saved, so the header does not promise a log', async () => {
    const t = await table({ saveLog: false });
    expect([t.gm, t.a, t.b, t.w].map((s) => s.logSaved)).toEqual([false, false, false, false]);
  });

  it('off: nothing is logged and no picture is saved, but the chat and pictures still reach everyone', async () => {
    const t = await table({ saveLog: false });
    const saved: string[] = [];
    (t.gm as unknown as { opts: { gm: { saveMedia: unknown } } }).opts.gm.saveMedia = async (file: string) => { saved.push(file); };
    expect(t.gm.saveLog).toBe(false);
    t.a.say({ kind: 'text', text: 'hello' });
    t.a.sayImage(picture(), meta());
    await long();
    expect(texts(t.b)[0]).toBe('hello');
    expect(t.b.chatView()).toHaveLength(2);
    const id = t.b.chatView()[1].id;
    expect(t.b.chatView()[1].image?.file).toBeUndefined();
    // The GM's page serves the picture from memory.
    t.b.openMedia(id);
    await long();
    expect(t.b.mediaOf(id)?.state).toBe('ready');
    await t.gm.end();
    expect(log).toEqual([]);
    expect(saved).toEqual([]);
  });

  it('off: after a reload of the GM\'s page a picture from before is "gone", not loading for ever', async () => {
    const t = await table({ saveLog: false });
    t.a.sayImage(picture(), meta());
    await long();
    const id = t.b.chatView()[0].id;
    await (t.gm.room as unknown as { leave(): Promise<void> }).leave();
    const side = { game: () => game, seen: () => undefined, log: (_t: number, e: LogEvent) => { log.push(e); } };
    const gm2 = new Session({ room: game.room, password: game.password, id: game.gmId, name: 'Greg', startedAt: t.gm.startedAt!, saveLog: false, history: [], gm: side });
    await (gm2.room as unknown as { join(): Promise<void> }).join();
    tick(gm2, t.a, t.b); tick(gm2, t.a, t.b); tick(gm2, t.a, t.b);
    await settle();
    t.b.openMedia(id);
    await long();
    expect(t.b.mediaOf(id)?.state).toBe('gone');
    // Asking again does not send another request.
    t.b.openMedia(id);
    expect(t.b.mediaOf(id)?.state).toBe('gone');
  });

  it('off: a join keeps the player\'s name but not the time of the visit', async () => {
    const t = await table({ saveLog: false });
    expect(seen).toContainEqual([t.ann.id, 'Ann', false]);
    const t2 = await table();
    expect(seen).toContainEqual([t2.ann.id, 'Ann', true]);
  });

  it('the choice is fixed when the session starts: a change during it counts from the next one', async () => {
    const t = await table({ saveLog: false });
    game = { ...game, saveLog: undefined };
    t.a.say({ kind: 'text', text: 'hello' });
    await settle();
    expect(log).toEqual([]);
    // A GM page that comes back keeps the choice the session started with.
    const side = { game: () => game, seen: () => undefined, log: (_t: number, e: LogEvent) => { log.push(e); } };
    const gm2 = new Session({ room: game.room, password: game.password, id: game.gmId, name: 'Greg', startedAt: t.gm.startedAt!, saveLog: false, gm: side });
    expect(gm2.saveLog).toBe(false);
    expect(log).toEqual([]);
    const gm3 = new Session({ room: game.room + 'x', password: game.password, id: game.gmId, name: 'Greg', start: true, gm: side });
    expect(gm3.saveLog).toBe(true);
    expect(log.map((e) => e.type)).toEqual(['start']);
  });
});

describe('"Show me private messages" (N9)', () => {
  it('off (the default): the GM does not see messages between players, and nobody is told anything', async () => {
    const t = await table();
    expect([t.gm, t.a, t.b, t.w].map((s) => s.showPrivate)).toEqual([false, false, false, false]);
    t.a.say({ kind: 'text', text: 'psst' }, t.bob.id);
    await settle();
    expect(texts(t.gm)).toEqual([]);
    expect(t.b.chatView()[0].gmSees).toBeUndefined();
  });

  it('on: every page is told, and the GM sees messages between players sent from then on', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'before' }, t.bob.id);
    await settle();
    game = { ...game, showPrivate: true };
    t.gm.recheck();
    await settle();
    expect([t.gm, t.a, t.b, t.w].map((s) => s.showPrivate)).toEqual([true, true, true, true]);
    t.a.say({ kind: 'text', text: 'after' }, t.bob.id);
    await settle();
    // What was written under the promise of privacy stays private.
    expect(texts(t.gm)).toEqual(['after']);
    expect(t.gm.chatView()[0]).toMatchObject({ from: t.ann.id, to: t.bob.id, toName: 'Bob', gmSees: true });
    // The two people see that the GM can read it; nobody else gets it.
    expect(t.b.chatView().map((i) => [i.text, i.gmSees])).toEqual([['before', undefined], ['after', true]]);
    expect(texts(t.w)).toEqual([]);
    // Logged once, with the mark, so a reload of the GM's page shows it again.
    const logged = log.filter((e) => e.type === 'chat').map((e) => (e as { item: ChatItem }).item);
    expect(logged.map((i) => [i.text, i.gmSees])).toEqual([['before', undefined], ['after', true]]);
  });

  it('off again: the notice goes away and new private messages are private again', async () => {
    const t = await table({ showPrivate: true });
    expect(t.a.showPrivate).toBe(true);
    game = { ...game, showPrivate: undefined };
    t.gm.recheck();
    await settle();
    expect([t.gm, t.a, t.b].map((s) => s.showPrivate)).toEqual([false, false, false]);
    t.a.say({ kind: 'text', text: 'now private' }, t.bob.id);
    await settle();
    expect(texts(t.gm)).toEqual([]);
  });

  it('a picture announced while it was off stays private when the box is ticked before it is finished', async () => {
    const t = await table();
    const THUMB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==';
    const bytes = new Uint8Array(40_000).fill(3);
    // Even with the sender's mark (a stale notice on its side), the GM's own setting at arrival counts.
    (t.a as unknown as { showPrivate: boolean }).showPrivate = true;
    t.a.sayImage(new Blob([bytes], { type: 'image/png' }), { type: 'image/png', w: 8, h: 6, bytes: bytes.length, thumb: THUMB }, t.bob.id);
    // The announcement is in; its pieces are still on the way.
    game = { ...game, showPrivate: true };
    t.gm.recheck();
    await new Promise((r) => setTimeout(r, 150));
    expect(t.b.chatView()).toHaveLength(1);
    expect(t.b.chatView()[0].gmSees).toBeUndefined();
    expect(t.gm.chatView()).toHaveLength(0);
  });

  it('a text sent while the GM\'s setting was off is not shown, even with the sender\'s mark', async () => {
    const t = await table();
    (t.a as unknown as { showPrivate: boolean }).showPrivate = true;
    t.a.say({ kind: 'text', text: 'psst' }, t.bob.id);
    game = { ...game, showPrivate: true };
    await settle();
    expect(texts(t.gm)).toEqual([]);
    expect(t.b.chatView()[0].gmSees).toBeUndefined();
  });

  it('a message whose sender had not yet seen the notice stays private, though the GM\'s setting is on', async () => {
    const t = await table();
    // Ticked, but the roster that tells the players has not gone out yet.
    game = { ...game, showPrivate: true };
    expect(t.a.showPrivate).toBe(false);
    t.a.say({ kind: 'text', text: 'psst' }, t.bob.id);
    await settle();
    expect(texts(t.gm)).toEqual([]);
    expect(t.b.chatView()[0].gmSees).toBeUndefined();
    // Once the notice shows, new messages carry the mark and the GM sees them.
    t.gm.recheck();
    await settle();
    t.a.say({ kind: 'text', text: 'seen' }, t.bob.id);
    await settle();
    expect(texts(t.gm)).toEqual(['seen']);
  });

  it('a message to or from the GM is not marked', async () => {
    const t = await table({ showPrivate: true });
    t.a.say({ kind: 'text', text: 'to the GM' }, game.gmId);
    await settle();
    expect(t.gm.chatView()[0].gmSees).toBeUndefined();
  });
});

describe('☕ Away, the bell and GM mutes (N5)', () => {
  /** Sends a message as if from `from`'s page, over that page's own connection. */
  const forge = (from: Session, body: object) => (from.room as unknown as { send(m: unknown): void }).send({ app: 'table', v: PROTOCOL, ...body });

  it('the GM rings everyone: every page counts one ring, spectators and the GM\'s own page too', async () => {
    const t = await table();
    t.gm.ring();
    await settle();
    expect([t.gm.rang, t.a.rang, t.b.rang, t.w.rang]).toEqual([1, 1, 1, 1]);
    // Each page knows it was for everyone (its banner says "calling everyone back").
    expect([t.gm.rangAll, t.a.rangAll, t.b.rangAll, t.w.rangAll]).toEqual([true, true, true, true]);
  });

  it('the GM rings one person: only that page rings', async () => {
    const t = await table();
    t.gm.ring(t.ann.id);
    await settle();
    expect([t.a.rang, t.b.rang, t.w.rang]).toEqual([1, 0, 0]);
    expect(t.a.rangAll).toBe(false);
  });

  it('"call everyone back" is a chat line from the GM and a ring for everyone', async () => {
    const t = await table();
    t.gm.callEveryoneBack();
    await settle();
    for (const s of [t.gm, t.a, t.b, t.w]) expect(texts(s)).toEqual([BELL_TEXT]);
    expect(t.b.chatView()[0].name).toBe('Greg');
    expect([t.a.rang, t.b.rang, t.w.rang]).toEqual([1, 1, 1]);
  });

  it('a ring or a mute that does not come from the GM\'s connection is ignored', async () => {
    const t = await table();
    // Ann's page claims to be the GM; the connection it comes over is Ann's.
    forge(t.a, { from: t.gm.gmId, t: 'ring' });
    forge(t.a, { from: t.gm.gmId, t: 'mute' });
    forge(t.a, { from: t.ann.id, t: 'ring' });
    await settle();
    expect([t.b.rang, t.w.rang, t.gm.rang]).toEqual([0, 0, 0]);
    expect(t.b.mutedByGm).toBe(0);
    // Players cannot ring through the session either.
    t.a.ring();
    t.a.mute(t.bob.id);
    await settle();
    expect([t.b.rang, t.b.mutedByGm]).toEqual([0, 0]);
  });

  it('only the GM can stop a player camera without muting or disconnecting them', async () => {
    const t = await table();
    forge(t.a, {from:t.gm.gmId, t:'cameraOff'});
    t.a.stopCamera(t.bob.id);
    await settle();
    expect(t.b.cameraStoppedByGm).toBe(0);
    t.gm.stopCamera(t.bob.id);
    t.gm.stopCamera('w1');
    await settle();
    expect([t.a.cameraStoppedByGm,t.b.cameraStoppedByGm,t.w.cameraStoppedByGm]).toEqual([0,1,0]);
    expect([t.b.phase,t.b.mutedByGm]).toEqual(['in',0]);
  });

  it('the GM mutes one player: only that page is told; spectators cannot be muted', async () => {
    const t = await table();
    t.gm.mute(t.bob.id);
    t.gm.mute('w1');
    await settle();
    expect([t.a.mutedByGm, t.b.mutedByGm, t.w.mutedByGm]).toEqual([0, 1, 0]);
  });

  it('a page that is not let in yet does not ring', async () => {
    const t = await table();
    const late = new Session({ room: game.room, password: game.password, id: 'p_late', name: 'Late', gmId: game.gmId, key: 'wrong' });
    await (late.room as unknown as { join(): Promise<void> }).join();
    tick(late, t.gm);
    await settle();
    t.gm.ring();
    await settle();
    expect(late.rang).toBe(0);
  });

  it('who is away shows next to their name in "To"', async () => {
    const t = await table();
    const peer = (t.a.room.peers as Map<string, { away?: boolean }>).get(t.bob.id)!;
    peer.away = true;
    expect(t.a.chatPeople().find((p) => p.id === t.bob.id)?.away).toBe(true);
    expect(t.a.chatPeople().find((p) => p.id === t.gm.gmId)?.away).toBeUndefined();
  });
});

describe('the board (N10)', () => {
  const el = (id: string, version = 1, more: Record<string, unknown> = {}) => ({ id, type: 'rectangle', version, versionNonce: 1, index: `a${id}`, x: 0, y: 0, ...more });
  const ids = (s: Session) => s.boardClient.els.map((e) => e.id);
  const wait = () => new Promise((r) => setTimeout(r, 80));

  it('the GM opens the board: everyone is told; a screen share takes its place; "Nothing" clears both', async () => {
    const t = await table();
    await t.gm.openBoard();
    await settle();
    for (const s of [t.gm, t.a, t.b, t.w]) expect(s.boardOn).toBe(true);
    await t.gm.startShare();
    await settle();
    for (const s of [t.gm, t.a, t.w]) {
      expect(s.boardOn).toBe(false);
      expect(s.screenOn).toBe(true);
    }
    await t.gm.openBoard();
    await settle();
    for (const s of [t.gm, t.a]) {
      expect(s.boardOn).toBe(true);
      expect(s.screenOn).toBe(false);
    }
    await t.gm.showNothing();
    await settle();
    for (const s of [t.gm, t.a]) expect([s.boardOn, s.screenOn]).toEqual([false, false]);
    expect(log.filter((e) => e.type === 'board' || e.type === 'share').map((e) => `${e.type}:${(e as { on: boolean }).on}`))
      .toEqual(['board:true', 'board:false', 'share:true', 'share:false', 'board:true', 'board:false']);
  });

  it('cancels a delayed opening when the GM clears the stage or requests a private file', async () => {
    const { gm } = await table();
    await gm.startShare();
    const cancelled = gm.openBoard();
    await gm.showNothing();
    await cancelled;
    expect(gm.boardOn).toBe(false);
    await gm.startShare();
    const opening = gm.openBoard();
    const replacing = gm.openOnBoard('map.excalidraw', new File(['{}'], 'map.excalidraw'));
    await Promise.all([opening, replacing]);
    expect(gm.boardHidden).toBe(true);
    expect(log.some(e => e.type === 'board' && e.on)).toBe(false);
  });

  it('opens privately, rejects requests and publishes only the current scene on reveal', async () => {
    const { gm, a, b, w, ann } = await table();
    const sent = vi.spyOn(gm.room, 'send');
    await gm.openBoard('hidden');
    for (const viewer of [a, b, w]) {
      viewer.wantBoard(true);
      expect(viewer.boardHidden).toBe(true);
      viewer.setBoardHidden(false);
      expect(viewer.boardHidden).toBe(true);
    }
    const opening = gm.openOnBoard('surprise.excalidraw', new File(['{}'], 'surprise.excalidraw'));
    gm.setBoardHidden(false);
    expect(gm.boardHidden).toBe(true);
    await opening;
    gm.setBoardHidden(false);
    expect(gm.boardHidden).toBe(true);
    gm.finishBoardLoad(gm.boardLoad!.seq);
    gm.boardHost.setScene([el('secret')], {});
    gm.boardHost.setView({ x: 4, y: 1, w: 200, h: 150 });
    a.room.send(make(ann.id, {t:'bget'}));
    a.room.send(make(ann.id, {t:'mget'}));
    gm.boardHost.flush();
    tick(gm, a, b, w);
    await wait();
    expect(gm.boardHost.watching).toBe(0);
    expect(sent.mock.calls.some(([m]) => ['board','bview','marks'].includes(m.t))).toBe(false);
    expect(JSON.stringify(sent.mock.calls)).not.toContain('surprise.excalidraw');
    expect(log.some(e => e.type === 'scene')).toBe(false);
    gm.boardHost.setScene([el('ready')], {});
    gm.setBoardHidden(false);
    await wait();
    for (const viewer of [a, b, w]) {
      expect(ids(viewer)).toEqual(['ready']);
      expect(viewer.boardClient.view?.x).toBe(4);
    }
    expect(log.filter(e => e.type === 'board')).toEqual([
      {type:'board', on:false, hidden:true}, {type:'board', on:true, hidden:false},
    ]);
  });

  it('hiding cancels pending delivery, pauses drawing and recovers even if a viewer misses the hidden roster', async () => {
    const {gm, a, b, ann} = await table();
    await gm.openBoard();
    gm.boardHost.setScene([el('old')], {});
    a.wantBoard(true);
    b.wantBoard(true);
    await wait();
    gm.allowMarks(true);
    expect(a.canAnnotate).toBe(true);
    const send = gm.room.send.bind(gm.room);
    gm.room.send = (m, uuid) => {
      if (m.t !== 'roster' || !m.boardHidden || uuid !== 'u-' + ann.id) send(m, uuid);
    };
    gm.boardHost.setScene([el('queued')], {});
    gm.boardHost.flush();
    gm.setBoardHidden(true);
    expect(ids(b)).toEqual([]);
    expect(b.canAnnotate).toBe(false);
    expect(a.canAnnotate).toBe(true);
    a.annotate({add:{token:'test', color:'#1144bb',width:4,points:[[15,19]]}});
    gm.boardHost.setScene([el('editing')], {});
    gm.boardHost.flush();
    await wait();
    expect(gm.layer.marks).toHaveLength(0);
    expect(ids(a)).toEqual(['old']);
    gm.boardHost.setScene([el('new')], {});
    gm.setBoardHidden(false);
    await wait();
    for (const p of [a,b]) {
      expect(ids(p)).toEqual(['new']);
      expect(p.canAnnotate).toBe(true);
    }
    gm.setBoardHidden(true);
    await gm.openOnBoard('new.excalidraw', new File(['{}'], 'new.excalidraw'));
    gm.finishBoardLoad(gm.boardLoad!.seq);
    gm.setBoardHidden(false);
    expect(b.canAnnotate).toBe(false);
  });

  it('only the GM can open the board', async () => {
    const t = await table();
    await t.a.openBoard();
    await settle();
    expect(t.b.boardOn).toBe(false);
  });

  it('accepts concurrent seat annotations, rejects edits by spectators and resets on closing', async () => {
    const t = await table();
    await t.gm.openBoard();
    await settle();
    t.a.wantBoard(true);
    t.b.wantBoard(true);
    await wait();
    t.gm.allowMarks(true);
    await settle();
    const stroke = {add:{token:'one',color:'#1144bb',width:4,points:[[10,20] as [number,number]]}};
    t.a.annotate(stroke);
    t.b.annotate(stroke);
    await settle();
    expect(t.gm.layer.marks).toHaveLength(2);
    // Phone lost an update but already has the full board.
    const send = t.gm.room.send.bind(t.gm.room);
    t.gm.room.send = (msg, id) => { if (msg.t !== 'marks') send(msg, id); };
    t.gm.allowMarks(true);
    expect(t.a.layer.scene).not.toBe(t.gm.layer.scene);
    t.gm.room.send = send;
    tick(t.gm, t.gm);
    expect(t.a.layer).toEqual(t.gm.layer);
    t.a.annotate(stroke);
    t.b.annotate(stroke);
    await settle();
    t.w.wantBoard(true);
    await wait();
    expect(t.w.layer).toEqual(t.gm.layer);
    expect(t.w.canAnnotate).toBe(false);
    t.w.annotate(stroke);
    t.a.annotate({action:'undo'});
    await settle();
    expect(t.gm.layer.marks.map(m=>m.owner)).toEqual([t.b.author]);
    t.a.annotate({action:'redo'});
    await settle();
    expect(t.w.layer.marks.map(m=>m.owner)).toEqual([t.a.author,t.b.author]);
    t.a.annotate({action:'clear'});
    await settle();
    expect(t.b.layer.marks.map(m=>m.owner)).toEqual([t.b.author]);
    t.a.annotate({action:'undo'});
    await settle();
    expect(t.gm.layer.marks).toHaveLength(2);
    expect(t.gm.boardHost.els).toEqual([]);
    t.gm.allowMarks(true);
    await settle();
    expect(t.a.layer.marks).toHaveLength(0);
    await t.gm.showNothing();
    await settle();
    expect(t.b.layer.scene).toBe('');
  });

  it('a page that shows the board gets it whole, then the GM changes; a page that does not show it gets nothing', async () => {
    const t = await table();
    await t.gm.openBoard();
    t.gm.boardHost.setScene([el('r1'), el('r2')] as never, {}, '#ffffff');
    t.gm.boardHost.flush();
    await settle();
    t.a.wantBoard(true);
    t.w.wantBoard(true);
    await wait();
    expect(ids(t.a)).toEqual(['r1', 'r2']);
    expect(ids(t.w)).toEqual(['r1', 'r2']);
    expect(ids(t.b)).toEqual([]);
    expect(t.gm.boardHost.watching).toBe(2);
    t.gm.boardHost.setScene([el('r1', 2, { x: 40 }), el('r2'), el('r3')] as never, {}, '#ffffff');
    t.gm.boardHost.flush();
    t.gm.boardHost.setView({ x: 1, y: 2, w: 300, h: 200 });
    await new Promise((r) => setTimeout(r, 300));
    expect(ids(t.a)).toEqual(['r1', 'r2', 'r3']);
    expect(t.a.boardClient.els[0].x).toBe(40);
    expect(t.a.boardClient.view).toEqual({ x: 1, y: 2, w: 300, h: 200 });
    // The board closes: every page lets go of it, and asks again when it opens.
    await t.gm.showNothing();
    await settle();
    expect(ids(t.a)).toEqual([]);
    expect(t.gm.boardHost.watching).toBe(0);
  });

  it('a page asks again after the GM page comes back on a new connection', async () => {
    const t = await table();
    await t.gm.openBoard();
    t.gm.boardHost.setScene([el('r1')] as never, {});
    t.gm.boardHost.flush();
    t.a.wantBoard(true);
    await wait();
    expect(ids(t.a)).toEqual(['r1']);
    // The GM's page reloads: a new page with the same ID, and the board still on.
    await t.gm.room.leave();
    const gm2 = new Session({ room: game.room, password: game.password, id: game.gmId, name: 'Greg', board: true, startedAt: t.gm.startedAt!, gm: { game: () => game, seen: () => undefined, log: () => undefined } });
    (gm2.room as unknown as { opts: { id: string } }).opts.id = game.gmId;
    Object.defineProperty(gm2.room, 'uuid', { get: () => 'u-gm-2' });
    await (gm2.room as unknown as { join(): Promise<void> }).join();
    tick(gm2, t.a); tick(gm2, t.a);
    await settle();
    expect(t.a.phase).toBe('in');
    gm2.boardHost.setScene([el('r1'), el('r9')] as never, {});
    gm2.boardHost.flush();
    tick(t.a);
    await wait();
    expect(ids(t.a)).toEqual(['r1', 'r9']);
  });

  it('the board shown again on the same page (a change of layout) keeps what came, without asking again', async () => {
    const t = await table();
    await t.gm.openBoard();
    t.gm.boardHost.setScene([el('r1')] as never, {});
    t.gm.boardHost.flush();
    t.a.wantBoard(true);
    await wait();
    expect(ids(t.a)).toEqual(['r1']);
    const asked = vi.spyOn(t.gm.boardHost, 'subscribe');
    t.a.wantBoard(false);
    t.a.wantBoard(true);
    tick(t.a);
    await wait();
    expect(asked).not.toHaveBeenCalled();
    expect(ids(t.a)).toEqual(['r1']);
    expect(t.gm.boardHost.watching).toBe(1);
  });

  it('board pieces from anyone but the GM page that let this page in are ignored', async () => {
    const t = await table();
    await t.gm.openBoard();
    t.b.wantBoard(true);
    await wait();
    // Ann's page pretends to be the GM: the room checks "from" in real life; here the connection gives her away.
    const forged = { app: 'table', v: PROTOCOL, from: game.gmId, t: 'board', id: 'f1', i: 0, n: 1, data: JSON.stringify({ k: 'els', els: [el('evil')], full: true }) };
    t.a.room.send(forged as never, (t.b.room as unknown as { uuid: string }).uuid);
    await settle();
    expect(ids(t.b)).toEqual([]);
  });

  it('the board file goes through the GM side, whatever the log switch says', async () => {
    const t = await table({ saveLog: false });
    let kept: string | null = null;
    Object.assign((t.gm as unknown as { opts: { gm: object } }).opts.gm, {
      saveBoard: async (text: string) => { kept = text; },
      loadBoard: async () => kept,
    });
    await t.gm.saveBoardFile('{"type":"excalidraw"}');
    expect(await t.gm.loadBoardFile()).toBe('{"type":"excalidraw"}');
    expect(await t.a.loadBoardFile()).toBeNull();
  });
});

describe('files and notes (N11)', () => {
  /** A table whose GM page has a files folder in memory, plus a guest player. */
  async function filesTable(slow = false) {
    game = newGame('Test');
    const ann = newPlayer('Ann');
    const bob = newPlayer('Bob');
    game = { ...game, players: [ann, bob] };
    log = [];
    const disk = memoryDisk();
    let at = 0;
    const local = memoryDisk(() => ++at);
    if (slow) {
      // A disk that takes a moment for each step, as a real folder does: requests served side by side would interleave.
      const pause = () => new Promise((r) => setTimeout(r, 2));
      for (const k of ['list', 'read', 'write', 'rename', 'remove'] as const) {
        const real = disk[k].bind(disk) as (...a: unknown[]) => Promise<unknown>;
        (disk as unknown as Record<string, unknown>)[k] = async (...a: unknown[]) => { await pause(); const r = await real(...a); await pause(); return r; };
      }
    }
    const base = { room: game.room, password: game.password };
    const gm = new Session({ ...base, id: game.gmId, name: 'Greg', start: true, gm: { game: () => game, seen: () => undefined, log: () => undefined, files: disk } });
    const page = (id: string, key: string, name: string, more = {}) => new Session({ ...base, id, name, gmId: game.gmId, key, ...more });
    const a = page(ann.id, ann.key, 'Ann');
    const b = page(bob.id, bob.key, 'Bob');
    a.personal!.host = new FilesHost(local);
    b.personal!.host = new FilesHost(local);
    const watchLink = game.guestLinks.find((g) => g.role === 'watch')!;
    const guestLink = game.guestLinks.find((g) => g.role === 'player')!;
    const w = page('w1', watchLink.key, 'Wendy', { guest: watchLink.id, watch: true });
    const g = page('g1', guestLink.key, 'Gus', { guest: guestLink.id });
    const all = [gm, a, b, w, g];
    for (const s of all) await (s.room as unknown as { join(): Promise<void> }).join();
    tick(...all); tick(...all);
    await settle();
    return { gm, a, b, w, g, ann, bob, disk, local };
  }
  /** Sends a file request straight from a page's room, as a page of somebody's own making would, and returns the answer. */
  async function raw(s: Session, req: object): Promise<unknown> {
    const room = s.room as unknown as { onMessage: (m: { t: string; id?: string }, u: string) => void; send(m: unknown, u?: string): void };
    const was = room.onMessage;
    let got: unknown;
    room.onMessage = (m, u) => { if (m.t === 'fres' && m.id === 'raw1') got = m; else was(m, u); };
    room.send({ app: 'table', v: PROTOCOL, from: (s.room as unknown as { opts: { id: string } }).opts.id, t: 'freq', id: 'raw1', ...req }, 'u-' + game.gmId);
    await settle();
    room.onMessage = was;
    return got;
  }
  /** Sends many requests at once straight from a page's room; resolves with the answers by request ID. */
  async function rawMany(s: Session, reqs: object[], wait = 600): Promise<Map<string, { ok: boolean; error?: string }>> {
    const room = s.room as unknown as { onMessage: (m: { t: string; id?: string }, u: string) => void; send(m: unknown, u?: string): void };
    const was = room.onMessage;
    const got = new Map<string, { ok: boolean; error?: string }>();
    room.onMessage = (m, u) => { if (m.t === 'fres' && m.id?.startsWith('many')) got.set(m.id, m as never); else was(m, u); };
    reqs.forEach((req, i) => room.send({ app: 'table', v: PROTOCOL, from: (s.room as unknown as { opts: { id: string } }).opts.id, t: 'freq', id: `many${i}`, ...req }, 'u-' + game.gmId));
    await new Promise((r) => setTimeout(r, wait));
    room.onMessage = was;
    return got;
  }
  const tally = (m: Map<string, { ok: boolean; error?: string }>) => {
    const out: Record<string, number> = {};
    for (const r of m.values()) out[r.ok ? 'ok' : r.error!] = (out[r.ok ? 'ok' : r.error!] ?? 0) + 1;
    return out;
  };
  const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof FileProblem ? e.code : String(e)));

  it('a player keeps notes on their device and never writes through the GM', async () => {
    const t = await filesTable();
    expect(t.a.hasFiles).toBe(true);
    const e = await t.a.workspace.fileWrite('Sheet.md', new Blob(['# Ann\nHP 12']));
    expect(t.local.files.has(`${t.ann.id}/Sheet.md`)).toBe(true);
    expect(t.disk.files.size).toBe(0);
    expect((await t.a.workspace.fileList()).map((f) => f.name)).toEqual(['Sheet.md']);
    const r = await t.a.workspace.fileRead('Sheet.md');
    expect(await r.blob.text()).toBe('# Ann\nHP 12');
    expect(r.entry.at).toBe(e.at);
    // Bob sees only his own (empty) list.
    expect(await t.b.workspace.fileList()).toEqual([]);
    expect(await code(t.b.workspace.fileRead('Sheet.md'))).toBe('missing');
    // Renaming and deleting.
    await t.a.workspace.fileRename('Sheet.md', 'Ann.md');
    await t.a.workspace.fileDelete('Ann.md');
    expect(await t.a.workspace.fileList()).toEqual([]);
    expect(t.local.removed).toEqual([`${t.ann.id}/Ann.md`]);
  });

  it('a previous picture is imported in pieces and the original is preserved', async () => {
    const t = await filesTable();
    const bytes = new Uint8Array(70_000);
    bytes.set([0x89, 0x50, 0x4e, 0x47]);
    for (let i = 4; i < bytes.length; i++) bytes[i] = i % 251;
    await t.disk.write(t.ann.id, 'map.png', new Blob([bytes], { type: 'image/png' }));
    expect(await t.b.legacyList()).toEqual([]);
    expect(await t.a.workspace.fileList()).toEqual([]);
    expect((await t.a.legacyList()).map(f => f.name)).toEqual(['map.png']);
    await t.a.importLegacy('map.png');
    expect((await t.disk.list(t.ann.id)).length).toBe(1);
    const r = await t.a.workspace.fileRead('map.png');
    expect(r.blob.type).toBe('image/png');
    expect(new Uint8Array(await r.blob.arrayBuffer())).toEqual(bytes);
  });

  it('guests, spectators and recording pages have no files, even when they ask', async () => {
    const t = await filesTable();
    expect(t.g.hasFiles).toBe(false);
    expect(t.w.hasFiles).toBe(false);
    expect(await code(t.g.workspace.fileList())).toBe('denied');
    // A page that skips its own checks: a request the protocol does not have never arrives,
    // and one it has is refused by the GM's page.
    for (const s of [t.g, t.w]) {
      expect(await raw(s, { op: 'write', name: 'x.md', bytes: 0 })).toBeUndefined();
      expect(await raw(s, { op: 'list' })).toMatchObject({ ok: false, error: 'denied' });
    }
    expect(refused()).toEqual(['freq: malformed', 'freq: malformed']);
    expect(t.disk.files.size).toBe(0);
  });

  it('a player cannot reach another folder: the request names no person, and kinds are checked', async () => {
    const t = await filesTable();
    await t.gm.workspace.fileWrite('secret.md', new Blob(['plans']));
    await t.b.workspace.fileWrite('bob.md', new Blob(['mine']));
    // A path in the name is refused on the page. From a page that skips that check it never arrives.
    expect(await code(t.a.workspace.fileRead('../gm/secret.md'))).toBe('name');
    expect(await raw(t.a, { op: 'read', name: '../gm/secret.md' })).toBeUndefined();
    expect(refused()).toEqual(['freq: malformed']);
    // The GM's own kinds are refused for a player.
    expect(await code(t.a.workspace.fileWrite('x.excalidraw', new Blob(['{}'])))).toBe('kind');
    expect(await code(t.a.workspace.fileRead('bob.md'))).toBe('missing');
    expect((await t.a.workspace.fileList()).length).toBe(0);
  });

  it('only explicit import can read a previous seat folder, and it never overwrites', async () => {
    const t = await filesTable();
    await t.disk.write(t.ann.id, 'Sheet.md', new Blob(['old']));
    await t.a.workspace.fileWrite('Sheet.md', new Blob(['HP 12']));
    expect(await t.gm.workspace.fileList()).toEqual([]);
    expect(await code(t.gm.workspace.fileRead('Sheet.md'))).toBe('missing');
    expect(await code(t.gm.legacyList())).toBe('denied');
    expect((await t.a.importLegacy('Sheet.md')).name).toBe('Sheet 2.md');
    expect(await (await t.a.workspace.fileRead('Sheet.md')).blob.text()).toBe('HP 12');
    expect(await (await t.a.workspace.fileRead('Sheet 2.md')).blob.text()).toBe('old');
    expect(await (await t.disk.read(t.ann.id, 'Sheet.md'))?.blob.text()).toBe('old');
    // The GM's own: wider kinds.
    await t.gm.workspace.fileWrite('Dungeon.excalidraw', new Blob(['{"type":"excalidraw","elements":[]}']));
    expect((await t.gm.workspace.fileList()).map((f) => f.name)).toEqual(['Dungeon.excalidraw']);
  });

  it('a note changed on the local disk since it was opened is not written over without asking', async () => {
    const t = await filesTable();
    const first = await t.a.workspace.fileWrite('n.md', new Blob(['one']));
    await t.local.write(t.ann.id, 'n.md', new Blob(['edited externally']));
    expect(await code(t.a.workspace.fileWrite('n.md', new Blob(['two']), first.at))).toBe('changed');
    await t.a.workspace.fileWrite('n.md', new Blob(['two']), first.at, true);
    expect(await (await t.a.workspace.fileRead('n.md')).blob.text()).toBe('two');
  });

  it('cancels a pending import when its GM leaves and ignores the old reply', async () => {
    const { a, gm } = await filesTable();
    let request = '';
    const original = a.room.send.bind(a.room);
    a.room.send = (msg, uuid) => {
      if (msg.t === 'freq') request = msg.id;
      else original(msg, uuid);
    };
    const pending = code(a.importLegacy('old.md'));
    expect(request).toBeTruthy();
    await gm.room.leave();
    expect(await Promise.race([pending, settle().then(() => 'waiting')])).toBe('away');
    a.room.onMessage(make(game.gmId, {
      t: 'fres', id: request, ok: true, entry: { name: 'old.md', bytes: 0, at: 1 },
    }), 'u-' + game.gmId);
    expect(await a.workspace.fileList()).toEqual([]);
  });

  it('a change of storage during import never writes to the new folder', async () => {
    const { a, disk, local, ann } = await filesTable();
    await disk.write(ann.id, 'Sheet.md', new Blob(['old']));
    const pending = code(a.importLegacy('Sheet.md'));
    const next = memoryDisk();
    a.personal!.host = new FilesHost(next);
    expect(await pending).toContain('Storage changed');
    expect((await next.list(ann.id))).toHaveLength(0);
    expect((await local.list(ann.id))).toHaveLength(0);
  });

  it('the GM disconnects and only legacy import pauses', async () => {
    const t = await filesTable();
    await t.gm.room.leave();
    await settle();
    expect(await code(t.a.legacyList())).toBe('away');
    await t.a.workspace.fileWrite('lonely.md', new Blob(['hello']));
    expect(await (await t.a.workspace.fileRead('lonely.md')).blob.text()).toBe('hello');
    expect(t.a.copyRecipients().find(p => p.id === t.bob.id)?.online).toBe(true);
    expect(t.a.copyRecipients().find(p => p.id === game.gmId)?.online).toBe(false);
  });

  it('only admitted permanent seats have a directory, bound to the admitted connections', async () => {
    const t = await filesTable();
    expect(t.g.copyRecipients()).toEqual([]);
    expect(t.w.copyRecipients()).toEqual([]);
    expect(t.a.copyRecipients().map(p => p.id)).toEqual([game.gmId, t.bob.id]);
    expect(t.gm.copyRecipients().map(p => p.id)).toEqual([t.ann.id, t.bob.id]);
    expect(await code(t.a.sendCopy('x.md', ['g1']))).toBe('denied');
    t.a.room.peers.get(t.bob.id)!.uuid = 'replacement';
    expect(t.a.copyRecipients().find(p => p.id === t.bob.id)?.online).toBe(false);
    await t.b.room.leave();
    expect(t.a.copyRecipients()).toContainEqual({ name: 'Bob', id: t.bob.id, online: false });
    game = { ...game, players: [t.ann] };
    t.gm.recheck();
    tick(t.gm); tick(t.gm);
    expect(t.a.copyRecipients().map(p => p.id)).toEqual([game.gmId]);
  });

  it('concurrent saves of a chat picture create separate files in the player folder', async () => {
    const t = await filesTable();
    const bytes = new Uint8Array(30_000).map((_, i) => (i * 7) % 251);
    bytes.set([0x89, 0x50, 0x4e, 0x47]);
    const thumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==';
    t.a.sayImage(new Blob([bytes], { type: 'image/png' }), { type: 'image/png', w: 8, h: 6, bytes: bytes.length, thumb });
    await new Promise((r) => setTimeout(r, 150));
    const id = t.b.chatView()[0].id;
    t.b.openMedia(id);
    await new Promise((r) => setTimeout(r, 150));
    await t.b.workspace.refresh();
    const names = await Promise.all([t.b.keepChatPicture(id), t.b.keepChatPicture(id)]);
    expect(names).toEqual(['Picture from Ann.png', 'Picture from Ann 2.png']);
    for (const name of names) expect(t.b.workspace.isNew(name)).toBe(false);
    expect(t.local.files.get(`${t.bob.id}/Picture from Ann.png`)?.blob.size).toBe(bytes.length);
  });

  it('the GM opens a board file on the board', async () => {
    const t = await filesTable();
    await t.gm.workspace.fileWrite('Map.excalidraw', new Blob(['{"type":"excalidraw"}']));
    const loading = t.gm.openOnBoard('Map.excalidraw');
    await t.gm.openBoard();
    expect(t.gm.boardLive).toBe(false);
    await loading;
    expect(t.gm.boardOn).toBe(true);
    expect(t.gm.boardHidden).toBe(true);
    expect(t.gm.boardLoad).toMatchObject({ name: 'Map.excalidraw', text: '{"type":"excalidraw"}', seq: 1 });
    expect(t.gm.finishBoardLoad(1)).toBe(true);
    await t.gm.showNothing();
    await t.gm.openBoard();
    expect(t.gm.boardLoad).toBeNull();
    await t.gm.openOnBoard('Map.excalidraw');
    expect(t.gm.finishBoardLoad(1)).toBe(false);
    expect(t.gm.finishBoardLoad(2)).toBe(true);
  });

  it('requests come in all at once: the local file limit holds, and the queue answers "busy" past 20 (review of N11)', async () => {
    const t = await filesTable(true);
    for (let i = 0; i < MAX_FILES - 1; i++) await t.local.write(t.ann.id, `n${i}.md`, new Blob(['x']));
    const answers = await Promise.all(Array.from({ length: 30 }, (_, i) => code(t.a.workspace.fileWrite(`new${i}.md`, new Blob([])))));
    expect(answers.filter(x => x === 'ok')).toHaveLength(1);
    expect(answers.filter(x => x === 'full')).toHaveLength(29);
    expect((await t.local.list(t.ann.id)).length).toBe(MAX_FILES);
    await t.disk.write(t.ann.id, 'n1.md', new Blob(['original']));
    // Reads wait in the same queue, so a page cannot have hundreds of pictures read into memory at once.
    expect(tally(await rawMany(t.a, Array.from({ length: 25 }, () => ({ op: 'read', name: 'n1.md' }))))).toEqual({ ok: 20, busy: 5 });
    // After the rush, the queue is empty again.
    expect(await code(t.a.workspace.fileRead('n1.md'))).toBe('ok');
  });

  it('two writes over the same version: one goes through, the other hears "changed" (review of N11)', async () => {
    const t = await filesTable(true);
    const first = await t.a.workspace.fileWrite('n.md', new Blob(['one']));
    const answers = await Promise.all([0, 1].map(() => code(t.a.workspace.fileWrite('n.md', new Blob(['two']), first.at))));
    expect(answers.sort()).toEqual(['changed', 'ok']);
    // The GM's own requests go through the same kind of queue.
    const g = await t.gm.workspace.fileWrite('g.md', new Blob(['a']));
    const both = await Promise.all([0, 1].map(() => code(t.gm.workspace.fileWrite('g.md', new Blob(['b']), g.at))));
    expect(both.sort()).toEqual(['changed', 'ok']);
  });

  it('a note saved while a picture is being sent does not cancel it: the page sends them in turn (review of N11)', async () => {
    const t = await filesTable();
    const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
    bytes.set([0x89, 0x50, 0x4e, 0x47]);
    const [pic, note] = await Promise.all([
      code(t.a.workspace.fileWrite('map.png', new Blob([bytes], { type: 'image/png' }))),
      code(t.a.workspace.fileWrite('n.md', new Blob(['hello']))),
    ]);
    expect([pic, note]).toEqual(['ok', 'ok']);
    expect(t.local.files.get(`${t.ann.id}/map.png`)?.blob.size).toBe(bytes.length);
  });

  it('legacy requests cannot change anything on the GM disk', async () => {
    const t = await filesTable();
    await t.disk.write(t.ann.id, 'x.md', new Blob(['old']));
    // The protocol has no such requests any more: they do not arrive.
    for (const op of ['write', 'rename', 'delete']) {
      expect(await raw(t.a, { op, name: 'x.md', to: 'y.md', bytes: 0 })).toBeUndefined();
    }
    expect(refused()).toHaveLength(3);
    expect(await (await t.disk.read(t.ann.id, 'x.md'))?.blob.text()).toBe('old');
    expect(await code(t.a.workspace.fileWrite('big.md', new Blob(['x'.repeat(300_000)])))).toBe('big');
  });

  it('a list over 1000 files is cut, with how many more there are (review of N11)', async () => {
    const t = await filesTable();
    for (let i = 0; i < 1005; i++) await t.local.write(t.ann.id, `n${String(i).padStart(4, '0')}.md`, new Blob(['']));
    const l = await t.a.workspace.fileListing();
    expect(l.files.length).toBe(1000);
    expect(l.more).toBe(5);
  });
});

describe('one table across sessions', () => {
  const join = async (...pages: Session[]) => {
    for (const page of pages) await (page.room as unknown as { join(): Promise<void> }).join();
    tick(...pages);
    await settle();
  };
  const discover = async (...pages: Session[]) => {
    // Proofs, then presence and any history requested by matching active sessions.
    for (let i = 0; i < 3; i++) {
      tick(...pages);
      await settle();
    }
  };
  const setup = async () => {
    game = await prepareAccess({ ...newGame('Campaign'), players: ['Ann', 'Bob', 'Lee'].map(newPlayer) });
    log = [];
    const seat = (index: number) => {
      const player = game.players[index];
      const url = playerLink('https://table.example/', game, player);
      const link = parseLink(new URL(url).hash)!;
      return new Session({ ...link, gm: undefined, id: player.id, name: player.name, gmId: game.gmId });
    };
    const host = (startedAt?: number, lastSeen?: number, closed?: number) => new Session({
      room: game.room, password: game.password, id: game.gmId, name: 'GM', startedAt, lastSeen, closed,
      gm: { game: () => game, seen() {}, log: (_at, event) => log.push(event) },
    });
    return { seat, host };
  };

  it('a personal link greets only a GM page that proves the invitation key', async () => {
    const { seat, host } = await setup();
    const a = seat(0);
    // Any link names the GM's stream ID. Someone takes it while the GM is away.
    const Bare = (roomModule as unknown as { Room: new (o: object) => {
      join(): Promise<void>; leave(): Promise<void>; send(msg: unknown): void; onMessage: (msg: { t: string; nonce?: string }) => void;
    } }).Room;
    const impostor = new Bare({ room: game.room, id: game.gmId, name: 'Not the GM' });
    const got: { t: string; nonce?: string }[] = [];
    impostor.onMessage = msg => got.push(msg);
    await impostor.join();
    await join(a);
    await discover(a);
    impostor.send(make<RosterMsg>(game.gmId, { t: 'roster', startedAt: Date.now(), closed: 0, gmName: 'Not the GM', people: [] }));
    a.say({ kind: 'text', text: 'for the GM only' }, game.gmId);
    expect(new Set(got.map(m => m.t))).toEqual(new Set(['challenge']));
    expect([a.gmPresent, a.startedAt, a.gmName, a.gmRefused]).toEqual([false, null, 'GM', false]);
    // The page is at the table without the GM, and does not show the impostor as the GM.
    expect([a.phase, a.visible().map(p => p.id)]).toEqual(['in', []]);

    // An answer with another key is reported, and still earns nothing.
    const other = (await prepareAccess({ ...newGame('Other'), players: [newPlayer('Eve')] })).access!.privateKey;
    const { signGm } = await import('./access');
    impostor.send(make<GmProofMsg>(game.gmId, { t: 'gmProof', nonce: got.at(-1)!.nonce!,
      signature: await signGm(other, game.room, game.gmId, game.players[0].id, got.at(-1)!.nonce!) }));
    await settle();
    tick(a);
    expect(a.gmRefused).toBe(true);
    expect(a.gmPresent).toBe(false);
    expect(new Set(got.map(m => m.t))).toEqual(new Set(['challenge']));

    await impostor.leave();
    tick(a);
    expect(a.gmRefused).toBe(false);
    const gm = host();
    await join(gm);
    tick(a);
    await settle();
    expect([a.gmPresent, a.phase, a.canAskGm]).toEqual([true, 'in', true]);
    expect(a.visible().map(p => p.id)).toEqual([game.gmId]);
    expect(gm.roster.has(game.players[0].id)).toBe(true);
  });

  it('backs up only to the GM page that proved itself, and the GM takes backups only from a seat on its own connection', async () => {
    const { seat } = await setup();
    const a = seat(0);
    const b = seat(1);
    a.personal!.host = new FilesHost(memoryDisk());
    // A link from before the GM check cannot tell who sits on the GM's place: it backs nothing up, and says what helps.
    const lee = game.players[2];
    const old = new Session({ room: game.room, password: game.password, id: lee.id, name: lee.name, gmId: game.gmId, key: lee.key });
    expect([!!old.personal, old.backup, old.backupNeedsLink]).toEqual([true, undefined, true]);
    expect([!!a.backup, a.backupNeedsLink]).toEqual([true, false]);
    const Bare = (roomModule as unknown as { Room: new (o: object) => {
      join(): Promise<void>; leave(): Promise<void>; onMessage: (msg: { t: string }) => void;
    } }).Room;
    // Someone holds the GM's stream ID while the GM is away. Ann's files do not go there.
    const impostor = new Bare({ room: game.room, id: game.gmId, name: 'Not the GM' });
    const got: { t: string }[] = [];
    impostor.onMessage = msg => got.push(msg);
    await impostor.join();
    await join(a, b);
    await a.workspace.fileWrite('Sheet.md', new Blob(['# Ann']));
    await discover(a, b);
    a.backup!.check();
    await settle();
    expect(a.backup!.status).toBe('Waiting for GM.');
    expect(got.length).toBeGreaterThan(0);
    expect(got.some(m => m.t === 'backup')).toBe(false);
    await impostor.leave();

    const backups = memoryBackups();
    const gm = new Session({
      room: game.room, password: game.password, id: game.gmId, name: 'GM',
      gm: { game: () => game, seen() {}, log() {}, files: memoryDisk(), backups },
    });
    const answers: { to?: string; op: string }[] = [];
    const send = gm.room.trySend.bind(gm.room);
    vi.spyOn(gm.room, 'trySend').mockImplementation((msg, uuid) => {
      const m = msg as { t: string; op: string };
      if (m.t === 'backup') answers.push({ to: uuid, op: m.op });
      return send(msg, uuid);
    });
    await join(gm);
    await discover(gm, a, b);
    a.backup!.check();
    await settle();
    // Ann's page asked the proved GM what the backup holds, and was answered on her connection.
    expect(answers).toContainEqual({ to: 'u-' + game.players[0].id, op: 'index' });
    // Bob's changed page speaks in Ann's name on its own connection, and a page that is nobody asks too.
    answers.length = 0;
    const probe = (from: string) => make<BackupMsg>(from, { t: 'backup', op: 'probe', call: crypto.randomUUID() });
    b.room.send(probe(game.players[0].id), 'u-' + game.gmId);
    const stranger = new Bare({ room: game.room, id: 'p_stranger', name: 'Nobody' });
    await stranger.join();
    (stranger as unknown as { send(msg: unknown, uuid: string): void }).send(probe('p_stranger'), 'u-' + game.gmId);
    await settle();
    expect(answers).toEqual([]);
  });

  it('a second device takes a place only with the key of that place: a seat key, or the game key for the GM', async () => {
    const { seat, host } = await setup();
    const options = (page: Session) => (page.room as unknown as { opts: {
      seat?: SeatIdentity; onHandover(state: Handover): boolean;
    } }).opts;
    const access = game.access!;
    const player = options(seat(0));
    expect([player.seat?.publicKey, player.seat?.secret, player.seat?.handover])
      .toEqual([access.rules.find(r => r.id === game.players[0].id)!.publicKey, access.secrets[game.players[0].id], undefined]);
    const shared = game.guestLinks.find(g => g.id === 'guest')!;
    expect(options(new Session({ room: game.room, gmId: game.gmId, id: 'g_guest_1', name: 'Guest', key: shared.key, guest: shared.id, pin: access.pin })).seat).toBeUndefined();
    // The GM's page hands over what the app says it is running, and reports what the other device sent.
    const running = { gameId: game.id, closed: 0, startedAt: 1_800_000_000_000, saveLog: false, preciseLog: true };
    const idle = { ...running, startedAt: null };
    const taken: Handover[] = [];
    const lines: string[] = [];
    const page = (start: boolean, startedAt?: number) => options(new Session({
      room: game.room, password: game.password, id: game.gmId, name: 'GM', start, startedAt,
      gm: {
        game: () => game, seen() {}, log: (_at, event) => { lines.push(event.type); },
        takeOver: state => { taken.push(state); return state.gameId === game.id; },
      },
    }));
    const gm = page(false);
    expect([gm.seat?.publicKey, gm.seat?.secret]).toEqual([access.pin, access.privateKey]);
    expect(JSON.parse(gm.seat!.handover!()!)).toMatchObject({ gameId: game.id, startedAt: null });
    const wrong = { ...running, gameId: 'other' };
    expect([gm.onHandover(running), gm.onHandover(wrong), taken, player.onHandover(running), options(host()).onHandover(running)])
      .toEqual([true, false, [running, wrong], false, false]);
    expect(lines).toEqual([]);
    // A session started on this page before the switch never reached the table: its log is closed, not left open.
    expect([page(true).onHandover(running), lines]).toEqual([true, ['start', 'end']]);
    lines.length = 0;
    expect([page(true).onHandover(idle), lines]).toEqual([true, ['start', 'end']]);
    // The page already ran the same session (a record of it was here): nothing to close.
    lines.length = 0;
    expect([page(false, 1_800_000_000_000).onHandover(running), lines]).toEqual([true, ['resume']]);
  });

  it('guest, spectator and recording links greet only a GM page that proves the invitation key', async () => {
    const { host } = await setup();
    const visit = (entry: 'guest' | 'watch' | 'rec', id: string, pinned = true) => {
      const base = 'https://table.example/';
      const url = entry === 'rec' ? recordingLink(base, game, { show: 'all', names: true, sound: true })
        : guestLink(base, game, game.guestLinks.find(g => g.id === entry)!);
      const link = parseLink(new URL(url).hash)!;
      expect(link.pin).toBe(game.access!.pin);
      return new Session({
        room: link.room, password: link.password, id, name: id, gmId: link.gm, key: link.key,
        guest: link.guest, watch: link.role === 'watch', pin: pinned ? link.pin : undefined,
      });
    };
    const Bare = (roomModule as unknown as { Room: new (o: object) => {
      join(): Promise<void>; leave(): Promise<void>; onMessage: (msg: { t: string; from: string }) => void;
    } }).Room;
    const impostor = new Bare({ room: game.room, id: game.gmId, name: 'Not the GM' });
    const got: { t: string; from: string }[] = [];
    impostor.onMessage = msg => got.push(msg);
    await impostor.join();
    const pages = [visit('guest', 'g_guest_1'), visit('watch', 'g_watch_1'), visit('rec', 'g_rec_1')];
    // A link copied before invitations carried the key still works, without the check.
    const old = visit('guest', 'g_guest_old', false);
    await join(...pages, old);
    await discover(...pages, old);
    expect(new Set(got.filter(m => m.t === 'hello').map(m => m.from))).toEqual(new Set(['g_guest_old']));
    expect(new Set(got.filter(m => m.t === 'challenge').map(m => m.from))).toEqual(new Set(['g_guest_1', 'g_watch_1', 'g_rec_1']));
    expect(pages.map(p => [p.phase, p.gmPresent])).toEqual(pages.map(() => ['waiting', false]));
    expect(old.gmPresent).toBe(true);

    await impostor.leave();
    const gm = host(Date.now());
    await join(gm);
    await discover(gm, ...pages, old);
    expect(pages.map(p => p.gmPresent)).toEqual([true, true, true]);
    expect([...pages, old].map(p => p.phase)).toEqual(['in', 'in', 'in', 'in']);
    expect(pages.map(p => p.gmRefused)).toEqual([false, false, false]);
  });

  it('joins without starting, admits temporary links only during play, and stays after End', async () => {
    const { gm, a, b, w } = await table({}, false);
    const link = game.guestLinks.find(g => g.id === 'guest')!;
    const guest = new Session({ room: game.room, gmId: game.gmId, id: 'guest1', name: 'Guest', key: link.key, guest: link.id });
    await join(guest);
    expect([a.phase, b.phase, guest.phase, w.phase]).toEqual(['in', 'in', 'waiting', 'waiting']);
    expect([gm, a, b, guest, w].map(page => page.isPermanentPlayer)).toEqual([false, true, true, false, false]);
    expect(a.hasFiles).toBe(true);
    expect(a.filesReachable).toBe(false); // No storage chosen. Chat and presence still work.
    expect(a.logSaved).toBe(false);
    expect(a.say({ kind: 'text', text: 'setup' })).toBe(true);
    expect(b.say({ kind: 'roll', expr: 'd6', blind: false })).toBe(true);
    await settle();
    expect(a.chat[1].roll?.total).toBeGreaterThan(0);
    await gm.openBoard();
    await gm.startShare();
    expect(await gm.startMusic({} as MediaStream, 'device')).toBe(false);
    expect(gm.boardOn || gm.screenOn || gm.musicOn).toBe(false);
    expect(log).toEqual([]);
    a.start();
    expect(a.startedAt).toBeNull();
    gm.start();
    const first = gm.startedAt!;
    tick(guest, w);
    expect([guest.phase, w.phase]).toEqual(['in', 'in']);
    expect(texts(guest)).toEqual([]);
    expect(texts(w)).toEqual([]);
    expect(a.chatView().at(-1)).toMatchObject({ boundary: 'start', at: first });
    expect(a.startedAt).toBe(first);
    expect(a.logSaved).toBe(true);
    gm.say({ kind: 'text', text: 'plot' });
    expect(texts(guest)).toEqual(['plot']);
    await gm.openBoard();
    expect(a.boardOn).toBe(true);
    await gm.startShare();
    expect(await gm.startMusic({} as MediaStream, 'device')).toBe(true);
    await gm.end();
    expect([gm.phase, a.phase, b.phase, guest.phase, w.phase]).toEqual(['in', 'in', 'in', 'ended', 'ended']);
    expect(gm.room.localMusic).toBeNull();
    expect(gm.room.localScreen).toBeNull();
    expect(a.startedAt).toBeNull();
    expect(a.chatView().at(-1)?.boundary).toBe('end');
    expect(a.chatView().filter(it => it.text).map(it => it.text)).toEqual(['setup', 'plot']);
    a.say({ kind: 'text', text: 'after' });
    expect(b.chat.at(-1)?.text).toBe('after');
    expect(log.at(-1)?.type).toBe('end');
    expect(log.filter(e => e.type === 'chat')).toHaveLength(1);
    // Delayed packets from a completed session cannot be replayed as idle chat.
    a.room.send(make<SayMsg>(game.players[0].id, { t: 'say', id: 'late', period: first, text: 'late' }));
    gm.room.send(make<ChatMsg>(game.gmId, { t: 'chat', period: first, items: [{ id: 'late', text: 'late', name: 'GM', at: first, from: game.gmId }] }));
    expect(gm.chat).toHaveLength(1);
    expect(a.chat).toHaveLength(1);
    await b.close();
    const fresh = new Session({ room: game.room, gmId: game.gmId, id: game.players[1].id, key: game.players[1].key, name: 'Bob' });
    await join(fresh);
    expect(fresh.chatView()).toEqual([]);
    gm.start();
    expect(gm.startedAt).toBeGreaterThan(first);
    expect(fresh.chatView().map(i => i.boundary)).toEqual(['start']);
    expect(a.chat).toEqual([]);
  });

  it('ignores a delayed idle roster after Start, and a delayed active roster after End', async () => {
    const { gm, a } = await table({}, false);
    const roster = (startedAt: number | null) => make<RosterMsg>(game.gmId, {
      t: 'roster', startedAt, closed: 0, gmName: 'Greg', people: [...gm.roster.values()],
    });
    gm.start();
    const active = roster(gm.startedAt);
    gm.room.send(roster(null));
    expect(a.startedAt).toBe(gm.startedAt);
    await gm.end();
    gm.room.send(active);
    expect(a.startedAt).toBeNull();
    expect(a.chatView().map(i => i.boundary)).toEqual(['start', 'end']);
  });

  it('two first visits without GM authenticate, chat, roll and address a copy directly', async () => {
    const { seat } = await setup();
    const a = seat(0), b = seat(1);
    await join(a, b);
    await discover(a, b);
    expect(a.checking || b.checking).toBe(false);
    expect(a.canAskGm).toBe(false);
    expect(a.copyRecipients()).toContainEqual({ id: game.players[1].id, name: 'Bob', online: true });
    expect(a.say({ kind: 'text', text: 'practice' })).toBe(true);
    expect(b.say({ kind: 'roll', expr: 'd6', blind: true })).toBe(false);
    expect(b.say({ kind: 'roll', expr: 'd6', blind: false })).toBe(true);
    await settle();
    expect(a.chat).toEqual(b.chat);
    expect(a.chat[1].roll?.total).toBeGreaterThan(0);
    const late = seat(2);
    await join(late);
    await discover(a, b, late);
    expect(b.say({ kind: 'text', text: 'for Ann' }, game.players[0].id)).toBe(true);
    expect(a.chat.at(-1)?.text).toBe('for Ann');
    expect(b.deleteMessage(b.chat.at(-1)!)).toBe(true);
    expect(a.chat.at(-1)?.text).toBe('Message deleted');
    expect(late.chatView()).toEqual([]);
  });

  it('deletes a peer-to-peer DM through its original route after the GM returns', async () => {
    const { seat, host } = await setup();
    const gm = host(), a = seat(0), b = seat(1);
    await join(gm, a, b);
    await discover(a, b);
    gm.start();
    const started = gm.startedAt!;
    await gm.close();
    expect(a.say({ kind: 'text', text: 'during outage' }, game.players[1].id)).toBe(true);
    expect(b.chat.map(it => it.text)).toEqual(['during outage']);
    const back = host(started, Date.now());
    await join(back);
    tick(a, b);
    expect(a.canAskGm).toBe(true);
    expect(a.deleteMessage(a.chat.at(-1)!)).toBe(true);
    await settle();
    expect(b.chat.map(it => it.text)).toEqual(['Message deleted']);
    expect(a.chat.map(it => it.text)).toEqual(['Message deleted']);
    expect(texts(back)).toEqual([]);
  });

  it('moving an idle GM carries the End so stale presence cannot restart play', async () => {
    const { seat, host } = await setup();
    const gm = host(), a = seat(0), b = seat(1);
    await join(gm, a, b);
    await discover(a, b);
    gm.start();
    const startedAt = gm.startedAt!;
    await discover(gm, a, b);
    await gm.end();
    const offer = gm.handover;
    expect(offer.closed).toBe(startedAt);
    await gm.close();
    const desk = host(undefined, undefined, offer.closed);
    await join(desk);
    await discover(desk, a, b);
    await desk.close();
    await discover(a, b);
    a.room.send(make<PresenceMsg>(game.players[0].id, { t: 'presence', startedAt, closed: 0, gmAt: Date.now(), name: 'Ann' }));
    expect(b.startedAt).toBeNull();
  });

  it('recovers current public events without the GM, skips idle and direct messages, then rejects stale presence', async () => {
    const { seat, host } = await setup();
    const gm = host(), a = seat(0), b = seat(1);
    await join(gm, a, b);
    await discover(a, b);
    a.say({ kind: 'text', text: 'before' });
    gm.start();
    const startedAt = gm.startedAt!;
    a.say({ kind: 'text', text: 'during' });
    a.say({ kind: 'text', text: 'secret' }, game.players[1].id);
    await gm.close();
    expect(a.say({ kind: 'text', text: 'during outage' })).toBe(true);
    const late = seat(2);
    await join(late);
    await discover(a, b, late);
    expect(late.startedAt).toBe(startedAt);
    expect(texts(late)).toEqual(['during', 'during outage']);
    const lastSeen = Date.now() - EMPTY_MS - 1;
    const back = host(startedAt, lastSeen);
    await join(back);
    expect(back.checking).toBe(true);
    tick(a, b, late);
    // The seats greet the GM again once its page has proved the pinned key.
    await settle();
    expect(back.startedAt).toBe(startedAt);
    expect(texts(back)).toEqual(['during', 'during outage']);
    expect(log).toContainEqual({ type: 'resume', game: game.name, lastSeen });
    expect(log).toContainEqual(expect.objectContaining({ type: 'chat', recovered: true,
      item: expect.objectContaining({ text: 'during outage' }) }));
    await back.end();
    await back.close();
    a.room.send(make<PresenceMsg>(game.players[0].id, {
      t: 'presence', startedAt, closed: 0, gmAt: Date.now(), name: 'Ann',
    }));
    expect(late.startedAt).toBeNull();
    expect(b.startedAt).toBeNull();
  });

  it('recovers a dropped batch from a permanent seat after the GM returns', async () => {
    const { seat, host } = await setup();
    const gm = host(), a = seat(0);
    await join(gm, a);
    gm.start();
    const startedAt = gm.startedAt!;
    await gm.close();
    expect(a.say({ kind: 'text', text: 'from outage' })).toBe(true);
    const back = host(startedAt);
    await join(back);
    let attempts = 0;
    const send = a.room.trySend.bind(a.room);
    vi.spyOn(a.room, 'trySend').mockImplementation((packet, uuid) => {
      if (packet.t === 'tableChat' && packet.history && ++attempts === 1) return true;
      return send(packet, uuid);
    });
    vi.useFakeTimers();
    try {
      tick(a);
      expect(texts(back)).toEqual([]);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(texts(back)).toEqual(['from outage']);
      expect(log.filter(e => e.type === 'chat')).toHaveLength(1);
      expect(attempts).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it('a stale invitation is refused by a regular who received the replacement before GM departure', async () => {
    const { host, seat } = await setup();
    const gm = host(), a = seat(0), stale = seat(1);
    await join(gm, a);
    game = await prepareAccess({
      ...game, players: game.players.map((p, i) => i === 1 ? { ...p, key: 'changed' } : p),
    });
    gm.recheck();
    await settle();
    await gm.close();
    await join(stale);
    await discover(a, stale);
    expect(stale.phase).toBe('denied');
    expect(a.chatPeople()).toEqual([]);
    const current = seat(1);
    await join(current);
    await discover(a, current);
    expect(a.chatPeople()).toEqual([{ id: game.players[1].id, name: 'Bob' }]);
  });

  it.each([false, true])('current history respects Reveal with archive off and GM absent (revealed=%s)', async revealed => {
    const { host, seat } = await setup();
    game.saveLog = false;
    const gm = host(), a = seat(0), b = seat(1);
    await join(gm, a);
    gm.start();
    a.say({ kind: 'roll', expr: 'd6', blind: true });
    await settle();
    const result = gm.chat[0];
    if (revealed) gm.reveal(result.id);
    await gm.close();
    await join(b);
    await discover(a, b);
    expect(b.startedAt).toBe(a.startedAt);
    expect(b.chat).toHaveLength(1);
    expect(b.chat[0].roll?.blind).toBe(true);
    if (revealed) {
      expect(b.chat[0].roll).toMatchObject({ total: result.roll?.total, revealed: true });
    } else {
      expect(b.chat[0].roll).toEqual({ expr: 'd6', blind: true });
    }
    expect(log).toEqual([]);
  });

  it('a kick disconnects the current page but does not revoke the seat or end play', async () => {
    const { host, seat } = await setup();
    const gm = host(), a = seat(0);
    await join(gm, a);
    gm.start();
    gm.remove(game.players[0].id);
    expect(a.phase).toBe('removed');
    expect(gm.roster.size).toBe(0);
    const returning = seat(0);
    await join(returning);
    expect(returning.phase).toBe('in');
    expect(returning.startedAt).toBe(gm.startedAt);
  });

  it('neither a guest nor a spectator keeps an otherwise empty session alive', async () => {
    const { gm, a, b, w } = await table();
    const link = game.guestLinks.find(g => g.id === 'guest')!;
    const guest = new Session({ room: game.room, gmId: game.gmId, id: 'guest1', name: 'Guest', key: link.key, guest: link.id });
    await join(guest);
    await gm.close();
    await a.close();
    await b.close();
    const time = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    try {
      tick(guest, w);
      time.mockReturnValue(Date.now() + EMPTY_MS - 1);
      tick(guest, w);
      expect([guest.phase, w.phase]).toEqual(['in', 'in']);
      time.mockReturnValue(Date.now() + 1);
      tick(guest, w);
      expect([guest.phase, w.phase]).toEqual(['ended', 'ended']);
    } finally { time.mockRestore(); }
  });

  it('a GM page back after a long absence waits longer for a seat that is at the table', async () => {
    const { seat, host } = await setup();
    const now = Date.now();
    const back = host(now - 300_000, now - EMPTY_MS - 1);
    await join(back);
    // Ann's page is at the table but has not said anything yet: a slow link, or the GM check is still going.
    const a = seat(0);
    await (a.room as unknown as { join(): Promise<void> }).join();
    const time = vi.spyOn(Date, 'now');
    try {
      time.mockReturnValue(now + CHECK_MS + 100);
      tick(back);
      expect([back.checking, back.startedAt]).toEqual([true, null]);
      time.mockReturnValue(now + CHECK_MOST_MS + 100);
      tick(back);
      expect([back.checking, back.startedAt]).toEqual([false, null]);
    } finally { time.mockRestore(); }
  });

  it('...but not for a seat that answered and was not in that session', async () => {
    const { seat, host } = await setup();
    const now = Date.now();
    const back = host(now - 300_000, now - EMPTY_MS - 1);
    const a = seat(0);
    await join(back, a);
    // Ann's page proves itself and says hello. It has no session to resume: that is an answer.
    await discover(back, a);
    expect(back.checking).toBe(true);
    const time = vi.spyOn(Date, 'now');
    try {
      time.mockReturnValue(now + CHECK_MS + 100);
      tick(back);
      expect([back.checking, back.startedAt]).toEqual([false, null]);
    } finally { time.mockRestore(); }
  });

  it('expires a stale GM marker without a regular witness and warns before automatic End', async () => {
    const { host } = await setup();
    const now = Date.now();
    const stale = host(now - 300_000, now - EMPTY_MS - 1);
    await join(stale);
    const time = vi.spyOn(Date, 'now');
    try {
      time.mockReturnValue(now + CHECK_MS + 100);
      tick(stale);
      expect(stale.checking).toBe(false);
      expect(stale.startedAt).toBeNull();
      const { gm, a, b, w } = await table();
      await gm.close();
      time.mockReturnValue(Date.now() + GM_AWAY_MS - 300_000);
      tick(a, b, w);
      expect(a.gmWarning).toBe(true);
      time.mockReturnValue(Date.now() + 300_000);
      tick(a, b, w);
      expect([a.startedAt, b.startedAt]).toEqual([null, null]);
      expect(a.phase).toBe('in');
      expect(w.phase).toBe('ended');
    } finally { time.mockRestore(); }
  });
});
