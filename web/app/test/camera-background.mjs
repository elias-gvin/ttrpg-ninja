// Local Chromium, camera shots from a canvas, real WebRTC and MediaRecorder.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { watch: null, hmr: false, host: '127.0.0.1', port: 5458, strictPort: true } });
let browser;
const assets = [];
let syntheticMask = false;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader', ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : [])],
  });
  const page = await browser.newPage();
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('pageerror', error => console.error(error));
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().includes('/camera-segmentation/')) assets.push(request.url());
    if (request.url() === base) void request.respond({ contentType: 'text/html', body: '<body></body>' });
    else if (syntheticMask && request.url().includes('/src/rtc/cameraSegmentation.worker.ts')) {
      // A rectangle makes foreground and background assertions independent of model inference.
      void request.respond({ contentType: 'text/javascript', body: `
        self.onmessage = ({ data: { frame } }) => {
          const canvas = new OffscreenCanvas(frame.width, frame.height);
          const ctx = canvas.getContext('2d');
          ctx.fillRect(frame.width * .4, frame.height * .25, frame.width * .22, frame.height * .55);
          frame.close();
          const mask = canvas.transferToImageBitmap();
          self.postMessage({ mask }, [mask]);
        };
      ` });
    }
    else if (request.url() === base + 'favicon.ico') void request.respond({ status: 204 });
    else if (request.url().startsWith(base) || !request.url().startsWith('http')) void request.continue();
    else void request.abort();
  });
  await page.goto(base);
  const result = await page.evaluate(async () => {
    const {processCamera} = await import('/src/rtc/cameraBackground.ts');
    const drawing = document.createElement('canvas');
    drawing.width = 320;
    drawing.height = 180;
    const pen = drawing.getContext('2d');
    let showSubject = true;
    const paint = () => {
      pen.fillStyle = '#00dc00';
      pen.fillRect(0, 0, 320, 180);
      pen.fillStyle = '#ee0000';
      if (showSubject) pen.fillRect(128, 45, 70, 95);
    };
    paint();
    setInterval(paint, 40);
    const raw = drawing.captureStream(24).getVideoTracks()[0];
    const background = document.createElement('canvas');
    const fill = background.getContext('2d');
    fill.fillStyle = '#2040e0';
    fill.fillRect(0, 0, background.width, background.height);
    const {CameraPicture} = await import('/src/state/cameraPicture.ts');
    const image = new CameraPicture(new File([await new Promise(resolve => background.toBlob(resolve))], 'blue.png', {type: 'image/png'}));
    const args = [new AbortController().signal, message => { throw Error(message); }];
    const processed = await processCamera(raw, {mode: 'green', image}, ...args);
    const makeVideo = async stream => {
      const video = document.createElement('video');
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      return video;
    };
    const pixels = video => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, 300, 150);
      return [[30, 30], [150, 70]].map(([x,y]) => [...ctx.getImageData(x,y,1,1).data].slice(0,3));
    };
    const sender = new RTCPeerConnection(), receiver = new RTCPeerConnection();
    const publish = sender.addTrack(raw);
    const received = new Promise(resolve => { receiver.ontrack = event => resolve(new MediaStream([event.track])); });
    const describe = async (from, to) => {
      const complete = new Promise(resolve => { from.onicecandidate = event => { if (!event.candidate) resolve(); }; });
      await from.setLocalDescription();
      await complete;
      await to.setRemoteDescription(from.localDescription);
    };
    await describe(sender, receiver);
    await describe(receiver, sender);
    const stream = await received;
    const remote = await makeVideo(stream);
    const rawPixels = pixels(remote);
    await publish.replaceTrack(processed.track);
    await new Promise(resolve => setTimeout(resolve, 750));
    const sentPixels = pixels(remote);
    const recording = new MediaRecorder(stream);
    const blob = new Promise(resolve => { recording.ondataavailable = event => resolve(event.data); });
    recording.start();
    await new Promise(resolve => setTimeout(resolve, 750));
    recording.stop();
    const recorded = document.createElement('video');
    recorded.muted = true;
    const clip = URL.createObjectURL(await blob);
    recorded.src = clip;
    await recorded.play();
    const recordedPixels = pixels(recorded);
    URL.revokeObjectURL(clip);

    processed.setEnabled(false);
    let mutedPixels = pixels(remote);
    for (let i = 0; i < 10 && mutedPixels.flat().some(channel => channel > 45); i++) {
      await new Promise(resolve => setTimeout(resolve, 200));
      mutedPixels = pixels(remote);
    }
    processed.close();
    const sourceStillLive = raw.readyState === 'live';
    sender.close();
    receiver.close();

    // General can keep part of a centered red rectangle. Check the real
    // model on an empty scene and test precise edges with the fixed mask below.
    raw.stop();
    showSubject = false;
    paint();
    const empty = drawing.captureStream(24).getVideoTracks()[0];
    const segmented = await processCamera(empty, {mode: 'image', image}, ...args);
    const masked = await makeVideo(new MediaStream([segmented.track]));
    const maskedPixels = pixels(masked);
    segmented.close();
    const blurred = await processCamera(empty, {mode: 'blur'}, ...args);
    const softened = await makeVideo(new MediaStream([blurred.track]));
    const blurPixels = pixels(softened);
    blurred.close();
    empty.stop();
    return {rawPixels, sentPixels, recordedPixels, mutedPixels, sourceStillLive, maskedPixels, blurPixels};
  });
  const red = ([r,g,b]) => r > 165 && g < 55 && b < 55;
  const green = ([r,g,b]) => g > 155 && r < 55 && b < 55;
  const blue = ([r,g,b]) => b > 155 && r < 90 && g < 115;
  assert.ok(green(result.rawPixels[0]), JSON.stringify(result));
  for (const key of ['sentPixels', 'recordedPixels']) {
    assert.ok(blue(result[key][0]) && red(result[key][1]), JSON.stringify(result));
  }
  assert.ok(result.mutedPixels.flat().every(channel => channel < 45), JSON.stringify(result));
  assert.equal(result.sourceStillLive, true);
  assert.ok(result.maskedPixels.every(blue), JSON.stringify(result));
  assert.ok(green(result.blurPixels[0]), JSON.stringify(result));
  assert.ok(assets.some(url => url.endsWith('/selfie_segmenter.tflite')));
  assert.ok(assets.some(url => url.endsWith('.wasm')));
  assert.ok(assets.every(url => url.startsWith(base)));
  console.log('Green-screen compositing reached the remote video and recording. Image and blur loaded the local model.');

  syntheticMask = true;
  const composite = await page.evaluate(async () => {
    const NativeWorker = window.Worker;
    const workers = new Set();
    window.cameraWorkers = workers;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        workers.add(this);
      }
      terminate() {
        workers.delete(this);
        super.terminate();
      }
    };
    const {processCamera} = await import('/src/rtc/cameraBackground.ts');
    const drawing = document.createElement('canvas');
    drawing.width = 320;
    drawing.height = 180;
    const pen = drawing.getContext('2d');
    const paint = () => {
      for (let x = 0; x < drawing.width; x += 4) {
        pen.fillStyle = x % 8 ? 'white' : 'black';
        pen.fillRect(x, 0, 4, drawing.height);
      }
      pen.fillStyle = '#ee0000';
      pen.fillRect(128, 45, 70, 99);
    };
    paint();
    const timer = setInterval(paint, 40);
    const raw = drawing.captureStream(24).getVideoTracks()[0];
    const sample = image => [[33, 30], [37, 30], [150, 70]].map(([x,y]) =>
      [...image.getImageData(x,y,1,1).data].slice(0,3));
    const input = sample(pen);
    const backdrop = document.createElement('canvas');
    const fill = backdrop.getContext('2d');
    fill.fillStyle = '#2040e0';
    fill.fillRect(0, 0, backdrop.width, backdrop.height);
    const {CameraPicture} = await import('/src/state/cameraPicture.ts');
    const image = new CameraPicture(new File([await new Promise(resolve => backdrop.toBlob(resolve))], 'blue.png', {type: 'image/png'}));
    const output = {};
    for (const setting of [{mode: 'image', image}, {mode: 'blur'}]) {
      const processed = await processCamera(raw, setting, new AbortController().signal, message => { throw Error(message); });
      const video = document.createElement('video');
      video.muted = true;
      video.srcObject = new MediaStream([processed.track]);
      await video.play();
      const frame = document.createElement('canvas');
      frame.width = drawing.width;
      frame.height = drawing.height;
      const ctx = frame.getContext('2d');
      ctx.drawImage(video, 0, 0);
      output[setting.mode] = sample(ctx);
      processed.close();
    }
    raw.stop();
    clearInterval(timer);
    return {input, ...output, workers: workers.size};
  });
  assert.ok(composite.image.slice(0, 2).every(blue) && red(composite.image[2]), JSON.stringify(composite));
  assert.ok(composite.input[1][0] - composite.input[0][0] > 200, JSON.stringify(composite));
  assert.ok(Math.abs(composite.blur[1][0] - composite.blur[0][0]) < 40, JSON.stringify(composite));
  assert.ok(composite.blur.slice(0, 2).every(([r]) => r > 30 && r < 225) && red(composite.blur[2]), JSON.stringify(composite));
  assert.equal(composite.workers, 0);
  console.log('A deterministic mask preserved the foreground and attenuated high-frequency background detail.');

  // The dialog can be reopened before the first save returns its final name.
  await page.evaluate(async () => {
    window.writes = 0;
    (await import('/test/camera-background.jsx')).setup(300, 150, {
      filesReachable: true, localFileScope: 'test',
      workspace: {
        fileList: async () => [],
        saveLocalPicture: () => {
          window.writes++;
          return new Promise(resolve => { window.finishWrite = () => resolve({ name: 'room (2).png' }); });
        },
      },
    });
  });
  const applyPicture = () => page.locator('[data-act=apply-camera-background]:enabled').click();
  const saving = () => page.waitForFunction(() => document.querySelector('.camera-preview [role=status]')?.textContent.includes('Saving picture'));
  await page.waitForSelector('.camera-preview video:not([hidden])');
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([blob], 'room.png', {type:'image/png'}));
    document.querySelector('.camera-preview').dispatchEvent(new DragEvent('drop', {bubbles:true, dataTransfer}));
  });
  await applyPicture();
  await saving();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.camera-preview'));
  await page.evaluate(() => window.fixture.preview(true));
  await page.waitForSelector('.camera-preview video:not([hidden])');
  await page.click('[data-effect=green]');
  await applyPicture();
  await saving();
  assert.equal(await page.evaluate(() => window.writes), 1);
  await page.evaluate(() => window.finishWrite());
  await page.waitForFunction(() => document.querySelector('.camera-preview').textContent.includes('room (2).png'));
  assert.equal(await page.evaluate(() => window.call.cameraBackground.image.stored), 'room (2).png');
  await page.evaluate(() => window.fixture.unmount());
  console.log('Reopening a saving background and changing green screen shared one write and its resolved name.');

  await page.evaluate(() => import('/test/camera-background.jsx').then(fixture => fixture.setup()));
  await (await page.waitForSelector('[data-effect=green]')).click();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Apply to camera' && !b.disabled));
  assert.equal(await page.evaluate(() => window.fixture.stream.getVideoTracks()[0] === window.fixture.video), true);
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Apply to camera').click());
  await page.waitForFunction(() => window.call.cameraBackground.mode === 'green');
  const status = () => page.$eval('.camera-preview [role=status]', el => el.textContent);
  assert.match(await status(), /Camera is on at the table/);
  assert.match(await status(), /Only you see this preview/);
  assert.match(await page.$eval('.camera-preview', el => el.textContent), /reset to Off when you rejoin/);
  const lifecycle = await page.evaluate(async () => {
    const {stream, video, mic, holdDevice, unmount} = window.fixture;
    const sent = () => stream.getVideoTracks()[0];
    const firstOutput = sent();
    const firstPrivate = window.call.camTrack;
    const applied = firstOutput !== video && firstPrivate !== firstOutput && firstPrivate.readyState === 'live';
    holdDevice();
    const switching = window.call.switchDevice('cam', 'another-camera');
    while (!window.finishOpen) await new Promise(resolve => setTimeout(resolve, 10));
    window.call.toggle('cam');
    window.finishOpen();
    await switching;
    const mutedSwitch = sent() !== firstOutput && sent() !== window.opened && !sent().enabled && mic.enabled;
    const secondOutput = sent();
    const secondPrivate = window.opened;
    const previousReleased = firstOutput.readyState === 'ended' && firstPrivate.readyState === 'ended';
    window.call.goAway(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    const away = !sent().enabled && !mic.enabled && window.sentState.away;
    window.call.goAway(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    const back = !sent().enabled && mic.enabled && !window.sentState.away;
    window.call.toggle('cam');
    await new Promise(resolve => setTimeout(resolve, 0));
    window.fixture.session.cameraStoppedByGm = 1;
    window.fixture.render();
    await new Promise(resolve => setTimeout(resolve, 100));
    const stopped = !sent().enabled && mic.enabled;
    const visibilityOff = document.querySelector('.camera-preview [role=status]').textContent.includes('Camera is off at the table');
    unmount();
    const released = secondOutput.readyState === 'ended' && secondPrivate.readyState === 'ended';
    return {applied, mutedSwitch, previousReleased, away, back, stopped, visibilityOff, released};
  });
  assert.deepEqual(lifecycle, {
    applied: true, mutedSwitch: true, previousReleased: true, away: true, back: true, stopped: true, visibilityOff: true, released: true,
  });
  console.log('Preview isolation, Apply, device replacement during mute, Away, GM stop and teardown passed.');
  await page.evaluate(() => import('/test/camera-background.jsx').then(fixture => fixture.setup()));
  await page.waitForFunction(() => window.fixture.stream.getVideoTracks().length === 1 && window.call.camOn);
  await page.evaluate(() => window.call.toggle('cam'));
  await page.waitForFunction(() => !window.call.camOn);
  const guarded = await page.evaluate(async () => {
    const { loadPrefs } = await import('/src/state/prefs.ts');
    const raw = window.fixture.video;
    const pending = window.call.changeCameraBackground({ mode: 'soft' });
    window.call.toggle('cam');
    const during = raw.enabled;
    const applied = await pending;
    return {during, applied, output: window.fixture.stream.getVideoTracks()[0].enabled,
      rejoin: loadPrefs().camOn};
  });
  assert.deepEqual(guarded, {during:false, applied:true, output:false, rejoin:false});
  await page.waitForFunction(() => window.call.cameraBackground.mode === 'soft');
  await page.evaluate(() => window.call.toggle('cam'));
  await page.waitForFunction(() => window.call.camOn);
  console.log('Turning on during effect startup cannot expose raw video or opt into video on rejoin.');
  const lowData = await page.evaluate(async () => {
    const {stream, session, mic, holdDevice, holdPublication, unmount} = window.fixture;
    const waitFor = async (predicate, state) => {
      for (let attempt = 0; attempt < 400; attempt++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      throw Error(`Timed out waiting for ${state}.`);
    };
    await window.call.changeCameraBackground({mode: 'blur'});
    await waitFor(() => window.call.cameraBackground.mode === 'blur', 'the applied blur');
    const active = { source: window.call.camTrack, output: stream.getVideoTracks()[0] };
    const effectLive = window.cameraWorkers.size === 1 && active.output.enabled;
    holdDevice();
    holdPublication();
    window.finishOpen = undefined;
    const switching = window.call.switchDevice('cam', 'during-low-data');
    await waitFor(() => !!window.finishOpen, 'device permission');
    window.finishOpen();
    await waitFor(() => !!window.finishPublish, 'the pending sender swap');
    const candidate = { source: window.opened, output: window.publishingCandidate };
    const candidateReady = candidate.output.readyState === 'live' && window.cameraWorkers.size === 2;
    window.call.changeData(true);
    const released = [active, candidate].every(({source, output}) =>
      source.readyState === 'ended' && output.readyState === 'ended') && window.cameraWorkers.size === 0;
    const waitedForSender = !session.saveData;
    window.finishPublish();
    await switching;
    await waitFor(() => session.saveData && !window.call.switchingData && !window.call.camOn && !stream.getVideoTracks().length, 'camera off in low bandwidth');
    const noVideo = stream.getVideoTracks().length === 0 && !window.call.camOn && mic.enabled;
    const {loadPrefs} = await import('/src/state/prefs.ts');
    const cancelled = loadPrefs().camId !== 'during-low-data';
    const lowBandwidthCall = window.call;
    window.call.changeData(false);
    await waitFor(() => window.call !== lowBandwidthCall && !session.saveData && !window.call.switchingData, 'low bandwidth to finish switching off');
    const remainedOff = stream.getVideoTracks().length === 0 && window.cameraWorkers.size === 0;
    window.finishOpen = undefined;
    const reopening = window.call.enableCamera();
    await waitFor(() => !!window.finishOpen, 'device permission');
    window.finishOpen();
    await reopening;
    await waitFor(() => window.call.camOn, 'the reopened camera');
    const reopened = { source: window.call.camTrack, output: stream.getVideoTracks()[0] };
    window.call.changeData(true);
    await waitFor(() => session.saveData && !window.call.switchingData && !window.call.camOn && !stream.getVideoTracks().length, 'camera off in low bandwidth');
    const directRelease = reopened.source.readyState === 'ended' && reopened.output.readyState === 'ended' &&
      window.cameraWorkers.size === 0;
    unmount();
    return {effectLive, candidateReady, released, waitedForSender, noVideo, cancelled, remainedOff, directRelease};
  });
  assert.deepEqual(lowData, {
    effectLive: true, candidateReady: true, released: true, waitedForSender: true,
    noVideo: true, cancelled: true, remainedOff: true, directRelease: true,
  });
  console.log('Low bandwidth released both camera pipelines and waited for the pending sender swap before removing video.');
  await page.evaluate(() => import('/test/camera-background.jsx').then(fixture => fixture.setup()));
  await page.waitForFunction(() => window.fixture.stream.getVideoTracks().length === 1 && window.call.camOn);
  // An unanswered device prompt must not block a later Apply. Its late
  // result must never replace the effect or update the chosen device.
  await page.evaluate(() => {
    window.fixture.holdDevice();
    window.finishOpen = undefined;
    window.lateDevice = window.call.switchDevice('cam', 'superseded');
  });
  await page.waitForFunction(() => !!window.finishOpen);
  await page.evaluate(async () => (await import('/src/state/prefs.ts')).savePrefs({ camOn: true, micOn: true }));
  await page.click('[data-effect=blur]');
  const apply = '[data-act=apply-camera-background]';
  await page.waitForSelector(apply + ':enabled');
  await page.locator(apply + ':enabled').click();
  await page.waitForFunction(() => window.call.cameraBackground.mode === 'blur' &&
    document.querySelector('.camera-preview video')?.videoWidth);
  assert.equal(await page.evaluate(() => window.cameraWorkers.size), 1);
  assert.equal(await page.evaluate(async () => (await import('/src/state/prefs.ts')).loadPrefs().camOn), false);
  assert.equal(await page.evaluate(async () => {
    const active = window.fixture.stream.getVideoTracks()[0];
    window.finishOpen();
    await window.lateDevice;
    return window.opened.readyState === 'ended' && active === window.fixture.stream.getVideoTracks()[0]
      && (await import('/src/state/prefs.ts')).loadPrefs().camId !== 'superseded';
  }), true);
  // A raw draft must not replace the live effect, even when previewing Off.
  await page.click('[data-effect=off]');
  await page.waitForSelector(apply + ':enabled');
  assert.equal(await page.evaluate(() => window.call.cameraBackground.mode), 'blur');
  await page.evaluate(() => window.fixture.preview(false));
  await page.waitForSelector('.camera-preview', {hidden: true});
  await page.evaluate(() => window.fixture.preview(true));
  await page.waitForSelector('.camera-preview video:not([hidden])');
  assert.equal(await page.evaluate(() => window.cameraWorkers.size), 1);
  await page.evaluate(() => window.fixture.preview(false));
  for (const kind of ['cam', 'cam', 'mic', 'mic']) {
    await page.evaluate(k => window.call.toggle(k), kind);
    await page.waitForFunction(k => window.call[k + 'On'] === window.sentState[k], {}, kind);
  }
  assert.deepEqual(await page.evaluate(async () => {
    const {loadPrefs} = await import('/src/state/prefs.ts');
    return [window.call.camOn, window.fixture.stream.getVideoTracks()[0].enabled, loadPrefs().camOn];
  }), [true, true, false]);
  await page.evaluate(() => window.fixture.unmount());
  assert.equal(await page.evaluate(() => window.cameraWorkers.size), 0);
  console.log('Matching previews reuse the live effect. Muting and unmuting preserve a private next join.');

  for (const gm of [true, false]) {
    await page.reload();
    await page.evaluate(gm => import('/test/camera-background.jsx').then(fixture => fixture.rejoin(gm)), gm);
    if (!gm) {
      await page.waitForSelector('.join .primary:enabled');
      await page.click('.join .primary');
    }
    await page.waitForFunction(() => window.rejoined);
    assert.deepEqual(await page.evaluate(() => window.rejoined), {camOn: false, micOn: true, videoEnabled: false});
  }
  console.log('GM automatic join and player join handed over disabled video after reload.');
} catch (error) {
  console.error(assets);
  throw error;
} finally {
  await browser?.close();
  await server.close();
}
