// Disposable GM workspace and real UI, with no external signalling or media devices.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({
  server: { watch: null, hmr: false, host: '127.0.0.1', port: 5438, strictPort: true },
  plugins: [{
    name: 'local-table',
    transformIndexHtml() {
      return [{
        tag: 'script', attrs: { type: 'module' }, injectTo: 'head',
        children: `
          import { Room } from '/src/rtc/room.ts';
          window.localRoom = true;
          Room.prototype.join = async function (stream) {
            window.testRoom = this;
            window.joinedMic = stream.getAudioTracks()[0];
            window.joinedCamera = stream.getVideoTracks()[0];
            this.status = 'connected';
            this.onChange();
            this.onTick();
            this.localTick = setInterval(() => this.onTick(), 1000);
          };
          Room.prototype.shareMusic = async function (stream) { this.localMusic = stream; };
          const leave = Room.prototype.leave;
          Room.prototype.leave = async function () {
            clearInterval(this.localTick);
            return leave.call(this);
          };
        `,
      }];
    },
  }],
});
const tmp = await mkdtemp(join(tmpdir(), 'table-settings-'));
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [],
  });
  const errors = [];
  const features = { boardAnnotations: true, adaptiveBitrate: true, liveStreamReconfiguration: true };
  const localPage = async (flags = features, from = browser) => {
    const page = await from.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === base + 'config.js'
      ? r.respond({contentType:'text/javascript',body:`window.tableConfig=${JSON.stringify({features: flags})};`})
      : /^https?:/.test(r.url()) && !r.url().startsWith(base) ? r.abort() : r.continue());
    return page;
  };
  const page = await localPage();
  const wait = selector => page.waitForSelector(selector, { visible: true, timeout: 15_000 }).catch(error => {
    assert.deepEqual(errors, []);
    throw error;
  });
  const act = async name => (await wait(`[data-act="${name}"]:enabled`)).click();
  const add = async (selector, name) => {
    await wait(selector);
    await page.type(selector, name);
    await page.keyboard.press('Enter');
  };
  const record = () => page.evaluate(() => JSON.parse(localStorage.getItem('table.gm.live')));
  const previewLiveCamera = async (target, container) => {
    const enabled = await target.evaluate(() => window.joinedCamera.enabled);
    await target.click(container + ' [data-act=preview-camera]');
    await target.waitForFunction(() => document.querySelector('.camera-preview [role=status]')?.innerText.includes('640 × 360'));
    assert.match(await target.$eval('.camera-preview [role=status]', el => el.innerText),
      enabled ? /Camera is on at the table/ : /Only you see this preview/);
    assert.ok(await target.evaluate(() => {
      const video = document.querySelector('.camera-preview video');
      window.previewTrack = video.srcObject.getVideoTracks()[0];
      return video.muted && window.previewTrack.enabled && window.previewTrack !== window.joinedCamera;
    }));
    assert.equal(await target.evaluate(() => window.joinedCamera.enabled), enabled);
    await target.keyboard.press('Escape');
    await target.waitForFunction(() => window.previewTrack.readyState === 'ended');
    assert.equal(await target.evaluate(() => window.joinedCamera.readyState), 'live');
    assert.equal(await target.evaluate(() => window.joinedCamera.enabled), enabled);
  };
  const checkProfile = async (target, action) => {
    const button = '[data-act=' + action + ']';
    const fixture = join(tmp, 'avatar.png');
    await (await target.waitForSelector(button)).screenshot({ path: fixture });
    const [chooser] = await Promise.all([target.waitForFileChooser(), target.click(button)]);
    await chooser.accept([fixture]);
    await target.waitForSelector(button + ' img');
    await target.click('[data-act=profile-save]');
    await target.waitForSelector('[data-profile-draft]', { hidden: true });
    await target.click(button);
    await target.keyboard.press('Escape');
    assert.equal(await target.$('.avatar-picker .popover'), null);
    await target.click(button);
    await target.click('[data-act=' + action + '-remove]');
    assert.equal(await target.$(button + ' img'), null);
    await target.click('[data-act=profile-cancel]');
    assert.ok(await target.$(button + ' img'));
    await target.click(button);
    await target.click('[data-act=' + action + '-remove]');
    await target.click('[data-act=profile-save]');
    await target.waitForSelector('[data-profile-draft]', { hidden: true });
    assert.equal(await target.$(button + ' img'), null);
  };
  const checkMutedMic = async (target, container) => {
    const check = container + ' [data-act=check-level]';
    const meter = container + ' [data-set-level] > div';
    const toggle = () => target.$eval('[data-kind=mic] .split-main', el => el.click());
    const wasOn = await target.evaluate(() => window.joinedMic.enabled);
    if (wasOn) await toggle();
    await target.waitForSelector(check);
    await target.evaluate(() => {
      const mic = window.joinedMic;
      mic.clone = () => window.privateMic = MediaStreamTrack.prototype.clone.call(mic);
    });
    await target.click(check);
    await target.waitForFunction(sel => parseFloat(document.querySelector(sel).style.width) > 0, {}, meter);
    assert.deepEqual(await target.evaluate(() => [window.joinedMic.enabled, window.privateMic.enabled]), [false, true]);
    await target.click(check);
    await target.waitForFunction(sel => window.privateMic.readyState === 'ended' &&
      document.querySelector(sel).style.width === '0%', {}, meter);
    assert.equal(await target.evaluate(() => window.joinedMic.enabled), false);
    await target.click(check);
    await target.waitForFunction(() => window.privateMic.readyState === 'live');
    const sheet = target === page;
    await target.click(sheet ? '[data-act=go-table]' : '[data-act=settings-toggle]');
    await target.waitForFunction(() => window.privateMic.readyState === 'ended' && !window.joinedMic.enabled);
    await target.click(sheet ? '[data-act=open-settings]' : '[data-act=settings-toggle]');
    await (await target.waitForSelector(check, { visible: true })).click();
    await target.waitForFunction(() => window.privateMic.readyState === 'live');
    await toggle();
    await target.waitForFunction(() => window.privateMic.readyState === 'ended' && window.joinedMic.enabled);
    assert.equal(await target.$(check), null);
    await target.evaluate(() => { delete window.joinedMic.clone; });
    if (!wasOn) await toggle();
  };
  await page.goto(base + '#store=test&fake=1');
  assert.equal(await page.evaluate(() => window.localRoom), true);
  await add('[data-section=new-game] input', 'Disposable');
  // The GM takes the players' backups by default, and is told that their own files have none.
  await wait('[data-anchor=files] [data-backups]');
  assert.ok(await page.$('[data-anchor=files] [data-act=backups-take]:checked'));
  assert.match(await page.$eval('[data-anchor=files] [data-no-backup]', el => el.innerText), /Back up your campaign folder.*no automatic backup for the GM/s);
  assert.match(await page.$eval('[data-backups]', el => el.innerText), /No backups yet/);
  await page.setViewport({ width: 1280, height: 800 });
  assert.ok(await page.$eval('.gs-nav .report', el => {
    const button = el.querySelector('button').getBoundingClientRect();
    const credit = el.querySelector('[data-credit]').getBoundingClientRect();
    return button.width > 0 && button.left === credit.left && button.bottom <= credit.top;
  }));
  await page.setViewport({ width: 800, height: 600 });
  assert.deepEqual(await page.$$eval('[data-backups] select', els => els.map(el => el.dataset.set)), ['backup-megabytes']);
  assert.match(await page.$eval('[data-backups] small', el => el.innerText), /Notes .*pictures and PDFs up to 10 MB each/);
  const approve = '[data-section=guests] input[type=checkbox]';
  assert.equal(await page.$eval(approve, el => el.checked), false);
  await page.click(approve);
  await wait(approve + ':checked');
  // The GM's choices about backups are saved with the game.
  const savedBackup = () => page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test');
    for await (const [, dir] of await root.getDirectoryHandle('games')) {
      return JSON.parse(await (await (await dir.getFileHandle('game.json')).getFile()).text()).backup;
    }
  });
  assert.equal(await savedBackup(), undefined);
  await page.click('[data-backups] [data-act=backups-take]');
  await page.waitForSelector('[data-backups] [data-act=backups-take]:not(:checked)');
  await page.select('[data-backups] [data-set=backup-megabytes]', '250');
  await page.waitForFunction(() => document.querySelector('[data-set=backup-megabytes]').value === '250');
  await page.waitForFunction(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test');
    for await (const [, dir] of await root.getDirectoryHandle('games')) {
      return JSON.parse(await (await (await dir.getFileHandle('game.json')).getFile()).text()).backup?.megabytes === 250;
    }
  });
  assert.deepEqual(await savedBackup(), { off: true, megabytes: 250 });
  await page.click('[data-backups] [data-act=backups-take]');
  await page.waitForSelector('[data-backups] [data-act=backups-take]:checked');
  await page.reload();
  await wait('[data-anchor=files] [data-backups]');
  assert.deepEqual(await savedBackup(), { megabytes: 250 });
  assert.equal(await page.$eval('[data-set=backup-megabytes]', el => el.value), '250');
  assert.ok(await page.$(approve + ':checked'));
  const guestKey = await page.$eval('[data-guest=guest] [data-link]', b =>
    new URLSearchParams(new URL(b.dataset.link).hash.slice(1)).get('k'));
  assert.ok(await page.$('[data-rec-quality=best]'));
  const sections = ['people', 'you', 'look', 'devices', 'quality', 'recording', 'files', 'game'];
  assert.deepEqual(await page.$$eval('[data-nav]', nodes => nodes.map(n => n.dataset.nav)), sections);
  assert.deepEqual(await page.$$eval('[data-card]', nodes => nodes.map(n => n.dataset.card)), sections);
  assert.ok(await page.$('[data-game-big-avatars]:checked'));
  assert.ok(await page.$('[data-set=cam] select[aria-label="Camera resolution"]'));
  assert.equal(await page.$eval('[data-set=upload-budget]', el => el.value), '');
  await checkProfile(page, 'gm-avatar');
  // Measure both channels of the actual stream sent to the speakers.
  await page.evaluate(() => {
    const play = HTMLAudioElement.prototype.play;
    HTMLAudioElement.prototype.play = function () {
      delete HTMLAudioElement.prototype.play;
      window.soundTrack = this.srcObject.getAudioTracks()[0];
      const ctx = window.soundContext = new AudioContext();
      const splitter = ctx.createChannelSplitter(2);
      ctx.createMediaStreamSource(this.srcObject).connect(splitter);
      window.peaks = [0, 1].map(channel => {
        const meter = ctx.createAnalyser();
        splitter.connect(meter, channel);
        const samples = new Float32Array(meter.fftSize);
        return () => {
          meter.getFloatTimeDomainData(samples);
          return Math.max(...samples);
        };
      });
      return play.call(this);
    };
  });
  await act('test-sound');
  for (const [channel, name] of ['Left', 'Right'].entries()) {
    await page.waitForFunction((channel, name) =>
      document.querySelector('[data-act=test-sound]').innerText === name &&
      window.peaks[channel]() > 0.02 && window.peaks[1 - channel]() < 0.001,
      { timeout: 5000 }, channel, name);
  }
  await wait('[data-act=test-sound]:enabled');
  assert.equal(await page.evaluate(() => window.soundTrack.readyState), 'ended');
  await page.evaluate(() => window.soundContext.close());
  console.log('The speaker test plays only the named channel, left then right.');
  // Before joining, only request video. Close also releases a late permission grant.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async constraints => {
      window.previewRequest = constraints;
      const canvas = document.createElement('canvas');
      canvas.getContext('2d').fillRect(0, 0, 300, 150);
      const stream = canvas.captureStream();
      window.localCamera = stream.getVideoTracks()[0];
      return stream;
    };
  });
  await act('preview-camera');
  await page.waitForFunction(() => document.querySelector('.camera-preview video')?.videoWidth === 300);
  assert.deepEqual(await page.evaluate(() => Object.keys(window.previewRequest)), ['video']);
  await page.click('.camera-preview button');
  await page.waitForFunction(() => window.localCamera.readyState === 'ended');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { window.grant = resolve; });
  });
  await act('preview-camera');
  await wait('.camera-preview[open]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.camera-preview', { hidden: true });
  await page.evaluate(() => {
    const stream = document.createElement('canvas').captureStream();
    window.lateCamera = stream.getVideoTracks()[0];
    window.grant(stream);
  });
  await page.waitForFunction(() => window.lateCamera.readyState === 'ended');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await act('preview-camera');
  await wait('.camera-preview [role=alert]');
  await page.click('.camera-preview button');
  await act('check-level');
  await wait('[data-set=mic] [role=alert]');
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { window.grantMic = resolve; });
  });
  await act('check-level');
  await page.waitForFunction(() => window.grantMic);
  await act('check-level');
  await page.evaluate(() => {
    const out = new AudioContext().createMediaStreamDestination();
    window.lateMic = out.stream.getAudioTracks()[0];
    window.grantMic(out.stream);
    void out.context.close();
    delete navigator.mediaDevices.getUserMedia;
  });
  await page.waitForFunction(() => window.lateMic.readyState === 'ended');
  assert.ok(await page.$('[data-card=devices] details.media-options:not([open])'));
  assert.ok(await page.$('input[name=audio-quality][value=auto]:checked'));
  await page.click('input[name=audio-quality][value=voice]');
  await wait('input[name=audio-quality][value=voice]:checked');
  assert.ok(await page.$('[data-game-save-log]'));
  assert.equal(await page.$('[data-gm-row] [data-act=files]'), null);
  await (await wait('.gs-mobile-report [data-act=report-problem]')).click();
  await page.$eval('[data-report-text]', el => {
    const data = new DataTransfer();
    data.items.add(new File(['fixture'], 'img.png', {type:'image/png'}));
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true}));
  });
  await (await wait('[aria-label="Remove screen-1.png"]')).click();
  assert.equal(await page.$('[data-report-box] img'), null);
  await act('report-cancel');
  await add('[aria-label="New player’s name"]', 'Ann');
  const row = '[data-player=Ann]';
  await wait(row + ' [data-link]');
  const original = await page.$eval(row + ' [data-link]', b => b.dataset.link);
  assert.equal(await page.$(row + ' [data-act=link-options]'), null);
  await page.click('[aria-label="More for Ann"]');
  await (await wait(row + ' [data-act=link-options]')).click();
  assert.equal(await page.$(row + ' dialog input[type=checkbox]'), null);
  await page.select(row + ' dialog select', 'low');
  const custom = await page.$eval(row + ' [data-custom-link]', b => b.dataset.customLink);
  const fields = value => new URLSearchParams(new URL(value).hash.slice(1));
  assert.equal(fields(custom).get('receive'), 'low');
  assert.equal(fields(custom).get('k'), fields(original).get('k'));
  assert.equal(fields(original).has('receive'), false);
  await page.keyboard.press('Escape');

  await page.waitForSelector(row + ' .popover', { hidden: true });
  const guest = '[data-guest=guest]';
  const guestUrl = await page.$eval(guest + ' [data-link]', b => b.dataset.link);
  await page.click(guest + ' .picker > button');
  await page.click(guest + ' [data-act=link-options]');
  await page.select(guest + ' dialog select', 'low');
  const limited = await page.$eval(guest + ' [data-custom-link]', b => b.dataset.customLink);
  assert.equal(fields(limited).get('receive'), 'low');
  assert.equal(fields(limited).get('k'), fields(guestUrl).get('k'));
  await page.keyboard.press('Escape');
  await page.waitForSelector(guest + ' .popover', { hidden: true });
  assert.equal(await page.$eval(guest + ' [data-link]', b => b.dataset.link), guestUrl);

  const fullTable = '[data-section=record-all]';
  const recordingLinks = () => page.$$eval('[data-card=recording] [data-link]', nodes => nodes.map(n => n.dataset.link));
  const beforeReset = await recordingLinks();
  assert.ok(beforeReset.length > 1);
  const options = await wait(fullTable + ' [data-act=link-options]');
  assert.equal(await options.evaluate(button => button.textContent), 'Copy with preset…');
  assert.equal(fields(beforeReset[0]).has('receive'), false);
  await options.click();
  await wait(fullTable + ' dialog[open] select');
  await page.select(fullTable + ' dialog select', 'call');
  const obsCopy = await page.$eval(fullTable + ' [data-custom-link]', b => b.dataset.customLink);
  assert.equal(fields(obsCopy).get('receive'), 'call');
  await page.keyboard.press('Escape');
  await options.click();
  assert.equal(await page.$eval(fullTable + ' dialog select', el => el.value), 'best');
  await page.keyboard.press('Escape');
  assert.deepEqual(await recordingLinks(), beforeReset);
  await page.click('[data-act=streams]');
  await page.click('[data-section=recording] summary');
  const presets = ['call','best','balanced','low'];
  for (const source of ['[data-stream=screen]', '[data-stream=faces]', '[data-stream]:has(.avatar)', '[data-section=recording]']) {
    await page.click(source + ' [data-act=link-options]');
    const picker = source + ' dialog[open] select';
    assert.deepEqual(await page.$eval(picker, el => [...el.options].map(o => o.value)), presets);
    await page.select(picker, 'balanced');
    const url = await page.$eval(source + ' [data-custom-link]', b => b.dataset.customLink);
    assert.equal(fields(url).get('receive'), 'balanced');
    assert.equal(fields(url).get('k'), fields(obsCopy).get('k'));
    await page.keyboard.press('Escape');
  }
  assert.equal(await page.$(':is([data-stream=sound], [data-stream=music]) [data-act=link-options]'), null);
  await page.select('[data-rec-show]', 'sound');
  assert.equal(await page.$('[data-section=recording] [data-act=link-options]'), null);
  await page.select('[data-rec-show]', 'all');
  await page.click('[data-act=streams]');
  await act('new-rec-link');
  await wait('[data-act=new-rec-link-yes]');
  await page.keyboard.press('Escape');
  assert.deepEqual(await recordingLinks(), beforeReset);
  await act('new-rec-link');
  await act('new-rec-link-yes');
  await wait('.gs-rec-reset [role=status]');
  const afterReset = await recordingLinks();
  assert.equal(afterReset.length, beforeReset.length);
  assert.ok(afterReset.every((link, i) => fields(link).get('k') !== fields(beforeReset[i]).get('k')));
  assert.equal(await page.$eval(row + ' [data-link]', b => b.dataset.link), original);
  console.log('Full table options change one copy. Only a confirmed reset replaces all OBS links.');

  await wait('[data-act=workspace-change]:enabled');
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => { throw new Error('Test folder unavailable'); };
  });
  await act('workspace-change');
  await wait('.settings .banner.bad');
  assert.match(await page.$eval('.settings .banner.bad', el => el.innerText), /Test folder unavailable/);
  await page.click('.settings .banner.bad button');
  const player = '[data-player=Ann] [data-link]';
  const link = () => page.$eval(player, el => el.dataset.link);
  const changed = old => page.waitForFunction((s, v) => {
    const next = document.querySelector(s)?.dataset.link;
    return next && next !== v;
  }, {}, player, old);
  await wait(player);
  const first = await link();
  assert.ok(first.includes('pin=') && first.includes('sig=') && first.includes('secret='));
  await page.click('[aria-label="More for Ann"]');
  await act('new-link');
  // Nothing changes until the GM says yes.
  assert.equal(await link(), first);
  await act('new-link-yes');
  await changed(first);
  const latest = await link();
  assert.ok(latest.includes('rev=2') && latest.includes('sig='));
  await page.reload();
  await wait(player);
  assert.equal(await link(), latest);
  console.log('The first invitation and its replacement include persisted seat credentials.');

  const idle = '.table[data-session=idle]';
  const active = '.table[data-session=active]';
  await act('join-table');
  await wait(idle);
  assert.equal(await page.evaluate(() => window.testRoom.audioQuality), 'voice');
  await act('open-settings');
  await wait('[data-card=devices] details.media-options + details.media-options');
  // The GM's choices about backups stay as they were, also while the table is open.
  assert.ok(await page.$('[data-anchor=files] [data-backups] [data-act=backups-take]:checked'));
  assert.equal(await page.$eval('[data-set=backup-megabytes]', el => el.value), '250');
  await previewLiveCamera(page, '[data-card=devices]');
  await checkMutedMic(page, '[data-card=devices]');
  await page.click('input[name=audio-quality][value=high]');
  await page.waitForFunction(() => window.testRoom.audioQuality === 'high');
  await page.click('input[name=audio-quality][value=auto]');
  await page.waitForFunction(() => window.testRoom.audioQuality === 'auto');
  await act('go-table');
  assert.equal((await record()).startedAt, null);
  assert.equal(await page.$('[data-act=show-menu], [data-act=music-menu], [data-act=end], .timer'), null);
  await wait('[data-act=chat-toggle]');
  await wait('[data-act=files-toggle]');
  // Exercise the toolbar path and the actual GM workspace, without a model or a camera prompt.
  const effects = async () => {
    await page.click('[data-kind=cam] .split-arrow');
    await act('camera-effects');
    await wait('.camera-preview video:not([hidden])');
  };
  const upload = async () => {
    await page.click('[data-effect=green]');
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.getContext('2d').fillRect(0,0,64,64);
      const file = new File([await new Promise(r => canvas.toBlob(r))], 'Camera test.png', {type:'image/png'});
      const transfer = new DataTransfer();
      transfer.items.add(file);
      document.querySelector('.camera-preview').dispatchEvent(new DragEvent('drop', {bubbles:true, dataTransfer:transfer}));
    });
    await page.waitForFunction(() => document.querySelector('.camera-preview').innerText.includes('Apply saves'));
    await wait('[data-act=apply-camera-background]:enabled');
  };
  const dismiss = async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('.camera-preview', {hidden:true});
  };
  await effects();
  await upload();
  await dismiss();
  await effects();
  await act('camera-files');
  await page.waitForFunction(() => document.querySelector('.camera-preview').innerText.includes('No matching pictures'));
  await act('camera-files');
  await upload();
  await page.locator('[data-act=apply-camera-background]:enabled').click();
  await wait('.camera-picture[aria-label="Camera test.png"]:enabled');
  await dismiss();
  await effects();
  await act('camera-files');
  await page.locator('.camera-picture[aria-label="Camera test.png"]:enabled').click();
  await page.locator('[data-act=apply-camera-background]:enabled').click();
  await page.waitForFunction(() => document.querySelector('.camera-preview [role=status]').innerText.includes('Background applied'));
  await dismiss();
  await act('files-toggle');
  await wait('[data-file="Camera test.png"]');
  assert.equal((await page.$$('[data-file][data-kind=picture]')).length, 1);
  await act('files-toggle');
  console.log('Cancel discards a background, Apply saves it once and My files reuses it.');
  assert.equal(await page.$('[data-act=recordings]'), null);
  console.log('Browser recording is off by default. OBS and game log controls remain available.');
  features.browserRecording = true;
  await page.reload();
  await wait(idle);
  await act('recordings');
  assert.equal(await page.$('[data-act=request-recording]'), null);
  await page.keyboard.press('Escape');
  await page.reload();
  await wait(idle);
  await act('table-start');
  await wait(active);
  await page.evaluate(async key => {
    const { make } = await import('/src/protocol/messages.ts');
    const room = window.testRoom;
    room.peers.set('g_request', { id: 'g_request', uuid:'local-guest', name:'Waiting', stream:new MediaStream(), link:'ok' });
    room.onMessage(make('g_request', { t:'hello', name:'Waiting', key, guest:'guest' }), 'local-guest');
  }, guestKey);
  await wait('.join-requests');
  assert.match(await page.$eval('.join-requests', el => el.innerText), /Waiting/);
  await page.click('.join-requests button:last-child');
  await page.waitForSelector('.join-requests', { hidden:true });
  await page.evaluate(() => { window.testRoom.peers.delete('g_request'); window.testRoom.onChange(); });
  console.log('The guest approval preference survives reload. The GM can decline a waiting guest.');
  await act('open-settings');
  const liveObs = '[data-section=obs-quality] .quality-row:has(input[name^=obs-video-])';
  assert.equal(await page.$(liveObs), null);
  const links = await recordingLinks();
  await page.evaluate(async key => {
    const { make } = await import('/src/protocol/messages.ts');
    const room = window.testRoom;
    for (const [id,show] of [['g_rec_one','all'],['g_rec_two','screen'],['g_rec_audio','music']]) {
      room.peers.set(id, { id, uuid:id, name:'Recording', stream:new MediaStream(), link:'ok' });
      room.onMessage(make(id, { t:'hello', name:'Recording', key, guest:'rec', show }), id);
    }
  }, fields(links[0]).get('k'));
  const firstObs = liveObs + ' input[name=obs-video-g_rec_one]';
  await wait(firstObs + ':checked');
  assert.deepEqual(await page.$$eval(firstObs, inputs => inputs.map(i => i.labels[0].textContent)),
    ['Call', 'Best', 'Balanced', 'Low']);
  const modes = () => page.$$eval(liveObs + ' input:checked', inputs => inputs.map(i => i.value));
  assert.deepEqual(await modes(), ['best','best']);
  page.once('dialog', d => d.dismiss());
  await page.click(firstObs + '[value=call]');
  assert.deepEqual(await modes(), ['best','best']);
  page.once('dialog', d => d.accept());
  await page.click(firstObs + '[value=call]');
  assert.deepEqual(await modes(), ['call','best']);
  await page.click('[data-rec-quality=balanced]');
  await wait(liveObs + ' input[value=balanced]:checked');
  assert.deepEqual(await modes(), ['call','balanced']);
  assert.deepEqual(await recordingLinks(), links);
  page.once('dialog', d => d.accept());
  await page.click(liveObs + ' button');
  assert.deepEqual(await modes(), ['balanced','balanced']);
  assert.equal(await page.$(liveObs + ' button'), null);
  await page.click('[data-rec-quality=best]');
  await wait(liveObs + ' input[value=best]:checked');
  await page.evaluate(() => {
    const room = window.testRoom;
    room.peers.delete('g_rec_one');
    room.peers.delete('g_rec_two');
    room.peers.delete('g_rec_audio');
    room.onChange();
  });
  await page.waitForSelector(liveObs, {hidden:true});
  await act('go-table');
  console.log('Live OBS presets affect only the confirmed source and leave copied links intact.');

  await wait('[data-act=music-menu]');
  await act('files-toggle');
  await act('file-settings');
  await wait('[data-anchor=files][data-flash]');
  await act('go-table');
  await act('files-toggle');
  await wait('[data-act=show-menu]');
  const started = (await record()).startedAt;
  assert.ok(started);
  await page.reload();
  await wait(active);
  assert.equal((await record()).startedAt, started);
  await wait('[data-chat-recovery]');
  await page.click('[data-chat-recovery] button');
  assert.equal(await page.$('[data-chat-recovery]'), null);
  await page.setViewport({ width: 1150, height: 700 });
  await act('music-menu');
  await act('music-tab');
  await wait('[data-music-from-tab]');
  assert.equal(await page.$('audio[data-music-sound]'), null);
  await wait('[data-act=music-mute][aria-pressed=true]:enabled');
  assert.match(await page.$eval('[data-act=music-mute]', el => el.innerText), /Unmute for me/);
  await wait('[data-music-volume]:disabled');
  assert.equal(await page.$('[data-music-bar] .popover, [data-music-bar] input[type=checkbox]'), null);
  const controls = () => page.$$eval('[data-music-level], [data-music-volume], [data-act=open-settings]', els =>
    els.map(el => [el.getBoundingClientRect().x, el.getBoundingClientRect().y]));
  const before = await controls();
  assert.equal(before.length, 3);
  assert.equal(before[0][0], before[1][0]);
  assert.ok(before[0][1] < before[1][1]);
  assert.ok(Math.abs(before[0][1] - before[2][1]) < 24);
  await act('music-mute');
  await page.waitForFunction(() => document.querySelector('audio[data-music-sound]')?.srcObject === window.testRoom.localMusic);
  await wait('[data-music-volume]:enabled');
  assert.match(await page.$eval('[data-act=music-mute]', el => el.innerText), /Mute for me/);
  assert.deepEqual(await controls(), before);
  const level = await page.$eval('[data-music-level]', el => el.value);
  await page.focus('[data-music-volume]');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => document.querySelector('[data-music-volume]').valueAsNumber === document.querySelector('audio[data-music-sound]').volume);
  assert.equal(await page.$eval('[data-music-level]', el => el.value), level);
  await page.keyboard.press('Escape');
  await act('music-mute');
  assert.equal(await page.$('audio[data-music-sound]'), null);
  assert.ok(await page.evaluate(() => window.testRoom.localMusic.active));
  await act('music-mute');
  await act('music-menu');
  await act('music-tab');
  await wait('[data-act=music-mute][aria-pressed=true]');
  assert.equal(await page.$('audio[data-music-sound]'), null);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('table.prefs.v1')).musicMuted), undefined);
  await act('music-stop-bar');
  await page.setViewport({ width: 800, height: 600 });
  await act('show-menu');
  await act('board-private');
  await wait('[data-act=board-reveal]:enabled');
  assert.equal((await record()).board, 'hidden');
  await page.reload();
  await wait('[data-act=board-reveal]:enabled');
  assert.ok(await page.$('[data-act=show-menu][data-showing=hidden]'));
  await act('show-menu');
  await wait('[data-act=board-show]:enabled');
  assert.equal((await record()).board, 'hidden');
  await act('board-show');
  await wait('[data-act=show-menu][data-showing=board]');
  await wait('[data-board=gm] canvas.excalidraw__canvas:not(.interactive)');
  await page.waitForSelector('[data-board=gm][data-grid=false]');
  await page.click('[data-board=gm] canvas.interactive');
  await page.keyboard.down('Control');
  await page.keyboard.press("'");
  await page.keyboard.up('Control');
  await wait('[data-board=gm][data-grid=true]');
  await (await wait('.marks-tools summary')).click();
  await (await wait('[data-allow-marks]')).click();
  await wait('.marks-tools button:disabled');
  assert.equal(await page.$('[data-brush]'), null);
  await page.click('[data-hide-board]');
  await wait('[data-allow-marks]:disabled');
  await page.click('.marks-tools summary');
  await act('board-reveal');
  await page.click('.marks-tools summary');
  await wait('[data-allow-marks]:enabled:checked');
  await page.click('[data-allow-marks]');
  await page.click('.marks-tools summary');
  console.log('Private board survives a GM reload and pauses drawing until explicit reveal.');
  const shortcut = async key => {
    await page.click('[data-board=gm] canvas.interactive');
    await page.keyboard.down('Control');
    await page.keyboard.press(key);
    await page.keyboard.up('Control');
  };
  await shortcut('s');
  await wait('[data-board-name]');
  await page.type('[data-board-name]', 'Castle');
  await act('board-confirm');
  await page.waitForSelector('dialog.board-files', {hidden: true});
  await shortcut("'");
  await wait('[data-board=gm][data-grid=false]');
  await shortcut('o');
  await page.waitForFunction(() => document.querySelector('dialog select')?.options.length === 2);
  await page.select('dialog select', 'Castle.excalidraw');
  await page.evaluate(() => {
    window.showOpenFilePicker = async ({ startIn, multiple, types }) => {
      window.boardPicker = [startIn.name, multiple, types[0].accept['application/json']];
      throw new DOMException('Cancelled', 'AbortError');
    };
  });
  await act('browse-board');
  await page.waitForFunction(() => window.boardPicker);
  assert.deepEqual(await page.evaluate(() => window.boardPicker), ['gm', false, ['.excalidraw']]);
  assert.equal(await page.$eval('dialog select', el => el.value), 'Castle.excalidraw');
  await act('board-confirm');
  await wait('[data-board=gm][data-grid=true]');
  await act('recordings');
  await act('request-recording');
  await page.click('.capture-dialog input[type=checkbox]');
  await act('record-local');
  await page.waitForFunction(() => document.querySelector('.capture-dialog [role=status]')?.innerText.includes('board'), { timeout: 5000 });
  await new Promise(resolve => setTimeout(resolve, 1200));
  await act('stop-recording');
  await wait('.capture-dialog summary');
  await page.click('.capture-dialog summary');
  assert.match(await page.$eval('.capture-dialog .clip', el => el.innerText), /board/);
  await act('end-recording');
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    window.showDirectoryPicker = () => root.getDirectoryHandle('rehearsal', { create: true });
  });
  await act('export-clips');
  await page.waitForFunction(() => document.querySelector('.capture-dialog [role=status]')?.innerText.includes('Exported'));
  assert.ok(await page.evaluate(async () => {
    const dir = (await (await showDirectoryPicker()).values().next()).value;
    const read = async name => (await dir.getFileHandle(name)).getFile();
    const { clips } = JSON.parse(await (await read('manifest.json')).text());
    const board = clips.find(c => c.source === 'board');
    return board.duration > 500 && board.bytes > 0 && (await read(board.file)).size === board.bytes;
  }));
  await page.keyboard.press('Escape');
  console.log('The GM can record the board directly. Idle tables cannot request recording.');

  await page.waitForSelector('[data-board=gm] .board-note[role=status]', { hidden: true });
  await shortcut("'");
  await wait('[data-board=gm][data-grid=false]');
  let warned = false;
  page.once('dialog', async d => { warned = d.type() === 'beforeunload'; await d.accept(); });
  await page.reload();
  await wait(active);
  assert.ok(warned, 'reload should warn about the pending board write');
  await act('restore-draft');
  await wait('[data-board=gm][data-grid=false]');
  await page.waitForSelector('[data-board=gm] .board-note[role=status]', { hidden: true });
  await page.reload();
  await wait('[data-board=gm][data-grid=false]');
  assert.equal(await page.$('[data-act=restore-draft]'), null);
  console.log('An immediate reload warns and restores the unsaved board once.');
  await act('end');
  await act('end-yes');
  await wait(idle);
  assert.equal((await record()).startedAt, null);
  await act('open-settings');
  await wait('[data-act=workspace-change]:disabled');
  assert.match(await page.$eval('[data-section=storage]', el => el.innerText), /Leave the table/);
  await act('start-session');
  await wait(active);
  await act('open-settings');
  await act('end-session');
  await act('end-session-yes');
  await act('leave-table');
  await wait('[data-act=join-table]');
  await wait('[data-act=workspace-change]:enabled');
  assert.equal(await record(), null);
  console.log('Joining, reloading, starting and ending keep the table distinct from the session.');

  // The initial default depends on touch and viewport. Afterwards the choice is personal.
  const desktop = await localPage();
  const joinData = 'input[type=checkbox][data-act=join-data]';
  const headerData = '.topbar input[type=checkbox][data-act=save-data]';
  const settingsData = '[data-settings] input[type=checkbox][data-act=settings-data]';
  const checkHint = async (target, selector) => {
    const hint = await target.$eval(selector, el => el.labels[0].title);
    assert.match(hint, /voice.*board.*cameras.*backup.*music/i);
  };
  await desktop.setViewport({ width: 1150, height: 700 });
  await desktop.goto(latest + '&fake=1');
  await desktop.waitForSelector(joinData + ':not(:checked)');
  await checkHint(desktop, joinData);
  await desktop.click(joinData);
  await desktop.waitForSelector('.join .preview', {hidden: true});
  await desktop.setViewport({ width: 390, height: 844 });
  await desktop.waitForSelector(joinData + ':checked');
  await desktop.setViewport({ width: 1150, height: 700 });
  await desktop.reload();
  await desktop.waitForSelector(joinData + ':checked');
  assert.equal(await desktop.$('.join .preview'), null);
  await desktop.click(joinData);
  await desktop.waitForSelector('.join .preview');
  await (await desktop.waitForSelector('.join .primary:enabled')).click();
  await desktop.waitForSelector('.table:not(.phone)');
  assert.equal(await desktop.$('[data-act=save-data]'), null);
  await desktop.waitForFunction(() => window.testRoom?.status === 'connected');
  assert.equal(await desktop.evaluate(() => window.testRoom.opts.saveData), false);
  await desktop.click('[data-act=settings-toggle]');
  assert.ok(await desktop.$('[data-settings] [data-set=cam] select[aria-label="Camera resolution"]'));
  assert.equal(await desktop.evaluate(() => window.joinedCamera.enabled), false);
  await previewLiveCamera(desktop, '[data-settings]');
  await checkMutedMic(desktop, '[data-settings]');
  await checkProfile(desktop, 'set-avatar');
  console.log('Both roles can edit a photo and check a muted microphone privately.');
  assert.ok(await desktop.$('[data-settings] [data-act=backup-on]:checked'));
  console.log('The GM and player can preview locally without changing the camera sent to the table.');
  await desktop.click('[data-settings] details.media-options > summary');
  for (const width of [620, 260]) {
    const fields = await desktop.$eval('[data-settings]', (panel, width) => {
      panel.style.width = width + 'px';
      return [...panel.querySelectorAll('details.media-options > label > select')].map(field => {
        const { left, right, width } = field.getBoundingClientRect();
        return { left, width, inside: right <= panel.getBoundingClientRect().right };
      });
    }, width);
    assert.equal(fields.length, 3);
    assert.ok(fields.every(f => f.inside && f.width > 0 && f.left === fields[0].left && f.width === fields[0].width));
  }
  await checkHint(desktop, settingsData);
  await desktop.click(settingsData);
  await desktop.waitForSelector(headerData + ':enabled:checked');
  await checkHint(desktop, headerData);
  assert.equal(await desktop.evaluate(() => window.testRoom.opts.saveData && window.joinedCamera.readyState === 'ended'), true);
  await desktop.setViewport({width: 390, height: 844});
  await desktop.waitForSelector('.table.phone ' + headerData + ':checked');
  await desktop.setViewport({width: 1024, height: 768});
  await desktop.waitForSelector('.table:not(.phone) ' + headerData + ':checked');
  await desktop.click(headerData);
  await desktop.waitForSelector(settingsData + ':enabled:not(:checked)');
  assert.equal(await desktop.$(headerData), null);
  assert.equal(await desktop.evaluate(() => window.testRoom.opts.saveData), false);
  await desktop.waitForSelector('[data-act=enable-camera]');
  await desktop.goto('about:blank');
  await desktop.goto(latest + '&fake=1&data=1');
  await desktop.waitForSelector(joinData + ':not(:checked)');
  console.log('The desktop checkbox survives resize and reload. Settings and the active indicator stay in sync.');
  await desktop.evaluate(async () => (await import('/src/state/prefs.ts')).savePrefs({ saveData: undefined }));
  await desktop.close();

  // A new invitation works at an empty table, with no GM admission or prior visit.
  const phone = await localPage();
  await phone.evaluateOnNewDocument(() => { delete window.showDirectoryPicker; });
  await phone.setViewport({ width: 820, height: 1180, isMobile: true, hasTouch: true });
  await phone.goto(latest + '&fake=1');
  await phone.waitForSelector(joinData + ':not(:checked)');
  assert.ok(await phone.$eval('.data-choice small', el => el.offsetHeight > 0));
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  assert.equal(await phone.$eval(joinData, el => el.checked), false);
  await phone.goto('about:blank');
  await phone.goto(latest + '&fake=1&auto=1');
  await phone.waitForSelector('.table.phone[data-session=checking]');
  await page.bringToFront();

  await act('start-session');
  await wait(active);
  await page.evaluate(() => {
    const key = 'table.gm.live';
    const old = JSON.parse(localStorage.getItem(key));
    // Simulate a previous evening, including the timestamps of any earlier End.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('table.clock.')) localStorage.removeItem(k);
    }
    old.closed = 0;
    old.aliveAt = Date.now() - 125_000;
    old.startedAt = old.aliveAt - 60_000;
    localStorage.setItem(key, JSON.stringify(old));
  });
  await page.reload();
  await wait('.table[data-session=checking]');
  assert.equal(await page.$('[data-act=table-start], [data-act=end], .timer'), null);
  await wait(idle);
  assert.equal((await record()).startedAt, null);
  console.log('A stale heartbeat with no remaining players returns to an idle table.');

  await phone.bringToFront();
  await phone.waitForSelector(idle + ' [data-gm-away]', { visible: true });
  await phone.waitForSelector(headerData + ':checked', { visible: true });
  assert.match(await phone.$eval(headerData, el => el.labels[0].innerText), /Low bandwidth mode/);
  await phone.waitForSelector('[data-voice-summary]', { visible: true });
  assert.equal(await phone.$('[data-kind=cam]'), null);
  await phone.waitForSelector('[data-act=files-toggle]', { visible: true });
  await phone.click('[data-act=chat-toggle]');
  await phone.waitForSelector('[data-chat-input]:enabled', { visible: true });
  await phone.type('[data-chat-input]', 'Keep my draft');
  await phone.waitForSelector('[data-act=panel-mic]', { visible: true });
  await phone.tap('[data-act=panel-close]');
  await phone.waitForSelector('[data-chat-input]', { hidden: true });
  await phone.tap('[data-act=files-toggle]');
  await phone.waitForSelector('[data-act=files-browser]:enabled', { visible: true });
  await phone.waitForSelector('[data-act=files-folder]:disabled', { visible: true });
  assert.match(await phone.$eval('[data-storage]', el => el.innerText), /Folder selection is unavailable/);
  assert.match(await phone.$eval('[data-storage] [data-backup-told]', el => el.innerText), /The GM can read/);
  const setupBackup = '[data-storage] [data-act=backup-on]';
  assert.ok(await phone.$(setupBackup + ':checked'));
  await phone.tap(setupBackup);
  await phone.waitForSelector(setupBackup + ':not(:checked)');
  await phone.tap(setupBackup);
  await phone.waitForSelector(setupBackup + ':checked');
  await phone.tap('[data-act=files-browser]');
  await phone.waitForSelector('[data-act=file-new-note]:enabled', { visible: true });
  await phone.tap('[data-act=file-new-note]');
  await phone.type('[data-files-newname]', 'Phone');
  await phone.tap('[data-act=file-create]');
  await phone.waitForSelector('[data-act=file-back]', { visible: true });
  await phone.waitForSelector('[data-act=file-settings]:disabled', { visible: true });
  assert.match(await phone.$eval('.files-head', el => el.innerText), /Close the file/);
  await phone.tap('[data-act=file-back]');
  await phone.waitForSelector('[data-act=file-settings]:enabled', { visible: true });
  await phone.tap('[data-act=recover-files]');
  await phone.waitForFunction(() => document.activeElement?.matches('[data-backup] > summary'));
  await phone.tap('[data-act=panel-close]');
  await phone.tap('[data-act=files-toggle]');
  await phone.waitForSelector('[data-act=file-settings]:enabled', { visible: true });
  await phone.tap('[data-act=file-settings]');
  await phone.waitForSelector('[data-set=files] [data-act=files-change]', {visible:true});
  assert.ok(await phone.$eval('[data-set=files]', el => {
    const description = el.querySelector('small').getBoundingClientRect();
    const button = el.querySelector('[data-act=files-change]').getBoundingClientRect();
    return description.bottom <= button.top || description.right <= button.left;
  }));
  // One action saves every file of the seat as one archive, also on a phone that cannot choose a folder.
  await phone.evaluate(() => {
    window.savedFiles = [];
    HTMLAnchorElement.prototype.click = function () { window.savedFiles.push({ name: this.download, url: this.href }); };
  });
  await phone.tap('[data-set=files] [data-act=files-export]');
  await phone.waitForFunction(() => window.savedFiles.length === 1);
  const exported = await phone.evaluate(async () => ({
    name: window.savedFiles[0].name,
    bytes: [...new Uint8Array(await (await fetch(window.savedFiles[0].url)).arrayBuffer())],
  }));
  assert.match(exported.name, /^my-files-\d{4}-\d\d-\d\d\.zip$/);
  const unpacked = await mkdtemp(join(tmpdir(), 'ttrpg-ninja-export-'));
  await writeFile(join(unpacked, 'files.zip'), Buffer.from(exported.bytes));
  try {
    // An ordinary unzip program must accept it, checksums included.
    execFileSync('unzip', ['-q', 'files.zip'], { cwd: unpacked, stdio: 'pipe', env: { ...process.env, LC_ALL: 'C.UTF-8' } });
    assert.deepEqual((await readdir(unpacked)).sort(), ['Phone.md', 'files.zip']);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    console.log('NOT CHECKED: unzip is not installed, so the exported archive was not opened.');
  }
  await rm(unpacked, { recursive: true, force: true });
  // The backup is on for a player, waits in Low bandwidth mode, and says that the GM can read the files.
  assert.ok(await phone.$('[data-set=files] [data-act=backup-on]:checked'));
  assert.match(await phone.$eval('[data-backup] summary', el => el.innerText), /Backup paused/);
  assert.match(await phone.$eval('[data-backup]', el => el.textContent), /The GM can read/);
  // Until the first complete backup the files are in one place only, and the page says so.
  assert.match(await phone.$eval('[data-set=files] [data-no-backup]', el => el.innerText), /No complete backup confirmed/);
  await phone.tap('[data-act=files-change]');
  await phone.waitForSelector('[data-act=files-folder]:disabled', { visible: true });
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await phone.tap('[data-act=panel-close]');
  await phone.tap('[data-act=chat-toggle]');
  await phone.waitForSelector('[data-chat-input]:enabled', { visible: true });
  assert.equal(await phone.$eval('[data-chat-input]', el => el.value), 'Keep my draft');
  // Simulate a connected GM and a request that never reaches the GM's page.
  // A personal link listens to the GM only after it proved the invitation key.
  const gmKey = await page.evaluate(async gm => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test');
    for await (const [, dir] of await root.getDirectoryHandle('games')) {
      const game = JSON.parse(await (await (await dir.getFileHandle('game.json')).getFile()).text());
      if (game.gmId === gm) return game.access.privateKey;
    }
  }, new URLSearchParams(new URL(latest).hash.slice(1)).get('gm'));
  await phone.evaluate(async gmKey => {
    const { make } = await import('/src/protocol/messages.ts');
    const { signGm } = await import('/src/state/access.ts');
    const room = window.testRoom;
    const params = new URLSearchParams(location.hash.slice(1));
    const gm = params.get('gm');
    const trySend = room.trySend.bind(room);
    const proved = new Promise(resolve => {
      room.trySend = (msg, uuid) => {
        if (msg.t !== 'challenge' || uuid !== 'local-gm') return trySend(msg, uuid);
        void signGm(gmKey, room.opts.room, gm, params.get('id'), msg.nonce).then(signature => {
          room.onMessage(make(gm, { t: 'gmProof', nonce: msg.nonce, signature }), 'local-gm');
          resolve();
        });
        return true;
      };
    });
    room.peers.set(gm, { id: gm, uuid: 'local-gm', name: 'GM', stream: new MediaStream(), link: 'ok' });
    await proved;
    await new Promise(resolve => setTimeout(resolve, 100));
    const music = new AudioContext().createMediaStreamDestination().stream;
    room.watchMusic = id => { room.music = id ? music : null; };
    room.onMessage(make(gm, {
      t: 'roster', closed: 0, startedAt: Date.now(), gmName: 'GM', music: true, musicFeed: `${gm}_abcdefghij_music`,
      people: [{ id: params.get('id'), name: 'Ann', role: 'player' }],
    }), 'local-gm');
    room.trySend = msg => msg.t === 'say';
  }, gmKey);
  await phone.waitForSelector('.table.phone[data-session=active]');
  await phone.tap('[data-act=chat-send]');
  await phone.waitForSelector('.chat [data-chat-unconfirmed]', { visible: true, timeout: 10_000 });
  await phone.tap('[data-act=panel-close]');
  await phone.waitForSelector('.banner [data-chat-unconfirmed]', { visible: true });
  await phone.tap('[data-chat-unconfirmed] button');
  await phone.waitForSelector('[data-chat-unconfirmed]', { hidden: true });
  assert.equal(await phone.$('[data-music-bar]'), null);
  await phone.tap('[data-act=data-music]');
  await phone.waitForSelector('[data-music-volume]:enabled', { visible: true });
  assert.equal(await phone.$('[data-act=music-stop-bar], [data-music-level]'), null);
  assert.ok(await phone.evaluate(() => document.querySelector('[data-music-bar]').getBoundingClientRect().bottom
    <= document.querySelector('[data-act=data-music]').getBoundingClientRect().top));
  await phone.tap('[data-act=music-mute]');
  await phone.waitForFunction(() => document.querySelector('[data-music-sound]')?.muted);
  assert.match(await phone.$eval('[data-act=music-mute]', el => el.innerText), /Unmute for me/);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await phone.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true });
  await phone.waitForSelector('.table.phone ' + headerData + ':checked');
  await phone.setViewport({ width: 1150, height: 700, isMobile: true, hasTouch: true });
  await phone.waitForSelector('.table:not(.phone) ' + headerData + ':checked');
  assert.equal(await phone.evaluate(() => window.testRoom.opts.saveData), true);
  await phone.tap(headerData);
  await phone.waitForSelector('.table:not(.phone) [data-act=enable-camera]');
  assert.equal(await phone.$('[data-act=save-data]'), null);
  assert.equal(await phone.evaluate(() => window.testRoom.opts.saveData), false);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await phone.waitForSelector('.table.phone ' + headerData + ':not(:checked)', {visible: true});
  await phone.reload();
  await phone.waitForSelector(headerData + ':not(:checked)');
  await phone.close();
  await page.bringToFront();
  console.log('A new seat can join an empty table on a phone and use chat and files.');

  await act('table-start');
  await wait(active);
  await act('open-settings');
  await act('reset-links');
  await act('reset-links-yes');
  await wait('[data-act=join-table]');
  await changed(latest);
  assert.equal(await record(), null);
  assert.deepEqual(errors, []);
  console.log('Resetting links closes the running table.');

  const invitation = await link();
  // A site without backups: both roles are told that nothing else holds their files.
  const unsynced = { ...features, backup: false };
  const gmOff = await localPage(unsynced);
  await gmOff.goto(base + '#store=test&fake=1');
  await gmOff.waitForSelector('[data-anchor=files] [data-no-backup]', { visible: true });
  assert.match(await gmOff.$eval('[data-anchor=files] [data-no-backup]', el => el.innerText), /Back up your campaign folder.*no automatic backup for the GM/s);
  assert.equal(await gmOff.$('[data-backups]'), null);
  await gmOff.close();
  // A new device: the note is there when the place is chosen and stays in the file settings.
  const fresh = await browser.createBrowserContext();
  const playerOff = await localPage(unsynced, fresh);
  await playerOff.evaluateOnNewDocument(() => { delete window.showDirectoryPicker; });
  await playerOff.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await playerOff.goto(invitation + '&fake=1&auto=1');
  await playerOff.waitForSelector('[data-act=files-toggle]', { visible: true });
  await playerOff.tap('[data-act=files-toggle]');
  await playerOff.waitForSelector('[data-storage] [data-no-backup]', { visible: true });
  await playerOff.tap('[data-act=files-browser]');
  await playerOff.waitForSelector('[data-act=file-settings]:enabled', { visible: true });
  await playerOff.tap('[data-act=file-settings]');
  await playerOff.waitForSelector('[data-set=files] [data-no-backup]', { visible: true });
  assert.match(await playerOff.$eval('[data-set=files] [data-no-backup]', el => el.innerText), /No automatic GM backup.*in this browser on this device/s);
  assert.equal(await playerOff.$('[data-backup], [data-storage] [data-no-backup]'), null);
  await fresh.close();
  assert.deepEqual(errors, []);
  console.log('With backups disabled, players see where files live and GMs see how to preserve their campaign.');
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const source = await root.getDirectoryHandle('table-test');
    await source.getFileHandle('unrelated.txt', { create: true });
    const archive = await source.getDirectoryHandle('removed', { create: true });
    await archive.getFileHandle('archived.md', { create: true });
    window.showDirectoryPicker = () => root.getDirectoryHandle('backup', { create: true });
  });
  await act('workspace-change');
  await act('storage-cancel');
  assert.equal(await page.evaluate(async () => (await (await showDirectoryPicker()).keys().next()).done), true);
  await act('workspace-change');
  await act('storage-copy');
  await page.waitForFunction(() => document.querySelector('.workspace .mono')?.innerText === 'backup/');
  await wait(player);
  assert.equal(await link(), invitation);
  assert.deepEqual(await page.evaluate(async () => {
    const backup = await showDirectoryPicker();
    const names = [];
    for await (const name of backup.keys()) names.push(name);
    await (await backup.getDirectoryHandle('removed')).getFileHandle('archived.md');
    return names.sort();
  }), ['games', 'removed', 'table.json']);
  await page.reload();
  await wait(player);
  assert.equal(await page.$eval('.workspace .mono', el => el.innerText), 'backup/');
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('table-test');
  });
  await act('workspace-change');
  await wait('[data-act=storage-copy]:disabled');
  await act('storage-switch');
  await page.waitForFunction(() => document.querySelector('.workspace .mono')?.innerText === 'table-test/');
  await wait(player);
  assert.equal(await link(), invitation);
  assert.deepEqual(errors, []);
  console.log('The GM can copy the workspace, reload and switch back without copying unrelated files.');

  // Every invitation carries the GM's public key. The game file alone opens the game on another machine.
  const param = (url, name) => new URLSearchParams(new URL(url).hash.slice(1)).get(name);
  const pin = param(invitation, 'pin');
  assert.match(pin, /^[\w-]{87}$/);
  const sharedLinks = (await page.$$eval('[data-link]', els => els.map(el => el.dataset.link))).filter(url => url.includes('guest='));
  assert.deepEqual([...new Set(sharedLinks.map(url => param(url, 'guest')))].sort(), ['guest', 'rec', 'watch']);
  for (const url of sharedLinks) assert.equal(param(url, 'pin'), pin);
  await page.evaluate(() => {
    window.showOpenFilePicker = async () => ['bad.pdf', 'good.md'].map(name => ({
      getFile: async () => new File(['plain text'], name),
    }));
  });
  await act('open-folder');
  await page.waitForFunction(() => document.body.innerText.includes('Added 1 file.') && document.body.innerText.includes('bad.pdf'));
  await page.evaluate(() => {
    window.showOpenFilePicker = async ({ startIn }) => { window.browsedFolder = startIn.name; return []; };
  });
  assert.equal(await page.$('[data-act=move-game]'), null);
  await page.click('[data-anchor=files] [data-section=move] summary');
  assert.match(await page.$eval('[data-section=move] ol', el => el.innerText), /Existing links keep working/);
  await act('browse-campaign');
  await page.waitForFunction(() => window.browsedFolder);
  const folder = await page.$eval('[data-section=move] code', el => el.innerText);
  await page.evaluate(() => {
    window.savedFiles = [];
    HTMLAnchorElement.prototype.click = function () { window.savedFiles.push({ name: this.download, url: this.href }); };
  });
  assert.ok(await page.$('[data-section=move] details:not([open]) [data-act=save-game-file]'));
  await page.click('[data-section=move] [data-access-only] summary');
  assert.match(await page.$eval('[data-section=move] [data-access-only]', el => el.innerText), /player backups.*stay behind/);
  await act('save-game-file');
  await page.waitForFunction(() => window.savedFiles.length === 1);
  const gameFile = await page.evaluate(async () => ({ name: window.savedFiles[0].name, text: await (await fetch(window.savedFiles[0].url)).text() }));
  const savedGame = JSON.parse(gameFile.text);
  assert.equal(gameFile.name, 'game.json');
  assert.equal(folder, `games/${savedGame.id}/`);
  assert.equal(await page.evaluate(() => window.browsedFolder), savedGame.id);
  assert.equal(savedGame.access.pin, pin);
  const machine = await browser.createBrowserContext();
  const other = await localPage(features, machine);
  await other.goto(base + '#store=test&fake=1');
  await other.waitForSelector('[data-section=storage]');
  await other.evaluate(async (id, text) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test', { create: true });
    const dir = await (await root.getDirectoryHandle('games', { create: true })).getDirectoryHandle(id, { create: true });
    const out = await (await dir.getFileHandle('game.json', { create: true })).createWritable();
    await out.write(text);
    await out.close();
  }, savedGame.id + ' (1)', gameFile.text);
  await other.reload();
  // A folder with another name is reported, not opened: the game would be saved twice.
  await other.waitForSelector(`[data-misplaced="${savedGame.id} (1)"]`);
  assert.equal(await other.$(player), null);
  await other.evaluate(async (id, text) => {
    const games = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test')).getDirectoryHandle('games');
    await games.removeEntry(id + ' (1)', { recursive: true });
    const out = await (await (await games.getDirectoryHandle(id, { create: true })).getFileHandle('game.json', { create: true })).createWritable();
    await out.write(text);
    await out.close();
  }, savedGame.id, gameFile.text);
  await other.reload();
  await other.waitForSelector(player, { visible: true });
  assert.equal(await other.$('[data-misplaced]'), null);
  assert.equal(await other.$eval(player, el => el.dataset.link), invitation);
  await (await other.waitForSelector('[data-act=start-session]:enabled')).click();
  await other.waitForSelector('.table[data-session=active]');
  // The table moves between browsers or machines. The room here is local, so the two ends are driven by hand.
  const running = () => other.evaluate(() => JSON.parse(window.testRoom.opts.seat.handover()));
  const handedOver = await running();
  assert.equal(handedOver.gameId, savedGame.id);
  assert.ok(Number.isFinite(handedOver.startedAt));
  // This device took over: it carries on with the session the other device was running, on a new connection.
  const earlier = handedOver.startedAt - 60_000;
  // The session is remembered at once, so a reload before the table is back carries on with it too.
  assert.deepEqual(await other.evaluate(state => {
    window.replacedRoom = window.testRoom;
    return [window.testRoom.opts.onHandover(state), JSON.parse(localStorage.getItem('table.gm.live')).startedAt];
  }, { ...handedOver, startedAt: earlier }), [true, earlier]);
  await other.waitForFunction(() => window.testRoom !== window.replacedRoom);
  await other.waitForSelector('.table[data-session=active]');
  assert.equal((await running()).startedAt, earlier);
  // A tab that cannot load the game must not steal the active GM's Web Lock.
  const second = await localPage(features, machine);
  await second.goto(base + '#store=test&fake=1');
  await second.waitForSelector('[data-act=take-over]');
  await second.evaluate(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function(key) {
      return key === 'table.gm.live' ? null : get.call(this, key);
    };
  });
  await second.click('[data-act=take-over]');
  await second.waitForSelector('.warn');
  assert.equal((await running()).startedAt, earlier);
  await second.close();
  await other.bringToFront();
  if (!await other.$('[data-chat-input]')) await other.click('[data-act=chat-toggle]');
  await other.waitForSelector('[data-chat-input]', { visible: true });
  await other.type('[data-chat-input]', 'Recover my GM draft');
  await other.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File(['a private draft'], 'draft.md'));
    document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await other.waitForSelector('[data-chat-paste]');
  // The GM's ID is in use elsewhere: the page offers the switch in the GM's words.
  await other.evaluate(() => { window.testRoom.seat = 'occupied'; window.testRoom.onChange(); });
  assert.match(await (await other.waitForSelector('[data-seat-status=occupied] h1')).evaluate(el => el.innerText), /already open on another device/);
  await other.evaluate(() => { window.testRoom.seat = 'incompatible'; window.testRoom.onChange(); });
  const mismatch = await other.waitForSelector('[data-seat-status=incompatible]');
  assert.match(await mismatch.evaluate(el => el.innerText), /reload the older tab/);
  assert.doesNotMatch(await mismatch.evaluate(el => el.innerText), /Open without handover/);
  // Another device took over from this one: the page leaves the table, says so and forgets the session.
  // It forgets its table only after it has left the room, so the answer to the other device gets out first.
  await other.evaluate(() => { window.testRoom.seat = 'moved'; window.testRoom.onChange(); });
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(await other.$('[data-act=moved-ok]'), null);
  await other.evaluate(() => { window.testRoom.status = 'left'; window.testRoom.onChange(); });
  await other.waitForSelector('[data-act=moved-ok]');
  assert.equal(await other.$eval('textarea', el => el.value), 'Recover my GM draft');
  assert.match(await other.$eval('body', el => el.innerText), /Download draft.md/);
  await other.click('[data-act=moved-ok]');
  await other.waitForSelector('[data-act=start-session]:enabled');
  assert.equal(await other.evaluate(() => localStorage.getItem('table.gm.live')), null);
  // A game file that lost its key gets a new one. The GM is told that earlier links stopped working, until dismissed.
  await other.evaluate(async id => {
    const games = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test')).getDirectoryHandle('games');
    const file = await (await games.getDirectoryHandle(id)).getFileHandle('game.json');
    const { access, ...game } = JSON.parse(await (await file.getFile()).text());
    const out = await file.createWritable();
    await out.write(JSON.stringify(game));
    await out.close();
  }, savedGame.id);
  await other.reload();
  assert.match(await (await other.waitForSelector('[data-rekeyed]')).evaluate(el => el.innerText), /new key/);
  await other.waitForSelector(player, { visible: true });
  assert.notEqual(param(await other.$eval(player, el => el.dataset.link), 'pin'), pin);
  await other.click('[data-act=rekeyed-ok]');
  await other.waitForSelector('[data-rekeyed]', { hidden: true });
  await other.reload();
  await other.waitForSelector(player, { visible: true });
  assert.equal(await other.$('[data-rekeyed]'), null);
  // A game.json from another machine is added from the new game form. One that is already here asks first.
  // Here it brings the first key back, so the links sent before the key was lost work again.
  const files = await mkdtemp(join(tmpdir(), 'ttrpg-ninja-game-file-'));
  await writeFile(join(files, 'game.json'), gameFile.text);
  await writeFile(join(files, 'notes.json'), '{"hello":"there"}');
  await other.click('[data-act=picker]');
  await (await other.waitForSelector('[data-act=new-game]:enabled')).click();
  await (await other.waitForSelector('[data-section=add-game-file]:not([open]) summary')).click();
  const fileInput = await other.waitForSelector('[data-act=add-game-file]');
  await fileInput.uploadFile(join(files, 'notes.json'));
  assert.match(await (await other.waitForSelector('[data-add-game=error]')).evaluate(el => el.innerText), /not a game\.json/);
  await fileInput.uploadFile(join(files, 'game.json'));
  assert.match(await (await other.waitForSelector('[data-add-game=exists]')).evaluate(el => el.innerText), /already in this folder/);
  await other.click('[data-act=add-game-replace]');
  await other.waitForSelector(player, { visible: true });
  assert.equal(await other.$eval(player, el => el.dataset.link), invitation);
  assert.equal(await other.$('[data-section=add-game-file]'), null);
  await rm(files, { recursive: true, force: true });
  // A link cut short on the way says so. It does not show the GM's start page.
  const cut = await localPage(features, machine);
  await cut.goto(sharedLinks.find(url => /pin=[\w-]+$/.test(url)).slice(0, -5));
  await cut.waitForSelector('[data-left=damaged]');
  await machine.close();
  assert.deepEqual(errors, []);
  console.log('Shared links carry the GM’s key. The saved game file opens the same game and links on another machine, only from a folder named after it.');
  console.log('A GM page that takes the table over carries on with the running session. The page that gave it up leaves and says so.');
  console.log('A game file without its key gets a new one, and the GM is told to send new links.');
  console.log('A player exports all files as one archive that an ordinary unzip program opens.');
  console.log('A game.json from another machine is added from the new game form, and replaces a game already here only after a yes.');

  // A game saved by a newer app is shown, not played or changed. Other games stay usable.
  await page.evaluate(async () => {
    const games = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test')).getDirectoryHandle('games');
    for await (const [, dir] of games) {
      const file = await dir.getFileHandle('game.json');
      const game = JSON.parse(await (await file.getFile()).text());
      const out = await file.createWritable();
      await out.write(JSON.stringify({ ...game, formatVersion: 99 }));
      await out.close();
    }
  });
  await page.reload();
  await wait('[data-act=start-session]:disabled');
  await wait('[data-act=join-table]:disabled');
  assert.match(await page.$eval('.settings .banner', el => el.innerText), /This game was saved by a newer version/);
  assert.equal(await page.$('[aria-label="More for Ann"]'), null);
  await page.click('[data-act=picker]');
  await wait('[data-act=new-game]:enabled');
  assert.deepEqual(errors, []);
  console.log('A game from a newer app is read-only and cannot be opened as a table. New games are still possible.');
} finally {
  await browser?.close();
  await server.close();
  await rm(tmp, { recursive: true, force: true });
}
