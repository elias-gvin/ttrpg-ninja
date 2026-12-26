import { BoardSaves } from '../src/state/boardSaves';
// Loaded only by isolated.mjs. Use real UI components without joining an external room.
import { createRoot } from 'react-dom/client';
import Board from '../src/ui/Board';
import { CaptureControls } from '../src/ui/CaptureControls';
import { Files, PlayerFileSettings } from '../src/ui/Files';
import { parse } from '../src/protocol/messages';
import { Chat } from '../src/ui/Chat';
import { Recorder } from '../src/ui/Recorder';
import { Tile } from '../src/ui/Tile';
import { parseLink } from '../src/protocol/link';
import { newGame, newPlayer, playerLink } from '../src/state/game';
import { Store } from '../src/state/store';
import { Session } from '../src/state/session';
import { Room } from '../src/rtc/room';
import { savePrefs } from '../src/state/prefs';
import { applyTheme, enforceTheme } from '../src/ui/theme';

document.querySelector('#root').hidden = true;
const holder = document.createElement('div');
holder.style = 'position:fixed;inset:0;z-index:50000;background:black';
document.body.appendChild(holder);
const root = createRoot(holder);

window.compactTile = () => root.render(
  <div className="slot" style={{ position: 'absolute', width: 160, height: 90, left: 10, bottom: 10 }}>
    <Tile id="guest" name="Guest" stream={null} mic={false} cam={false} away
      onVolume={() => {}} onMute={() => {}} onStopCamera={() => {}} onRemove={() => {}} />
  </div>
);

import { emptyLayer, InkHistory } from '../src/state/marks';
import { BoardClient } from '../src/state/board';
window.deviceTheme = theme => { savePrefs({ theme }); applyTheme(); };
window.tableTheme = enforceTheme;

function savedBoard(on) {
  const scene = JSON.parse(window.saved);
  return { k: 'els', full: true, els: scene.elements,
    bg: '#fff3bf', grid: { gridModeEnabled: on, gridSize: 24, gridStep: 4 } };
}

window.viewer = (role) => {
  const boardClient = new BoardClient();
  for (const file of Object.values(JSON.parse(window.saved).files)) {
    boardClient.take({ id: 'file', i: 0, n: 1, data: JSON.stringify({ k: 'file', file }) });
  }
  window.sendGrid = on => boardClient.take({ id: 'm', i: 0, n: 1, data: JSON.stringify(savedBoard(on)) });
  window.sendGrid(true);
  const history = new InkHistory();
  let notify;
  const session = window.inkSession = {
    boardClient, wantBoard() {}, isGm:false, role, author:'a', layer:emptyLayer('test'), canAnnotate:role==='player',
    subscribe(fn) { notify = fn; return () => {}; },
    annotate(edit) { this.layer = history.apply(this.layer,edit,'a'); notify(); },
  };
  root.render(<Board key={role} session={session} follow={role === 'rec' ? 'always' : undefined} />);
};

window.recordBoard = () => {
  Room.prototype.join = async function () {
    this.peers.set('gm', { id: 'gm', uuid: 'uid', name: 'GM', stream: new MediaStream() });
    this.onMessage({ t: 'roster', closed: 0, from: 'gm', startedAt: 1, gmName: 'GM', board: true,
      people: [{ id: 'rec', role: 'watch', name: 'OBS', rec: true }] }, 'uid');
    const send = (payload, id) => this.onMessage({
      t: 'board', from: 'gm', id, i: 0, n: 1, data: JSON.stringify(payload),
    }, 'uid');
    for (const file of Object.values(JSON.parse(window.saved).files)) send({ k: 'file', file }, 'file');
    send(savedBoard(false), 'scene');
  };
  root.render(<Recorder id="rec" link={{ room: 'test', gm: 'gm' }} rec={{ show: 'screen', names: false, sound: false }} />);
};

const map = document.createElement('canvas');
map.width = 220;
map.height = 130;
const mapContext = map.getContext('2d');
mapContext.fillStyle = '#0057a5';
mapContext.fillRect(0, 0, 220, 130);
mapContext.fillStyle = '#fedb01';
mapContext.fillRect(20, 20, 160, 90);
const mapFile = { id: 'mapFile', mimeType: 'image/png', dataURL: map.toDataURL(), created: 1 };
window.originalMap = mapFile.dataURL;
window.sceneReports = 0;
window.boardWrites = 0;

const board = {
  boardSaves: new BoardSaves('isolated', text => board.saveBoardFile(text)),
  layer: new InkHistory().apply(emptyLayer('map'), {
    add: { points: [[26, 125], [188, 125]], color: '#2519bd', width: 8, token: 'map-mark' },
  }, 'player'),
  boardOn: true,
  setBoardReady(ready) { window.boardReady = ready; },
  isGm: true,
  log() {},
  boardHost: { setScene() { window.sceneReports++; }, setView() {} },
  subscribe: () => () => {},
  finishBoardLoad() { this.boardLoad = null; },
  boardLoad: {
    seq: 1, name: 'map.excalidraw',
    text: JSON.stringify({ type: 'excalidraw', version: 2, elements: [
      { type: 'image', id: 'map', x: 10, y: 20, width: 220, height: 130, version: 10,
        fileId: mapFile.id, scale: [1, 1], status: 'saved' },
    ], appState: {}, files: { [mapFile.id]: mapFile } }),
  },
  loadBoardFile: async () => window.saved ?? null,
  saveBoardFile: async text => {
    if (window.diskFull) throw new Error('disk full');
    window.boardWrites++;
    window.saved = text;
  },
};
// Observe the browser recording source before encoding it into clips.
window.setBoardHidden = hidden => { board.boardHidden = hidden; };
window.boardVideo = document.createElement('video');
window.boardVideo.muted = true;
const boardCapture = {
  includeShared: true,
  clips: [],
  load() {},
  setBoard(stream) {
    window.boardVideo.srcObject = stream ?? null;
    if (stream) void window.boardVideo.play();
  },
};
window.mountBoard = (on, record = false) => root.render(on ? <>
  <Board session={board} />
  {record && <CaptureControls capture={boardCapture} session={board} active />}
</> : null);

window.boardColors = source => {
  const canvas = document.createElement('canvas');
  canvas.width = source.videoWidth ?? source.width;
  canvas.height = source.videoHeight ?? source.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0);
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  // Screenshots must match the source. Video frames can round during YUV conversion.
  const tolerance = source.videoWidth ? 10 : 1;
  let yellow = 0, blue = 0, light = 0, dark = 0, ink = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    if (Math.max(Math.abs(r - 254), Math.abs(g - 219), Math.abs(b - 1)) <= tolerance) yellow++;
    if (Math.max(r, Math.abs(g - 87), Math.abs(b - 165)) <= tolerance) blue++;
    if (r + g + b > 650) light++;
    if (r + g + b < 160) dark++;
    if (Math.abs(r - 37) < 14 && Math.abs(g - 25) < 14 && Math.abs(b - 189) < 14) ink++;
  }
  return { yellow, blue, light, dark, ink };
};

window.calls = [];
window.showChat = (present, open = true) => {
  const session = {
    isGm: true, gmId: 'gm', phase: 'in', canSay: true, canAskGm: true, chatView: () => [], delayedHistory: new Map(),
    watchers: () => 0,
    chatPeople: () => present ? [{ id: 'a', name: 'Ann' }] : [],
    say: (draft, to) => window.calls.push({ draft, to }),
    sayFile: (_, name, to, caption) => window.calls.push({name, to, caption}),
  };
  root.render(<Chat open={open} session={session} me="gm" watch={false} />);
};

// Replace only transport. Session still handles admission, the directory, and file transfers.
window.fileTable = async (game = { ...newGame('Files'), players: [newPlayer('Ann'), newPlayer('Bob')] }, noGM = false) => {
  const members = new Map();
  const links = new Map();
  window.rtcParts = 0;
  window.rtcReady = () => [...links.values()].every(m => m.channel.readyState === 'open');
  window.closeRTC = () => links.forEach(m => m.pc.close());
  const base = { room: game.room, password: game.password };
  function connect(opts) {
    const session = new Session({ ...base, ...opts });
    const room = session.room;
    const peer = { id: opts.id, name: opts.name, uuid: crypto.randomUUID(), stream: new MediaStream() };
    room.status = 'connected';
    room.buffered = uuid => links.get(peer.uuid + uuid)?.channel.bufferedAmount ?? 0;
    room.send = room.trySend = (msg, uuid) => {
      for (const other of members.values()) {
        if (other.room === room || (uuid && uuid !== other.peer.uuid)) continue;
        const link = links.get(peer.uuid + other.peer.uuid);
        if (link) {
          if (link.channel.readyState !== 'open') return false;
          link.channel.send(JSON.stringify(msg));
          continue;
        }
        if (noGM) return false; // The cold-start scenario uses only real data channels.
        const parsed = parse(JSON.parse(JSON.stringify(msg)));
        if (!parsed.ok) throw new Error('Invalid message ' + msg.t);
        other.room.onMessage(parsed.msg, peer.uuid);
      }
      return true;
    };
    for (const other of members.values()) {
      room.peers.set(other.peer.id, other.peer);
      other.room.peers.set(peer.id, peer);
      other.room.onChange();
    }
    members.set(peer.id, { room, peer });
    room.onChange();
    room.onTick();
    return session;
  }
  const { store } = await Store.restore(true);
  game = await store.saveGame(game);
  const [a, b] = game.players;
  const wire = (x, y) => connectPair(members.get(x.id), members.get(y.id), links);
  window.connectLocalRTC = () => wire(a, b);
  window.leaveGM = () => {
    const uuid = members.get(game.gmId).peer.uuid;
    window.gmPage.dispose();
    for (const [key, link] of links) {
      if (key.includes(uuid)) {
        link.pc.close();
        links.delete(key);
      }
    }
    members.delete(game.gmId);
    for (const { room } of members.values()) {
      room.peers.delete(game.gmId);
      room.onChange();
    }
  };
  if (noGM) {
    // The players' first contact is over the real local data channel below.
    [window.ann, window.bob] = game.players.map(p => {
      const { gm, ...link } = parseLink(new URL(playerLink(location.origin, game, p)).hash);
      return connect({ ...link, gmId: gm });
    });
    window.events = [];
    window.joinGM = async startedAt => {
      const gm = { id: game.gmId, name: 'GM', startedAt,
        gm: { game: () => game, seen() {}, log: (_, event) => window.events.push(event) } };
      window.gmPage = connect(gm);
      await Promise.all([wire(gm, a), wire(gm, b)]);
    };
    return;
  }
  window.gmDisk = store.filesOf(game.id);
  window.gmBackups = store.backupsOf(game.id);
  window.gmPage = connect({ id: game.gmId, name: 'GM', start: true, gm: { game: () => game, seen() {}, log() {}, files: gmDisk, backups: gmBackups } });
  // A personal link as the GM copies it today: it lets the page check the GM, which the backup needs.
  const join = player => {
    const { gm, ...link } = parseLink(new URL(playerLink(location.origin, game, player)).hash);
    return connect({ ...link, gmId: gm });
  };
  window.ann = join(game.players[0]);
  window.joinBob = () => { window.bob = join(game.players[1]); };
  return game;
};

// Both endpoints of a real data channel exchange descriptions in this page only.
async function connectPair(first, second, links) {
  const members = [first, second].map(({ room, peer }, i) => {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const channel = pc.createDataChannel('table', { negotiated: true, id: 0 });
    const remote = (i === 0 ? second : first).peer;
    links.set(peer.uuid + remote.uuid, { channel, pc });
    channel.onmessage = ({ data }) => {
      const parsed = parse(JSON.parse(data));
      if (!parsed.ok || parsed.msg.from !== remote.id) throw new Error('Invalid RTC packet');
      if (parsed.msg.t === 'copy' && parsed.msg.op === 'part') window.rtcParts++;
      room.onMessage(parsed.msg, remote.uuid);
    };
    return { pc, channel };
  });

  async function describe(sender, receiver) {
    const gathered = new Promise(resolve => {
      sender.onicecandidate = event => { if (!event.candidate) resolve(); };
    });
    await sender.setLocalDescription();
    await gathered;
    await receiver.setRemoteDescription(sender.localDescription);
  }
  const [a, b] = members;
  await describe(a.pc, b.pc);
  await describe(b.pc, a.pc);
}

window.showRecovery = session => root.render(<PlayerFileSettings session={session} expanded />);
window.showFiles = session => root.render(<Files key={session === window.ann ? 'ann' : 'bob'} session={session} size="wide" />);

window.recordMusic = () => {
  window.music = new MediaStream();
  Room.prototype.join = async function () {
    this.peers.set('gm', { id: 'gm', uuid: 'uid', name: 'GM', stream: new MediaStream() });
    this.onMessage({ t: 'roster', closed: 0, from: 'gm', startedAt: 1, gmName: 'GM', music: true, musicFeed: 'gm_abcdefghij_music',
      screen: true, screenFeed: 'gm_abcdefghij_screen',
      people: [{ id: 'rec', role: 'watch', name: 'OBS', rec: true }] }, 'uid');
  };
  Room.prototype.watchMusic = function () { this.music = window.music; };
  Room.prototype.watchScreen = function () { this.screen = new MediaStream(); };
  root.render(<Recorder id="rec" link={{ room: 'test', gm: 'gm' }} rec={{ show: 'music', names: false, sound: true }} />);
};

// The roster can arrive before the first microphone or camera track in OBS.
window.recordMix = (show = 'all', sound = true) => {
  const ctx = new AudioContext();
  const tone = hz => {
    const source = ctx.createOscillator(), sink = ctx.createMediaStreamDestination();
    source.frequency.value = hz;
    source.connect(sink);
    source.start();
    return sink.stream;
  };
  window.music = tone(550);
  window.gmVoice = tone(330);
  Room.prototype.join = async function () {
    const gm = { id: 'gm', uuid: 'uid', name: 'GM', stream: new MediaStream(), mic: true, cam: false };
    this.peers.set('gm', gm);
    this.onMessage({ t: 'roster', closed: 0, from: 'gm', startedAt: Date.now(), gmName: 'GM', music: true, musicFeed: 'gm_abcdefghij_music',
      people: [{ id: 'rec', role: 'watch', name: 'OBS', rec: true }] }, 'uid');
    window.addMic = () => {
      gm.stream = window.gmVoice;
      this.onChange();
    };
  };
  Room.prototype.watchMusic = function () { this.music = this.opts.want.music ? window.music : null; };
  Room.prototype.watchScreen = function () {};
  root.render(<Recorder key={show + sound} id="rec" link={{ room: 'test', gm: 'gm' }} rec={{ show, who: 'gm', names: false, sound }} />);
};
