import { SeatRequest, SeatSwitch, type SeatIdentity, type Handover } from './seatSwitch';
import { CameraRelay, relayConfig } from './relay';
import { features } from '../config';
import { loadPrefs } from '../state/prefs';
import { UploadBudget, allocate, upload, type Priority } from './bandwidth';
// The only file that talks to the VDO.Ninja SDK.
//
// Why one place: the SDK is young and may change (PRD §5.1); a change is then fixed
// here. It also keeps two usage rules of the hosted signalling server in one file:
// app messages go over peer-to-peer data channels only, never through the server, and
// there are no tight reconnect loops (PRD §5.2).

import VDONinjaSDK from '@vdoninja/sdk';
import type { RoomWant } from '../protocol/link';
import { FEED_KINDS, FeedGate, feedId, feedToken, isAnyFeed, isFeedToken, type FeedKind } from './feeds';
import { make, parse, PROTOCOL, type BigMsg, type ByeMsg, type MediaMsg, type Msg, type PingMsg } from '../protocol/messages';
import { MUSIC_KBPS, musicSdp } from './music';
import { AUDIO_KBPS, capFor, tighter, limitCap, shouldTell, type AudioQuality, type Cap, type Quality, type RecordingQuality, type VideoRequest } from './quality';

type SDK = InstanceType<typeof VDONinjaSDK>;

/** Thrown by shareMusic when the music was stopped or switched while it was connecting. */
export class MusicCancelled extends Error {
  constructor() {
    super('Music was stopped while it was starting.');
    this.name = 'MusicCancelled';
  }
}

export interface Peer {
  /** Stream ID; stable for a person across reloads. */
  id: string;
  /** The SDK's ID of the current connection; changes when the person reloads. */
  uuid: string | null;
  name: string;
  /** Their picture for when the camera is off, if they chose one. */
  avatar?: string;
  /** Their page has a large version of it, with this key (state/bigPicture.ts). */
  pic?: string;
  stream: MediaStream;
  mic: boolean;
  cam: boolean;
  /** ☕ Away (N5), as the person's own page says. */
  away: boolean;
  /**
   * 'recovering' while nothing has been heard from the peer for a few seconds: it may be back
   * in a moment. 'lost' after a long silence that the network library never reported as an end.
   */
  link: 'ok' | 'recovering' | 'lost';
  lastHeard: number;
}

/**
 * SDK 1.6.2 sends a peer-wide bye on each matching viewer channel. Close only
 * those channels first to preserve the reverse call and the GM's admission path.
 * Match by stream ID just as stopViewing does, even during a UUID change.
 */
function stopViewingOnly(sdk: SDK, peer: Peer): void {
  for (const connection of sdk.connections.values()) {
    const viewer = connection.viewer as { streamID?: string; dataChannel?: RTCDataChannel } | undefined;
    if (viewer?.streamID === peer.id) viewer.dataChannel?.close();
  }
  for (const track of peer.stream.getTracks()) track.stop();
  peer.stream = new MediaStream();
  sdk.stopViewing(peer.id);
}

export type RoomStatus = 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'left';

export interface RoomOptions {
  room: string;
  password?: string;
  /** This page's stream ID. */
  id: string;
  name: string;
  avatar?: string;
  /** The key of this page's large picture, if it has one. */
  pic?: string;
  /** Watch-only: joins without sending camera or microphone. */
  watch?: boolean;
  /** Guests, spectators and OBS need the roster before they may exchange live media. */
  waitForSession?: boolean;
  seat?: SeatIdentity;
  /**
   * The page that gave up this ID sent what it was doing. True when the caller carries
   * on from that on a new connection; this room then stays out of the way.
   */
  onHandover?: (state: Handover) => boolean;
  /**
   * A connection opened this page's screen or music and was told `token` there. The caller
   * says the same token on the connection that page knows this person by (see FeedGate).
   */
  onFeedViewer?: (kind: FeedKind, uuid: string, token: string) => void;
  /** What to fetch from the others; absent: everything (recording pages, N2). */
  want?: RoomWant;
  receive?: VideoRequest;
  sendLimit?: VideoRequest;
  saveData?: boolean;
}

const PING_EVERY_MS = 2000;
/** No ping for this long: show "reconnecting…" on the tile. */
const QUIET_AFTER_MS = 6000;
/** The network library gives up on a dead connection after about half a minute; this is for one it never reports. */
export const LOST_AFTER_MS = 45_000;

type VersionMismatch = 'older-version' | 'newer-version';

export class Room {
  readonly peers = new Map<string, Peer>();
  status: RoomStatus = 'connecting';
  // A mismatch may arrive before admission, even from a switch request without a seat.
  private readonly mismatches = new Map<string, { reason: VersionMismatch; at: number }>();
  get versionMismatch(): VersionMismatch | undefined {
    for (const peer of this.mismatches.values()) if (peer.reason === 'newer-version') return peer.reason;
    return this.mismatches.size ? 'older-version' : undefined;
  }
  /** Called after anything above changed. */
  onChange: () => void = () => undefined;
  /** Messages the room itself does not handle (hello, roster, ...), with the sender's connection ID. */
  onMessage: (msg: Msg, uuid: string) => void = () => undefined;
  /** Called every two seconds while joined. */
  onTick: () => void = () => undefined;

  /** A screen share received from someone else (the GM), while it runs. */
  screen: MediaStream | null = null;
  /** This page's own screen share, while it runs. */
  localScreen: MediaStream | null = null;
  /** The GM's music (N12) as received, while it plays. */
  music: MediaStream | null = null;
  /** This page's own music stream (what is sent), while it runs. */
  localMusic: MediaStream | null = null;

  private sdk: SDK | null = null;
  /** The SDK sends one stream per object (M0, item 3), so the screen share has its own. */
  private screenSdk: SDK | null = null;
  private screenWanted: string | null = null;
  private screenUuid: string | null = null;
  private screenTried = 0;
  /** Music (N12): a third SDK object and stream, by the same rule as the screen share. */
  private musicSdk: SDK | null = null;
  private musicWanted: string | null = null;
  private musicUuid: string | null = null;
  private musicTried = 0;
  private local: MediaStream | null = null;
  get outgoing() { return this.local; }
  private media: { mic: boolean; cam: boolean; away?: boolean } = { mic: true, cam: true };
  private pinger: ReturnType<typeof setInterval> | null = null;
  private readonly onPageHide = () => this.sayBye();
  onRelay = () => {};
  private leased = new Map<string, number>();
  readonly relay = relayConfig ? new CameraRelay(() => {
    if (!this.relay?.publishing) this.leased.clear();
    this.applyCaps();
    this.onRelay();
  }) : undefined;

  /** Suspend only the camera copy acknowledged by this receiver. A lost
   * connection or expired lease restores its direct path automatically. */
  usingRelay(uuid: string, ready: boolean) {
    if (!this.relay?.publishing) return;
    if (ready) this.leased.set(uuid, Date.now()+7000);
    else this.leased.delete(uuid);
    this.applyCaps();
  }

  priority: Priority = 'proportional';
  audioQuality: AudioQuality = 'auto';
  /** Only for a device whose owner chose a total upload budget. */
  readonly budget = Room.chosenBudget();
  private static chosenBudget(): UploadBudget | null {
    const kbps = features.adaptiveBitrate ? upload(loadPrefs().uploadKbps) : null;
    return kbps ? new UploadBudget(kbps) : null;
  }
  /** Room video quality, as the GM set it (N1). */
  private quality: Quality = 'auto';
  /** Only admitted recorders may request a video preset independent of the call. */
  private recorders: ReadonlySet<string> = new Set();
  private recQuality: RecordingQuality = 'best';
  private live = new Map<string, VideoRequest>();
  private requests = new Map<string, VideoRequest>();
  private bigFor = new Set<string>();
  /** Viewer side: how this page draws each person's camera, and since when (see drawnBig). */
  private drawn = new Map<string, { big: boolean; since: number }>();
  /** Viewer side: what each person's page was last told, on which connection. */
  private told = new Map<string, { big: boolean; uuid: string; at: number }>();

  private admitted: boolean;
  /** Guest preview and device changes must never unmute a pending publication. */
  private guestStream: MediaStream | null = null;

  private readonly handoff?: SeatSwitch;
  private seat?: 'occupied' | 'retry' | 'incompatible' | 'moved' | SeatRequest;
  private get request() { return this.seat instanceof SeatRequest ? this.seat : undefined; }
  get canRecoverSeat() { return this.request?.canRecover === true; }
  get seatStatus() { return this.seat instanceof SeatRequest ? this.seat.status : this.seat; }

  constructor(private readonly opts: RoomOptions) {
    if (opts.seat) this.handoff = new SeatSwitch(opts.seat);
    this.admitted = !opts.waitForSession;
  }

  private updateGuestTracks(): void {
    for (const track of this.guestStream?.getTracks() ?? []) {
      track.enabled = this.admitted && (track.kind === 'audio' ? this.media.mic : this.media.cam);
    }
  }

  /** The GM already views every announcement. Its bidirectional data channel
   * carries hello/roster. Do not call view until admitted: the SDK only sends
   * audio/video preferences after the initial media negotiation. */
  setAdmitted(active: boolean): void {
    if (!this.opts.waitForSession || this.admitted === active || this.status === 'left') return;
    this.admitted = active;
    this.updateGuestTracks();
    if (!active) {
      this.watchScreen(null);
      this.watchMusic(null);
    }
    const sdk = this.sdk;
    if (!sdk) return;
    for (const p of this.peers.values()) {
      if (active) void this.subscribe(sdk, p.id);
      else stopViewingOnly(sdk, p);
    }
    this.send(this.mediaMsg());
  }

  async join(stream: MediaStream, media: { mic: boolean; cam: boolean }): Promise<void> {
    this.local = stream;
    this.media = { ...media };
    if (!media.cam && this.relay?.sending) this.relay.stop();
    const sdk = new VDONinjaSDK({
      password: this.opts.password || undefined,
      // "vdo.ninja", so ordinary VDO.Ninja view links can open our streams (M0, item 4).
      salt: 'vdo.ninja',
    });
    this.sdk = sdk;
    this.wire(sdk);
    stereoMusicViews(sdk);
    await sdk.connect();
    if (this.sdk !== sdk) return;
    await sdk.joinRoom({ room: this.opts.room });
    if (this.sdk !== sdk) return;
    if (this.opts.watch) await sdk.announce({ streamID: this.opts.id, label: this.opts.name });
    else {
      if (this.opts.waitForSession) {
        // Disabled clones send black/silence. Keeping the original preview tracks separate
        // avoids a second permission request and repeated renegotiation on admission.
        this.guestStream = stream.clone();
        this.updateGuestTracks();
      }
      await sdk.publish(this.guestStream ?? stream, { streamID: this.opts.id, label: this.opts.name });
    }
    if (this.sdk !== sdk) return;
    this.status = 'connected';
    this.pinger = setInterval(() => this.tick(), PING_EVERY_MS);
    // A closed or reloaded tab cannot wait for anything; say bye on the way out.
    window.addEventListener('pagehide', this.onPageHide);
    this.onChange();
  }

  /** Tell everyone the new microphone, camera and away state. The tracks are the caller's. */
  setMedia(media: { mic: boolean; cam: boolean; away?: boolean }): void {
    this.media = { ...media };
    if (!media.cam && this.relay?.sending) this.relay.stop();
    this.updateGuestTracks();
    this.send(this.mediaMsg());
  }

  /**
   * Swap what is sent. The old track is stopped (the SDK does that itself, always), so a
   * caller that still needs the device must keep a clone of the track.
   */
  async replaceTrack(oldTrack: MediaStreamTrack | undefined, newTrack: MediaStreamTrack): Promise<void> {
    if (!this.sdk || !this.local) return;
    if (newTrack.kind === 'video' && this.relay?.sending) this.relay.stop();
    if (this.guestStream) {
      const previous = this.guestStream.getTracks().find(t => t.kind === newTrack.kind);
      const outgoing = newTrack.clone();
      outgoing.enabled = this.admitted && newTrack.enabled;
      try {
        if (previous) await this.sdk.replaceTrack(previous, outgoing);
        else await this.sdk.addTrack(outgoing, this.guestStream);
      } catch (e) {
        outgoing.stop();
        throw e;
      }
      this.updateGuestTracks();
    } else if (oldTrack) {
      await this.sdk.replaceTrack(oldTrack, newTrack);
    } else {
      await this.sdk.addTrack(newTrack, this.local);
    }
    if (oldTrack) {
      this.local.removeTrack(oldTrack);
      oldTrack.stop();
    }
    this.local.addTrack(newTrack);
  }

  // --- how much video goes to each viewer ---

  recordingVideo(id: string): VideoRequest {
    return this.live.get(id) ?? this.requests.get(id) ?? this.recQuality;
  }

  /**
   * The quality the GM set, and which pages record. Applied now and again every two
   * seconds, so connections that open later get their cap too.
   */
  setCaps(quality: Quality, recorders: ReadonlySet<string>, recQuality: RecordingQuality = 'best', live = new Map<string, VideoRequest>()): void {
    this.live = live;
    this.recQuality = recQuality;
    this.quality = quality;
    this.recorders = recorders;
    this.applyCaps();
  }

  /**
   * The SDK's own bitrate options apply one value to every viewer, so the caps are set
   * here, on each connection's video sender (N1). The SDK keeps one entry per remote page
   * in sdk.connections, keyed by that page's connection ID; its "publisher" side is what
   * this page sends to it. That ID is the one Peer.uuid holds, also on the screen-share
   * SDK object, because the other page views both with the same SDK object of its own.
   */
  connections() {
    const list: { pc: RTCPeerConnection; out: boolean; uuid: string; source: string }[] = [];
    for (const [source, sdk] of [['camera',this.sdk],['screen',this.screenSdk],['music',this.musicSdk]] as const) {
      for (const [uuid, conn] of sdk?.connections ?? []) {
        for (const side of ['publisher','viewer'] as const) {
          const pc = (conn[side] as Publisher | undefined)?.pc;
          if (pc && pc.connectionState !== 'closed' && pc.connectionState !== 'failed') list.push({
            pc, uuid, out: side === 'publisher',
            source: side === 'viewer' && uuid === this.screenUuid ? 'screen'
              : side === 'viewer' && uuid === this.musicUuid ? 'music' : source,
          });
        }
      }
    }
    if (this.relay?.pc && this.relay.state === 'active')
      list.push({pc:this.relay.pc,uuid:'',out:this.relay.publishing,source:'SFU'});
    return list;
  }

  private applyCaps(): void {
    const recUuids = new Set<string>();
    const requests = new Map<string, VideoRequest>();
    for (const [id, { uuid }] of this.peers) {
      if (!uuid) continue;
      const recording = this.recorders.has(id);
      const request = recording ? this.recordingVideo(id) : this.requests.get(id);
      // Call uses the normal viewer count and caps. Each fixed OBS preset
      // starts from the recording budget, subject to the sender's own limits.
      if (recording && request !== 'call') recUuids.add(uuid);
      const limit = tighter(request, this.opts.sendLimit);
      if (limit) requests.set(uuid, limit);
    }
    const bigUuids = new Set<string>();
    for (const id of this.bigFor) {
      const uuid = this.peers.get(id)?.uuid;
      if (uuid) bigUuids.add(uuid);
    }
    try {
      const plans: Plan[] = [];
      for (const [uuid, until] of this.leased) if (Date.now() > until) this.leased.delete(uuid);
      if (this.sdk && !this.opts.watch) videoPlans(plans, this.sdk, 'camera', this.quality, recUuids, bigUuids, requests, this.leased);
      if (this.relay?.publishing) {
        const sender = this.relay.pc?.getSenders().find(s => s.track?.kind === 'video');
        const cap = limitCap(capFor('camera',this.quality,1,false), 'camera', this.opts.sendLimit);
        if (sender) plans.push({uuid:'',kind:'camera',sender,cap});
      }
      if (this.screenSdk) videoPlans(plans, this.screenSdk, 'screen', this.quality, recUuids, new Set(), requests);
      // Apply audio even in audio-only calls and when adaptive video is off.
      // Reserve protocol overhead per audio copy, plus some room for other traffic.
      let reserve = 100;
      const kbps = AUDIO_KBPS[this.audioQuality];
      for (const c of this.connections()) {
        if (!c.out) continue;
        for (const sender of c.pc.getSenders()) {
          if (sender.track?.kind !== 'audio' || sender.track.readyState === 'ended') continue;
          if (c.source === 'music') {
            reserve += MUSIC_KBPS + 32;
          } else {
            reserve += kbps === undefined ? 80 : kbps + 32;
            configureAudio(sender, kbps);
          }
        }
      }
      if (this.budget && plans.length) {
        const obs = new Set([...this.recorders].map(id => this.peers.get(id)?.uuid));
        const available = Math.max(0, this.budget.current - reserve);
        const rates = allocate(plans.map(p => ({kbps:p.cap.kbps, recording:obs.has(p.uuid)})), available, this.priority);
        plans.forEach((p,i) => { p.cap = { ...p.cap, kbps: Math.max(1, rates[i]), keepSize: rates[i] >= 800 ? p.cap.keepSize : undefined }; });
      }
      for (const plan of plans) configureSender(plan);
    } catch {
      // The SDK's insides changed shape: the call goes on uncapped rather than stopping the pings.
    }
  }

  /**
   * This page draws a person's camera big (a tile at least BIG_TILE_PX wide) or not. Their
   * page is told once it has stayed so for BIG_HOLD_MS (see tellBig), and keeps its full
   * picture size for this page only.
   */
  drawnBig(id: string, big: boolean): void {
    const d = this.drawn.get(id);
    if (d?.big === big) return;
    this.drawn.set(id, { big, since: Date.now() });
  }

  /** Every tick: tell the people whose tile changed for long enough, and again now and then. */
  private tellBig(): void {
    const now = Date.now();
    for (const p of this.peers.values()) {
      if (!p.uuid) continue;
      const d = this.drawn.get(p.id) ?? { big: false, since: 0 };
      const t = this.told.get(p.id);
      // A new connection (they reloaded) has heard nothing yet.
      const heard = t && t.uuid === p.uuid ? t.big : false;
      // "big" is said again every half minute, in case a page missed it.
      const again = heard && d.big && now - (t?.at ?? 0) > 30_000;
      const receive = this.opts.receive;
      const resize = shouldTell(heard, d.big, d.since, now);
      if (!resize && !again && !(receive && (t?.uuid !== p.uuid || now - t.at > 30_000))) continue;
      const on = resize ? d.big : heard;
      this.send(make<BigMsg>(this.opts.id, { t: 'big', on, ...(receive && { receive }) }), p.uuid);
      this.told.set(p.id, { big: on, uuid: p.uuid, at: now });
    }
  }

  // --- screen share ---

  /**
   * A screen or music picker can be answered after this page left the room, for example
   * when the seat moved to another tab. Nothing is published then and the capture ends.
   */
  private stoppedBecauseLeft(stream: MediaStream): boolean {
    if (this.status !== 'left') return false;
    for (const t of stream.getTracks()) t.stop();
    return true;
  }

  /** The stream IDs this page's screen share and music go out under now (see feedId). */
  localScreenId: string | null = null;
  localMusicId: string | null = null;

  /**
   * Each connection that opens this page's screen or music gets a token of its own, on
   * that connection. Only the two ends know it, so a viewer can tell this connection from
   * another page's that sends under the same name (see FeedGate).
   */
  private greetViewers(sdk: SDK, kind: FeedKind): void {
    sdk.addEventListener('dataChannelOpen', (e) => {
      const uuid = (e as CustomEvent<{ uuid?: string }>).detail?.uuid;
      if (!uuid || (kind === 'screen' ? this.screenSdk : this.musicSdk) !== sdk) return;
      const token = feedToken();
      sdk.sendData({ feed: token }, uuid);
      this.opts.onFeedViewer?.(kind, uuid, token);
    });
  }

  /** Send a screen (or tab, or window) to the room as a second stream of this page. */
  async shareScreen(stream: MediaStream): Promise<void> {
    if (this.stoppedBecauseLeft(stream)) throw new Error('This page has left the table.');
    await this.stopScreen();
    const sdk = new VDONinjaSDK({ password: this.opts.password || undefined, salt: 'vdo.ninja' });
    this.greetViewers(sdk, 'screen');
    this.screenSdk = sdk;
    this.localScreen = stream;
    const id = this.localScreenId = feedId(this.opts.id, 'screen');
    // Sharpness over smoothness: text on a shared screen must stay readable (N1).
    for (const t of stream.getVideoTracks()) if (!t.contentHint) t.contentHint = 'detail';
    this.onChange();
    try {
      await sdk.connect();
      await sdk.joinRoom({ room: this.opts.room });
      await sdk.publish(stream, { streamID: id, label: `${this.opts.name} (screen)` });
    } catch (err) {
      if (this.screenSdk === sdk) await this.stopScreen();
      throw err;
    }
  }

  async stopScreen(): Promise<void> {
    const sdk = this.screenSdk;
    const stream = this.localScreen;
    if (!sdk && !stream) return;
    this.screenSdk = null;
    this.localScreen = null;
    this.localScreenId = null;
    stream?.getTracks().forEach((t) => t.stop());
    this.onChange();
    await sdk?.disconnect().catch(() => undefined);
  }

  /**
   * Fetch the screen share announced under this stream ID, or stop fetching (null). Safe
   * to call again and again with the same answer: it only acts on a change, and tries
   * again when a share that should be there has not arrived after a few seconds.
   */
  watchScreen(feed: string | null): void {
    const sdk = this.sdk;
    const screen = this.opts.want?.screen ?? 'full';
    const id = this.admitted && feed && screen !== 'none' ? feed : null;
    if (!sdk) return;
    if (id !== this.screenWanted) {
      if (this.screenWanted) this.dropScreen(true);
      this.screenWanted = id;
      this.screenTried = 0;
    }
    if (!id || this.screen || Date.now() - this.screenTried < 6000) return;
    if (this.screenTried) {
      try { sdk.stopViewing(id); } catch { /* was not viewing */ }
    }
    this.screenTried = Date.now();
    // A failure is tried again by the next call.
    void sdk.view(id, { audio: true, video: screen === 'full' }).catch(() => undefined);
  }

  private dropScreen(stop: boolean): void {
    const id = this.screenWanted;
    if (stop && id) {
      try { this.sdk?.stopViewing(id); } catch { /* already gone */ }
    }
    this.unbelieve('screen', id, this.screenUuid);
    this.screenUuid = null;
    this.screenTried = 0;
    if (this.screen) {
      this.screen = null;
      this.onChange();
    }
  }

  // --- music (N12) ---

  /**
   * Send music to the room as its own stream: an SDK object of its own (one publish per
   * object, M0), sound only, asked for at MUSIC_KBPS in stereo. The tracks are stopped
   * when the music stops.
   */
  async shareMusic(stream: MediaStream): Promise<void> {
    if (this.stoppedBecauseLeft(stream)) throw new MusicCancelled();
    // The new name is known before the old stream is gone, so a change of source
    // never looks like "no music" to the table.
    const id = this.localMusicId = feedId(this.opts.id, 'music');
    await this.endMusic();
    const sdk = new VDONinjaSDK({ password: this.opts.password || undefined, salt: 'vdo.ninja' });
    stereoAnswers(sdk);
    this.greetViewers(sdk, 'music');
    this.musicSdk = sdk;
    this.localMusic = stream;
    this.onChange();
    // Stop (or another source) while this one is still connecting replaces this.musicSdk;
    // this object is then dropped after each step, so it never goes on publishing unseen.
    const still = async () => {
      if (this.musicSdk === sdk) return;
      await sdk.disconnect().catch(() => undefined);
      throw new MusicCancelled();
    };
    try {
      await sdk.connect();
      await still();
      await sdk.joinRoom({ room: this.opts.room });
      await still();
      // audioBitrate caps the sender at that many kbps (the SDK sets maxBitrate on it);
      // the answer's fmtp (stereoAnswers) makes the encoder aim for it.
      await sdk.publish(stream, { streamID: id, label: `${this.opts.name} (music)`, audioBitrate: MUSIC_KBPS });
      await still();
    } catch (err) {
      if (this.musicSdk === sdk) await this.stopMusic();
      throw err;
    }
  }

  async stopMusic(): Promise<void> {
    this.localMusicId = null;
    await this.endMusic();
  }

  /** Take the music stream down. Its name is the caller's to clear or replace. */
  private async endMusic(): Promise<void> {
    const sdk = this.musicSdk;
    const stream = this.localMusic;
    if (!sdk && !stream) return;
    this.musicSdk = null;
    this.localMusic = null;
    stream?.getTracks().forEach((t) => t.stop());
    this.onChange();
    await sdk?.disconnect().catch(() => undefined);
  }

  /** Fetch the music announced under this stream ID, or stop (null). Repeatable, like watchScreen. */
  watchMusic(feed: string | null): void {
    const sdk = this.sdk;
    const id = this.admitted && feed && this.opts.want?.music !== false ? feed : null;
    if (!sdk) return;
    if (id !== this.musicWanted) {
      if (this.musicWanted) this.dropMusic(true);
      this.musicWanted = id;
      this.musicTried = 0;
    }
    if (!id || this.music || Date.now() - this.musicTried < 6000) return;
    if (this.musicTried) {
      try { sdk.stopViewing(id); } catch { /* was not viewing */ }
    }
    this.musicTried = Date.now();
    void sdk.view(id, { audio: true, video: false }).catch(() => undefined);
  }

  private dropMusic(stop: boolean): void {
    const id = this.musicWanted;
    if (stop && id) {
      try { this.sdk?.stopViewing(id); } catch { /* already gone */ }
    }
    this.unbelieve('music', id, this.musicUuid);
    this.musicUuid = null;
    this.musicTried = 0;
    if (this.music) {
      this.music = null;
      this.onChange();
    }
  }

  // --- whose screen and music (see FeedGate) ---

  private readonly gate = new FeedGate();

  /** The sharing person's page, on the connection this page knows it by, vouched for a token. */
  vouchFeed(kind: FeedKind, token: string): void {
    this.gate.vouch(kind, token);
    this.believeFeeds();
  }

  /** Show a screen or play music from the connection that the sharer's page vouched for. */
  private believeFeeds(): void {
    for (const kind of FEED_KINDS) {
      const screen = kind === 'screen';
      const wanted = screen ? this.screenWanted : this.musicWanted;
      const believed = screen ? this.screenUuid : this.musicUuid;
      const uuid = this.gate.source(kind, believed);
      if (!uuid || !wanted || uuid === believed) continue;
      if (screen) [this.screen, this.screenUuid] = [null, uuid];
      else [this.music, this.musicUuid] = [null, uuid];
      for (const track of this.gate.take(uuid, wanted)) this.feedTrack(kind, track);
      this.onChange();
    }
  }

  private feedTrack(kind: FeedKind, track: MediaStreamTrack): void {
    if (kind === 'screen') {
      const keep = (this.screen?.getTracks() ?? []).filter((t) => t.kind !== track.kind && t.readyState === 'live');
      this.screen = new MediaStream([...keep, track]);
    } else if (track.kind === 'audio') this.music = new MediaStream([track]);
    else return;
    this.onChange();
  }

  private unbelieve(kind: FeedKind, feed: string | null, uuid: string | null): void {
    this.gate.forget(kind, feed);
    if (uuid) this.gate.gone(uuid);
  }

  private versionWarning(uuid: string, reason?: VersionMismatch) {
    const previous = this.mismatches.get(uuid);
    if (reason) this.mismatches.set(uuid, { reason, at: Date.now() });
    else this.mismatches.delete(uuid);
    if (previous?.reason !== reason) this.onChange();
  }

  private bindPeer(peer: Peer, uuid: string) {
    if (peer.uuid && peer.uuid !== uuid) this.mismatches.delete(peer.uuid);
    peer.uuid = uuid;
  }

  // A separate data-only viewer reaches the current publisher without
  // sending the personal link or opening a second seat.
  async switchHere() {
    if (!this.handoff || !this.sdk || (this.seatStatus !== 'occupied' && this.seatStatus !== 'retry' && this.seatStatus !== 'incompatible')) return;
    if (this.canRecoverSeat) return this.retrySeat();
    const viewer = new VDONinjaSDK({password:this.opts.password || undefined, salt:'vdo.ninja'});
    const request = this.seat = new SeatRequest(this.handoff, {
      send: (msg, uuid) => viewer.sendData({...msg, v:PROTOCOL}, uuid),
      close: () => { void viewer.disconnect().catch(() => undefined); },
      changed: () => this.onChange(),
      released: state => {
        if (state === 'player') return void this.retrySeat();
        if (!this.opts.onHandover?.(state)) {
          this.seat = 'retry';
          this.onChange();
        }
      },
      claim: () => viewer.announce({streamID:this.opts.id}),
      uuid: () => viewer.state.uuid,
    });
    this.onChange();
    viewer.addEventListener('dataChannelOpen', e => request.open((e as CustomEvent).detail.uuid));
    viewer.addEventListener('dataReceived', e => {
      const {data, uuid} = (e as CustomEvent).detail;
      if (data && typeof data === 'object' && 'move' in data && data.v !== PROTOCOL) {
        if (this.request === request && request.asking) {
          request.close();
          this.seat = 'incompatible';
          this.onChange();
        }
        return;
      }
      void request.message(data, uuid).catch(() => request.fail());
    });
    viewer.addEventListener('alert', () => request.fail());
    try {
      await viewer.connect();
      if (request.asking) await viewer.joinRoom({room:this.opts.room});
      if (request.asking) await viewer.view(this.opts.id, {audio:false, video:false});
    } catch { request.fail(); }
  }

  async retrySeat() {
    const sdk = this.sdk;
    if (!this.seatStatus || !sdk || !this.local || this.seatStatus === 'moved' || this.seatStatus === 'incompatible') return;
    if (this.request?.canRecover) return this.request.recover();
    this.request?.close();
    this.seat = undefined;
    try {
      await sdk.publish(this.local, {streamID:this.opts.id, label:this.opts.name});
    } catch {
      this.seat = 'retry';
    }
    this.onChange();
  }

  async leave(): Promise<void> {
    this.request?.close();
    this.relay?.stop();
    void this.stopScreen();
    void this.stopMusic();
    this.screenWanted = null;
    this.screen = null;
    this.musicWanted = null;
    this.music = null;
    this.gate.reset();
    this.mismatches.clear();
    window.removeEventListener('pagehide', this.onPageHide);
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    if (!this.seatStatus || this.seatStatus === 'moved') this.sayBye();
    this.guestStream?.getTracks().forEach(t => t.stop());
    this.guestStream = null;
    const sdk = this.sdk;
    this.sdk = null;
    this.status = 'left';
    this.peers.clear();
    this.onChange();
    // disconnect() also sends the SDK's own bye and resolves when teardown is done.
    await sdk?.disconnect().catch(() => undefined);
  }

  // -------------------------------------------------------------------------

  private mediaMsg(): MediaMsg {
    if (!this.admitted) return make<MediaMsg>(this.opts.id, { t: 'media', mic: false, cam: false, name: this.opts.name });
    const { mic, cam, away } = this.media;
    return make<MediaMsg>(this.opts.id, { t: 'media', mic, cam, name: this.opts.name, avatar: this.opts.avatar, ...(this.opts.avatar && this.opts.pic ? { pic: this.opts.pic } : {}), ...(away ? { away: true as const } : {}) });
  }

  /** This page's name or picture changed during the call: tell everyone at once. */
  setProfile(name: string, avatar: string | undefined, pic?: string): void {
    if (name === this.opts.name && avatar === this.opts.avatar && pic === this.opts.pic) return;
    this.opts.name = name;
    this.opts.avatar = avatar;
    this.opts.pic = pic;
    this.send(this.mediaMsg());
  }

  /** To everyone, or to one connection. Goes over peer-to-peer data channels only. */
  send(msg: Msg, uuid?: string): void {
    this.trySend(msg, uuid);
  }

  /** True means a channel accepted the packet, not that the other person received it. */
  trySend(msg: Msg, uuid: string | undefined): boolean {
    // A conflicting publisher can still have viewer channels to the table.
    // In particular, closing that tab must never announce the old device's departure.
    if (this.seatStatus && !(this.seatStatus === 'moved' && msg.t === 'bye')) return false;
    try {
      return this.sdk?.sendData(msg, uuid) === true;
    } catch {
      return false;
    }
  }

  /**
   * How much is still waiting to go in the data channel to one connection (bytes), as
   * sendData would pick it (publisher side first); undefined when no channel is open.
   * The board (N10) waits on it before it sends more.
   */
  buffered(uuid: string): number | undefined {
    const conns = this.sdk?.connections?.get(uuid) as { publisher?: { dataChannel?: RTCDataChannel | null }; viewer?: { dataChannel?: RTCDataChannel | null } } | undefined;
    for (const c of [conns?.publisher, conns?.viewer]) {
      const dc = c?.dataChannel;
      if (dc && dc.readyState === 'open') return dc.bufferedAmount;
    }
    return undefined;
  }

  private sayBye(): void {
    this.send(make<ByeMsg>(this.opts.id, { t: 'bye' }));
  }

  private tick(): void {
    if (this.seatStatus) return;
    this.send(make<PingMsg>(this.opts.id, { t: 'ping' }));
    const now = Date.now();
    let changed = false;
    for (const [uuid, warning] of this.mismatches) {
      if (now - warning.at > LOST_AFTER_MS) {
        this.mismatches.delete(uuid);
        changed = true;
      }
    }
    for (const peer of this.peers.values()) {
      const quiet = now - peer.lastHeard;
      const link = quiet > LOST_AFTER_MS ? 'lost' : quiet > QUIET_AFTER_MS ? 'recovering' : 'ok';
      if (link !== peer.link) {
        peer.link = link;
        changed = true;
      }
    }
    if (changed) this.onChange();
    if (this.budget) void this.budget.observe(this.connections().filter(c => c.out).map(c => c.pc));
    if (this.relay) void this.relay.check(this.local?.getVideoTracks()[0]);
    this.tellBig();
    this.applyCaps();
    this.onTick();
  }

  private peer(id: string): Peer {
    let p = this.peers.get(id);
    if (!p) {
      p = { id, uuid: null, name: '', stream: new MediaStream(), mic: true, cam: true, away: false, link: 'ok', lastHeard: Date.now() };
      this.peers.set(id, p);
    }
    return p;
  }

  private drop(id: string): void {
    const p = this.peers.get(id);
    if (!p) return;
    if (p.uuid) this.mismatches.delete(p.uuid);
    this.peers.delete(id);
    this.bigFor.delete(id);
    this.requests.delete(id);
    this.told.delete(id);
    try {
      this.sdk?.stopViewing(id);
    } catch {
      /* already gone */
    }
    this.onChange();
  }

  /** Extra streams of a person (screen, music) come in later milestones. */
  private isPerson(id: string): boolean {
    return id !== this.opts.id && !isAnyFeed(id);
  }

  private async view(id: string | null | undefined, uuid?: string): Promise<void> {
    const sdk = this.sdk;
    if (!sdk || !id || !this.isPerson(id)) return;
    const known = this.peers.get(id);
    if (known) {
      // Same person, new connection: they reloaded. Drop the dead view and view again,
      // instead of waiting for the old connection to time out.
      if (!uuid || known.uuid === uuid) return;
      if (!known.uuid) {
        if (!this.admitted) known.uuid = uuid;
        return;
      }
      try {
        sdk.stopViewing(id);
      } catch {
        /* already gone */
      }
      known.stream = new MediaStream();
      this.bindPeer(known, uuid);
      // Their new page has not said how it draws this page's camera.
      this.bigFor.delete(id);
      this.requests.delete(id);
    } else {
      this.peer(id).uuid = uuid ?? null;
    }
    this.onChange();
    if (this.admitted) await this.subscribe(sdk, id);
  }

  private async subscribe(sdk: SDK, id: string): Promise<void> {
    try {
      // Not asked for: the sending page then sends no such track at all (and caps nothing).
      // Neither asked for still opens the connection, for its data channel.
      await sdk.view(id, { audio: this.wants('audio', id), video: this.wants('video', id) });
    } catch {
      // The stream left again before we got to it; a later listing brings it back.
      if (!this.peers.get(id)?.stream.getTracks().length) this.peers.delete(id);
      this.onChange();
    }
  }

  /** Re-negotiate real subscriptions. Hiding a tile would keep downloading video. */
  async setSaveData(on: boolean) {
    if (!!this.opts.saveData === on) return;
    this.opts.saveData = on;
    const sdk = this.sdk;
    if (!sdk) return;
    const jobs: Promise<void>[] = [];
    if (on) {
      for (const track of (this.guestStream ?? this.local)?.getTracks() ?? []) {
        if (track.kind !== 'video') continue;
        jobs.push(sdk.removeTrack(track));
        track.stop();
      }
      for (const stream of [this.guestStream, this.local]) {
        for (const track of stream?.getTracks() ?? []) if (track.kind === 'video') {
          track.stop();
          stream!.removeTrack(track);
        }
      }
    }
    if (this.admitted) for (const peer of [...this.peers.values()]) {
      stopViewingOnly(sdk, peer);
      jobs.push(this.subscribe(sdk, peer.id));
    }
    this.onChange();
    await Promise.all(jobs);
  }

  private wants(kind: 'audio' | 'video', id: string): boolean {
    if (kind === 'video' && this.opts.saveData) return false;
    const w = this.opts.want?.[kind] ?? 'all';
    return w === 'all' || (w !== 'none' && w.includes(id));
  }

  private wire(sdk: SDK): void {
    const on = <T>(name: string, fn: (detail: T) => void) =>
      sdk.addEventListener(name, (e) => fn((e as CustomEvent).detail as T));

    on<{ message?: string }>('alert', d => {
      if (this.sdk !== sdk || this.seatStatus || !this.opts.seat || !d.message?.includes('Stream ID is already in use')) return;
      this.seat = 'occupied';
      this.onChange();
    });
    on<{ streamID?: string; uuid?: string; list?: unknown[] }>('listing', (d) => {
      if (d.streamID) void this.view(d.streamID, d.uuid);
      else for (const item of d.list ?? []) {
        void this.view(typeof item === 'string' ? item : (item as { streamID?: string }).streamID);
      }
    });
    on<{ streamID?: string; uuid?: string }>('videoaddedtoroom', (d) => {
      if (this.sdk === sdk && d.streamID === this.opts.id) this.request?.publisher(d.uuid);
      if (d.streamID && d.streamID === this.screenWanted && !this.screen) {
        // The share we were told about has just appeared: fetch it now, not at the next retry.
        this.screenTried = 0;
        this.watchScreen(this.screenWanted);
        return;
      }
      if (d.streamID && d.streamID === this.musicWanted && !this.music) {
        this.musicTried = 0;
        this.watchMusic(this.musicWanted);
        return;
      }
      void this.view(d.streamID, d.uuid);
    });

    on<{ streamID: string | null; uuid: string; info: { label?: string } }>('peerInfo', (d) => {
      if (!d.streamID || !this.isPerson(d.streamID)) return;
      const p = this.peer(d.streamID);
      this.bindPeer(p, d.uuid);
      if (d.info?.label && !p.name) p.name = d.info.label;
      this.onChange();
    });

    on<{ track: MediaStreamTrack; streamID: string | null; uuid: string }>('track', (d) => {
      if (!this.admitted || this.sdk !== sdk) {
        d.track.stop();
        return;
      }
      const believed = d.uuid === this.screenUuid ? 'screen' : d.uuid === this.musicUuid ? 'music' : null;
      if (believed) return this.feedTrack(believed, d.track);
      if (d.streamID && (d.streamID === this.screenWanted || d.streamID === this.musicWanted)) {
        // Any page in the room can send under this name. The track waits until the
        // sharer's own page vouched for the connection it came on.
        this.gate.hold(d.uuid, d.streamID, d.track);
        return this.believeFeeds();
      }
      if (!d.streamID || !this.isPerson(d.streamID)) return;
      if (d.track.kind === 'video' && this.opts.saveData) { d.track.stop(); return; }
      const p = this.peer(d.streamID);
      this.bindPeer(p, d.uuid);
      p.lastHeard = Date.now();
      for (const old of p.stream.getTracks()) {
        if (old.kind === d.track.kind) p.stream.removeTrack(old);
      }
      p.stream.addTrack(d.track);
      // A new MediaStream object, so the <video> element picks the change up.
      p.stream = new MediaStream(p.stream.getTracks());
      this.onChange();
    });

    // A data channel opened: tell that peer our state, so late joiners know it too.
    on<{ uuid: string }>('dataChannelOpen', (d) => this.send(this.mediaMsg(), d.uuid));

    on<{ data: unknown; uuid: string }>('dataReceived', (d) => {
      if (this.sdk !== sdk || this.seatStatus) return;
      const said = (d.data as { feed?: unknown } | null)?.feed;
      if (isFeedToken(said)) {
        this.gate.hear(d.uuid, said);
        return this.believeFeeds();
      }
      if (this.handoff && d.data && typeof d.data === 'object' && 'move' in d.data) {
        // Switch requests arrive outside the table protocol, before the viewer has a seat.
        const send = (data: object, uuid: string) => this.sdk === sdk && !this.seatStatus && sdk.sendData({...data, v:PROTOCOL}, uuid);
        if (!('v' in d.data) || d.data.v !== PROTOCOL) {
          if (d.data.move === 'request') {
            send({move:'update'}, d.uuid);
            this.versionWarning(d.uuid, 'v' in d.data && Number(d.data.v) > PROTOCOL ? 'newer-version' : 'older-version');
          }
          return;
        }
        this.versionWarning(d.uuid);
        void this.handoff.receive(d.data, d.uuid, send, () => {
          if (this.sdk !== sdk) return;
          this.seat = 'moved';
          this.onChange();
          // Let the acknowledgement drain before closing the channel.
          setTimeout(() => { if (this.sdk === sdk) void this.leave(); }, 150);
        }).catch(() => { /* Keep this seat if signing or sending failed. */ });
        return;
      }
      const r = parse(d.data);
      if (!r.ok) {
        if (r.reason === 'older-version' || r.reason === 'newer-version') this.versionWarning(d.uuid, r.reason);
        return;
      }
      this.versionWarning(d.uuid);
      const msg = r.msg;
      if (!this.isPerson(msg.from)) return;
      const p = this.peers.get(msg.from);
      // Only believe "from" when the message came over that person's own connection.
      if (!p || (p.uuid && p.uuid !== d.uuid)) return;
      if (msg.t === 'bye') return this.drop(msg.from);
      this.bindPeer(p, d.uuid);
      p.lastHeard = Date.now();
      let changed = p.link !== 'ok';
      p.link = 'ok';
      if (msg.t === 'media') {
        const away = msg.away === true;
        changed ||= p.mic !== msg.mic || p.cam !== msg.cam || p.name !== msg.name || p.avatar !== msg.avatar || p.pic !== msg.pic || p.away !== away;
        p.away = away;
        p.avatar = msg.avatar;
        p.pic = msg.pic;
        p.mic = msg.mic;
        p.cam = msg.cam;
        p.name = msg.name;
      } else if (msg.t === 'big') {
        const had = this.bigFor.has(p.id);
        if (msg.on) this.bigFor.add(p.id);
        else this.bigFor.delete(p.id);
        const previous = this.requests.get(p.id);
        if (msg.receive) this.requests.set(p.id, msg.receive);
        else this.requests.delete(p.id);
        changed ||= previous !== msg.receive && this.recorders.has(p.id);
        if (had !== msg.on || previous !== msg.receive) this.applyCaps();
      } else if (msg.t !== 'ping') {
        this.onMessage(msg, d.uuid);
      }
      if (changed) this.onChange();
    });

    // The SDK gave up on a connection (or got its own bye).
    on<{ uuid: string; type?: string }>('peerDisconnected', (d) => {
      this.versionWarning(d.uuid);
      // Before admission the publisher connection is the only one we have.
      if (this.admitted && d.type === 'publisher') return;
      if (d.uuid === this.screenUuid) return this.dropScreen(false);
      if (d.uuid === this.musicUuid) return this.dropMusic(false);
      this.gate.gone(d.uuid);
      for (const p of [...this.peers.values()]) if (p.uuid === d.uuid) this.drop(p.id);
    });
    on<{ streamID?: string; type?: string }>('connectionRecovering', (d) => {
      const p = d.type === 'viewer' && d.streamID ? this.peers.get(d.streamID) : undefined;
      if (p && p.link === 'ok') {
        p.link = 'recovering';
        this.onChange();
      }
    });

    // Our own link to the signalling server.
    const status = (s: RoomStatus) => () => {
      if (this.status === 'left') return;
      this.status = s;
      this.onChange();
    };
    sdk.addEventListener('reconnecting', status('reconnecting'));
    sdk.addEventListener('reconnected', status('connected'));
    sdk.addEventListener('reconnectFailed', status('failed'));
    on<{ intentional?: boolean; willReconnect?: boolean }>('disconnected', (d) => {
      if (d?.intentional) return;
      status(d?.willReconnect === false ? 'failed' : 'reconnecting')();
    });
  }
}

/**
 * Make every answer this SDK object receives ask for stereo Opus at MUSIC_KBPS (N12).
 * The SDK offers no hook for the session description, so its connection maker is wrapped
 * on this one object only: each new connection's setRemoteDescription edits the answer
 * before the browser reads it. If the SDK changes shape, nothing is wrapped and the music
 * goes out as the browser's default (mono, lower bitrate), which still works.
 */
function stereoAnswers(sdk: SDK): void {
  const inner = sdk as unknown as { _createConnection?: (...a: unknown[]) => Promise<{ pc?: RTCPeerConnection } | undefined> };
  const make = inner._createConnection;
  if (typeof make !== 'function') return;
  inner._createConnection = async (...args: unknown[]) => {
    const conn = await make.apply(sdk, args);
    const pc = conn?.pc;
    if (pc) {
      const set = pc.setRemoteDescription.bind(pc);
      pc.setRemoteDescription = ((desc: RTCSessionDescriptionInit) =>
        set(desc?.type === 'answer' && desc.sdp ? { type: desc.type, sdp: musicSdp(desc.sdp) } : desc)) as typeof pc.setRemoteDescription;
    }
    return conn;
  };
}

/**
 * The receiving side of stereoAnswers (N12 review): Chrome's Opus decoder takes its
 * channel count from this page's own answer, so an answer without stereo=1 is decoded
 * as mono even when stereo arrives. The SDK's answer maker is wrapped on the main SDK
 * object: for a connection that views a music stream (ID ending in "_music"), the answer
 * is edited before setLocalDescription, and the edited one is what is sent back. Every
 * other connection goes through the SDK unchanged. If the SDK changes shape, nothing is
 * wrapped and the music plays in mono, which still works.
 */
function stereoMusicViews(sdk: SDK): void {
  type Conn = { pc?: RTCPeerConnection; streamID?: string | null };
  const inner = sdk as unknown as { _createAnswer?: (conn: Conn) => Promise<RTCSessionDescriptionInit> };
  const make = inner._createAnswer;
  if (typeof make !== 'function') return;
  inner._createAnswer = async (conn: Conn) => {
    const pc = conn?.pc;
    if (!pc || !conn.streamID?.endsWith('_music')) return make.call(sdk, conn);
    const answer = await pc.createAnswer();
    const edited: RTCSessionDescriptionInit = { type: answer.type, sdp: answer.sdp ? musicSdp(answer.sdp) : answer.sdp };
    await pc.setLocalDescription(edited);
    return edited;
  };
}

/** What this page sends to one remote page, as far as the SDK shows it. */
interface Publisher { pc?: RTCPeerConnection }

// Remember the original ceiling so returning to Auto restores the browser/SDK setting.
const originalAudioRate = new WeakMap<RTCRtpSender, number | undefined>();
function configureAudio(sender: RTCRtpSender, kbps?: number) {
  if (kbps === undefined && !originalAudioRate.has(sender)) return;
  const params = sender.getParameters();
  const enc = params.encodings?.[0];
  if (!enc) return;
  const rate = kbps === undefined ? originalAudioRate.get(sender) : kbps * 1000;
  if (enc.maxBitrate === rate) {
    if (kbps === undefined) originalAudioRate.delete(sender);
    return;
  }
  if (!originalAudioRate.has(sender)) originalAudioRate.set(sender, enc.maxBitrate);
  if (rate === undefined) delete enc.maxBitrate;
  else enc.maxBitrate = rate;
  // During renegotiation the next tick retries with fresh parameters.
  void sender.setParameters(params).catch(() => undefined);
}

/** Put the cap on every video sender of one SDK object; only where it differs, so it is cheap to repeat. */
/** The degradation preference last asked of each sender (see capSenders). */
const triedPref = new WeakMap<RTCRtpSender, RTCDegradationPreference>();

interface Plan { uuid: string; sender: RTCRtpSender; kind: 'camera' | 'screen'; cap: Cap }
function videoPlans(plans: Plan[], sdk: SDK, kind: 'camera' | 'screen', quality: Quality, recUuids: ReadonlySet<string>, bigUuids: ReadonlySet<string>, requests: ReadonlyMap<string, VideoRequest>, paused?: ReadonlyMap<string, number>): void {
  const out: { uuid: string; pc: RTCPeerConnection }[] = [];
  for (const [uuid, conn] of sdk.connections ?? []) {
    const pc = (conn.publisher as Publisher | undefined)?.pc;
    if (pc && pc.connectionState !== 'closed' && pc.connectionState !== 'failed') out.push({ uuid, pc });
  }
  // Audio-only peers and data channels do not consume the camera budget.
  const viewers = out.filter(c => !paused?.has(c.uuid) && !recUuids.has(c.uuid) &&
    c.pc.getSenders().some(sender => sender.track?.kind === 'video' && sender.track.readyState !== 'ended')).length;
  for (const { uuid, pc } of out) {
    const cap = limitCap(capFor(kind, quality, viewers, recUuids.has(uuid), bigUuids.has(uuid)), kind, requests.get(uuid));
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video' || sender.track.readyState === 'ended') continue;
      const plan = {uuid, sender, kind, cap};
      if (paused?.has(uuid)) configureSender(plan, true);
      else plans.push(plan);
    }
  }
}

const relayPaused = new WeakSet<RTCRtpSender>();
function configureSender({sender, kind, cap}: Plan, pause = false) {
  const pref: RTCDegradationPreference | undefined = kind === 'camera' ? (cap.keepSize ? 'maintain-resolution' : 'balanced') : undefined;
  const params = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: RTCDegradationPreference };
  const enc = params.encodings?.[0];
  // No encodings yet: the connection is still being set up; the next tick gets it.
  if (!enc) return;
  const bps = cap.kbps * 1000;
  // A browser that does not know the preference never reads it back (Firefox, at the time
  // of writing): asked once per sender and value, not again every tick.
  const prefOk = !pref || (params.degradationPreference ?? 'balanced') === pref || triedPref.get(sender) === pref;
  const switchPath = pause ? enc.active !== false : relayPaused.has(sender) && enc.active === false;
  if (!switchPath && enc.maxBitrate === bps && enc.maxFramerate === cap.fps && prefOk) return;
  if (switchPath) {
    enc.active = !pause;
    if (pause) relayPaused.add(sender);
  }
  enc.maxBitrate = bps;
  enc.maxFramerate = cap.fps;
  if (pref && (params.degradationPreference ?? 'balanced') !== pref) {
    params.degradationPreference = pref;
    triedPref.set(sender, pref);
  }
  // Fails while the SDK changes the same sender; the next tick tries again.
  void sender.setParameters(params).then(() => {
    if (!pause) relayPaused.delete(sender);
  }).catch(() => undefined);
}
