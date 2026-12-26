// OBS Browser Source fixture. No signalling server, user media or game data.
import { createRoot } from 'react-dom/client';
import { Room } from '../src/rtc/room';
import { Recorder } from '../src/ui/Recorder';
import '../src/styles.css';

const audio = new AudioContext();
const show = new URLSearchParams(location.search).get('show') || 'all';
function source(label, color, frequency) {
  const tone = audio.createOscillator(), gain = audio.createGain(), out = audio.createMediaStreamDestination();
  tone.frequency.value = frequency;
  gain.gain.value = 0.045;
  tone.connect(gain).connect(out);
  tone.start();
  if (!label) return out.stream;
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  function draw() {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'white';
    ctx.font = 'bold 56px sans-serif';
    ctx.fillText(label, 60, 170);
    ctx.fillRect(60, 210, 500 * (performance.now() % 3000) / 3000, 12);
  }
  draw();
  setInterval(draw, 100);
  const stream = canvas.captureStream(10);
  stream.addTrack(out.stream.getAudioTracks()[0]);
  return stream;
}
// Real loopback video senders behind two simulated recorder subscriptions.
// No internet, ICE servers, device capture or real signalling.
async function rehearsal(camera) {
  const room = new Room({ id: 'sender', room: 'local', name: 'Sender' });
  const connections = new Map();
  const streams = [];
  for (const id of ['combined', 'person', 'player']) {
    const pc = new RTCPeerConnection(), remote = new RTCPeerConnection();
    const stream = new MediaStream();
    streams.push(stream);
    remote.ontrack = e => stream.addTrack(e.track);
    pc.addTrack(camera.getVideoTracks()[0]);
    connections.set(id, { publisher: { pc }, receiver: remote });
    room.peers.set(id, { uuid: id });
    for (const [from, to] of [[pc, remote], [remote, pc]]) {
      const done = new Promise(resolve => { from.onicecandidate = e => !e.candidate && resolve(); });
      await from.setLocalDescription();
      await done;
      await to.setRemoteDescription(from.localDescription);
    }
  }
  room.sdk = { connections };
  window.samples = [];
  const apply = best => {
    room.setCaps('low', new Set(best ? ['combined', 'person'] : []));
    setTimeout(async () => {
      const sample = await Promise.all([...connections.values()].map(async ({ publisher: { pc } }) => {
        const sender = pc.getSenders()[0];
        const stats = [...(await sender.getStats()).values()].find(s => s.type === 'outbound-rtp');
        return [sender.getParameters().encodings[0]?.maxBitrate, stats?.framesEncoded];
      }));
      window.samples.push(sample);
      // Marker only when both OBS senders and the regular player have the expected caps.
      const ok = sample.every(([cap, frames], i) => frames && cap === (best && i < 2 ? 2500000 : 250000));
      document.body.dataset.quality = ok ? (best ? 'best' : 'call') : 'failed';
    }, 2200);
  };
  apply(true);
  setTimeout(() => apply(false), 6000);
  setTimeout(() => apply(true), 13000);
  streams[0].addTrack(camera.getAudioTracks()[0]);
  return streams[0];
}

const gm = source('GM', '#28559c', 330);
const camera = source('Player', '#aa3761', 440);
const ann = await rehearsal(camera);
const music = source('', '', 550);
const screen = source('Shared screen', '#08694e', 660);
const rec = { show, who: 'ann', names: true, sound: true };
Room.prototype.watchMusic = function (id) { this.music = id && show !== 'person' ? music : null; };
Room.prototype.watchScreen = function (id) { this.screen = id && !['music','person'].includes(show) ? screen : null; };
Room.prototype.join = async function () {
  void audio.resume();
  for (const [id, stream] of [['gm', gm], ['ann', ann]]) {
    this.peers.set(id, { id, name: id, uuid: id, stream, mic: true, cam: true, link: 'up' });
  }
  const startedAt = Date.now();
  const send = msg => this.onMessage({ ...msg, from: 'gm' }, 'gm');
  window.scene = mode => {
    send({ t: 'roster', closed: 0, startedAt, gmName: 'GM', music: true, musicFeed: 'gm_abcdefghij_music',
      screen: mode === 'screen', screenFeed: 'gm_abcdefghij_screen', board: mode === 'board',
      people: [{ id: 'rec', role: 'watch', name: 'OBS', rec: true }, { id: 'ann', role: 'player', name: 'Ann' }] });
    if (mode === 'board') {
      send({ t: 'board', id: 'map', i: 0, n: 1, data: JSON.stringify({ k: 'els', full: true, bg: '#fff3bf', grid: { gridModeEnabled: true, gridSize: 24, gridStep: 4 },
        els: [{ type: 'diamond', id: 'map', x: 100, y: 80, width: 400, height: 240, version: 1,
          strokeColor: '#343a40', backgroundColor: '#f08c00', fillStyle: 'solid' }] }) });
      send({ t: 'bview', x: 300, y: 200, w: 600, h: 400 });
    }
  };
  window.scene('board');
  if (!location.search) {
    setTimeout(() => window.scene('screen'), 10000);
    setTimeout(() => window.scene('faces'), 16000);
    setTimeout(() => window.scene('board'), 20000);
  }
};
createRoot(document.querySelector('#root')).render(<Recorder id="rec" link={{ room: 'test', gm: 'gm' }} rec={rec} />);
