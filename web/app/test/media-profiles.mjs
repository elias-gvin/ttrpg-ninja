// Isolated real Chromium WebRTC connections, generated media and no ICE services.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { watch:null, hmr:false, host:'127.0.0.1', port:5447, strictPort:true } });
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base ? r.respond({status:200,contentType:'text/html',body:'<body></body>'})
    : r.url().startsWith(base) ? r.continue() : r.abort());
  await page.goto(base);
  const rates = await page.evaluate(async () => {
    window.tableConfig = {features:{adaptiveBitrate:true, liveStreamReconfiguration:true,sfu:true},
      sfu:{whip:'https://demo.invalid/whip/{stream}',whep:'https://demo.invalid/whep/{stream}'}};
    const {Room} = await import('/src/rtc/room.ts');
    // No budget until the device's owner picks one.
    if (new Room({room:'local',id:'gm',name:'GM'}).budget) throw new Error('budget without a choice');
    localStorage.setItem('table.prefs.v1', JSON.stringify({uploadKbps: 5000}));
    const room = new Room({room:'local',id:'gm',name:'GM'});
    const canvas = document.createElement('canvas');
    const pen = canvas.getContext('2d');
    setInterval(() => { pen.fillStyle = Math.random() > 0.5 ? 'red' : 'blue'; pen.fillRect(0,0,300,150); }, 80);
    const track = canvas.captureStream(10).getVideoTracks()[0];
    const audio = new AudioContext();
    const output = audio.createMediaStreamDestination();
    const tone = audio.createOscillator();
    tone.connect(output);
    tone.start();
    const mics = [];
    const connections = new Map();
    const senders = [];
    for (const id of ['call','obs']) {
      const pc = new RTCPeerConnection(), remote = new RTCPeerConnection();
      senders.push(pc.addTrack(track));
      mics.push(pc.addTrack(output.stream.getAudioTracks()[0]));
      for (const [from,to] of [[pc,remote],[remote,pc]]) {
        const done = new Promise(resolve => { from.onicecandidate = e => !e.candidate && resolve(); });
        await from.setLocalDescription();
        await done;
        await to.setRemoteDescription(from.localDescription);
      }
      room.peers.set(id, {id,uuid:id});
      connections.set(id, {publisher:{pc},viewer:{pc:remote}});
    }
    room.sdk = {connections};
    window.demoRoom = room;
    room.budget.current = 1850 + 2 * 80; // Includes two Auto audio reserves.
    const obs = new Set(['obs']);
    async function apply(mode, quality = 'high', preset = 'best') {
      const live = mode ? new Map([['obs',mode]]) : new Map();
      room.setCaps(quality,obs,preset,live);
      await new Promise(resolve => setTimeout(resolve,300));
      return senders.map(s => s.getParameters().encodings[0].maxBitrate / 1000);
    }
    const profiles = [];
    for (const profile of ['voice', 'high', 'auto']) {
      room.audioQuality = profile;
      const video = await apply();
      const caps = mics.map(s => s.getParameters().encodings[0].maxBitrate ?? null);
      profiles.push({profile, caps, video});
    }
    room.priority = 'call';
    const preferred = await apply();
    // A fixed live mode supersedes both the link ceiling and a Call default.
    const previousBudget = room.budget.current;
    room.budget.current = 10000;
    room.requests.set('obs','low');
    const active = [
      await apply('call','low'), await apply('call','high'),
      await apply('best','low','call'), await apply('balanced','low','call'),
      await apply('low'), await apply('call'), await apply(),
    ];
    // Pinning the OBS link wins over the default. A player cannot request Best.
    room.requests.set('call','best');
    room.requests.set('obs','balanced');
    const pinned = await apply(undefined,'low','call');
    room.requests.clear();
    const defaults = [await apply(undefined,'low','balanced'), await apply(undefined,'high','call')];
    room.budget.current = previousBudget;
    const changed = await apply('low');
    return {profiles,preferred,changed,active,pinned,defaults};
  });
  assert.deepEqual(rates, {
    profiles: [
      {profile:'voice', caps:[24000,24000], video:[513,1284]},
      {profile:'high', caps:[96000,96000], video:[472,1181]},
      {profile:'auto', caps:[null,null], video:[500,1250]},
    ], preferred:[954,795],changed:[1000,250],
    pinned: [250,500], defaults: [[250,500],[1000,1000]],
    active: [[250,250],[1000,1000],[250,2500],[250,500],[1000,250],[1000,1000],[1000,250]],
  });
  const stats = await page.evaluate(async () => {
    const { Diagnostics } = await import('/src/rtc/diagnostics.ts');
    const probe = new Diagnostics();
    const read = () => Promise.all(window.demoRoom.connections().map(c => probe.read(c, 'Test')));
    await read();
    await new Promise(resolve => setTimeout(resolve,1500));
    return (await read()).flat();
  });
  assert.equal(stats.filter(s => s.source === 'voice').length,4);
  const video = stats.filter(s => s.source === 'camera video');
  assert.equal(video.length,4);
  assert.ok(stats.every(s => s.kbps > 0 && s.route === 'Direct'), JSON.stringify(stats));
  assert.deepEqual(video.filter(s => s.out && s.width > 0).map(s => s.cap),[1000,250]);
  console.log('Measured two streams at both ends', stats.map(s => s.kbps));
  const result = await page.evaluate(async () => {
    const {CameraRelay} = await import('/src/rtc/relay.ts');
    const room = window.demoRoom;
    const camera = id => room.sdk.connections.get(id).publisher.pc.getSenders().find(s => s.track?.kind === 'video');
    const direct = camera('call');
    const channel = 'f'.repeat(32);
    const calls = [];
    let incoming;
    const routes = new Map();
    const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
    const nativeFetch = window.fetch;
    window.fetch = async (url, opts) => {
      const path = new URL(url).pathname;
      calls.push(opts.method + ':' + path.split('/')[1]);
      if (opts.method === 'DELETE') {
        routes.get(path)?.close();
        return new Response('');
      }
      const publish = path.startsWith('/whip/');
      if (opts.headers.Authorization !== (publish ? 'Bearer write' : 'Bearer read')) return new Response('',{status:403});
      const pc = new RTCPeerConnection();
      const session = '/resource/' + routes.size;
      routes.set(session,pc);
      pc.ontrack = e => { incoming = e.track; };
      await pc.setRemoteDescription({type:'offer',sdp:opts.body});
      if (!publish) pc.addTrack(incoming);
      const done = new Promise(resolve => { pc.onicecandidate = e => !e.candidate && resolve(); });
      await pc.setLocalDescription(await pc.createAnswer());
      await done;
      return new Response(pc.localDescription.sdp, {status:201, headers:{Location:session,'Content-Type':'application/sdp'}});
    };
    const viewer = new CameraRelay(() => {});
    await room.relay.connect(channel,'write',direct.track);
    if (!room.relay.publishing) throw Error(room.relay.issue);
    await viewer.connect(channel,'wrong');
    if (!viewer.issue || viewer.receiving) throw Error('Authorization failure was ignored');
    await viewer.connect(channel,'read');
    if (!viewer.receiving) throw Error(viewer.issue);
    room.usingRelay('call',true);
    await sleep(900);
    const paused = direct.getParameters().encodings[0].active === false;
    const frames = [...(await viewer.pc.getStats()).values()].find(s=>s.type==='inbound-rtp')?.framesDecoded;
    const tracks = viewer.stream(new MediaStream()).getTracks().map(t => t.kind);
    const obs = camera('obs');
    if (!obs.getParameters().encodings[0].active) throw Error('Paused OBS');
    // Simulate a lost receiver heartbeat without tearing down the publication.
    room.leased.set('call',Date.now()-1);
    room.applyCaps();
    await sleep(400);
    if (!direct.getParameters().encodings[0].active) throw Error('Direct camera did not recover when the lease expired');
    room.usingRelay('call',true);
    await sleep(400);
    if (direct.getParameters().encodings[0].active) throw Error('Relay lease did not renew');
    viewer.pc.getStats = async () => new Map();
    viewer.lastFrame = Date.now()-9000;
    await viewer.check();
    if (viewer.receiving || !viewer.issue.includes('stalled')) throw Error('Stalled video did not fall back');
    room.relay.stop();
    viewer.stop();
    await sleep(400);
    const fallback = direct.getParameters().encodings[0].active;
    window.fetch = nativeFetch;
    return {calls,paused,frames,tracks,fallback};
  });
  assert.equal(result.paused,true);
  assert.ok(result.frames > 0, JSON.stringify(result));
  assert.deepEqual(result.tracks,['video']);
  assert.equal(result.fallback,true);
  assert.deepEqual(result.calls,['POST:whip','POST:whep','POST:whep','DELETE:resource','DELETE:resource']);
  console.log('Local WHIP/WHEP and fallback',result);
  console.log('Verified actual sender limits (kbps)', rates);
} finally {
  await browser?.close();
  await server.close();
}
