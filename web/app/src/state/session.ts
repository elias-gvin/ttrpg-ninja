// One connection to a game table can span multiple play sessions. A live GM
// admits players, guests and recording pages. In the GM's absence, permanent
// players can also verify each other's signed personal invitations. Access
// checks govern the app UI and messages. Room credentials still grant access
// to the underlying media transport. Free test rooms use neither roster.

import { MusicTracks } from './musicTracks';
import { Membership } from './membership';
import type { JoinRequest } from './guestApproval';
import { make } from '../protocol/messages';
import type {
  AccessMsg, ApprovalMsg, BackupMsg, FeedMsg, GmProofMsg, BoardAckMsg, BoardGetMsg, BoardMsg, BoardViewMsg, CaptureMsg, ChatAckMsg,
  ChatMsg, DeleteMsg, DeniedMsg, EditMsg, EndMsg,
  HelloMsg, InkRequest, MarksMsg, Msg, MuteMsg, PicGetMsg, PicPartMsg, PresenceMsg, RelayMsg,
  RingMsg, RosterMsg, RosterSettings, SayMsg, SeatsMsg, SpectatorMsg, TableChatMsg,
} from '../protocol/messages';
import { INK_CHUNK, InkHistory, InkReceiver, emptyLayer, type Edit } from './marks';
import { priority } from '../rtc/bandwidth';
import { TableClock, CHECK_MOST_MS, CHECK_MS, EMPTY_MS, GM_AWAY_MS } from './tableClock';
import { SeatPeers } from './seatPeers';
import { GmCheck } from './gmCheck';
import { historyPackets, peerUpdates, retraction, recipients } from './chatRouting';
import { ChatDelivery } from './chatDelivery';
import { ChatAttachments, OCTET } from './chatAttachments';
import { ArchiveFeed, SeatArchive, forSeat, recordLine, type RecordLine } from './archive';
import { Capture } from './capture';
import { signGm, type SeatRule } from './access';
import { BoardSaves } from './boardSaves';
import { recWant, type RecChoices } from '../protocol/link';
import { captureScreen } from '../rtc/media';
import { audioQuality, type Quality, type RecordingQuality, type VideoRequest } from '../rtc/quality';
import { Room, type Peer } from '../rtc/room';
import type { FeedKind } from '../rtc/feeds';
import {
  MAX_TEXT, MAX_FILE_BYTES, MAX_IMAGE_BYTES,
  safeFileName, safeType, upsert, validItem, viewFor, type ChatFile, type ChatImage, type ChatItem, type Draft,
  type LogEvent,
} from './chat';
import { roll as rollDice } from './dice';
import { savesLog, type Game } from './game';
import { rosterSettings } from './rosterSettings';
import { BoardClient, BoardHost } from './board';
import { BigPictures, largeFor, pictureKey } from './bigPicture';
import { Copies } from './copies';
import { features } from '../config';
import { Backup, BackupHost, type BackupBody } from './backup';
import type { BackupFolder } from './backupFolder';
import { CopyQueue } from './copyQueue';
import { PersonalFiles } from './personalFiles';
import { allowed, errorText, FilesHost, GM_FILES, kindOf, type FileDisk, type FileEntry } from './files';
import { FileProblem, FileWorkspace } from './fileWorkspace';
import { LegacyFiles } from './legacyFiles';

/** The chat line of "Break's over: call everyone back" (N5). */
export const BELL_TEXT = "🔔 Break's over: back to the table, please!";
const why = (err: unknown) => (err as Error)?.message || String(err ?? 'unknown reason');
/** A file problem said in words a person can read, not as its code. */
async function worded<T>(name: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    throw e instanceof FileProblem ? new Error(errorText(e.code, name)) : e;
  }
}
/** What the GM's page brings to a session. */
export interface GmSide {
  /** The game as it is now; Game settings can change it while the table is open. */
  game(): Game;
  /** A player was let in: remember the name they use and when. */
  seen(playerId: string, name: string, logged: boolean): void;
  /** Something happened that belongs in the session log. */
  log(startedAt: number, event: LogEvent, line: RecordLine): void;
  archive?: RecordLine[];
  /** The table moves to another device: what that device needs to carry on with the session. */
  handover?(): string | undefined;
  /**
   * This device took the table over. Answers the start of the session it carries on with,
   * as the other device sent it, or null when there is none to carry on.
   */
  takeOver?(state: string): number | null;
  /** Keep a chat picture as a file with the game. */
  saveMedia?(file: string, blob: Blob): Promise<void>;
  /** Read a chat picture back; null when it is not there. */
  loadMedia?(file: string): Promise<Blob | null>;
  /** Keep the board (N10) as games/<id>/board.excalidraw. Not part of the log: written whatever "Save full game log" says. */
  saveBoard?(text: string): Promise<void>;
  /** The saved board, or null when there is none. */
  loadBoard?(): Promise<string | null>;
  /** Copy a saved board that could not be read aside, next to it; returns the copy's file name. */
  setAsideBoard?(text: string, reason?: 'before-restore'): Promise<string>;
  /** GM workspace including read-only sources for legacy imports. */
  files?: FileDisk;
  /** Where the players' backups are kept: ordinary files in the game folder (F17). */
  backups?: BackupFolder;
}

export { FileProblem } from './fileWorkspace';
export { MAX_QUEUED, FILE_TIMEOUT_MS } from './legacyFiles';

export { MEDIA_TIMEOUT_MS, type MediaState } from './chatAttachments';

export interface SessionOptions {
  saveData?: boolean;
  room: string;
  password?: string;
  id: string;
  name: string;
  avatar?: string;
  /** The GM's stream ID from the link; absent in a free room. */
  gmId?: string;
  key?: string;
  guest?: string;
  watch?: boolean;
  /** Present on the GM's own page. */
  gm?: GmSide;
  /** Only the Start action or a recovered session starts the clock. */
  start?: boolean;
  lastSeen?: number;
  pin?: string;
  proof?: SeatRule;
  seatSecret?: string;
  /** GM only: the session was already running before this page was reloaded. */
  startedAt?: number;
  /** GM only: the chat so far, read back from the log after a reload. */
  history?: ChatItem[];
  /**
   * GM only: whether this session writes its log and chat pictures (N3). Given when a
   * running session is picked up after a reload, so it keeps the choice it started with;
   * absent: the game's setting now.
   */
  saveLog?: boolean;
  /** GM only. Restore the editor without publishing a private draft. */
  board?: boolean | 'hidden';
  /** Tests: share a drawn picture instead of asking the browser for a screen. */
  fake?: boolean;
  /** What to fetch from the room (recording pages); absent: everything. */
  rec?: RecChoices;
  receive?: VideoRequest;
  sendLimit?: VideoRequest;
}

export type Phase =
  /** No GM in the link: everyone sees everyone. */
  | 'free'
  /** Not on the roster yet. */
  | 'waiting'
  | 'in'
  | 'declined'
  | 'denied'
  | 'removed'
  | 'ended';

/** The key a page announces for its large picture: only when this browser has one for the small picture it shows. */
const picOf = (avatar: string | undefined) => (avatar && largeFor(avatar) ? pictureKey(avatar) : undefined);

export class Session {
  readonly room: Room;
  /** The invitation determines the role, even before a player chooses storage. */
  readonly isPermanentPlayer: boolean;
  readonly capture?: Capture;
  phase: Phase;
  private readonly clock: TableClock;
  private readonly seatsOffline?: SeatPeers;
  private readonly gmCheck?: GmCheck;
  private checkSince = 0;
  checking = false;
  gmWarning = false;
  get startedAt() { return this.clock.startedAt; }
  private earlier: ChatItem[] = [];
  private readonly sentPresence = new Map<string, number>();
  private lastBroadcast?: { settings: string; rules?: SeatRule[] };
  private readonly sentRules = new Map<string, { at: number; rules: SeatRule[] }>();
  gmName = 'GM';
  /** People the GM let in, by stream ID. On the GM's page this is the source of truth. */
  private readonly members = new Membership(id => this.room.peers.get(id)?.uuid, (id, uuid) => {
    this.delivery.forget(id);
    this.attachments.release(uuid);
    this.sentRules.delete(uuid);
  });
  readonly roster = this.members.roster;

  /**
   * The chat. On the GM's page this is everything (private messages between players
   * too, for the log); chatView() gives what this page may show.
   */
  chat: ChatItem[] = [];

  /** Fixed for one session. Between sessions no archive is written. */
  saveLog = false;

  private readonly listeners = new Set<() => void>();
  private ticks = 0;

  readonly boardSaves: BoardSaves;
  private readonly legacy: LegacyFiles;
  private readonly attachments: ChatAttachments;

  constructor(private readonly opts: SessionOptions) {
    this.boardSaves = new BoardSaves(JSON.stringify([opts.room, opts.id]), text => this.saveBoardFile(text));
    this.room = new Room({ room: opts.room, password: opts.password, id: opts.id, name: opts.name, avatar: opts.avatar, pic: picOf(opts.avatar), watch: opts.watch, want: opts.rec && recWant(opts.rec), receive: opts.receive, sendLimit: opts.sendLimit, saveData: opts.saveData, waitForSession: !!(opts.guest || opts.watch),
      seat: this.seatIdentity(opts), onHandover: state => this.carryOn(state),
      onFeedViewer: (kind, uuid, token) => this.vouchFeed(kind, uuid, token) });
    if (features.musicExtension) this.tracks = new MusicTracks(opts.id, this.members,
      (msg, uuid) => this.room.send(msg, uuid), () => this.emit(), opts.gm ? (output, event) => {
        if (this.musicOn && this.musicStream === output) this.log(event);
      } : undefined);
    this.room.onRelay = () => {
      if (this.isGm) this.sendRoster();
      else this.ackRelay();
      this.emit();
    };
    this.phase = opts.gm ? 'in' : opts.gmId ? 'waiting' : 'free';
    this.isPermanentPlayer = !opts.gm && !!opts.gmId && !opts.watch && !opts.guest;
    this.clock = new TableClock(this.isPermanentPlayer || opts.gm ? 'table.clock.' + JSON.stringify([opts.room, opts.id]) : undefined);
    this.clock.recover(Date.now(), this.isPermanentPlayer);
    this.selfName = opts.name;
    this.selfAvatar = opts.avatar;
    if (opts.gm) {
      if (opts.startedAt) this.feed.reset((opts.gm.archive ?? []).filter(l => l.period === opts.startedAt).map(l => forSeat(l, opts.id)));
      // An older GM tab cannot undo an explicit End recorded in this browser.
      const resuming = opts.startedAt !== undefined && opts.startedAt > this.clock.closed;
      if (resuming && opts.lastSeen !== undefined && Date.now() - opts.lastSeen >= EMPTY_MS) {
        // An old browser heartbeat alone cannot distinguish an empty table from
        // players continuing the same session while the GM was disconnected.
        this.checking = true;
      } else if (opts.start || resuming) {
        this.clock.begin(opts.startedAt ?? Math.max(Date.now(), this.clock.closed + 1), Date.now());
        this.saveLog = opts.saveLog ?? savesLog(opts.gm.game());
      }
      this.gmName = opts.name;
      if (this.startedAt !== null) this.chat = opts.history ?? [];
      this.applySettings(rosterSettings(opts.gm.game(), this.saveLog));
      this.boardState = this.startedAt !== null && (opts.board ?? false);
      this.filesHost = opts.gm.files ? new FilesHost(opts.gm.files) : null;
      if (resuming) this.log({ type: 'resume', game: opts.gm.game().name, lastSeen: opts.lastSeen });
      else this.log({ type: 'start', game: opts.gm.game().name });
    }
    if (!opts.gm && opts.gmId && opts.pin) {
      this.gmCheck = new GmCheck({ room: opts.room, gmId: opts.gmId, id: opts.id, pin: opts.pin }, {
        send: (msg, uuid) => this.room.trySend(msg, uuid),
        changed: () => this.gmChecked(),
      });
    }
    if (this.isPermanentPlayer && opts.gmId) {
      this.archive = new SeatArchive(JSON.stringify([opts.room, opts.id]), () => this.emit());
      this.personal = new PersonalFiles(opts.room, opts.id, () => this.emit(), () => this.workspace.settled());
      if (opts.pin && opts.proof && opts.seatSecret && opts.key) {
        this.checking = true;
        this.seatsOffline = new SeatPeers({
          room: opts.room, password: opts.password ?? '', gmId: opts.gmId, id: opts.id, key: opts.key,
          pin: opts.pin, proof: opts.proof, seatSecret: opts.seatSecret,
        }, {
          name: () => this.selfName,
          uuid: id => this.room.peers.get(id)?.uuid ?? undefined,
          send: (msg, uuid) => this.room.send(msg, uuid),
          changed: () => this.syncPermanentPeers(),
          denied: () => this.reject('denied'),
        });
      }
    }
    if (features.browserRecording && (opts.gm || this.isPermanentPlayer)) {
      const gm = opts.gm ? opts.id : opts.gmId!;
      this.capture = new Capture(JSON.stringify([opts.room, opts.id]), opts.id, gm, {
        period: () => this.phase === 'in' && !this.checking ? this.startedAt : null,
        peers: () => (opts.gm ? this.seats().map(s => s.id) : [gm])
          .filter(id => this.connected(id) && this.seatConnection(id)),
        streams: () => ({ personal: this.room.outgoing, screen: this.room.localScreen, music: this.room.localMusic }),
        saveData: () => this.saveData,
        congested: () => this.room.budget?.reduced ?? false,
        send: (id, body) => this.sendBackground(id, make<CaptureMsg>(opts.id, { t: 'capture', ...body })),
        changed: () => this.emit(),
      });
    }
    if (this.filesHost || this.personal) {
      const congested = () => this.room.budget?.reduced ?? false;
      const send = (id: string, body: BackupBody) => this.sendBackground(id, make<BackupMsg>(opts.id, { t: 'backup', ...body }));
      // Backup to the GM (F17): a permanent player's files go to the GM's game folder, and only there.
      // A link from before the GM check cannot tell the GM's page from another on its place:
      // the files would go to whoever sits there. Such a link backs nothing up.
      this.backupNeedsLink = features.backup && !!this.personal && !this.gmCheck;
      if (features.backup && this.personal && this.gmCheck) this.backup = new Backup(JSON.stringify([opts.room, opts.id]), {
        gm: () => this.backupGm,
        ready: () => this.filesReachable && !this.personal?.busy,
        savingData: () => this.saveData,
        congested,
        list: () => this.fileList(),
        read: name => worded(name, async () => (await this.fileRead(name)).blob),
        save: (name, blob) => worded(name, async () => {
          const entry = await this.workspace.saveCopy(name, blob);
          this.filesRevision++;
          this.emit();
          return entry.name;
        }),
        replace: (name, blob) => worded(name, async () => {
          await this.workspace.fileReplace(name, blob);
          this.filesRevision++;
          this.emit();
        }),
        send,
        changed: () => this.emit(),
      });
      const folder = opts.gm?.backups;
      if (features.backup && folder) this.backupHost = new BackupHost({
        folder,
        settings: () => opts.gm!.game().backup,
        member: id => !!this.seatConnection(id),
        congested,
        send,
        changed: () => this.emit(),
      });
      this.copies = new Copies(opts.id, new CopyQueue(JSON.stringify([opts.room, opts.id])), {
        online: id => !!this.seatConnection(id),
        ready: () => this.filesReachable && !this.personal?.busy,
        send: (id, msg) => this.sendBackground(id, msg),
        save: (name, blob) => worded(name, async () => {
          const saved = await this.workspace.saveCopy(name, blob);
          this.lastCopy = saved.name;
          this.filesRevision++;
          this.emit();
        }),
        changed: () => this.emit(),
      });
    }
    this.attachments = new ChatAttachments(opts.id, {
      gm: opts.gm,
      current: () => this.chat,
      earlier: () => this.earlier,
      connection: id => this.chatConnection(id),
      gmConnection: () => this.admittedByGm ? this.rosterUuid : undefined,
      send: (msg, uuid) => this.room.send(msg, uuid),
      changed: () => this.emit(),
    });
    this.legacy = new LegacyFiles(opts.id, {
      gm: () => this.canAskGm ? this.rosterUuid : undefined,
      source: (id, uuid) => this.seatConnection(id) === uuid ? this.filesHost ?? undefined : undefined,
      send: (msg, uuid) => this.room.send(msg, uuid),
    });
    this.room.onChange = () => {
      this.legacy.connectionChanged();
      if (this.rosterUuid && !this.admittedByGm) this.attachments.release(this.rosterUuid);
      if (this.opts.gm) this.prune();
      else {
        this.syncScreen();
        if (!this.gmPresent) {
          this.awaitingApproval = false;
          if (this.rosterUuid) {
            this.peerHistory.delete(this.rosterUuid);
            this.delivery.forget(this.opts.gmId!);
          }
          this.ink = '';
          this.layer = emptyLayer();
          this.rosterUuid = undefined;
          this.tracks?.reset();
          this.syncPermanentPeers();
        }
      }
      this.emit();
    };
    this.room.onMessage = (msg, uuid) => this.receive(msg, uuid);
    this.room.onTick = () => this.tick();
  }

  /** Called after the data channel is available, never while rendering React. */
  private async prepareSeat(): Promise<void> {
    await this.seatsOffline!.start();
    this.syncPermanentPeers();
  }

  relayOffer?: string;
  get canRelay() {
    return !!this.room.relay && this.phase === 'in' && this.startedAt !== null && !this.checking &&
      !this.saveData && (this.isGm || (this.isPermanentPlayer && !!this.relayOffer && !this.opts.receive && this.gmPresent));
  }
  async startRelay(token: string) {
    if (!this.canRelay) return;
    const camera = this.isGm ? this.room.outgoing?.getVideoTracks()[0] : undefined;
    if (this.isGm && !camera?.enabled) return;
    const channel = this.isGm ? crypto.randomUUID().replaceAll('-','') : this.relayOffer!;
    await this.room.relay!.connect(channel, token, camera);
  }
  private ackRelay() {
    if (!this.rosterUuid || !this.relayOffer || !this.room.relay) return;
    this.room.send(make<RelayMsg>(this.opts.id, {
      t:'relay',channel:this.relayOffer,ready:this.room.relay.receiving,
    }), this.rosterUuid);
  }

  /**
   * The key a second page must prove before this one gives up its place: a player's seat
   * key, or the GM's key. The GM's page also hands over what it was running.
   */
  private seatIdentity(opts: SessionOptions) {
    const access = opts.gm?.game().access;
    if (access) return { publicKey: access.pin, secret: access.privateKey, handover: () => opts.gm?.handover?.() };
    if (opts.gm || !opts.proof || opts.proof.keyHash === null || !opts.seatSecret || opts.proof.id !== opts.id) return undefined;
    return { publicKey: opts.proof.publicKey, secret: opts.seatSecret };
  }

  get isGm(): boolean { return !!this.opts.gm; }
  get gmId(): string | undefined { return this.opts.gm ? this.opts.id : this.opts.gmId; }
  /**
   * True when the GM's page is connected (always, on the GM's own page). For a link with
   * the GM's key that means connected and proved to be the GM's, see gmUuid.
   *
   * A GM page that went quiet is still here: "reconnecting" is a badge on its tile. The
   * screen, the music and the roster stay until the connection is gone: at once when the page
   * closes, when the room gives up on it (about half a minute), or after the long silence the
   * room calls 'lost'. Meanwhile nothing is sent through it, see gmQuiet.
   */
  get gmPresent(): boolean {
    if (this.isGm) return true;
    const peer = this.opts.gmId ? this.room.peers.get(this.opts.gmId) : undefined;
    return !!peer && peer.link !== 'lost' && (!this.gmCheck || !!this.gmUuid);
  }
  /**
   * The GM's page is here but has not been heard for some seconds. Chat and dice go through
   * it, so they wait: a message sent now would be lost if the page never comes back.
   */
  get gmQuiet(): boolean {
    return !this.isGm && !!this.opts.gmId && this.gmPresent && !this.connected(this.opts.gmId);
  }
  /** The page under the GM's stream ID gave another key than this link pins, or no answer. */
  get gmRefused(): boolean { return !!this.gmCheck?.refused; }

  /** The connection that holds the GM's stream ID, whoever is behind it. */
  private get gmClaim(): string | undefined {
    return (this.opts.gmId && this.room.peers.get(this.opts.gmId)?.uuid) || undefined;
  }
  /**
   * The GM's connection: the only one this page greets, obeys as the GM and sends private
   * things to. A link with the GM's key accepts the claim only after that key was proved
   * on it. A link copied before invitations carried the key trusts the stream ID.
   */
  private get gmUuid(): string | undefined {
    const uuid = this.gmClaim;
    return uuid && (!this.gmCheck || this.gmCheck.trusts(uuid)) ? uuid : undefined;
  }

  /** The GM's key was just proved on a connection, or refused: act now, not on the next tick. */
  private gmChecked(): void {
    this.greetGm();
    this.syncScreen();
    this.emit();
  }

  /** Say hello while the GM is here and has not admitted this page, or to check a temporary link again. */
  private greetGm(again = false): void {
    if (this.gmPresent && (this.phase === 'waiting' || (this.phase === 'in' && (!this.admittedByGm || again)))) this.sayHello();
  }

  /** Heard from in the last seconds: for what must not be sent or counted on a silent connection. */
  private connected(id: string): boolean {
    const peer = this.room.peers.get(id);
    return !!peer && (peer.link ?? 'ok') === 'ok';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** The people this page shows, with the names the GM's roster gives them. */
  visible(): Peer[] {
    const peers = [...this.room.peers.values()];
    if (this.phase === 'free') return peers;
    if (this.phase !== 'in') return [];
    const out: Peer[] = [];
    for (const p of peers) {
      if (p.id === this.gmId) {
        // A page that holds the GM's ID without having proved the GM's key is not shown as the GM.
        if (this.gmCheck && p.uuid !== this.gmUuid) continue;
        out.push({ ...p, name: this.gmName, stream:this.room.relay?.stream(p.stream) ?? p.stream });
      } else {
        const entry = this.roster.get(p.id);
        if (entry?.role === 'player') out.push({ ...p, name: entry.name });
      }
    }
    return out;
  }

  spectators() {
    return [...this.roster.values()].filter(e => e.role === 'watch' && !e.rec);
  }
  watchers(): number { return this.spectators().length; }

  private commentary: ChatItem[] = [];
  private spectatorLog = false;
  get logsSpectators() { return this.logSaved && !!(this.opts.gm ? this.opts.gm.game().logSpectators : this.spectatorLog); }
  get canComment() {
    return this.canAskGm && this.startedAt !== null && (this.isGm ? this.watchers() > 0
      : !!this.opts.watch && this.spectators().some(p => p.id === this.opts.id));
  }

  comment(text: string, includeGm: boolean): boolean {
    if (!this.canComment || !text.trim() || text.length > MAX_TEXT || this.startedAt === null) return false;
    if (this.isGm) return this.relayComment(this.opts.id, this.gmName, text, true);
    return !this.gmQuiet && !!this.rosterUuid && this.room.trySend(make<SpectatorMsg>(this.opts.id, {
      t: 'spectators', period: this.startedAt, text, includeGm, logged: this.logsSpectators,
    }), this.rosterUuid);
  }

  private relayComment(from: string, name: string, text: string, includeGm: boolean) {
    const item: ChatItem = { from, name, text, at: Date.now(), id: 'watch:' + crypto.randomUUID(), spectators: includeGm ? 'gm' : 'only' };
    for (const p of this.spectators()) this.sendComment(item, p.id);
    this.commentary.push(item);
    if (this.logsSpectators) this.log({ type: 'spectators', item });
    this.emit();
    return true;
  }

  private sendComment(item: ChatItem, id: string) {
    const uuid = this.members.connection(id);
    if (!uuid || this.startedAt === null) return;
    const { from, name, at } = item;
    this.room.send(make<SpectatorMsg>(this.opts.id, {
      t: 'spectators', period: this.startedAt, text: item.text!, includeGm: item.spectators === 'gm',
      logged: this.logsSpectators, post: { id: item.id, from, name, at, deleted:item.deleted },
    }), uuid);
  }

  private hearComment(msg: SpectatorMsg, uuid: string) {
    if (this.phase !== 'in' || msg.period !== this.startedAt) return;
    if (this.isGm) {
      const author = this.roster.get(msg.from);
      if (author?.role !== 'watch' || author.rec || this.members.connection(msg.from) !== uuid || msg.post) return;
      if (!msg.logged && this.logsSpectators) return;
      return this.relayComment(author.id, author.name, msg.text, msg.includeGm);
    }
    if (!this.opts.watch || msg.from !== this.gmId || this.rosterUuid !== uuid || !msg.post || this.roster.get(this.opts.id)?.rec) return;
    const { id, from, name, at } = msg.post;
    this.commentary = upsert(this.commentary, [{id, from, name, at, text:msg.text,
      deleted:msg.post.deleted === true ? true : undefined, spectators:msg.includeGm ? 'gm' : 'only'}]);
    this.emit();
  }

  /** Room video quality, as the GM set it for this game (N1). */
  quality: Quality = 'auto';
  private recQuality: RecordingQuality = 'best';

  /**
   * Each sender applies the GM's call settings. Recording overrides affect only video.
   */
  private applyCaps(): void {
    const recorders = new Set<string>();
    const live = new Map<string, VideoRequest>();
    for (const e of this.roster.values()) {
      if (!e.rec) continue;
      recorders.add(e.id);
      if (features.liveStreamReconfiguration && e.liveVideo) live.set(e.id, e.liveVideo);
    }
    this.room.setCaps(this.quality, recorders, this.recQuality, live);
  }

  recordingSource(id: string) {
    return this.members.recordingSource(id);
  }

  updateRecordingSource(id: string, value?: RecordingQuality) {
    const entry = this.roster.get(id);
    if (!features.liveStreamReconfiguration || !this.isGm || !entry?.rec) return;
    this.roster.set(id, { ...entry, liveVideo: value });
    this.sendRoster();
    this.emit();
  }

  // --- screen share ---

  /** True while the GM shares a screen (on a player's page: as the GM's roster says). */
  screenOn = false;
  /** Why the last attempt to share did not start, for the GM to read. */
  shareProblem: string | undefined;
  /** The theme the GM set for everyone, if any. */
  enforcedTheme: 'dark' | 'light' | undefined;
  /** The colours of the GM's custom theme over that base (N7), if it is custom. */
  customTheme: { accent: string; tint: string } | undefined;
  /** The GM's switch for this game: big pictures in tiles whose camera is off. */
  bigAvatars = false;
  /**
   * The GM reads private messages between players (N9). On the GM's page it follows
   * Game settings at once; elsewhere the roster says it, so every chat can say so.
   */
  showPrivate = false;
  /** Not on the GM's page: the roster said this session writes no log (N3). */
  private noLog = true;
  private archivePeriod?: number;
  readonly archive?: SeatArchive;
  /** Whether the GM's page saves this session's chat, so the chat can say so truthfully. */
  get logSaved(): boolean { return this.startedAt !== null && (this.opts.gm ? this.saveLog : !this.noLog); }

  /** The shared screen to show in the middle, when there is one. */
  get screenStream(): MediaStream | null {
    return this.opts.gm ? this.room.localScreen : this.screenOn ? this.room.screen : null;
  }

  /** GM: ask the browser for a screen, tab or window and send it to everyone. */
  async startShare(): Promise<void> {
    if (!this.opts.gm || this.startedAt === null || this.room.localScreen) return;
    const period = this.startedAt;
    this.shareProblem = undefined;
    let stream: MediaStream;
    try {
      stream = await captureScreen(this.opts.fake);
    } catch (err) {
      // Closing the browser's picker is a "no", not a problem.
      if ((err as DOMException)?.name !== 'NotAllowedError' && (err as DOMException)?.name !== 'AbortError') {
        this.shareProblem = `Could not share the screen: ${why(err)}`;
        this.emit();
      }
      return;
    }
    if (period !== this.startedAt) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    // The browser's own "Stop sharing" bar ends the track.
    stream.getVideoTracks()[0]?.addEventListener('ended', () => void this.stopShare());
    try {
      await this.room.shareScreen(stream);
    } catch (err) {
      this.shareProblem = `Could not send the screen to the room: ${why(err)}`;
      this.emit();
      return;
    }
    if (period !== this.startedAt) return this.room.stopScreen();
    this.screenOn = true;
    // One thing in the middle at a time (item 73): the screen takes the board's place.
    this.closeBoard(false);
    this.log({ type: 'share', on: true });
    this.sendRoster();
    this.emit();
  }

  /** GM: stop sharing. */
  async stopShare(): Promise<void> {
    if (!this.opts.gm || !this.screenOn) return;
    this.screenOn = false;
    this.log({ type: 'share', on: false });
    // Tell everyone first, so their pages let go of the stream instead of waiting for it.
    this.sendRoster();
    this.emit();
    await this.room.stopScreen();
  }

  // --- music (N12) ---

  /** True while the GM sends music (on a player's page: as the GM's roster says). */
  musicOn = false;
  readonly tracks?: MusicTracks;
  /** GM: where the music comes from while it plays. */
  musicSource: 'device' | 'tab' | null = null;
  /** Why the last attempt to start music did not work, for the GM to read. */
  musicProblem: string | undefined;

  /**
   * The music this page could play: on the GM's page what is sent, elsewhere the GM's
   * music stream once it arrived. The GM opts in to local playback per source to avoid
   * duplicating a browser tab or feeding a monitored output back into itself.
   */
  get musicStream(): MediaStream | null {
    return this.opts.gm ? this.room.localMusic : this.musicOn ? this.room.music : null;
  }

  private clearMusic() {
    this.musicOn = false;
    this.musicSource = null;
    this.tracks?.reset();
  }

  /**
   * GM: send this stream to everyone as the music. The page opens the source and its level
   * (rtc/music.ts); the session sends it and tells the table. Starting again replaces it.
   */
  async startMusic(stream: MediaStream, source: 'device' | 'tab'): Promise<boolean> {
    if (!this.opts.gm || this.startedAt === null) return false;
    const period = this.startedAt;
    this.musicProblem = undefined;
    try {
      await this.room.shareMusic(stream);
    } catch (err) {
      // Stopped, or another source chosen, while this one was connecting: whoever did that
      // already set the state; nothing to report.
      if ((err as Error)?.name === 'MusicCancelled' || (this.room.localMusic && this.room.localMusic !== stream)) return false;
      // The SDK rejects with a plain Event when its link to the signalling server fails.
      this.musicProblem = `Could not send the music to the room: ${err instanceof Error ? why(err) : 'no connection to the room'}`;
      if (this.musicOn) {
        this.clearMusic();
        this.log({ type: 'music', version: 2, action: 'end' });
        this.sendRoster();
      }
      this.emit();
      return false;
    }
    // The same race, seen from here: only the stream the room is sending now turns music on.
    if (this.room.localMusic !== stream) return false;
    if (period !== this.startedAt) {
      await this.room.stopMusic();
      return false;
    }
    const was = this.musicOn;
    this.musicOn = true;
    this.musicSource = source;
    this.tracks?.reset(stream);
    this.log({ type: 'music', version: 2, action: was ? 'switch' : 'start', source });
    this.sendRoster();
    this.emit();
    return true;
  }

  /** GM: stop the music for everyone. Players cannot (V1-SCOPE v1.2). */
  async stopMusic(): Promise<void> {
    if (!this.opts.gm) return;
    if (this.musicOn) {
      this.clearMusic();
      this.log({ type: 'music', version: 2, action: 'end' });
      // Tell everyone first, so their pages let go of the stream instead of waiting for it.
      this.sendRoster();
      this.emit();
    }
    await this.room.stopMusic();
  }

  /** GM: say why the music could not be started (the source could not be opened). */
  setMusicProblem(text: string | undefined): void {
    this.musicProblem = text;
    this.emit();
  }

  // --- the board (N10) ---

  /** Keep the existing live record booleans for closed and published boards. */
  private boardState: boolean | 'hidden' = false;
  private boardId?: string;
  private openingBoard = 0;
  get boardOn() { return this.boardState !== false; }
  get boardHidden() { return this.boardState === 'hidden'; }
  get boardLive() { return this.boardState === true; }
  layer = emptyLayer();
  private ink = '';
  private inkHistory = new InkHistory();
  private inkReceiver = new InkReceiver();
  get author() { return this.opts.id; }
  get canAnnotate() {
    return features.boardAnnotations && this.boardLive && this.startedAt !== null && this.phase === 'in'
      && (this.isGm || (this.isPermanentPlayer && this.gmPresent && !this.gmQuiet && !!this.layer.scene));
  }
  allowMarks(on: boolean) {
    if (!this.isGm || !this.canAnnotate) return;
    this.resetMarks(on);
  }
  private resetMarks(on: boolean) {
    this.layer = emptyLayer(on ? crypto.randomUUID() : '');
    this.inkHistory = new InkHistory();
    this.publishMarks();
  }
  private sendMarks(uuid: string, snapshot = JSON.stringify(this.layer)) {
    const n = Math.ceil(snapshot.length / INK_CHUNK);
    for (let i=0; i<n; i++) this.room.send(make<MarksMsg>(this.opts.id, {
      t:'marks', ink:this.ink, i, n, data:snapshot.slice(i*INK_CHUNK, (i+1)*INK_CHUNK),
    }), uuid);
  }
  private publishMarks() {
    this.ink = this.layer.scene ? crypto.randomUUID() : '';
    const snapshot = JSON.stringify(this.layer);
    for (const uuid of this.boardHost.viewers()) this.sendMarks(uuid, snapshot);
    this.emit();
  }
  private acceptMark(id:string, edit:Edit) {
    const next = this.inkHistory.apply(this.layer, edit, id);
    if (next === this.layer) return;
    this.layer = next;
    this.publishMarks();
  }
  annotate(edit: Edit) {
    if (!this.canAnnotate || !this.layer.scene) return;
    if (this.isGm) this.acceptMark(this.opts.id, edit);
    else if (this.rosterUuid) this.room.send(make<EditMsg>(this.opts.id, {t:'mark',scene:this.layer.scene,edit}), this.rosterUuid);
  }
  /** GM: the board as the GM's Excalidraw reports it, and the pages it is sent to. */
  readonly boardHost = new BoardHost({
    piece: (uuid, p) => this.room.send(make<BoardMsg>(this.opts.id, { t: 'board', ...p }), uuid),
    view: (uuid, v) => this.room.send(make<BoardViewMsg>(this.opts.id, { t: 'bview', ...v }), uuid),
    uuidOf: (id) => (this.members.connection(id)),
    // Optional: the tests' room has no data channels to look at.
    buffered: (uuid) => this.room.buffered?.(uuid),
  });
  /** Other pages: the board as it came from the GM's page. */
  readonly boardClient = new BoardClient();
  /** A board component is showing the board on this page, so it wants the scene. */
  private boardWanted = 0;
  /** The GM connection the scene was last asked from, and when. */
  private boardAsked: { uuid: string; at: number } | null = null;

  /** Opening a file on an already hidden board must never publish it. */
  async openBoard(mode: 'live' | 'hidden' = 'live'): Promise<void> {
    if (!this.opts.gm || this.startedAt === null) return;
    if (this.boardOn) {
      if (mode === 'hidden') this.setBoardHidden(true);
      return;
    }
    if (mode === 'live' && this.loadingBoard) return;
    const period = this.startedAt;
    const request = ++this.openingBoard;
    if (this.screenOn) await this.stopShare();
    if (period !== this.startedAt || request !== this.openingBoard || this.boardOn || this.screenOn) return;
    if (mode === 'live' && this.loadingBoard) return;
    this.presentBoard(mode === 'hidden');
  }

  setBoardHidden(hidden: boolean): void {
    if (!this.isGm || !this.boardOn || this.boardHidden === hidden || (!hidden && this.loadingBoard)) return;
    this.presentBoard(hidden);
  }

  private presentBoard(hidden: boolean) {
    this.boardState = hidden ? 'hidden' : true;
    this.boardId = hidden ? undefined : crypto.randomUUID();
    if (hidden) this.boardHost.disconnectViewers();
    this.log({ type: 'board', on: !hidden, hidden });
    this.sendRoster();
    this.emit();
  }

  /** GM: nothing in the middle: no board, no screen. */
  async showNothing(): Promise<void> {
    if (!this.opts.gm) return;
    this.closeBoard(true);
    if (this.screenOn) await this.stopShare();
  }

  /** GM: take the board away; `tell` sends the roster now (else the caller does). */
  private closeBoard(tell: boolean): void {
    if (!this.opts.gm) return;
    this.openingBoard++;
    this.readingBoard = undefined;
    this.boardLoad = null;
    if (!this.boardOn) return;
    this.boardState = false;
    this.layer = emptyLayer();
    this.inkHistory = new InkHistory();
    this.boardHost.reset();
    this.log({ type: 'board', on: false });
    if (tell) {
      this.sendRoster();
      this.emit();
    }
  }

  /** GM: the board as saved with the game, or null. */
  loadBoardFile(): Promise<string | null> {
    return this.opts.gm?.loadBoard?.() ?? Promise.resolve(null);
  }

  /** GM: copy a saved board that could not be read aside; resolves with the copy's file name. */
  setAsideBoardFile(text: string, reason?: 'before-restore'): Promise<string> {
    return this.opts.gm?.setAsideBoard?.(text, reason) ?? Promise.reject(new Error('no folder to keep it in'));
  }

  /** GM: keep the board with the game (whatever the log switch says: the board is game content, not the session log). */
  saveBoardFile(text: string): Promise<void> {
    return this.opts.gm?.saveBoard?.(text) ?? Promise.resolve();
  }

  /**
   * A board component opened (true) or closed (false) on this page. While one is open, a
   * page other than the GM's asks the GM's page for the scene, and again whenever the GM's
   * page comes back on another connection (a reload).
   */
  wantBoard(on: boolean): void {
    this.boardWanted = Math.max(0, this.boardWanted + (on ? 1 : -1));
    this.askBoard();
  }

  private askBoard(): void {
    if (this.opts.gm || !this.opts.gmId) return;
    if (!this.boardLive || this.phase !== 'in') {
      this.boardAsked = null;
      return;
    }
    // No board shown for a moment (the layout changed): what came stays, and is not asked again.
    if (this.boardWanted === 0) return;
    const uuid = this.rosterUuid;
    if (!uuid || this.gmUuid !== uuid) return;
    // Asked already on this connection: again only when the whole scene has not come within 15 s.
    if (this.boardAsked?.uuid === uuid && (this.boardClient.whole || Date.now() - this.boardAsked.at < 15_000)) return;
    if (this.boardAsked && this.boardAsked.uuid !== uuid) this.boardClient.whole = false;
    this.boardAsked = { uuid, at: Date.now() };
    this.room.send(make<BoardGetMsg>(this.opts.id, { t: 'bget' }), uuid);
  }

  get saveData() { return !!this.opts.saveData; }
  allowScreen = false;
  allowMusic = false;
  async dataMode(on: boolean) {
    if (this.isGm) return;
    this.opts.saveData = on;
    if (on) this.room.relay?.stop();
    if (on) this.capture?.pauseUpload();
    this.backup?.reset();
    this.allowScreen = this.allowMusic = false;
    this.syncScreen();
    this.emit();
    await this.room.setSaveData(on);
  }

  requestSource(source: 'screen' | 'music') {
    if (source === 'screen') this.allowScreen = !this.allowScreen;
    else this.allowMusic = !this.allowMusic;
    this.syncScreen();
    this.emit();
  }

  /**
   * GM: a page opened the screen or the music and was told a token on that connection. Say
   * the same token on the connection that page checked as the GM's, so it knows the stream
   * is this page's and not one that another page sends under the same name.
   */
  private vouchFeed(kind: FeedKind, uuid: string, token: string): void {
    const member = [...this.roster.keys()].some(id => this.members.connection(id) === uuid);
    if (this.opts.gm && member) this.room.send(make<FeedMsg>(this.opts.id, { t: 'feed', kind, token }), uuid);
  }

  /** A player's page: the streams of the GM's screen and music, as the GM's own page named them. */
  private feeds: { screen?: string; music?: string } = {};

  /** A player's page: fetch the GM's screen and music (N12) while the roster says there are. */
  private syncScreen(): void {
    if (this.opts.gm || !this.opts.gmId) return;
    if (!this.screenOn) this.allowScreen = false;
    if (!this.musicOn) this.allowMusic = false;
    const live = this.phase === 'in' && this.gmPresent;
    const { screen = null, music = null } = this.feeds;
    this.room.watchScreen(live && this.screenOn && (!this.saveData || this.allowScreen) ? screen : null);
    this.room.watchMusic(live && this.musicOn && (!this.saveData || this.allowMusic) ? music : null);
  }

  // --- files and notes (N11) ---

  private readonly filesHost: FilesHost | null = null;
  readonly personal?: PersonalFiles;
  readonly copies?: Copies;
  /** A permanent player's page: its files are backed up to the GM. */
  readonly backup?: Backup;
  /** A permanent player's page whose personal link cannot check the GM: a new link turns the backup on. */
  readonly backupNeedsLink: boolean = false;
  /** The GM's page: it keeps the players' backups in the game folder. */
  readonly backupHost?: BackupHost;
  /** The GM, while the connection this page proved to be theirs is here. */
  private get backupGm(): string | null {
    const gm = this.opts.gmId;
    const uuid = gm ? this.seatConnection(gm) : undefined;
    return gm && uuid && this.gmCheck && this.gmUuid === uuid ? gm : null;
  }
  private openedFiles = false;
  filesRevision = 0;
  // Refresh open Files without raising the incoming-copy badge.
  localPictureRevision = 0;
  get localFileScope() { return JSON.stringify([this.opts.room, this.opts.id]); }
  async saveLocalPicture(name: string, blob: Blob) {
    if (kindOf(name) !== 'picture') throw new FileProblem('picture');
    const entry = await this.workspace.saveCopy(name, blob);
    this.filesMadeHere.add(entry.name);
    this.localPictureRevision++;
    this.emit();
    return entry;
  }
  waitingForStorage = false;
  lastCopy = '';
  private directory: SeatsMsg['seats'] = [];

  // No permission prompts on admission. A new seat chooses storage in Files.
  private openFiles(): void {
    if (this.openedFiles || !this.copies || this.phase !== 'in') return;
    this.openedFiles = true;
    void this.personal?.restore();
    void this.copies.start();
  }

  get hasFiles(): boolean {
    // An already admitted page keeps editing during a GM reconnect.
    return !!this.filesHost || (!!this.personal && (this.phase === 'in' || (this.openedFiles && this.phase === 'waiting')));
  }

  get filesReachable(): boolean {
    return this.hasFiles && !!(this.filesHost ?? this.personal?.host);
  }

  private seats(): SeatsMsg['seats'] {
    if (!this.opts.gm) {
      const known = this.directory.filter(s => !this.seatsOffline?.revoked(s.id));
      if (this.canAskGm || !this.seatsOffline) return known;
      const all = new Map(known.map(s => [s.id, s]));
      for (const [id, peer] of this.seatsOffline.peers) all.set(id, { id, ...peer });
      return [...all.values()];
    }
    return this.opts.gm.game().players.map(({ id, name }) => {
      const uuid = this.members.permanent(id);
      return { id, name, ...(uuid ? { uuid } : {}) };
    });
  }

  /** Only permanent seats and the GM can exchange peer history, files or recordings. */
  private seatConnection(id: string): string | undefined {
    if (this.phase !== 'in' || id === this.opts.id || (!this.isGm && !this.isPermanentPlayer)) return;
    const uuid = this.room.peers.get(id)?.uuid;
    if (!uuid) return;
    if (id === this.opts.gmId) return uuid === this.rosterUuid ? uuid : undefined;
    const entry = this.roster.get(id);
    if (entry?.role !== 'player' || entry.guest) return;
    if (this.opts.gm) {
      if (this.members.permanent(id) === uuid
        && this.opts.gm.game().players.some(p => p.id === id)) return uuid;
    } else if (this.seats().some(s => s.id === id && s.uuid === uuid)) return uuid;
  }

  /** Background transfers yield to live traffic. Each transfer manages its own retries. */
  private sendBackground(id: string, msg: Msg) {
    const uuid = this.seatConnection(id);
    return !!uuid && (this.room.buffered(uuid) ?? 0) <= 128_000 && this.room.trySend(msg, uuid);
  }

  copyRecipients() {
    if (!this.hasFiles) return [];
    const others = this.seats().filter(s => s.id !== this.opts.id);
    if (!this.opts.gm && this.opts.gmId) others.unshift({ id: this.opts.gmId, name: this.gmName === 'GM' ? 'GM' : this.gmName + ' (GM)' });
    return others.map(({ id, name }) => ({ id, name, online: !!this.seatConnection(id) }));
  }

  async sendCopy(name: string, recipients: string[]): Promise<void> {
    const people = this.copyRecipients();
    if (!this.copies || !recipients.length || recipients.some(id => !people.some(p => p.id === id))) throw new FileProblem('denied');
    const { blob } = await this.fileRead(name);
    await this.copies.enqueue(name, blob, recipients);
  }

  private readonly workspace = new FileWorkspace(() => this.localFiles(), () => this.emit());

  get filesMadeHere() { return this.workspace.filesMadeHere; }
  get historyWarning() { return this.workspace.historyWarning; }
  dismissHistoryWarning() { this.workspace.dismissHistoryWarning(); }
  fileList() { return this.workspace.fileList(); }
  fileListing() { return this.workspace.fileListing(); }
  fileRead(name: string) { return this.workspace.fileRead(name); }
  fileWrite(name: string, blob: Blob, base?: number, force?: boolean) {
    return this.workspace.fileWrite(name, blob, base, force);
  }
  fileRename(name: string, to: string) { return this.workspace.fileRename(name, to); }
  fileDelete(name: string) { return this.workspace.fileDelete(name); }
  noteVersions(name: string) { return this.workspace.noteVersions(name); }
  restoreVersion(name: string, id: string) { return this.workspace.restoreVersion(name, id); }

  private localFiles() {
    if (!this.hasFiles) throw new FileProblem('denied');
    if (this.personal?.busy) throw new Error('Wait for the storage change to finish.');
    const host = this.filesHost ?? this.personal?.host;
    if (!host) throw new Error('Open Files and choose where to save files first.');
    return { host, who: this.isGm ? GM_FILES : this.opts.id, gm: this.isGm };
  }

  async legacyList(): Promise<FileEntry[]> {
    if (!this.personal || !this.filesReachable) throw new FileProblem('denied');
    const r = await this.legacy.request({ op: 'list' });
    if (!r.ok) throw new FileProblem(r.error);
    return (r.files ?? []).filter(f => allowed(f.name, false));
  }

  async importLegacy(name: string): Promise<FileEntry> {
    const { host } = this.localFiles();
    if (!allowed(name, false)) throw new FileProblem('kind');
    if (!this.personal) throw new FileProblem('denied');
    const r = await this.legacy.request({ op: 'read', name });
    if (!r.ok) throw new FileProblem(r.error);
    if (!r.blob) throw new FileProblem('failed');
    if (this.personal?.host !== host) throw new Error('Storage changed. Select the file again.');
    return this.workspace.saveCopy(name, r.blob);
  }

  /**
   * "Save to my files" on a chat picture that is open (N11: players save pictures): kept
   * under a free name like "Picture from Ann.webp". Resolves with the name it got.
   */
  async keepChatPicture(itemId: string): Promise<string> {
    const item = this.attachments.find(itemId);
    const blob = this.attachments.blob(itemId);
    if (!item?.image || !blob) throw new FileProblem('missing');
    return this.workspace.keepPicture(item.name, blob);
  }

  /** GM: a board file from the GM's own files, waiting to be put on the board. `seq` goes up with each. */
  boardLoad: { name: string; text: string; seq: number } | null = null;
  private boardLoads = 0;
  private readingBoard?: number;
  get loadingBoard() { return this.readingBoard !== undefined || !!this.boardLoad; }

  /** Only the current request can be completed. A remount must never replay it. */
  finishBoardLoad(seq: number, success = true): boolean {
    if (this.boardLoad?.seq !== seq) return false;
    // Scene names are part of the shared log, including its replay on reconnect.
    if (success && !this.boardHidden) this.log({ type: 'scene', name: this.boardLoad.name });
    this.boardLoad = null;
    if (success && this.layer.scene) this.resetMarks(false);
    else this.emit();
    return true;
  }

  /** GM: open one of the GM's .excalidraw files on the board (it replaces what is on the board; the file itself stays as it is). */
  async openOnBoard(name: string, imported?: File): Promise<void> {
    if (!this.opts.gm || kindOf(name) !== 'board') return;
    if (this.startedAt === null) throw new Error('Start a session before showing the board.');
    const period = this.startedAt;
    const seq = ++this.boardLoads;
    this.readingBoard = seq;
    this.boardLoad = null;
    this.emit();
    try {
      const blob = imported ?? (await this.fileRead(name)).blob;
      const text = await blob.text();
      if (period !== this.startedAt || this.readingBoard !== seq) return;
      this.boardLoad = { name, text, seq };
      // Mounting the editor first restores the last working scene, which may be private.
      if (!this.boardOn) await this.openBoard('hidden');
    } finally {
      if (this.readingBoard === seq) {
        this.readingBoard = undefined;
        this.emit();
      }
    }
  }

  // --- chat ---

  /** The messages this page shows. */
  chatView(): ChatItem[] {
    const me = this.opts.id;
    const current = this.opts.gm ? this.chat.flatMap(it => viewFor(it, me, me) ?? []) : this.chat;
    const comments = this.isGm ? this.commentary.filter(it => it.spectators === 'gm') : this.commentary;
    const items = comments.length ? current.concat(comments).sort((a,b) => a.at - b.at) : current;
    return this.earlier.length ? this.earlier.concat(items) : items;
  }

  private get admittedByGm(): boolean {
    return this.isGm || (!!this.rosterUuid && this.phase === 'in' && this.gmUuid === this.rosterUuid);
  }

  get canAskGm(): boolean { return this.admittedByGm && !this.checking && this.phase === 'in'; }

  get canSay(): boolean {
    if (this.phase !== 'in' || this.opts.watch || this.checking) return false;
    if (this.canAskGm) return !this.gmQuiet;
    return this.isPermanentPlayer && !this.gmPresent;
  }

  /** The connection of the GM page the last roster came from. */
  private rosterUuid: string | undefined;

  /** The people a private message can go to: the GM and the players, without this page. */
  chatPeople(): { id: string; name: string; away?: boolean }[] {
    const out: { id: string; name: string; away?: boolean }[] = [];
    const gmId = this.gmId;
    // Away (N5) as each person's own page says it; shown next to the name.
    const away = (id: string) => (this.room.peers.get(id)?.away ? { away: true } : {});
    if (this.canAskGm && gmId && gmId !== this.opts.id) out.push({ id: gmId, name: this.gmName, ...away(gmId) });
    for (const e of this.roster.values()) if (e.role === 'player' && e.id !== this.opts.id && (this.canAskGm || this.seatConnection(e.id))) out.push({ id: e.id, name: e.name, ...away(e.id) });
    return out;
  }

  private said = 0;
  // The GM's echo (including an error or hidden roll) confirms a request. Never
  // replay an uncertain request. The GM might have already calculated the roll.
  private readonly awaitingEcho = new Map<string, { at: number; roll: boolean }>();
  unconfirmedChat = '';

  private askGm(msg: SayMsg, uuid: string): boolean {
    const id = msg.from + ':' + msg.id;
    this.awaitingEcho.set(id, { at: Date.now(), roll: !!msg.roll });
    if (this.room.trySend(msg, uuid)) return true;
    this.awaitingEcho.delete(id);
    return false;
  }

  private checkEchoes(now: number, dismiss = false): void {
    let count = 0, roll = false;
    for (const [id, request] of this.awaitingEcho) {
      if (now - request.at < 5_000) continue;
      if (dismiss) this.awaitingEcho.delete(id);
      else { count++; roll ||= request.roll; }
    }
    const status = count ? `Waiting for the GM to confirm ${count} chat ${count === 1 ? 'request' : 'requests'}.`
      + (roll ? ' A roll may already have happened. Check before rolling again.' : '') : '';
    if (this.unconfirmedChat === status) return;
    this.unconfirmedChat = status;
    this.emit();
  }

  dismissChatWarning() {
    this.checkEchoes(Date.now(), true);
  }

  private received(items: ChatItem[]) {
    if (!this.awaitingEcho.size) return;
    for (const it of items) if (it.from === this.opts.id) this.awaitingEcho.delete(it.id);
    if (this.unconfirmedChat) this.checkEchoes(Date.now());
  }
  /**
   * A private message from a player says whether this chat showed "the GM can read private
   * messages" as it was sent (N9), so the GM's page never shows the GM a message whose
   * sender was still promised privacy.
   */
  private gmReadsMark(to?: string): { gmReads?: true } {
    return !this.opts.gm && to && this.showPrivate ? { gmReads: true } : {};
  }
  /** Send a message or ask for a roll. Returns false when it could not be sent. */
  say(draft: Draft, to?: string): boolean {
    if (draft.kind !== 'text' && draft.kind !== 'roll') return false;
    if (!this.canSay) return false;
    if (draft.kind === 'text' && to && !this.chatPeople().some(p => p.id === to)) return false;
    const body = {
      t: 'say' as const, period: this.clock.period,
      id: `${Date.now().toString(36)}${(this.said++).toString(36)}`,
      to: draft.kind === 'text' ? to || undefined : undefined,
      ...(draft.kind === 'text' ? { text: draft.text } : { roll: draft.expr, blind: draft.blind || undefined }),
      ...(draft.kind === 'text' ? this.gmReadsMark(to) : {}),
    };
    const msg = make<SayMsg>(this.opts.id, body);
    if (!this.canAskGm) return this.sayAtTable(msg);
    if (this.opts.gm) {
      void this.accept(msg);
      return true;
    }
    const uuid = this.gmUuid;
    if (!uuid) return false;
    // To the GM only; the GM's page passes it on (see chat.ts for why).
    return this.askGm(msg, uuid);
  }

  /** The GM is absent. Never broadcast a direct message or re-roll a received result. */
  private sayAtTable(msg: SayMsg): boolean {
    if (msg.blind || (!msg.text && !msg.roll)) return false;
    const period = this.clock.period;
    const item: ChatItem = { id: `${msg.from}:${msg.id}`, at: Date.now(), from: this.opts.id, name: this.selfName };
    const people = this.chatPeople().filter(p => !msg.to || msg.to === p.id);
    if (msg.to && !people.length) return false;
    if (msg.to) {
      item.to = msg.to;
      item.toName = people[0].name;
      item.peerOnly = true;
    }
    const publish = () => {
      if (period !== this.clock.period || this.phase !== 'in') return false;
      let sent = 0;
      const packet = make<TableChatMsg>(this.opts.id, { t: 'tableChat', period, items: [item] });
      if (!item.error) for (const p of people) {
        const uuid = this.seatConnection(p.id);
        if (uuid && this.delivery.live(p.id, uuid, packet)) sent++;
      }
      if (!sent && people.length && !item.error && !item.roll) return false;
      this.chat = upsert(this.chat, [item]);
      this.log({ type: 'chat', item });
      this.emit();
      return true;
    };
    if (msg.roll) {
      void rollDice(msg.roll).then(result => {
        item.roll = result;
        publish();
      }, e => {
        item.error = true;
        item.text = why(e);
        publish();
      });
      return true;
    }
    item.text = msg.text;
    return publish();
  }

  private readonly peerHistory = new Map<string, number>();

  /** Reconcile visible events for this play period only. Preserve recipient projection.
   * In particular, never accept a peer's rendition of a hidden result on the GM page. */
  private shareHistory(id: string, uuid: string): void {
    const period = this.startedAt;
    if (period === null || this.peerHistory.get(uuid) === period) return;
    this.peerHistory.set(uuid, period);
    this.delivery.history(id, uuid, historyPackets(this.opts.id, this.gmId!, id, period, this.chat));
  }

  private hearTableChat(msg: TableChatMsg, uuid: string): void {
    if (this.phase !== 'in' || msg.period !== this.clock.period || !this.gmId) return;
    if (this.isGm) {
      if (!msg.history || this.members.permanent(msg.from) !== uuid) return;
    } else if (this.seatConnection(msg.from) !== uuid || msg.from === this.gmId) return;
    if (msg.history && this.startedAt === null) return;
    const updates = peerUpdates(msg, this.chat, this.opts.id, this.isGm);
    for (const item of updates) {
      if (item.deleted) this.attachments.clear(item.id);
      this.log({ type: 'chat', item, recovered: true });
      if (this.isGm) this.deliver(item);
    }
    this.chat = upsert(this.chat, updates);
    this.received(updates);
    this.acknowledge(msg, uuid);
    if (updates.length) this.emit();
  }

  // --- chat attachments ---

  /**
   * Send a picture. It travels like any chat message, through the GM's page, in small
   * pieces. Returns false when it could not be sent.
   */
  sayImage(blob: Blob, image: ChatImage, to?: string, caption?: string): boolean {
    if (blob.size > MAX_IMAGE_BYTES) return false;
    return this.sayAttached(blob, { image: { ...image, bytes: blob.size, type: blob.type, file: undefined } }, to, caption);
  }

  /**
   * Send a file that is not a picture (N4): the same way as a picture, as a chip that
   * people download. Returns false when it could not be sent.
   */
  sayFile(blob: Blob, name: string, to?: string, caption?: string): boolean {
    if (blob.size === 0 || blob.size > MAX_FILE_BYTES) return false;
    // The type the sender's browser named only travels as a word on the chip; the bytes are
    // kept as plain bytes everywhere, so no page ever holds them as, say, text/html.
    const file = { name: safeFileName(name), type: safeType(blob.type), bytes: blob.size };
    return this.sayAttached(new Blob([blob], { type: OCTET }), { file }, to, caption);
  }

  private sayAttached(blob: Blob, what: { image: ChatImage } | { file: ChatFile }, to?: string, caption?: string): boolean {
    if (caption && caption.length > MAX_TEXT) return false;
    if (!this.canSay || !this.canAskGm || (to && !this.chatPeople().some(p => p.id === to))) return false;
    const id = `${Date.now().toString(36)}${(this.said++).toString(36)}`;
    const msg = make<SayMsg>(this.opts.id, { t: 'say', period: this.clock.period, id, to: to || undefined, caption, ...what, ...this.gmReadsMark(to) });
    if (this.opts.gm) {
      void this.accept(msg, blob);
      return true;
    }
    const uuid = this.rosterUuid;
    if (!uuid || !this.askGm(msg, uuid)) return false;
    void this.attachments.upload(id, blob, uuid);
    return true;
  }

  mediaOf(id: string) { return this.attachments.state(id); }
  mediaBlob(id: string) { return this.attachments.blob(id); }
  openMedia(id: string) { this.attachments.open(id); }
  doneWith(id: string) { this.attachments.closePicture(id); }
  fetchFile(id: string, deliver: (blob: Blob, name: string) => void) {
    this.attachments.open(id, deliver);
  }

  canDelete(item: ChatItem): boolean {
    return !this.gmQuiet && (this.canAskGm || (this.canSay && !item.spectators)) && item.from === this.opts.id && !item.deleted && !item.error && !item.roll &&
      (item.spectators ? this.commentary : this.chat).includes(item);
  }

  deleteMessage(item: ChatItem): boolean {
    if (!this.canDelete(item)) return false;
    if (this.isGm || !this.canAskGm || item.peerOnly) return this.erase(item.id, this.opts.id);
    return !this.gmQuiet && !!this.rosterUuid && this.room.trySend(make<DeleteMsg>(this.opts.id, {
      t:'deleteChat', period:this.clock.period, id:item.id,
    }), this.rosterUuid);
  }

  // The GM obtains author, audience and timestamp from the original message.
  // The requester never supplies replacement content or a list of recipients.
  private erase(id: string, author: string): boolean {
    const item = this.chat.find(it=>it.id === id) ?? this.commentary.find(it=>it.id === id);
    if (!item) return false;
    const next = retraction(item, author);
    if (!next) return false;
    if (item.spectators) {
      this.commentary = upsert(this.commentary, [next]);
      for (const p of this.spectators()) this.sendComment(next,p.id);
      if (this.logsSpectators) this.log({type:'spectators',item:next});
    } else {
      this.attachments.clear(id);
      this.chat = upsert(this.chat, [next]);
      this.log({type:'chat',item:next});
      if (this.isGm) this.deliver(next);
      else {
        const packet = make<TableChatMsg>(author,{t:'tableChat',period:this.clock.period,items:[next]});
        for (const p of this.chatPeople()) {
          if (item.to && item.to !== p.id) continue;
          const uuid = this.seatConnection(p.id);
          if (uuid) this.delivery.live(p.id,uuid,packet);
        }
      }
    }
    this.emit();
    return true;
  }

  /** GM: show everyone the result of a blind or secret roll. */
  reveal(id: string): void {
    const gm = this.opts.gm;
    const item = this.chat.find((it) => it.id === id);
    if (!gm || !item?.roll?.blind || item.roll.revealed) return;
    const next = { ...item, roll: { ...item.roll, revealed: true } };
    this.chat = upsert(this.chat, [next]);
    this.log({ type: 'reveal', id, result: next });
    this.deliver(next);
    this.emit();
  }

  private readonly rolling = new Set<string>();

  /** GM: a message arrived (or the GM wrote one). Check it, roll if asked, log it, pass it on. */
  private async accept(msg: SayMsg, picture?: Blob, gmOnAtArrival?: boolean): Promise<void> {
    const gm = this.opts.gm;
    if (!gm) return;
    // Whether the GM reads private messages is decided when the message arrives (for a
    // picture: when it is announced), not when it is finished, so ticking the box while a
    // picture is still coming in does not show it to the GM (N9).
    const period = this.clock.period;
    const gmOn = gmOnAtArrival ?? !!gm.game()?.showPrivate;
    const me = this.opts.id;
    const nameOf = (id: string) => (id === me ? this.gmName : this.roster.get(id)?.name);
    const mayTalk = (id: string) => id === me || this.roster.get(id)?.role === 'player';
    // Spectator text has its own audience and never enters ordinary chat.
    if (!mayTalk(msg.from)) return;
    const id = `${msg.from}:${msg.id}`;
    if (this.rolling.has(id) || this.chat.some((it) => it.id === id)) return;
    let to = msg.to;
    if (to !== undefined && (to === msg.from || !mayTalk(to))) return;
    if ((msg.image || msg.file) && !picture) return this.attachments.announce(msg, gmOn);
    const item: ChatItem = { id, at: Date.now(), from: msg.from, name: nameOf(msg.from) ?? '?' };
    if (msg.roll !== undefined) {
      // A roll never follows "To" (GM, 2026-12-17): /r is for everyone, /br for the GM's
      // eyes. Enforced here as well as in the input, so an old page cannot do otherwise.
      to = undefined;
      this.rolling.add(id);
      try {
        const r = await rollDice(msg.roll);
        item.roll = { expr: r.expr, detail: r.detail, total: r.total, ...(msg.blind ? { blind: true } : {}) };
      } catch (e) {
        // Told to the sender only, and not kept.
        if (period !== this.clock.period) return;
        const note: ChatItem = { ...item, to: msg.from, error: true, text: (e as Error).message };
        if (msg.from === me) this.chat = upsert(this.chat, [note]);
        else this.sendItems([note], msg.from);
        this.emit();
        return;
      } finally {
        this.rolling.delete(id);
      }
      item.at = Date.now();
    } else if (picture) {
      await this.attachments.prepare(item, msg, picture, this.saveLog);
      item.at = Date.now();
    } else {
      item.text = msg.text;
    }
    if (period !== this.clock.period || this.phase !== 'in') return;
    if (picture && msg.caption) item.text = msg.caption;
    if (to !== undefined) {
      item.to = to;
      item.toName = nameOf(to);
      // Between two players while the GM reads along (N9): the GM's chat shows it too.
      // Only when both agree: the GM's setting was on when it arrived, and the sender's
      // chat showed the notice when it was sent. Any race then keeps it private.
      if (msg.from !== me && to !== me && gmOn && msg.gmReads) item.gmSees = true;
    }
    // A line the other pages would refuse is never kept or sent: in the history it would take
    // the lines sent along with it, for everyone who joins later.
    const onTheWire: unknown = item;
    if (!validItem(onTheWire)) {
      const note: ChatItem = { id, at: item.at, from: msg.from, name: item.name, to: msg.from, error: true, text: 'That message could not be shown at the table. It was not sent.' };
      if (msg.from === me) this.chat = upsert(this.chat, [note]);
      else this.sendItems([note], msg.from);
      this.emit();
      return;
    }
    this.chat = upsert(this.chat, [item]);
    if (picture) this.attachments.commit(item, picture);
    this.log({ type: 'chat', item });
    this.deliver(item);
    this.emit();
  }

  /** GM: pass a message on to every admitted page that may see it. */
  private deliver(item: ChatItem): void {
    for (const [id, view] of recipients(item, this.roster.values(), this.opts.id)) this.sendItems([view], id);
  }

  /** Live traffic need not wait for history to drain. */
  private sendItems(items: ChatItem[], id: string): void {
    const uuid = this.chatConnection(id);
    if (!uuid) return;
    this.delivery.live(id, uuid, make<ChatMsg>(this.opts.id, { t: 'chat', items, period: this.clock.period }));
  }

  private chatConnection(id: string): string | undefined {
    if (this.phase !== 'in') return;
    if (!this.isGm) return this.seatConnection(id);
    const entry = this.roster.get(id);
    if (entry && !entry.rec) return this.members.connection(id);
  }

  private readonly delivery = new ChatDelivery({
    connection: id => this.chatConnection(id),
    buffered: uuid => this.room.buffered(uuid) ?? 0,
    send: (msg, uuid) => {
      if (!this.room.trySend(msg, uuid)) return false;
      if (this.isGm) this.attachments.offeredTo(msg.items, uuid);
      return true;
    },
    name: id => this.roster.get(id)?.name ?? this.gmName,
    changed: () => this.emit(),
  });
  get delayedHistory() { return this.delivery.delayed; }

  private acknowledge(msg: ChatMsg | TableChatMsg, uuid: string) {
    if (msg.receipt && msg.period > 0) this.room.send(make<ChatAckMsg>(this.opts.id, {
      t: 'chatAck', period: msg.period, receipt: msg.receipt,
    }), uuid);
  }

  /** How this page shows itself; both can change while the table is open. */
  selfName: string;
  selfAvatar: string | undefined;

  /** The large version of this page's own picture, if this browser has it (state/bigPicture.ts). */
  get selfAvatarLarge(): string | undefined {
    return largeFor(this.selfAvatar);
  }

  /** Large pictures of the others, fetched only for tiles drawn big. */
  private readonly pictures = new BigPictures({
    ask: (peerId, key) => {
      const uuid = this.room.peers.get(peerId)?.uuid;
      if (!uuid) return false;
      this.room.send(make<PicGetMsg>(this.opts.id, { t: 'pget', key }), uuid);
      return true;
    },
    piece: (peerId, key, i, n, data) => {
      const uuid = this.room.peers.get(peerId)?.uuid;
      if (uuid) this.room.send(make<PicPartMsg>(this.opts.id, { t: 'ppart', key, i, n, data }), uuid);
    },
    changed: () => this.emit(),
  });

  /** A person's large picture, once it is here and still the one they show. */
  bigPictureOf(peerId: string): string | undefined {
    return this.pictures.of(peerId, this.room.peers.get(peerId)?.pic);
  }

  /** A tile of this person's camera is drawn big, or no longer: their page is told (rtc/room.ts). */
  drawnBig(peerId: string, big: boolean): void {
    this.room.drawnBig(peerId, big);
  }

  /** A tile of this person is drawn bigger than the small picture: fetch the large one (once). */
  wantBigPicture(peerId: string): void {
    this.pictures.want(peerId, this.room.peers.get(peerId)?.pic);
  }

  /**
   * This page's name or picture changed during the session (Settings, or for the GM also
   * Game settings). Everyone sees it at once (GM, 2026-12-17); messages already in the
   * chat keep the old name. A player's new name goes to the GM's page, which decides how
   * it is shown, as it does on joining.
   */
  setProfile(name: string, avatar: string | undefined): void {
    if (!name.trim() || (name === this.selfName && avatar === this.selfAvatar)) return;
    const renamed = name !== this.selfName;
    this.selfName = name;
    this.selfAvatar = avatar;
    this.opts.name = name;
    this.room.setProfile(name, avatar, picOf(avatar));
    if (this.opts.gm) {
      this.gmName = name;
      this.sendRoster();
    } else if (renamed && this.phase === 'in') {
      this.sayHello();
    }
    this.emit();
  }

  private readonly visit = crypto.randomUUID();
  awaitingApproval = false;
  get joinRequests() { return this.members.approvals.requests; }

  decideJoin(request: JoinRequest, allow: boolean) {
    const entry = this.members.approvals.decide(request, allow);
    if (!entry) return;
    this.onHello(entry.hello, entry.uuid);
    this.emit();
  }

  private onHello(msg: HelloMsg, uuid: string) {
    const gm = this.opts.gm;
    if (!gm) return;
    const result = this.members.check(gm.game(), msg, uuid);
    if (!result) return;
    if (!result.ok) {
      this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: result.reason }), uuid);
      return;
    }
    if (this.checking) {
      if (!result.playerId || msg.resume !== this.opts.startedAt) {
        // A seat that is not in that session has answered: the check does not wait for it.
        if (result.playerId) this.notWitnesses.add(result.playerId);
        return;
      }
      this.checkResume(true);
    }
    if (!result.playerId && this.startedAt === null) {
      // A temporary page may have missed End during a disconnect.
      if (msg.resume !== undefined) this.room.send(make<EndMsg>(this.opts.id, {
        t: 'end', startedAt: msg.resume, at: this.clock.closedAt || Date.now(),
      }), uuid);
      return;
    }
    if (msg.guest && !result.rec) {
      const status = this.members.approvals.check(msg, uuid, { id: msg.from, name: result.name, role: result.role }, !!gm.game().approveGuests);
      if (status === 'declined') {
        this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'declined' }), uuid);
        return;
      }
      if (status !== 'in') {
        this.room.send(make<ApprovalMsg>(this.opts.id, { t: 'approval', waiting: true }), uuid);
        if (status === 'new') this.emit();
        return;
      }
    }
    const event = this.members.join(msg, uuid, result);
    this.delivery.advertise(msg.from, uuid, msg.chatReceipts);
    if (event === 'present') return this.sendRoster(uuid);
    if (event === 'rename') {
      if (result.playerId) gm.seen(result.playerId, result.name, this.saveLog);
      this.log({ type: 'rename', id: msg.from, name: result.name, role: result.role });
      this.sendRoster();
      this.emit();
      return;
    }
    if (result.playerId) gm.seen(result.playerId, result.name, this.saveLog);
    this.log({ type: 'join', id: msg.from, name: result.name, role: result.role });
    this.sendRoster();
    if (this.startedAt !== null && !result.rec) {
      if (result.role === 'watch') for (const item of this.commentary) this.sendComment(item, msg.from);
      this.delivery.history(msg.from, uuid, historyPackets(this.opts.id, this.opts.id, msg.from, this.startedAt, this.chat));
    }
    this.emit();
  }

  /** To the GM only: the key must not reach the other players. */
  private sayHello(): void {
    const gm = this.gmUuid;
    if (!gm) return;
    this.room.send(make<HelloMsg>(this.opts.id, {
      t: 'hello', visit: this.opts.guest ? this.visit : undefined, key: this.opts.key ?? '', name: this.selfName, guest: this.opts.guest, chatReceipts: true,
      ...(this.opts.rec && { show: this.opts.rec.show, who: this.opts.rec.who }),
      ...(this.startedAt !== null ? { resume: this.startedAt } : {}),
    }), gm);
  }

  // --- ☕ Away, the bell, GM mutes (N5) ---

  /**
   * How many times the GM's bell rang on this page. The table plays the sound when it goes
   * up; a number rather than an event, so a test can count it and a render cannot lose it.
   */
  rang = 0;
  /** Whether the last ring was for everyone (true) or for this page only (false). */
  rangAll = false;
  /** How many times the GM turned this page's microphone off; the table acts when it goes up. */
  mutedByGm = 0;
  cameraStoppedByGm = 0;

  /**
   * GM: ring the bell for one person (by stream ID), or for everyone. The GM's own page
   * rings too, so the GM hears what was sent.
   */
  ring(id?: string): void {
    if (!this.opts.gm) return;
    const msg = make<RingMsg>(this.opts.id, id ? { t: 'ring' } : { t: 'ring', all: true });
    if (id) {
      const uuid = this.members.connection(id);
      if (!uuid) return;
      this.room.send(msg, uuid);
    } else {
      this.room.send(msg);
    }
    this.rangAll = !id;
    this.rang++;
    this.emit();
  }

  /** GM: "Break's over": a chat line from the GM, through the chat like any other, and the bell for everyone. */
  callEveryoneBack(): void {
    if (!this.opts.gm) return;
    this.say({ kind: 'text', text: BELL_TEXT });
    this.ring();
  }

  /** GM: turn one person's microphone off. Their page does it, and they can turn it on again. */
  mute(id: string): void {
    if (!this.opts.gm || this.roster.get(id)?.role !== 'player') return;
    const uuid = this.members.connection(id);
    if (uuid) this.room.send(make<MuteMsg>(this.opts.id, { t: 'mute' }), uuid);
  }

  stopCamera(id: string): void {
    if (!this.isGm || this.roster.get(id)?.role !== 'player') return;
    const uuid = this.chatConnection(id);
    if (uuid) this.room.send(make<MuteMsg>(this.opts.id, {t:'cameraOff'}), uuid);
  }

  // --- GM actions ---

  /** Kick the current connection. The personal invitation remains valid. */
  remove(id: string): void {
    if (!this.opts.gm) return;
    if (this.roster.has(id)) this.room.relay?.stop();
    const who = this.roster.get(id);
    if (who) this.log({ type: 'remove', id, name: who.name, role: who.role });
    const uuid = this.members.remove(id, true);
    if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'removed' }), uuid);
    this.sendRoster();
    this.emit();
  }

  /** Keep visible scrollback on this page. Only the new period can be replayed. */
  private divider(boundary: 'start' | 'end', at: number): void {
    this.feed.reset();
    this.archivePeriod = undefined;
    this.earlier = [...this.chatView(), { id: `boundary:${boundary}:${at}`, boundary, at, name: '', from: '' }];
    this.commentary = [];
    this.chat = [];
    this.awaitingEcho.clear();
    this.unconfirmedChat = '';
    this.delivery.reset();
    this.attachments.divider();
    this.peerHistory.clear();
    this.sentPresence.clear();
  }

  start(): void {
    if (!this.opts.gm || this.phase !== 'in' || this.checking || this.startedAt !== null) return;
    const now = Math.max(Date.now(), this.clock.closed + 1);
    this.divider('start', now);
    this.clock.begin(now, now);
    this.saveLog = savesLog(this.opts.gm.game());
    this.log({ type: 'start', game: this.opts.gm.game().name });
    for (const entry of this.roster.values()) {
      this.log({ type: 'join', id: entry.id, name: entry.name, role: entry.role });
    }
    this.sendRoster();
    this.emit();
  }

  /** GM, while checking: the seats that said hello without having been in the session to resume. */
  private readonly notWitnesses = new Set<string>();

  /** Only a currently valid permanent invitation can witness continued play. */
  private checkResume(witness: boolean): void {
    const { gm, startedAt, lastSeen } = this.opts;
    if (!gm || startedAt === undefined || lastSeen === undefined || !this.checking) return;
    this.checking = false;
    this.clock.begin(startedAt, Date.now());
    this.saveLog = this.opts.saveLog ?? savesLog(gm.game());
    if (witness && Date.now() - lastSeen < GM_AWAY_MS) {
      this.chat = this.opts.history ?? [];
      this.boardState = this.opts.board ?? false;
      this.log({ type: 'resume', game: gm.game().name, lastSeen });
    } else {
      this.log({ type: 'end', game: gm.game().name });
      this.clock.finish(Math.min(Date.now(), lastSeen + EMPTY_MS));
      this.saveLog = false;
    }
    this.emit();
  }

  private finishPlay(at: number): void {
    this.room.relay?.stop();
    this.relayOffer = undefined;
    this.capture?.end();
    this.speech(new Set());
    if (this.startedAt === null) return;
    if (this.screenOn) this.log({ type: 'share', on: false });
    if (this.musicOn) this.log({ type: 'music', version: 2, action: 'end' });
    if (this.boardOn) this.log({ type: 'board', on: false });
    this.screenOn = this.boardState = this.gmWarning = false;
    this.readingBoard = undefined;
    this.boardLoad = null;
    this.clearMusic();
    this.layer = emptyLayer();
    this.boardHost.reset();
    this.boardClient.reset();
    if (this.opts.gm) this.log({ type: 'end', game: this.opts.gm.game().name });
    this.divider('end', at);
    this.clock.finish(at);
    for (const { uuid } of this.members.approvals.waiting) {
      this.room.send(make<ApprovalMsg>(this.opts.id, { t: 'approval', waiting: false }), uuid);
    }
    this.members.endPlay();
    this.awaitingApproval = false;
    this.saveLog = false;
    this.noLog = true;
    if (this.opts.guest || this.opts.watch) {
      this.room.setAdmitted?.(false);
      void this.close();
    } else this.syncScreen();
    this.emit();
  }

  /**
   * GM: carry on with the session another device handed over. A session of this page's
   * own stops here without an End to the table, so only its log is closed.
   */
  private carryOn(state: string): boolean {
    const gm = this.opts.gm;
    const startedAt = gm?.takeOver?.(state) ?? null;
    if (!gm || startedAt === null) return false;
    if (this.startedAt !== startedAt) this.log({ type: 'end', game: gm.game().name });
    return true;
  }

  /** End play but keep the GM and permanent seats at the table. */
  async end(): Promise<void> {
    if (!this.opts.gm || this.startedAt === null) return;
    const at = Date.now();
    const stopScreen = this.screenOn || !!this.room.localScreen;
    const stopMusic = this.musicOn || !!this.room.localMusic;
    const end = make<EndMsg>(this.opts.id, { t: 'end', at, startedAt: this.startedAt });
    const targets = [...this.roster.keys()].map(id => this.members.connection(id));
    this.finishPlay(at);
    for (const uuid of targets) if (uuid) this.room.send(end, uuid);
    this.sendRoster();
    await Promise.all([stopScreen && this.room.stopScreen(), stopMusic && this.room.stopMusic()]);
  }

  /** Leave the call. A transport disconnect alone never announces End. */
  async close(): Promise<void> {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.dispose();
    this.emit();
    await this.room.leave();
  }

  dispose(): void {
    this.room.relay?.stop();
    this.capture?.end();
    this.speech(new Set());
    this.delivery.reset();
    this.legacy.stop();
    this.copies?.stop();
    this.backup?.stop();
    this.backupHost?.stop();
    this.seatsOffline?.stop();
    this.peerHistory.clear();
    this.attachments.stop();
  }

  private reject(reason: 'removed' | 'denied' | 'declined'): void {
    this.phase = reason;
    this.dispose();
    void this.room.leave();
    this.emit();
  }

  /** The game changed in Game settings: people whose link no longer holds are put out. */
  recheck(): void {
    const gm = this.opts.gm;
    if (!gm) return;
    const game = gm.game();
    const waiting = this.members.approvals.waiting;
    for (const { hello, uuid } of waiting) this.onHello(hello, uuid);
    let changed = waiting.length !== this.members.approvals.waiting.length;
    for (const id of this.roster.keys()) {
      if (this.members.stillInvited(id, game)) continue;
      this.room.relay?.stop();
      const uuid = this.members.remove(id);
      if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'link' }), uuid);
      changed = true;
    }
    const last = this.lastBroadcast;
    if (changed || !last || last.rules !== game.access?.rules || last.settings !== JSON.stringify(rosterSettings(game, this.saveLog))) {
      this.sendRoster();
      this.emit();
    }
  }

  // --- internals ---


  private readonly feed = new ArchiveFeed((id, uuid, line) => {
    if (!this.opts.gm || this.seatConnection(id) !== uuid
      || (this.room.buffered(uuid) ?? 0) > 128_000) return false;
    return this.room.trySend(make(this.opts.id, { t: 'archive', line }), uuid);
  });

  private readonly talking = new Set<string>();

  /** One observer for all tracks. The active-speaker tile can only show one of them. */
  speech(active: ReadonlySet<string>): void {
    if (!this.opts.gm || !this.logSaved) return;
    for (const id of this.talking) {
      if (active.has(id)) continue;
      this.talking.delete(id);
      this.log({ type: 'speech', id, on: false });
    }
    for (const id of active) {
      if (this.talking.has(id) || (id !== this.opts.id && this.roster.get(id)?.role !== 'player')) continue;
      this.talking.add(id);
      this.log({ type: 'speech', id, on: true });
    }
  }

  private log(event: LogEvent): void {
    // With "Save full game log" off, nothing at all is written (N3): "off" must mean off,
    // or the folder would still hold private messages.
    if (this.startedAt === null || !this.logSaved) return;
    const line = recordLine(this.startedAt, 'role' in event || event.type === 'speech' ? event.id : this.opts.id, event);
    if (this.opts.gm) {
      this.opts.gm.log(this.startedAt, event, line);
      if (event.type !== 'spectators') this.feed.append(forSeat(line, this.opts.id));
    } else if (this.archivePeriod === this.startedAt) this.archive?.save(line);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private applySettings(msg: RosterSettings) {
    this.enforcedTheme = msg.theme;
    this.customTheme = msg.custom;
    this.bigAvatars = !!msg.big;
    this.quality = msg.quality ?? 'auto';
    this.room.audioQuality = audioQuality(msg.audioQuality);
    this.room.priority = priority(msg.priority);
    this.recQuality = msg.recCall ? 'call' : msg.recQuality ?? 'best';
    this.showPrivate = !!msg.showPrivate;
    this.noLog = !!msg.noLog;
    this.spectatorLog = !!msg.logSpectators;
  }

  private sendRoster(uuid?: string): void {
    if (!this.opts.gm || this.checking || this.phase !== 'in') return;
    const game = this.opts.gm.game();
    const settings = rosterSettings(game, this.saveLog);
    this.applySettings(settings);
    this.applyCaps();
    const roster = make<RosterMsg>(this.opts.id, {
      t: 'roster', chatReceipts: true, startedAt: this.startedAt, closed: this.clock.closed, closedAt: this.clock.closedAt, gmName: this.gmName, people: [...this.roster.values()],
      ...(this.screenOn && this.room.localScreenId ? { screen: true, screenFeed: this.room.localScreenId } : {}),
      ...(this.boardHidden ? { boardHidden: true as const } : {}),
      ...(this.boardLive ? { board: true as const, boardId: this.boardId, ink:this.layer.scene ? this.ink : '' } : {}),
      ...(this.musicOn && this.room.localMusicId ? { music: true as const, musicFeed: this.room.localMusicId, ...this.tracks?.announcement } : {}),
      ...settings,
    });
    // Waiting links receive no information about the people at an idle table.
    for (const id of this.roster.keys()) {
      const target = this.members.connection(id);
      if (target && (!uuid || uuid === target)) {
        const relay = this.room.relay;
        this.room.send(relay?.publishing && this.seatConnection(id) === target ? {...roster,relay:relay.channel} : roster, target);
      }
    }
    // Never broadcast the offline directory or include invitation keys.
    const seats = this.seats();
    const rules = game.access?.rules;
    // A reply to a single reconnect does not update the other participants.
    if (!uuid) this.lastBroadcast = { settings: JSON.stringify(settings), rules };
    const directory = make<SeatsMsg>(this.opts.id, { t: 'seats', seats });
    for (const seat of seats) {
      if (!seat.uuid || (uuid && uuid !== seat.uuid)) continue;
      this.room.send(directory, seat.uuid);
      if (this.logSaved) this.feed.follow(seat.id, seat.uuid);
      const sent = this.sentRules.get(seat.uuid);
      if (rules && (!sent || sent.rules !== rules || Date.now() - sent.at > 30_000)) {
        for (let i = 0; i < rules.length; i += 24) {
          this.room.send(make<AccessMsg>(this.opts.id, { t: 'rules', rules: rules.slice(i, i + 24) }), seat.uuid);
        }
        this.sentRules.set(seat.uuid, { at: Date.now(), rules });
      }
    }
  }

  /** GM: someone on the roster is no longer connected. */
  private prune(): void {
    const left = this.members.prune();
    for (const { id, name, role } of left) this.log({ type: 'leave', id, name, role });
    if (left.length) this.sendRoster();
  }

  /** Use only authenticated permanent connections when there is no GM roster. */
  private syncPermanentPeers(): void {
    const seats = this.seatsOffline;
    if (!seats?.ready || this.gmPresent || (this.phase !== 'in' && this.phase !== 'waiting')) return;
    this.phase = 'in';
    this.roster.set(this.opts.id, { id: this.opts.id, name: this.selfName, role: 'player' });
    for (const [id, entry] of this.roster) {
      if (id === this.opts.id || entry.guest) continue;
      if (!this.room.peers.has(id) || seats.revoked(id) || !seats.peers.has(id)) this.roster.delete(id);
    }
    for (const [id, peer] of seats.peers) {
      if (this.room.peers.get(id)?.uuid === peer.uuid) this.roster.set(id, { id, role: 'player', name: peer.name });
    }
    this.openFiles();
    this.emit();
  }

  private presence(now: number): void {
    if (!this.isPermanentPlayer || this.phase !== 'in' || this.gmPresent) return;
    for (const { id } of this.roster.values()) {
      const uuid = this.seatConnection(id);
      if (!uuid || now - (this.sentPresence.get(uuid) ?? 0) < 3_000) continue;
      this.sentPresence.set(uuid, now);
      this.room.send(make<PresenceMsg>(this.opts.id, {
        t: 'presence', chatReceipts: true, name: this.selfName, ...this.clock.state,
      }), uuid);
    }
  }

  private hearPresence(msg: PresenceMsg, uuid: string): void {
    if (this.gmPresent || !this.isPermanentPlayer || this.seatConnection(msg.from) !== uuid) return;
    this.delivery.advertise(msg.from, uuid, msg.chatReceipts);
    const now = Date.now();
    const previous = this.startedAt;
    this.checking = false;
    const member = this.roster.get(msg.from);
    if (member) member.name = msg.name;
    if (previous !== null && msg.closed >= previous) this.finishPlay(now);
    this.clock.closed = Math.max(this.clock.closed, msg.closed);
    if (msg.startedAt !== null && msg.startedAt > this.clock.closed && now - msg.gmAt < GM_AWAY_MS) {
      if (msg.startedAt > (this.startedAt ?? 0)) {
        if (this.startedAt !== null) this.finishPlay(now);
        if (this.chat.length || this.earlier.length) this.divider('start', msg.startedAt);
        this.clock.begin(msg.startedAt, Math.min(now, msg.gmAt));
      } else if (msg.startedAt === this.startedAt) {
        this.clock.gmAt = Math.max(this.clock.gmAt, Math.min(now, msg.gmAt));
      }
    }
    if (previous !== this.startedAt) this.sentPresence.clear();
    // Never replay between-session conversation. Wait for a matching session ID.
    if (this.startedAt !== null && this.startedAt === msg.startedAt) this.shareHistory(msg.from, uuid);
    this.clock.remember(now);
    this.emit();
  }

  private tick(): void {
    this.ticks++;
    if (this.room.relay && !this.isGm && this.room.relay.state !== 'direct') {
      if (!this.canRelay) this.room.relay.stop();
      else if (this.room.relay.receiving) this.ackRelay();
    }
    const now = Date.now();
    if (this.ticks === 1) {
      this.checkSince = now;
      if (this.seatsOffline) void this.prepareSeat();
    }
    if (this.checking && now - this.checkSince >= CHECK_MS) {
      // Ending here ends the session for everyone, so a seat that is at the table gets time to
      // prove itself and say that play went on. An empty table is settled at once.
      const unheard = this.opts.gm?.game().players.some(pl => this.room.peers.has(pl.id) && !this.notWitnesses.has(pl.id));
      if (this.isGm) {
        if (!unheard || now - this.checkSince >= CHECK_MOST_MS) this.checkResume(false);
      } else if (this.seatsOffline?.ready && !this.gmPresent) {
        this.checking = false;
        this.emit();
      }
    }
    this.gmCheck?.tick(this.gmClaim);
    this.seatsOffline?.tick([...this.room.peers.keys()].filter(id => id.startsWith('p_')));
    if (this.awaitingEcho.size) this.checkEchoes(now);
    this.openFiles();
    this.copies?.tick();
    this.backup?.tick();
    this.backupHost?.tick();
    this.capture?.tick();
    if (this.opts.gm) {
      if (this.ticks % 2 === 0) this.sendRoster();
      return;
    }
    // Every page says hello again now and then. A temporary link is checked again and learns of
    // an End it missed; a seat the GM's page lost sight of for a moment gets back on the roster.
    this.greetGm(this.ticks % 5 === 0);
    if (this.phase === 'in') {
      const regular = this.isPermanentPlayer || [...this.roster.values()].some(e =>
        e.role === 'player' && !e.guest && this.connected(e.id));
      const status = this.clock.observe(now, this.admittedByGm, regular);
      if (status === 'end') this.finishPlay(now);
      if (this.gmWarning !== (status === 'warn')) {
        this.gmWarning = status === 'warn';
        this.emit();
      }
      this.presence(now);
    }
    this.askBoard();
    this.syncScreen();
  }

  private receive(msg: Msg, uuid: string): void {
    // Large pictures go peer to peer, between any two pages (the small one does too); the
    // room has checked that the message came over the sender's own connection.
    if (msg.t === 'pget') return void this.pictures.serve(msg.from, msg.key, this.selfAvatar, uuid);
    if (msg.t === 'ppart') return this.pictures.take(msg.from, msg.key, msg.i, msg.n, msg.data);
    if (msg.t === 'gmProof') return void this.gmCheck?.receive(msg, uuid).catch(() => undefined);
    if (msg.t === 'rules' || msg.t === 'challenge' || msg.t === 'proof') {
      if (msg.t === 'challenge' && this.isGm) void this.proveGm(msg.from, msg.nonce, uuid).catch(() => undefined);
      else if (this.seatsOffline) void this.seatsOffline.receive(msg, uuid).catch(() => undefined);
      return;
    }
    if (msg.t === 'presence') return this.hearPresence(msg, uuid);
    if (msg.t === 'spectators') { this.hearComment(msg, uuid); return; }
    if (msg.t === 'chatAck') {
      if (msg.period === this.startedAt && this.chatConnection(msg.from) === uuid) this.delivery.confirm(msg, uuid);
      return;
    }
    if (msg.t === 'tableChat') return this.hearTableChat(msg, uuid);
    if (msg.t === 'capture') {
      if (this.seatConnection(msg.from) === uuid) this.capture?.receive(msg.from, msg);
      return;
    }
    if (msg.t === 'backup' || msg.t === 'copy') {
      if (!this.hasFiles || this.seatConnection(msg.from) !== uuid) return;
      // Each side checks who it listens to: a player's page the GM it proved, the GM's page a seat of the game.
      if (msg.t === 'backup') return (this.backup ?? this.backupHost)?.receive(msg.from, msg);
      if (msg.op === 'offer' && !this.filesReachable && !this.waitingForStorage) {
        this.waitingForStorage = true;
        this.emit();
      }
      return this.copies?.receive(msg);
    }
    if (this.isGm) return this.receiveAsGm(msg, uuid);
    if (msg.from === this.opts.gmId && this.gmUuid === uuid) this.receiveFromGm(msg, uuid);
  }

  /** The GM's page answers a page that asks whether this really is the GM (see GmCheck). */
  private async proveGm(asker: string, nonce: string, uuid: string): Promise<void> {
    const game = this.opts.gm!.game();
    if (!game.access) return;
    const signature = await signGm(game.access.privateKey, this.opts.room, this.opts.id, asker, nonce);
    this.room.send(make<GmProofMsg>(this.opts.id, { t: 'gmProof', nonce, signature }), uuid);
  }

  private receiveAsGm(msg: Msg, uuid: string) {
    if (msg.t === 'hello') return this.onHello(msg, uuid);
    if (this.members.connection(msg.from) !== uuid) return;
    if (msg.t === 'trackGet') return this.tracks?.sync(uuid);
    if (msg.t === 'deleteChat') {
      if (msg.period === this.clock.period && this.chatConnection(msg.from) === uuid) this.erase(msg.id, msg.from);
      return;
    }
    if (msg.t === 'say') {
      if (msg.period !== this.clock.period) return;
      return void this.accept(msg);
    }
    if (msg.t === 'part') {
      const upload = this.attachments.takeUpload(msg, uuid);
      if (upload) void this.accept(upload.msg, upload.blob, upload.gmOn);
      return;
    }
    if (msg.t === 'get') return void this.attachments.serve(msg, uuid);
    if (msg.t === 'freq') return this.legacy.serve(msg, uuid);
    if (msg.t === 'relay') {
      if (this.room.relay?.publishing && msg.channel === this.room.relay.channel && this.seatConnection(msg.from) === uuid)
        this.room.usingRelay(uuid,msg.ready);
      return;
    }
    if (msg.t === 'mark') {
      if (this.canAnnotate && msg.scene === this.layer.scene && this.seatConnection(msg.from) === uuid
        && this.boardHost.viewers().includes(uuid)) this.acceptMark(msg.from,msg.edit);
      return;
    }
    if (msg.t === 'mget') {
      if (features.boardAnnotations && this.boardLive && this.boardHost.viewers().includes(uuid)) this.sendMarks(uuid);
      return;
    }
    if (msg.t === 'boardAck') {
      this.boardHost.ack(msg.from, uuid, msg.id);
      return;
    }
    if (msg.t === 'bget') {
      // Anyone let in may watch the board (spectators and recording pages too), on the connection they were let in on.
      if (this.boardLive) {
        this.boardHost.subscribe(msg.from, uuid);
        if (features.boardAnnotations && this.layer.scene)
          this.sendMarks(uuid);
      }
      return;
    }
  }

  private applyRoster(msg: RosterMsg, uuid: string) {
    if (this.phase !== 'waiting' && this.phase !== 'in') return;
    const admitted = msg.people.some(e => e.id === this.opts.id);
    if (!admitted) {
      if (this.phase === 'in' && this.rosterUuid === uuid) {
        if (!this.isPermanentPlayer && msg.startedAt === null) return void this.close();
        this.phase = 'waiting';
        this.emit();
      }
      return;
    }
    if (!this.isPermanentPlayer && msg.startedAt === null) return;
    this.awaitingApproval = false;
    if (this.rosterUuid !== uuid) this.directory = [];
    const wasIn = this.phase === 'in';
    const wasChecking = this.checking;
    const old = this.startedAt;
    // A late roster on the same connection cannot undo a newer Start or End.
    if (this.rosterUuid === uuid) {
      const closed = msg.closed ?? 0;
      if (closed < this.clock.closed || (msg.startedAt !== null && msg.startedAt <= this.clock.closed)) return;
      if (old !== null && (msg.startedAt ?? closed) < old) return;
    }
    if (old !== null && old !== msg.startedAt) {
      this.finishPlay(msg.closedAt || Date.now());
      if (!this.isPermanentPlayer) return;
    }
    // A live GM defines the idle chat period, including after a browser change.
    this.clock.closed = msg.closed ?? 0;
    if (msg.startedAt !== null && msg.startedAt !== old) {
      if (wasIn && (!wasChecking || this.chat.length)) this.divider('start', msg.startedAt);
      this.clock.begin(msg.startedAt, Date.now());
    }
    if (this.rosterUuid !== uuid || msg.relay !== this.relayOffer) this.room.relay?.stop();
    this.relayOffer = msg.relay;
    this.rosterUuid = uuid;
    this.delivery.advertise(msg.from, uuid, msg.chatReceipts);
    this.checking = this.gmWarning = false;
    this.clock.gmAt = Date.now();
    this.clock.remember(Date.now());
    this.gmName = msg.gmName;
    this.screenOn = !!msg.screen;
    this.musicOn = !!msg.music;
    this.feeds = { screen: msg.screenFeed, music: msg.musicFeed };
    const board = !!msg.board;
    if (this.boardLive && (!board || this.boardId !== msg.boardId)) {
      this.boardClient.reset();
      this.boardAsked = null;
      this.inkReceiver = new InkReceiver();
      this.layer = emptyLayer();
      this.ink = '';
    }
    this.boardId = msg.boardId;
    this.boardState = msg.boardHidden ? 'hidden' : board;
    this.applySettings(msg);
    this.archivePeriod = !msg.noLog && msg.startedAt !== null ? msg.startedAt : undefined;
    this.roster.clear();
    for (const e of msg.people) this.roster.set(e.id, e);
    this.applyCaps();
    this.phase = 'in';
    if (this.opts.guest || this.opts.watch) this.room.setAdmitted?.(true);
    if (this.isPermanentPlayer && this.startedAt !== null) this.shareHistory(msg.from, uuid);
    this.tracks?.follow(msg, uuid);
    this.openFiles();
    this.syncScreen();
    this.askBoard();
    // Recover a missed layer even when the map itself already arrived.
    if (features.boardAnnotations && board && this.boardWanted && msg.ink !== undefined && msg.ink !== this.ink)
      this.room.send(make<InkRequest>(this.opts.id, {t:'mget'}), uuid);
    this.emit();
  }

  private receiveFromGm(msg: Msg, uuid: string) {
    if (msg.t === 'approval') {
      if (!this.opts.guest) return;
      if (this.phase === 'in' && msg.waiting && this.rosterUuid !== uuid) {
        this.phase = 'waiting';
        this.room.setAdmitted?.(false);
      }
      if (this.phase === 'waiting' && this.awaitingApproval !== msg.waiting) {
        this.awaitingApproval = msg.waiting;
        this.emit();
      }
      return;
    }
    if (msg.t === 'roster') return this.applyRoster(msg, uuid);
    if (msg.t === 'feed') return this.room.vouchFeed(msg.kind, msg.token);
    if (msg.t === 'denied') return this.reject(msg.reason === 'link' ? 'denied' : msg.reason);
    if (msg.t === 'end') {
      if (msg.startedAt === this.startedAt) this.finishPlay(msg.at);
      return;
    }
    if (this.phase !== 'in' || uuid !== this.rosterUuid) return;
    if (msg.t === 'track') return this.tracks?.receive(msg);
    if (msg.t === 'archive') {
      if (this.archive &&
          msg.line.period === this.startedAt && this.archivePeriod === this.startedAt && this.logSaved) {
        this.archive.save(forSeat(msg.line, msg.from));
      }
    } else if (msg.t === 'seats') {
      if (!this.isPermanentPlayer) return;
      this.directory = msg.seats;
      this.emit();
    } else if (msg.t === 'fres' || msg.t === 'fpart') {
      this.legacy.receive(msg, uuid);
    } else if (msg.t === 'marks') {
      if (!features.boardAnnotations || !this.boardLive) return;
      const layer = this.inkReceiver.take(msg);
      if (!layer) return;
      this.ink = msg.ink;
      this.layer = layer;
      this.emit();
    } else if (msg.t === 'board' || msg.t === 'bview') {
      // Only from the GM page that let this page in, and only while it shows the board.
      if (!this.boardLive) return;
      if (msg.t === 'board') {
        if (this.boardClient.take(msg)) this.room.send(make<BoardAckMsg>(this.opts.id, { t: 'boardAck', id: msg.id }), uuid);
      } else this.boardClient.takeView({ x: msg.x, y: msg.y, w: msg.w, h: msg.h });
    } else if (msg.t === 'chat') {
      if (msg.period !== this.clock.period) return;
      for (const item of msg.items) if (item.deleted) this.attachments.clear(item.id);
      this.chat = upsert(this.chat, msg.items);
      this.received(msg.items);
      this.acknowledge(msg, uuid);
      this.emit();
    } else if (msg.t === 'part' || msg.t === 'gone') {
      this.attachments.receive(msg, uuid);
    } else if (msg.t === 'ring' || msg.t === 'mute' || msg.t === 'cameraOff') {
      // Only the GM page that let this page in may ring it or mute it: the connection the
      // roster came over (the room already checks that "from" matches the connection).
      if (msg.t === 'ring') {
        this.rangAll = msg.all === true;
        this.rang++;
      } else if (!this.opts.watch) {
        if (msg.t === 'cameraOff') this.cameraStoppedByGm++;
        else this.mutedByGm++;
      }
      this.emit();
    }
  }
}
