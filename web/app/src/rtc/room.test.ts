import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { make, PROTOCOL, type HelloMsg, type PingMsg } from '../protocol/messages';
import { recWant } from '../protocol/link';
import { prepareAccess } from '../state/access';
import { newGame, newPlayer } from '../state/game';
import { LOST_AFTER_MS, Room, type RoomOptions } from './room';

const mock = vi.hoisted(() => ({
  view: vi.fn(async (_id: string, _want: object) => {}),
  joinRoom: vi.fn(),
  stopViewing: vi.fn(),
  sendData: vi.fn((_msg: unknown, _uuid?: string) => true),
  announce: vi.fn(),
  published: null as MediaStream | null,
  publishedAs: [] as (string | undefined)[],
  publishing: null as Promise<void> | null,
  events: new EventTarget(),
  connections: new Map<string, Record<string, unknown>>(),
}));
vi.mock('@vdoninja/sdk', () => ({
  default: class {
    addEventListener = mock.events.addEventListener.bind(mock.events);
    state = {uuid:'self'};
    connections = mock.connections;
    view = mock.view;
    stopViewing = mock.stopViewing;
    sendData = mock.sendData;
    announce = mock.announce;
    async connect() {}
    async disconnect() {}
    joinRoom = mock.joinRoom;
    async publish(stream: MediaStream, o?: { streamID?: string }) {
      await mock.publishing;
      mock.published = stream;
      mock.publishedAs.push(o?.streamID);
    }
    async removeTrack(track: MediaStreamTrack) { mock.published?.removeTrack(track); }
    async replaceTrack(old: MediaStreamTrack, next: MediaStreamTrack) {
      mock.published!.removeTrack(old);
      old.stop();
      mock.published!.addTrack(next);
    }
  },
}));

class Track {
  enabled = true;
  stop = vi.fn();
  constructor(readonly kind: string) {}
  clone() { return new Track(this.kind); }
}
class Stream {
  constructor(private tracks: Track[] = []) {}
  clone() { return new Stream(this.tracks.map(t => t.clone())); }
  getTracks() { return [...this.tracks]; }
  getVideoTracks() { return this.tracks.filter(t => t.kind === 'video'); }
  removeTrack(t: Track) { this.tracks = this.tracks.filter(x => x !== t); }
  addTrack(t: Track) { this.tracks.push(t); }
}
const event = (type: string, detail: object) => mock.events.dispatchEvent(new CustomEvent(type, { detail }));
const stream = () => new Stream([new Track('audio'), new Track('video')]) as unknown as MediaStream;
const opts: RoomOptions = { room: 'table', id: 'guest', name: 'Helen', waitForSession: true };
const enabled = () => mock.published!.getTracks().map(t => t.enabled);
const uuid = 'gm-peer';

beforeEach(() => {
  vi.clearAllMocks();
  mock.events = new EventTarget();
  mock.connections.clear();
  mock.published = null;
  mock.publishedAs = [];
  mock.publishing = null;
  vi.stubGlobal('MediaStream', Stream);
  vi.stubGlobal('window', new EventTarget());
});
afterEach(() => vi.unstubAllGlobals());

it('updates mic and screen audio without video, leaves stereo music alone and restores the original rates', () => {
  const room = new Room(opts);
  const output = (source: string, initial?: number) => {
    let rate = initial;
    const sender = {
      track: new Track('audio'),
      getParameters: () => ({ encodings: [{ maxBitrate: rate }] }),
      setParameters: vi.fn(async (p: RTCRtpSendParameters) => { rate = p.encodings[0].maxBitrate; }),
    };
    const pc = { getSenders: () => [sender] } as unknown as RTCPeerConnection;
    return { pc, source, uuid, out: true, rate: () => rate, changes: sender.setParameters };
  };
  const mic = output('camera');
  const screen = output('screen', 64000);
  const music = output('music', 128000);
  vi.spyOn(room, 'connections').mockReturnValue([mic, screen, music]);
  room.audioQuality = 'voice';
  room.setCaps('auto', new Set());
  room.setCaps('high', new Set());
  expect([mic.rate(), screen.rate(), music.rate()]).toEqual([24000, 24000, 128000]);
  expect(mic.changes).toHaveBeenCalledOnce();
  room.audioQuality = 'auto';
  room.setCaps('high', new Set());
  expect([mic.rate(), screen.rate(), music.rate()]).toEqual([undefined, 64000, 128000]);
  expect(music.changes).not.toHaveBeenCalled();
});

it('tracks incompatible connections separately through reload, disconnect and timeout', async () => {
  const room = new Room(opts);
  await room.join(stream(), { mic: true, cam: false });
  const ping = (uuid: string, v: number) => event('dataReceived', { uuid, data: { app: 'table', t: 'ping', from: 'gm', v } });
  event('videoaddedtoroom', { streamID: 'gm', uuid });
  ping(uuid, PROTOCOL - 1);
  ping('other', PROTOCOL + 1);
  expect(room.versionMismatch).toBe('newer-version');
  event('peerDisconnected', { uuid: 'other', type: 'publisher' });
  expect(room.versionMismatch).toBe('older-version');
  event('videoaddedtoroom', { streamID: 'gm', uuid: 'new' });
  expect(room.versionMismatch).toBeUndefined();
  ping('new', PROTOCOL - 1);
  ping('new', PROTOCOL);
  expect(room.versionMismatch).toBeUndefined();
  ping('silent', PROTOCOL - 1);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + LOST_AFTER_MS + 1);
  try {
    (room as unknown as { tick(): void }).tick();
    expect(room.versionMismatch).toBeUndefined();
  } finally {
    clock.mockRestore();
    await room.leave();
  }
});

describe('waiting room media', () => {
  it('negotiates audio without camera video and drops the camera when Save data is enabled', async () => {
    const room = new Room({ ...opts, saveData: true });
    await room.join(stream(), { mic: true, cam: false });
    event('videoaddedtoroom', { streamID: 'gm', uuid });
    room.setAdmitted(true);
    expect(mock.view).toHaveBeenLastCalledWith('gm', { audio: true, video: false });
    await room.setSaveData(false);
    expect(mock.view).toHaveBeenLastCalledWith('gm', { audio: true, video: true });
    await room.setSaveData(true);
    expect(mock.view).toHaveBeenLastCalledWith('gm', { audio: true, video: false });
    expect(enabled()).toEqual([true]);
    const late = new Track('video');
    event('track', { streamID: 'gm', uuid, track: late });
    expect(late.stop).toHaveBeenCalled();
    await room.leave();
  });

  it('resubscribes without sending a peer-wide bye or closing the microphone connection', async () => {
    const room = new Room({ ...opts, waitForSession: false });
    await room.join(stream(), { mic: true, cam: true });
    event('videoaddedtoroom', { streamID: 'gm', uuid });
    const publisher = { dataChannel: { close: vi.fn() } };
    const viewer = { streamID: 'gm', dataChannel: { close: vi.fn() } };
    mock.connections.set(uuid, { publisher, viewer });
    await room.setSaveData(true);
    expect(viewer.dataChannel.close).toHaveBeenCalledOnce();
    expect(viewer.dataChannel.close.mock.invocationCallOrder[0]).toBeLessThan(mock.stopViewing.mock.invocationCallOrder[0]);
    expect(publisher.dataChannel.close).not.toHaveBeenCalled();
    expect(mock.view).toHaveBeenLastCalledWith('gm', { audio: true, video: false });
    await room.leave();
  });

  it.each(['guest', 'spectator'])('keeps the GM connection while a %s waits for readmission', async role => {
    const watch = role === 'spectator';
    const room = new Room({ ...opts, watch });
    await room.join(watch ? new MediaStream() : stream(), { mic: !watch, cam: !watch });
    event('videoaddedtoroom', { streamID: 'gm', uuid });
    room.setAdmitted(true);
    const incoming = new Track('audio');
    event('track', { streamID: 'gm', uuid, track: incoming });
    const publisher = { dataChannel: { close: vi.fn() } };
    const viewer = { streamID: 'gm', dataChannel: { close: vi.fn() } };
    mock.connections.set(uuid, { publisher, viewer });
    const other = { streamID: 'gm_screen', dataChannel: { close: vi.fn() } };
    mock.connections.set('screen', { viewer: other });

    room.setAdmitted(false);
    expect(viewer.dataChannel.close).toHaveBeenCalledOnce();
    expect(viewer.dataChannel.close.mock.invocationCallOrder[0]).toBeLessThan(mock.stopViewing.mock.invocationCallOrder[0]);
    expect(publisher.dataChannel.close).not.toHaveBeenCalled();
    expect(other.dataChannel.close).not.toHaveBeenCalled();
    expect(incoming.stop).toHaveBeenCalledOnce();
    expect(room.peers.get('gm')?.stream.getTracks()).toEqual([]);
    if (!watch) expect(enabled()).toEqual([false, false]);
    const late = new Track('video');
    event('track', { streamID: 'gm', uuid, track: late });
    expect(late.stop).toHaveBeenCalledOnce();
    expect(mock.view).toHaveBeenCalledOnce();

    room.setAdmitted(true);
    expect(mock.view).toHaveBeenCalledTimes(2);
    expect(mock.view).toHaveBeenLastCalledWith('gm', { audio: true, video: true });
    if (watch) expect(mock.published).toBeNull();
    else expect(enabled()).toEqual([true, true]);
    await room.leave();
  });

  it('keeps the publisher data channel for admission and isolates guest preview and device changes', async () => {
    const room = new Room(opts);
    const preview = stream();
    await room.join(preview, { mic: true, cam: true });
    event('listing', { list: ['gm'] });
    event('dataChannelOpen', { uuid, type: 'publisher' });
    event('dataReceived', { uuid, data: make<PingMsg>('gm', { t: 'ping' }) });
    expect(room.peers.get('gm')?.uuid).toBe(uuid);
    const hello = make<HelloMsg>('guest', { t: 'hello', key: 'secret', name: 'Helen', guest: 'guest' });
    room.send(hello, uuid);
    expect(mock.sendData).toHaveBeenCalledWith(hello, uuid);
    expect(preview.getTracks().every(t => t.enabled)).toBe(true);
    expect(enabled()).toEqual([false, false]);
    await room.replaceTrack(preview.getTracks()[1], new Track('video') as unknown as MediaStreamTrack);
    room.setMedia({ mic: true, cam: false });
    expect(enabled()).toEqual([false, false]);
    room.watchScreen('gm_abcdefghij_screen');
    room.watchMusic('gm_abcdefghij_music');
    expect(mock.view).not.toHaveBeenCalled();
    const early = new Track('audio');
    event('track', { streamID: 'gm', uuid, track: early });
    expect(early.stop).toHaveBeenCalledOnce();
    room.setAdmitted(true);
    room.setAdmitted(true);
    expect(mock.view).toHaveBeenCalledExactlyOnceWith('gm', { audio: true, video: true });
    expect(enabled()).toEqual([true, false]);
    const incoming = new Track('audio');
    event('track', { streamID: 'gm', uuid, track: incoming });
    room.setAdmitted(false);
    expect(enabled()).toEqual([false, false]);
    expect(incoming.stop).toHaveBeenCalledOnce();
    expect(mock.stopViewing).toHaveBeenCalledWith('gm');
    await room.leave();
    expect(mock.published!.getTracks()[0].stop).toHaveBeenCalledOnce();
  });

  it('OBS waits and then subscribes only to its chosen sources', async () => {
    const room = new Room({ ...opts, watch: true, want: recWant({ show: 'music', names: false, sound: true }) });
    await room.join(new MediaStream(), { mic: false, cam: false });
    event('videoaddedtoroom', { streamID: 'gm', uuid });
    expect(mock.announce).toHaveBeenCalledOnce();
    expect(mock.published).toBeNull();
    expect(mock.view).not.toHaveBeenCalled();
    room.setAdmitted(true);
    room.watchMusic('gm_abcdefghij_music');
    room.watchScreen('gm_abcdefghij_screen');
    expect(mock.view.mock.calls).toEqual([
      ['gm', { audio: false, video: false }],
      ['gm_abcdefghij_music', { audio: true, video: false }],
    ]);
    await room.leave();
  });

  it('permanent pages still open viewer connections immediately for admission', async () => {
    const room = new Room({ ...opts, waitForSession: false });
    const preview = stream();
    await room.join(preview, { mic: true, cam: true });
    room.setAdmitted(false);
    event('listing', { list: ['gm'] });
    expect(mock.view).toHaveBeenCalledExactlyOnceWith('gm', { audio: true, video: true });
    expect(mock.published).toBe(preview);
    await room.leave();
  });
});

it('sends a screen and music under a new name each time, and keeps a name through a change of the music source', async () => {
  const room = new Room({ room: 'table', id: 'gm', name: 'GM' });
  await room.shareScreen(stream());
  const first = room.localScreenId!;
  expect(first).toMatch(/^gm_[a-z0-9]{10}_screen$/);
  await room.shareScreen(stream());
  expect(room.localScreenId).toMatch(/^gm_[a-z0-9]{10}_screen$/);
  expect(room.localScreenId).not.toBe(first);
  await room.shareMusic(stream());
  const music = room.localMusicId!;
  expect(music).toMatch(/^gm_[a-z0-9]{10}_music$/);
  // While the next source connects, the table is never told "no music".
  let out = () => {};
  mock.publishing = new Promise<void>(done => { out = done; });
  const switching = room.shareMusic(stream());
  await Promise.resolve();
  expect(room.localMusicId).toMatch(/^gm_[a-z0-9]{10}_music$/);
  expect(room.localMusicId).not.toBe(music);
  out();
  await switching;
  expect(mock.publishedAs).toEqual([first, room.localScreenId, music, room.localMusicId]);
  await room.stopScreen();
  await room.stopMusic();
  expect([room.localScreenId, room.localMusicId]).toEqual([null, null]);
});

it('tells each viewer of a screen or music a token on that connection, for the caller to vouch for', async () => {
  const told: [string, string, string][] = [];
  const room = new Room({ room: 'table', id: 'gm', name: 'GM', onFeedViewer: (...a) => { told.push(a); } });
  await room.shareScreen(stream());
  event('dataChannelOpen', { uuid: 'ann', type: 'publisher' });
  event('dataChannelOpen', { uuid: 'bob', type: 'publisher' });
  expect(told.map(([kind, uuid]) => [kind, uuid])).toEqual([['screen', 'ann'], ['screen', 'bob']]);
  expect(told[0][2]).toMatch(/^[a-z0-9]{20}$/);
  expect(told[0][2]).not.toBe(told[1][2]);
  expect(mock.sendData.mock.calls).toEqual([[{ feed: told[0][2] }, 'ann'], [{ feed: told[1][2] }, 'bob']]);
  await room.stopScreen();
  event('dataChannelOpen', { uuid: 'late', type: 'publisher' });
  expect(told).toHaveLength(2);
});

it('shows a screen and plays music only from the connection the sharer\'s page vouched for', async () => {
  const room = new Room({ room: 'table', id: 'ann', name: 'Ann' });
  await room.join(stream(), { mic: false, cam: false });
  const feed = 'gm_abcdefghij_screen', tune = 'gm_abcdefghij_music';
  room.watchScreen(feed);
  room.watchMusic(tune);
  const video = (from: string, name = feed) => { const track = new Track('video'); event('track', { streamID: name, uuid: from, track }); return track; };
  const sound = (from: string) => { const track = new Track('audio'); event('track', { streamID: tune, uuid: from, track }); return track; };
  const says = (from: string, token: string) => event('dataReceived', { uuid: from, data: { feed: token } });
  const shown = () => room.screen?.getTracks() ?? [];
  const mine = 'a'.repeat(20), other = 'b'.repeat(20), song = 'c'.repeat(20);
  // Bob's changed page sends first, under the right name, and says a token of its own.
  const fake = video('bob');
  says('bob', other);
  const real = video('gm-screen');
  expect(shown()).toEqual([]);
  // The GM's page vouches for a token. Only a connection that said it is believed.
  room.vouchFeed('screen', mine);
  expect(shown()).toEqual([]);
  says('gm-screen', mine);
  expect(shown()).toEqual([real]);
  // Later tracks: the believed connection replaces its own, another page's never get in.
  const again = video('bob');
  expect(shown()).toEqual([real]);
  const next = video('gm-screen');
  expect(shown()).toEqual([next]);
  // Music the same way, and a token said for the screen does not open the music.
  const noise = sound('bob');
  says('bob', mine);
  room.vouchFeed('music', song);
  expect(room.music).toBeNull();
  says('gm-music', song);
  const melody = sound('gm-music');
  expect(room.music?.getTracks()).toEqual([melody]);
  expect([fake, again, noise].map(t => (room.screen?.getTracks() ?? []).includes(t as never) || (room.music?.getTracks() ?? []).includes(t as never))).toEqual([false, false, false]);
  // The share ends and starts again: the earlier token and connection count for nothing.
  room.watchScreen(null);
  room.watchScreen('gm_klmnopqrst_screen');
  const stale = video('gm-screen', 'gm_klmnopqrst_screen');
  expect(shown()).toEqual([]);
  room.vouchFeed('screen', 'd'.repeat(20));
  says('gm-screen-2', 'd'.repeat(20));
  const fresh = video('gm-screen-2', 'gm_klmnopqrst_screen');
  expect(shown()).toEqual([fresh]);
  expect(shown()).not.toContain(stale);
  await room.leave();
});

it('a silent peer is "recovering" after some seconds and "lost" when its end is never reported', async () => {
  const r = new Room({ ...opts, id: 'p_a', waitForSession: false });
  await r.join(stream(), { mic: false, cam: false });
  event('listing', { streamID: 'p_b', uuid: 'u-b' });
  const tick = () => (r as unknown as { tick(): void }).tick();
  const link = () => r.peers.get('p_b')?.link;
  const start = Date.now();
  const time = vi.spyOn(Date, 'now');
  try {
    time.mockReturnValue(start + 7_000);
    tick();
    expect(link()).toBe('recovering');
    time.mockReturnValue(start + LOST_AFTER_MS + 1_000);
    tick();
    expect(link()).toBe('lost');
    // The network library saying "recovering" does not bring a lost peer back to "maybe in a moment".
    event('connectionRecovering', { type: 'viewer', streamID: 'p_b' });
    expect(link()).toBe('lost');
  } finally { time.mockRestore(); }
  await r.leave();
});

it('reports a seat conflict on a personal link and lets the user retry without kicking the first device', async () => {
  const seat = {publicKey:'', secret:'test'};
  const r = new Room({...opts, id:'p_a', seat, waitForSession:false});
  await r.join(stream(), {mic:false,cam:false});
  event('alert', {message:'Stream ID is already in use.'});
  expect(r.seatStatus).toBe('occupied');
  event('dataChannelOpen', {uuid});
  window.dispatchEvent(new Event('pagehide'));
  expect(mock.view).not.toHaveBeenCalled();
  expect(mock.sendData).not.toHaveBeenCalled();
  await r.retrySeat();
  expect(r.seatStatus).toBeUndefined();
  await r.leave();
});

it('hands a seat between two rooms using a separate data-only viewer, then publishes on the new device', async () => {
  const player = newPlayer('Ann');
  const game = await prepareAccess({ ...newGame('Test'), players: [player] });
  const seat = { publicKey: game.access!.rules[0].publicKey, secret: game.access!.secrets[player.id] };
  const options = { ...opts, id: player.id, seat, waitForSession: false };
  const phone = new Room(options);
  const pc = new Room(options);
  const media = { mic: true, cam: false };
  const old = mock.events;
  await phone.join(stream(), media);
  mock.events = new EventTarget();
  mock.connections.clear();
  const next = stream();
  await pc.join(next, media);
  event('alert', { message: 'Stream ID is already in use.' });
  mock.published = null;
  const viewer = mock.events = new EventTarget();
  const relay = (target: EventTarget, uuid: string, data: unknown) =>
    target.dispatchEvent(new CustomEvent('dataReceived', { detail: { uuid, data } }));
  mock.sendData.mockImplementation((data, to) => {
    if (to === 'phone') return relay(old, 'viewer', data);
    if (to === 'viewer') return relay(viewer, 'phone', data);
    return true;
  });
  try {
    mock.joinRoom.mockClear();
    await pc.switchHere();
    expect(mock.joinRoom).toHaveBeenCalledExactlyOnceWith({ room: options.room });
    expect(mock.joinRoom).toHaveBeenCalledBefore(mock.view);
    expect(mock.view).toHaveBeenCalledExactlyOnceWith(player.id, { audio: false, video: false });
    expect(phone.seatStatus).toBeUndefined();
    event('dataChannelOpen', { uuid: 'phone' });
    await vi.waitFor(() => expect(phone.status).toBe('left'));
    expect(phone.seatStatus).toBe('moved');
    expect(mock.published).toBeNull();
    await vi.waitFor(() => expect(mock.published).toBe(next), { timeout: 3000 });
    expect(pc.seatStatus).toBeUndefined();
  } finally {
    mock.sendData.mockImplementation(() => true);
    await pc.leave();
    await phone.leave();
  }
});

it.each(['normal', 'lost release', 'lost receipt', 'timeout', 'other host', 'wrong game', 'ended here', 'missing end', 'old publisher', 'old viewer'])(
  'switches the GM only after a verified release or recovery of the same seat (%s)', async scenario => {
  vi.useFakeTimers();
  const game = await prepareAccess({ ...newGame('Test'), players: [] });
  const seat = { publicKey: game.access!.pin, secret: game.access!.privateKey };
  const options = { ...opts, id: game.gmId, waitForSession: false };
  const state = JSON.stringify({ gameId: game.id, startedAt: 1_800_000_000_000, closed: scenario === 'missing end' ? undefined : 0, saveLog: true, preciseLog: false });
  const desk = new Room({ ...options, seat: { ...seat, handover: () => state } });
  const onHandover = vi.fn(() => true);
  const laptop = new Room({ ...options, seat: { ...seat, gameId:scenario === 'wrong game' ? 'other' : game.id, canResume: () => scenario !== 'ended here' }, onHandover });
  const media = { mic: true, cam: false };
  const old = mock.events;
  await desk.join(stream(), media);
  const primary = mock.events = new EventTarget();
  mock.connections.clear();
  await laptop.join(stream(), media);
  event('alert', { message: 'Stream ID is already in use.' });
  expect(laptop.seatStatus).toBe('occupied');
  mock.published = null;
  const viewer = mock.events = new EventTarget();
  const relay = (target: EventTarget, uuid: string, data: unknown) =>
    target.dispatchEvent(new CustomEvent('dataReceived', { detail: { uuid, data } }));
  mock.sendData.mockImplementation((data, to) => {
    const {move} = data as {move?: string};
    if (move === 'received' && scenario === 'lost receipt') return true;
    if (move === 'released' && scenario !== 'normal') return true;
    if (move === 'request' && scenario === 'old viewer') return relay(old, 'viewer', {move});
    if (move === 'challenge' && scenario === 'old publisher') return relay(viewer, 'desk', {move, nonce:crypto.randomUUID()});
    if (to === 'desk') return relay(old, 'viewer', data);
    if (to === 'viewer') return scenario === 'old viewer' || relay(viewer, 'desk', data);
    return true;
  });
  try {
    await laptop.switchHere();
    event('dataChannelOpen', { uuid: 'desk' });
    if (scenario === 'old publisher' || scenario === 'old viewer') {
      if (scenario === 'old viewer') expect(desk.versionMismatch).toBe('older-version');
      else {
        expect(laptop.seatStatus).toBe('incompatible');
        await laptop.retrySeat();
      }
      expect(mock.published).toBeNull();
      expect(desk.seatStatus).toBeUndefined();
      expect(onHandover).not.toHaveBeenCalled();
      return;
    }
    if (scenario === 'wrong game' || scenario === 'ended here' || scenario === 'missing end') {
      await vi.waitFor(() => expect(laptop.seatStatus).toBe('retry'));
      expect(laptop.canRecoverSeat).toBe(false);
      expect(desk.seatStatus).toBeUndefined();
      return;
    }
    if (scenario === 'lost receipt') {
      await vi.waitFor(() => expect(mock.sendData).toHaveBeenCalledWith(expect.objectContaining({move:'received'}), 'desk'));
      expect(desk.seatStatus).toBeUndefined();
    } else await vi.waitFor(() => expect(desk.seatStatus).toBe('moved'));
    if (scenario !== 'normal') {
      await vi.advanceTimersByTimeAsync(13000);
      expect(laptop.seatStatus).toBe('retry');
      expect(laptop.canRecoverSeat).toBe(true);
      if (scenario === 'timeout') {
        await vi.advanceTimersByTimeAsync(45001);
        expect(laptop.canRecoverSeat).toBe(false);
        expect(onHandover).not.toHaveBeenCalled();
        return;
      }
      await laptop.retrySeat();
      expect(mock.announce).toHaveBeenCalledExactlyOnceWith({streamID:game.gmId});
      // The SDK resolves publish/announce before the server decides who owns the ID.
      expect(onHandover).not.toHaveBeenCalled();
      if (scenario === 'lost receipt') event('alert', {message:'Stream ID is already in use.'});
      else primary.dispatchEvent(new CustomEvent('videoaddedtoroom', {detail:{
        streamID:game.gmId, uuid:scenario === 'other host' ? 'other' : 'self',
      }}));
      if (scenario !== 'lost release') {
        expect(laptop.canRecoverSeat).toBe(false);
        expect(laptop.seatStatus).toBe('retry');
        expect(onHandover).not.toHaveBeenCalled();
        return;
      }
    }
    // The destination can reload before the old publisher has finished draining.
    expect(onHandover).toHaveBeenCalledExactlyOnceWith({ ...JSON.parse(state), closed: 0, saveLog: true, preciseLog: false });
    expect(mock.published).toBeNull();
    expect(laptop.seatStatus).toBe('switching');
  } finally {
    mock.sendData.mockImplementation(() => true);
    await laptop.leave();
    await desk.leave();
    vi.useRealTimers();
  }
});

it('publishes no screen or music from a picker answered after the page left the table', async () => {
  const room = new Room({ ...opts, waitForSession: false });
  await room.join(stream(), { mic: true, cam: false });
  await room.leave();
  const published = mock.published;
  for (const share of [(s: MediaStream) => room.shareScreen(s), (s: MediaStream) => room.shareMusic(s)]) {
    const late = stream();
    await expect(share(late)).rejects.toThrow();
    expect(late.getTracks().every(t => vi.mocked(t.stop).mock.calls.length === 1)).toBe(true);
  }
  expect(mock.published).toBe(published);
  expect(room.localScreen).toBeNull();
  expect(room.localMusic).toBeNull();
});

it('keeps an unanswered seat switch out of the table until the user decides to retry', async () => {
  const room = new Room({...opts, seat:{publicKey:'', secret:''}, waitForSession:false});
  vi.useFakeTimers();
  try {
    await room.join(stream(), {mic:false,cam:false});
    event('alert', {message:'Stream ID is already in use.'});
    mock.events = new EventTarget();
    mock.published = null;
    await room.switchHere();
    event('dataChannelOpen', {uuid});
    await vi.advanceTimersByTimeAsync(13000);
    expect(room.seatStatus).toBe('retry');
    expect(mock.published).toBeNull();
    await room.switchHere();
    mock.sendData.mockReturnValueOnce(false);
    event('dataChannelOpen', {uuid});
    expect(room.seatStatus).toBe('retry');
    expect(mock.published).toBeNull();
    await room.retrySeat();
    expect(room.seatStatus).toBeUndefined();
    expect(mock.published).not.toBeNull();
  } finally {
    await room.leave();
    vi.useRealTimers();
  }
});
