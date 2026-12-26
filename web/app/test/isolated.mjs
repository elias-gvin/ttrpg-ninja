// Run from web/app with CHROME pointing to a local Chromium executable.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { watch: null, hmr: false, host: '127.0.0.1', port: 5426, strictPort: true } });
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [],
  });
  const errors = [];
  const fixturePage = async context => {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === base + 'config.js'
      ? r.respond({contentType: 'text/javascript', body: 'window.tableConfig = {features: {browserRecording: true, boardAnnotations: true}};'})
      : /^https?:/.test(r.url()) && !r.url().startsWith(base) ? r.abort() : r.continue());
    await page.goto(base + '#store=test');
    return page;
  };
  const page = await fixturePage(browser);
  const name = '[data-section=new-game] input';
  await page.waitForSelector(name);
  await page.type(name, 'Disposable');
  await page.keyboard.press('Enter');
  const copy = '[data-section=record-all] [data-link]';
  await page.waitForSelector(copy);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('blocked'); }; });
  await page.click(copy);
  await page.waitForSelector('.manual-copy input');
  assert.equal(await page.$eval('.manual-copy input', el => el.value), await page.$eval(copy, el => el.dataset.link));
  console.log('Clipboard denial offers the correct recording URL.');

  await page.evaluate(() => import('/test/isolated.jsx').then(() => window.compactTile()));
  await page.locator('.tile-menu').click();
  const reachable = selector => page.$eval(selector, el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
      el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  assert.ok(await reachable('.tile input[type=range]'));
  assert.ok(await reachable('.tile .danger'), 'The bottom action must be clickable outside a compact tile');
  await page.click('.tile .danger');
  await page.waitForSelector('.tile [data-act=remove]');
  assert.ok(await reachable('.tile [data-act=remove]'));
  console.log('Compact participant tiles keep the volume and disconnect controls in reach.');

  await page.evaluate(() => window.mountBoard(true));
  await page.waitForFunction(() => window.saved && JSON.parse(window.saved).elements.length === 1);
  await page.evaluate(() => { window.diskFull = true; });
  await page.click('[data-testid=toolbar-rectangle]');
  await page.mouse.move(230, 216);
  await page.mouse.down();
  await page.mouse.move(390, 320, { steps: 6 });
  await page.mouse.up();
  await page.waitForSelector('[data-board-note] button');
  await page.evaluate(() => { window.diskFull = false; });
  await page.click('[data-board-note] button');
  await page.waitForFunction(() => JSON.parse(window.saved).elements.length === 2);
  await page.evaluate(() => window.mountBoard(false));
  await page.waitForSelector('[data-board]', { hidden: true });
  assert.equal(await page.evaluate(() => window.boardReady), false);
  await page.evaluate(() => window.mountBoard(true));
  await page.waitForSelector('[data-board][data-els="2"]');
  await page.waitForFunction(() => window.boardReady);
  // Give an accidental second import time to autosave.
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.equal(await page.evaluate(() => JSON.parse(window.saved).elements.length), 2);
  console.log('Imported board survives save failure, retry and remount.');

  const saved = await page.evaluate(() => window.saved);
  assert.equal(JSON.parse(saved).appState.theme, undefined);
  const counters = await page.evaluate(() => [window.sceneReports, window.boardWrites]);
  await page.$eval('[data-board]', el => { el.original = true; });

  const pixels = async (target, theme) => {
    await target.bringToFront();
    const selector = '[data-board] .excalidraw';
    await target.waitForFunction((sel, dark) => {
      const area = document.querySelector(sel);
      return area?.classList.contains('theme--dark') === dark &&
        area.querySelector('canvas.static')?.width > 0;
    }, {}, selector, theme === 'dark');
    await target.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const clip = await (await target.$(selector)).boundingBox();
    const png = await target.screenshot({ clip, encoding: 'base64' });
    return target.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      return window.boardColors(img);
    }, png);
  };
  const checkMap = ({ yellow, blue, light, dark }, theme) => {
    assert.ok(yellow > 500 && blue > 500, `Map colors in ${theme} theme: ${yellow} yellow, ${blue} blue pixels`);
    assert.ok(theme === 'light' ? light > dark : dark > light, `Canvas contrast in ${theme} theme`);
  };
  const mountPeer = async on => {
    const context = await browser.createBrowserContext();
    const peer = await fixturePage(context);
    await peer.evaluate(async (board, method) => {
      window.saved = board;
      await import('/test/isolated.jsx');
      window.deviceTheme('light');
      window[method]('player');
    }, saved, on);
    await peer.waitForSelector('[data-board=view][data-els="2"]');
    return [context, peer];
  };

  assert.equal(JSON.parse(saved).files.mapFile.dataURL, await page.evaluate(() => window.originalMap));
  const [playerContext, player] = await mountPeer('viewer');
  const [obsContext, obs] = await mountPeer('recordBoard');
  await page.evaluate(() => window.deviceTheme('light'));
  checkMap(await pixels(page, 'light'), 'light');
  await page.evaluate(() => window.deviceTheme('dark'));
  checkMap(await pixels(page, 'dark'), 'dark');
  await page.evaluate(() => window.deviceTheme('light'));
  checkMap(await pixels(page, 'light'), 'light');
  checkMap(await pixels(player, 'light'), 'light');
  checkMap(await pixels(obs, 'dark'), 'dark');
  await player.evaluate(() => window.tableTheme('dark'));
  checkMap(await pixels(player, 'dark'), 'dark');
  await player.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await player.evaluate(() => { window.tableTheme(undefined); window.deviceTheme('system'); });
  await player.waitForSelector('[data-board] .excalidraw.theme--dark');
  await player.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  checkMap(await pixels(player, 'light'), 'light');
  assert.equal(await page.$eval('[data-board]', el => el.original), true);
  assert.deepEqual(await page.evaluate(() => [window.sceneReports, window.boardWrites]), counters);
  await playerContext.close();
  await obsContext.close();
  await page.bringToFront();
  console.log('The editor, player and OBS display the local theme and original map colors. Theme switches do not remount or save the board.');

  await page.evaluate(() => window.mountBoard(true, true));
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => window.deviceTheme(theme), theme);
    await page.waitForFunction(dark => {
      const area = document.querySelector('[data-board=gm] .excalidraw');
      return area?.classList.contains('theme--dark') === dark;
    }, {}, theme === 'dark');
    const before = await page.evaluate(() => window.boardVideo.currentTime);
    await page.waitForFunction(before => window.boardVideo.currentTime > before + 0.3,
      { timeout: 5000 }, before);
    const frame = await page.evaluate(() => window.boardColors(window.boardVideo));
    checkMap(frame, theme);
    assert.ok(frame.ink > 100, `Recording preserves the brush color in ${theme} theme`);
  }
  await page.evaluate(() => window.setBoardHidden(true));
  await page.waitForFunction(() => {
    const frame = window.boardColors(window.boardVideo);
    return frame.light > 100 && !frame.yellow && !frame.blue && !frame.ink;
  }, { timeout: 5000 });
  await page.evaluate(() => window.setBoardHidden(false));
  await page.waitForFunction(() => window.boardColors(window.boardVideo).ink > 100);
  console.log('The local board recording retains map contrast and brush color through a theme change.');

  for (const role of ['player', 'guest', 'spectator', 'rec']) {
    await page.evaluate(role => window.viewer(role), role);
    await page.waitForSelector('[data-board=view][data-grid=true][data-els="2"]');
    await page.evaluate(() => window.sendGrid(false));
    await page.waitForSelector('[data-board=view][data-grid=false][data-els="2"]');
    assert.equal(await page.$('[data-board=view] [data-testid=toolbar-rectangle]'), null);
  }
  assert.equal(await page.$('[data-brush]'), null);
  const viewport = page.viewport();
  await page.setViewport({width:390,height:844,deviceScaleFactor:2});
  await page.evaluate(() => window.viewer('player'));
  await page.waitForSelector('[data-brush]',{visible:true});
  await page.focus('[data-brush]');
  await page.keyboard.press('Enter');
  const widths = '[aria-label="Brush width"]';
  await page.waitForSelector(`${widths} [aria-label="Medium Brush"][aria-pressed=true]`);
  const dots = await page.$$eval(`${widths} button span`, spans => spans.map(el => el.getBoundingClientRect().width));
  assert.deepEqual(dots, [4, 8, 16]);
  await page.focus(`${widths} [aria-label="Thick Brush"]`);
  await page.keyboard.press('Space');
  await page.waitForSelector(`${widths} [aria-label="Thick Brush"][aria-pressed=true]`);
  const touch = await page.createCDPSession();
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await page.touchscreen.touchStart(70,300);
  await page.touchscreen.touchMove(140,400);
  await page.touchscreen.touchMove(210,330);
  await page.touchscreen.touchEnd();
  await page.waitForFunction(() => window.inkSession.layer.marks.length===1, {timeout:3000});
  assert.equal(await page.evaluate(() => window.inkSession.layer.marks[0].width),8);
  await page.setViewport({width:844,height:390,deviceScaleFactor:2});
  await page.click('[aria-label="Undo my last action"]');
  await page.waitForSelector('[aria-label="Redo my last action"]:enabled');
  await page.click('[aria-label="Redo my last action"]');
  await page.waitForFunction(() => window.inkSession.layer.marks.length===1);
  await page.focus(`${widths} [aria-label="Thick Brush"]`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-brush][aria-pressed=false]:focus');
  await touch.send('Emulation.setTouchEmulationEnabled', {enabled:false});
  await touch.detach();
  await page.setViewport(viewport);
  console.log('Viewer modes keep the board read-only. Brush widths work by keyboard and touch strokes retain their selected width.');
  await page.evaluate(() => window.showChat(true));
  await page.waitForSelector('[data-chat-to]');
  await page.select('[data-chat-to]', 'a');
  await page.type('[data-chat-input]', 'secret');
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'test.txt'));
    document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    window.showChat(true, false);
  });
  await page.waitForSelector('[data-chat-input]', { hidden: true });
  await page.evaluate(() => window.showChat(false));
  await page.waitForSelector('[data-act=chat-send]:disabled');
  await page.focus('[data-chat-input]');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [window.calls, document.querySelector('[data-chat-input]').value,
    document.querySelector('[data-chat-to]').value]), [[], 'secret', 'a']);
  await page.evaluate(() => window.showChat(true));
  await page.waitForSelector('[data-act=chat-send]:enabled');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.calls), [{ name:'test.txt', to:'a', caption:'secret' }]);
  await page.waitForSelector('[data-chat-paste]', {hidden:true});
  await page.type('[data-chat-input]', '/br d20');

  assert.ok(await page.$eval('[data-act=chat-attach]', el => el.disabled));
  await page.$eval('[data-chat-input]', el => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, '');
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await page.waitForSelector('[data-act=chat-attach]:enabled');
  await page.$eval('[data-chat-input]', el => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(5400000)], 'файл_'.repeat(36) + '.pdf'));
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data, bubbles:true}));
  });
  await page.waitForSelector('[data-chat-note]');
  assert.ok(await page.$eval('[data-chat-note]', e => e.scrollWidth <= e.clientWidth &&
    e.textContent.includes('5.4 MB') && e.textContent.includes('3.2 MB')));
  console.log('Draft and pending attachment keep their audience. Rolls block attachments.');

  const game = await page.evaluate(() => {
    // Exercise the folder picker path without opening a native dialog or touching user files.
    window.destination = 'picked';
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(window.destination, { create: true });
    return window.fileTable();
  });
  await page.waitForFunction(() => ann.phase === 'in' && !ann.files.personal.busy);
  // The GM's page keeps backups and has none of its own. A player's page backs up unless switched off.
  assert.deepEqual(await page.evaluate(() => [!!gmPage.files.backupHost, !!gmPage.files.backup, !!ann.files.backupHost, ann.files.backup.flags.on, ann.files.backup.covers]),
    [true, false, false, true, false]);
  await page.evaluate(() => window.showFiles(ann));
  await page.waitForSelector('[data-act=files-browser]:enabled');
  await page.click('[data-act=files-browser]');
  await page.waitForSelector('[data-act=file-new-note]');
  await page.click('[data-act=file-new-note]');
  await page.type('[data-files-newname]', 'Sheet');
  await page.click('[data-act=file-create]');
  await page.waitForSelector('textarea[data-file-text]');
  await page.type('textarea[data-file-text]', 'sent');
  await page.waitForSelector('[data-file-save=saved]');
  await page.evaluate(() => ann.room.onTick());
  const annId = game.players[0].id;
  const backed = (area, name) => page.evaluate(async (id, area, name) => (await gmBackups.read(id, area, name))?.text() ?? null, annId, area, name);
  await page.waitForFunction(() => ann.files.backup.covers || ann.files.backup.error, { timeout: 12000 });
  assert.equal(await page.evaluate(() => ann.files.backup.error), '');
  // An ordinary file in the game folder, and not one of the GM's own files.
  assert.equal(await backed('', 'Sheet.md'), 'sent');
  assert.deepEqual(await page.evaluate(() => gmPage.files.workspace.fileList()), []);
  const confirmedSheet = '[data-file="Sheet.md"] .files-backed';
  await page.waitForSelector(confirmedSheet, { visible: true });
  assert.match(await page.$eval(confirmedSheet, el => el.getAttribute('aria-label')), /backed up to the GM/);
  assert.equal(await page.$('[data-backup-line], .files-limits'), null);
  await page.type('textarea[data-file-text]', 'x');
  await page.waitForSelector(confirmedSheet, { hidden: true });
  await page.keyboard.press('Backspace');
  await page.waitForSelector('[data-file-save=saved]');
  await page.evaluate(() => ann.files.backup.backUpNow());
  await page.waitForSelector(confirmedSheet, { visible: true });
  // A change keeps the version from before it. A deleted file is set aside and can be fetched back.
  const step = async (work, done, what) => {
    await page.evaluate(work);
    for (let i = 0; i < 100 && !await done(); i++) {
      await page.evaluate(() => { ann.files.backup.backUpNow(); });
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(await done(), what);
  };
  await step(() => ann.files.workspace.fileWrite('Backed.md', new Blob(['v1'])), async () => await backed('', 'Backed.md') === 'v1', 'a new file goes up');
  await step(async () => { const { entry } = await ann.files.workspace.fileRead('Backed.md'); await ann.files.workspace.fileWrite('Backed.md', new Blob(['v2']), entry.at); },
    async () => await backed('', 'Backed.md') === 'v2' && await backed('previous-versions', 'Backed.md') === 'v1', 'the earlier version is kept');
  await step(() => ann.files.workspace.fileDelete('Backed.md'),
    async () => await backed('', 'Backed.md') === null && await page.evaluate(() => ann.files.backup.gone.some(f => f.name === 'Backed.md')), 'a deleted file is set aside');
  assert.equal(await page.evaluate(async id => (await gmBackups.list(id, 'deleted-files')).length, annId), 1);
  await step(() => ann.files.backup.restore(ann.files.backup.gone.find(f => f.name === 'Backed.md')),
    async () => page.evaluate(async () => (await ann.files.workspace.fileList()).some(f => f.name === 'Backed.md') && (await ann.files.workspace.fileRead('Backed.md')).blob.text().then(t => t === 'v2')),
    'the deleted file comes back');
  await step(() => ann.files.workspace.fileDelete('Backed.md'), async () => await backed('', 'Backed.md') === null, 'and is set aside again');
  // The backup holds another version than this device, as after an edit on a second device. Nothing
  // is decided until the player answers, and "Use the GM backup" then replaces the file here.
  const local = name => page.evaluate(async name => (await ann.files.workspace.fileRead(name)).blob.text(), name);
  await step(() => ann.files.workspace.fileWrite('Twice.md', new Blob(['mine'])), async () => await backed('', 'Twice.md') === 'mine', 'a second file goes up');
  await page.evaluate(id => gmBackups.write(id, '', 'Twice.md', new Blob(['from the other device'])), annId);
  await step(() => {}, () => page.evaluate(() => ann.files.backup.conflicts.some(c => c.name === 'Twice.md')), 'the difference is asked about');
  await page.evaluate(() => ann.files.workspace.refresh());
  await page.waitForSelector('[data-file="Twice.md"]');
  assert.equal(await page.$('[data-file="Twice.md"] .files-backed'), null);
  assert.ok(await page.$(confirmedSheet));
  assert.deepEqual([await local('Twice.md'), await backed('', 'Twice.md')], ['mine', 'from the other device']);
  await page.evaluate(() => ann.files.backup.keep('Twice.md', 'theirs'));
  await page.waitForFunction(() => !ann.files.backup.busy && !ann.files.backup.conflicts.length, { timeout: 12000 });
  assert.deepEqual([await page.evaluate(() => ann.files.backup.error), await local('Twice.md')], ['', 'from the other device']);
  await step(() => ann.files.workspace.fileDelete('Twice.md'), async () => await backed('', 'Twice.md') === null, 'the second file is set aside');
  assert.equal(await page.evaluate(() => ann.files.backup.error), '');
  console.log('A player’s files are backed up to the GM’s game folder as ordinary files, with an earlier version and deleted files kept. Use the GM backup replaces the file here.');
  // A note's deleted text must not reappear through its old snapshots in an export.
  assert.deepEqual(await page.evaluate(async () => {
    const entry = await ann.files.workspace.fileWrite('Forgotten.md', new Blob(['private first draft']));
    await ann.files.workspace.fileWrite('Forgotten.md', new Blob(['private final draft']), entry.at);
    await ann.files.workspace.fileDelete('Forgotten.md');
    const removed = await (await ann.files.personal.exportAll()).text();
    await ann.files.workspace.fileWrite('Forgotten.md', new Blob(['fresh start']));
    const reused = await (await ann.files.personal.exportAll()).text();
    await ann.files.workspace.fileDelete('Forgotten.md');
    return [removed.includes('Sheet.md'), removed.includes('Forgotten.md'), reused.includes('fresh start'),
      reused.includes('private first draft'), reused.includes('private final draft')];
  }), [true, false, true, false, false]);
  await page.click('[data-act=file-back]');
  const press = async act => (await page.waitForSelector(`[data-act="${act}"]:enabled`, { visible: true })).click();
  // A dropped file that could not be added keeps its reason while the files are closed, and blocks a change of storage.
  await page.evaluate(() => {
    const write = ann.files.workspace.fileWrite;
    ann.files.workspace.fileWrite = async (name, ...rest) => {
      if (name === 'handout.pdf') throw new Error('The disk said no.');
      return write.call(ann.files.workspace, name, ...rest);
    };
    window.restoreWrite = () => { ann.files.workspace.fileWrite = write; };
    const data = new DataTransfer();
    data.items.add(new File(['%PDF-1.4'], 'handout.pdf', { type: 'application/pdf' }));
    document.querySelector('[data-files]').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true }));
  });
  const failedRow = '[data-file-adding="handout.pdf"][data-state=failed]';
  await page.waitForSelector(failedRow);
  // Another view takes the place of the files, as the chat does at the table.
  await page.evaluate(() => window.showChat(false));
  await page.waitForSelector('[data-files]', { hidden: true });
  await page.evaluate(() => window.showFiles(ann));
  assert.match(await (await page.waitForSelector(failedRow)).evaluate(el => el.textContent), /Not added: The disk said no\./);
  assert.ok(await page.$eval('[data-act=files-change]', el => el.disabled));
  await press('file-add-remove');
  await page.waitForSelector('[data-file-adding]', { hidden: true });
  await page.evaluate(() => window.restoreWrite());
  console.log('A file that could not be added stays in the list with its reason after the files were closed and opened again.');
  const sheet = () => page.evaluate(async () => (await ann.files.workspace.fileRead('Sheet.md')).blob.text());
  await press('files-change');
  await press('files-folder');
  await page.waitForSelector('[data-act=storage-copy].primary:enabled');
  await press('storage-cancel');
  assert.equal(await page.evaluate(async () => (await (await showDirectoryPicker()).keys().next()).done), true);
  await page.evaluate(() => {
    window.destination = 'failed';
    const write = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      if (this.name !== 'Sheet.md') return write.apply(this, args);
      FileSystemFileHandle.prototype.createWritable = write;
      throw new DOMException('Test disk full', 'QuotaExceededError');
    };
  });
  await press('files-folder');
  await press('storage-copy');
  await page.waitForSelector('.storage-dialog [role=alert]');
  assert.match(await page.$eval('.storage-dialog', el => el.innerText), /Test disk full/);
  await press('storage-cancel');
  assert.equal(await sheet(), 'sent');
  assert.equal(await page.evaluate(async game => {
    window.destination = 'picked';
    const { PersonalFiles } = await import('/src/state/personalFiles.ts');
    const saved = new PersonalFiles(game.room, game.players[0].id, () => {});
    await saved.restore();
    return saved.inBrowser;
  }, game), true);
  await press('files-folder');
  await press('storage-copy');
  await page.waitForFunction(() => document.querySelector('[data-files-own]')?.innerText.includes('picked/'));
  assert.equal(await sheet(), 'sent');
  await page.evaluate(async () => {
    const { entry } = await ann.files.workspace.fileRead('Sheet.md');
    await ann.files.workspace.fileWrite('Sheet.md', new Blob(['separate copy']), entry.at);
    window.destination = 'empty';
  });
  await press('files-change');
  await press('files-folder');
  await press('storage-switch');
  await page.waitForFunction(() => document.querySelector('[data-files-own]')?.innerText.includes('empty/'));
  assert.deepEqual(await page.evaluate(() => ann.files.workspace.fileList()), []);
  await press('files-change');
  await press('files-browser');
  await page.waitForSelector('[data-act=storage-copy]:disabled', { visible: true });
  await press('storage-switch');
  await page.waitForSelector('[data-file="Sheet.md"]');
  assert.equal(await sheet(), 'sent');
  console.log('A seat can cancel, copy, edit independently and switch back to the original browser files.');
  await page.waitForSelector('[data-act=file-send-copy]:enabled');
  await page.click('[data-act=file-send-copy]');
  await page.waitForSelector('[data-copy-recipient]');
  assert.match(await page.$eval('.files-confirm', el => el.innerText), /backup may give the GM a readable copy/);
  await page.evaluate(() => [...document.querySelectorAll('[data-copy-recipient]')].find(l => /Bob.*offline/.test(l.textContent)).querySelector('input').click());
  await page.evaluate(() => [...document.querySelectorAll('[data-copy-recipient]')].find(l => l.textContent.includes('GM')).querySelector('input').click());
  await page.click('[data-act=copy-send]');
  await page.waitForSelector('[data-copy-outbox]');
  assert.match(await page.$eval('[data-copy-outbox]', el => el.textContent), /Pending sends.*this browser/);
  // A sent file waits for the receiver's answer. Nothing is saved before Accept.
  await page.waitForFunction(() => gmPage.files.copies.offers.length === 1 && ann.files.copies.waiting.size === 1);
  assert.deepEqual(await page.evaluate(() => [gmPage.files.copies.offers[0].name, gmPage.files.workspace.lastCopy, [...ann.files.copies.waiting.values()]]), ['Sheet.md', '', ['answer']]);
  await page.waitForFunction(() => /waiting for them to accept/.test(document.querySelector('[data-copy-outbox]').textContent));
  await page.evaluate(() => { const [offer] = gmPage.files.copies.offers; gmPage.files.copies.accept(offer.from, offer.id); });
  await page.waitForFunction(() => ann.files.copies.pending.length === 1 && gmPage.files.workspace.lastCopy === 'Sheet.md');
  assert.equal(await page.evaluate(async () => (await gmPage.files.workspace.fileRead('Sheet.md')).blob.text()), 'sent');
  await page.evaluate(async () => {
    const { entry } = await ann.files.workspace.fileRead('Sheet.md');
    await ann.files.workspace.fileWrite('Sheet.md', new Blob(['edited']), entry.at);
  });

  await page.reload();
  await page.evaluate(async game => {
    await import('/test/isolated.jsx');
    await window.fileTable(game);
  }, game);
  await page.waitForFunction(() => ann.files.reachable && ann.files.copies.pending.length === 1);
  assert.equal(await page.evaluate(async () => (await ann.files.workspace.fileRead('Sheet.md')).blob.text()), 'edited');
  await page.evaluate(async id => {
    await gmDisk.write(id, 'Past.md', new Blob(['legacy']));
    window.showRecovery(ann);
  }, game.players[0].id);
  await page.waitForSelector('[data-backup]');
  assert.equal(await page.$('[data-files-advanced]'), null);
  assert.equal(await page.evaluate(async id => (await gmDisk.read(id, 'Past.md')).blob.text(), game.players[0].id), 'legacy');
  assert.deepEqual(await page.evaluate(async () => (await gmPage.files.workspace.fileList()).map(f => f.name)), ['Sheet.md']);
  await page.evaluate(() => window.showFiles(ann));
  await page.waitForSelector('[data-file="Sheet.md"]');

  await page.evaluate(() => window.joinBob());
  await page.waitForFunction(() => bob.phase === 'in' && !bob.files.personal.busy);
  assert.equal(await page.evaluate(() => bob.files.reachable), false);
  assert.deepEqual(await page.evaluate(async () => {
    await bob.files.personal.choose('browser');
    return [await bob.files.workspace.fileList(), bob.files.copies.pending.length];
  }), [[], 0]);

  await page.evaluate(async () => {
    await bob.files.workspace.fileWrite('Sheet.md', new Blob(['original']));
    const send = bob.room.trySend;
    bob.room.trySend = (msg, uuid) => {
      if (msg.t !== 'copy' || msg.op !== 'ack') return send(msg, uuid);
      window.deliverAck = () => send(msg, uuid);
      return true;
    };
    window.leaveGM();
    // With the GM gone, each page checks the other's seat itself, at its next tick.
    ann.room.onTick();
    bob.room.onTick();
  });
  await page.waitForFunction(() => { ann.room.onTick(); bob.room.onTick(); return bob.files.copies.offers.length === 1; });
  await page.evaluate(() => { const [offer] = bob.files.copies.offers; bob.files.copies.accept(offer.from, offer.id); });
  await page.waitForFunction(() => !!window.deliverAck);
  assert.equal(await page.evaluate(() => ann.files.copies.pending.length), 1);
  assert.deepEqual(await page.evaluate(async () => Promise.all(
    ['Sheet.md', 'Sheet 2.md'].map(async name => (await bob.files.workspace.fileRead(name)).blob.text())
  )), ['original', 'sent']);
  await page.evaluate(() => window.deliverAck());
  await page.waitForFunction(() => ann.files.copies.pending.length === 0);
  console.log('Seat folders stay separate. Queued snapshots survive reload, transfer without the GM and clear on acknowledgement.');

  await page.evaluate(() => window.connectLocalRTC());
  await page.waitForFunction(() => window.rtcReady());
  const notes = '🎲 Заметки мастера — café\n'.repeat(2501);
  await page.evaluate(async (id, text) => {
    await bob.files.workspace.fileWrite('Notes.md', new Blob([text]));
    await bob.sendCopy('Notes.md', [id]);
  }, game.players[0].id, notes);
  // Ann answers in her Files panel: the sender's name, the file and its size, then Accept.
  await page.waitForSelector('[data-copy-offer="Notes.md"] [data-act=copy-accept]');
  assert.match(await page.$eval('[data-copy-offer="Notes.md"]', el => el.textContent), /Bob sent you Notes\.md · \d/);
  assert.equal(await page.evaluate(async () => (await ann.files.workspace.fileList()).some(f => f.name === 'Notes.md')), false);
  assert.match(await page.$eval('[data-copy-offer="Notes.md"]', el => el.innerText), /The GM can read/);
  await page.click('[data-copy-offer="Notes.md"] [data-act=copy-accept]');
  await page.waitForFunction(() => bob.files.copies.pending.length === 0);
  // Reject: the file never arrives, and the sender is told and stops offering it.
  await page.evaluate(async id => {
    await bob.files.workspace.fileWrite('Spoiler.md', new Blob(['do not read']));
    await bob.sendCopy('Spoiler.md', [id]);
  }, game.players[0].id);
  await page.waitForSelector('[data-copy-offer="Spoiler.md"] [data-act=copy-reject]');
  await page.click('[data-copy-offer="Spoiler.md"] [data-act=copy-reject]');
  await page.waitForFunction(() => bob.files.copies.declined.length === 1 && bob.files.copies.pending.length === 0);
  assert.equal(await page.$('[data-copy-offer]'), null);
  assert.equal(await page.evaluate(async () => (await ann.files.workspace.fileList()).some(f => f.name === 'Spoiler.md')), false);
  await page.evaluate(async () => { bob.files.copies.dismiss(bob.files.copies.declined[0].id); await bob.files.workspace.fileDelete('Spoiler.md'); });
  assert.ok(await page.evaluate(() => window.rtcParts > 1));
  assert.equal(await page.evaluate(async () => (await ann.files.workspace.fileRead('Notes.md')).blob.text()), notes);
  await page.evaluate(() => window.closeRTC());
  console.log('Bob sends a multipart Unicode copy back to Ann over local WebRTC without a GM.');

  await page.evaluate(() => window.showFiles(ann));
  await page.waitForSelector('[data-file="Sheet.md"] [data-act=file-open]');
  await page.click('[data-file="Sheet.md"] [data-act=file-open]');
  await page.waitForSelector('[data-act=file-versions]');
  await page.click('[data-act=file-versions]');
  await page.waitForSelector('[data-act=file-restore]:enabled');
  await page.click('[data-act=file-restore]');
  await page.waitForSelector('[data-file-open="Sheet 2.md"] textarea');
  assert.equal(await page.$eval('[data-file-text]', el => el.value), 'sent');
  assert.equal(await page.evaluate(async () => (await ann.files.workspace.fileRead('Sheet.md')).blob.text()), 'edited');
  console.log('An earlier version restores to a separate file across reloads.');

  // Upgrade a seat that had explicitly refused peer sync. Its old link and local files survive.
  await page.evaluate(async game => {
    const scope = JSON.stringify([game.room, game.players[0].id]);
    localStorage.removeItem('table.backup.' + scope);
    localStorage.setItem('table.sync.' + scope, JSON.stringify({ mine: false }));
    await ann.files.workspace.fileWrite('Private.md', new Blob(['private text']));
  }, game);
  await page.reload();
  await page.evaluate(async game => {
    await import('/test/isolated.jsx');
    await window.fileTable(game);
  }, game);
  await page.waitForFunction(() => ann.phase === 'in' && ann.files.reachable && !ann.files.personal.busy);
  assert.equal(await page.evaluate(() => ann.files.backup.flags.on), false);
  await page.evaluate(() => window.showRecovery(ann));
  await page.waitForSelector('[data-backup] [data-act=backup-on]:not(:checked)');
  assert.match(await page.$eval('[data-backup]', el => el.innerText), /Earlier GM copies may remain/);
  await page.click('[data-backup] [data-act=backup-now]');
  await page.waitForSelector('[data-backup-gone] summary');
  await page.click('[data-backup-gone] summary');
  await page.click('[data-backup-restore-gone="Twice.md"]');
  await page.waitForFunction(async () => !ann.files.backup.busy && (await ann.files.workspace.fileList()).some(f => f.name === 'Twice.md'));
  assert.equal(await local('Twice.md'), 'from the other device');
  assert.equal(await page.evaluate(() => ann.files.backup.flags.on), false);
  assert.equal(await backed('', 'Private.md'), null);
  console.log('An old opt-out survives upgrade. Recovering a deleted note keeps uploads off.');

  await page.evaluate(() => window.showFiles(ann));
  await page.waitForSelector('[data-file="Private.md"] [data-act=file-open]');
  await page.click('[data-file="Private.md"] [data-act=file-open]');
  await page.waitForSelector('[data-file-text]');
  await page.evaluate(() => ann.files.workspace.fileDelete('Private.md'));
  await page.type('[data-file-text]', 'keep this edit');
  await page.waitForSelector('[data-files-conflict=missing]');
  await press('file-back');
  await press('file-leave-ok');
  await page.waitForSelector('[data-recover-note="Private.md"]');
  await page.click('[data-recover-note="Private.md"]');
  await page.waitForSelector('[data-files-conflict=missing]');
  assert.match(await page.$eval('[data-file-text]', el => el.value), /keep this edit/);
  await press('file-overwrite');
  await page.waitForSelector('[data-file-save=saved]');
  assert.match(await local('Private.md'), /keep this edit/);
  console.log('An unsaved note stays reachable after external deletion and closing its editor.');

  // Pause one actual write, undo its edit and remount the editor while storage is waiting.
  const original = await local('Private.md');
  await page.evaluate(() => {
    const files = ann.files.workspace;
    const write = files.fileWrite.bind(files);
    files.fileWrite = async (...args) => {
      files.fileWrite = write;
      await new Promise(resolve => { window.finishNoteWrite = resolve; });
      return write(...args);
    };
  });
  await page.type('[data-file-text]', 'undo');
  await page.waitForFunction(() => !!window.finishNoteWrite);
  await press('file-undo');
  await press('file-back');
  await page.waitForSelector('[data-file="Private.md"] [data-act=file-open]', { visible: true });
  await page.click('[data-file="Private.md"] [data-act=file-open]');
  await page.waitForSelector('[data-file-text]');
  assert.equal(await page.$eval('[data-file-text]', el => el.value), original);
  await page.evaluate(() => window.finishNoteWrite());
  await page.waitForSelector('[data-file-save=saved]');
  assert.equal(await local('Private.md'), original);
  console.log('Undo survives closing and reopening a note during a write.');

  // A larger note switches to on-demand preview without losing the textarea or focus.
  await page.$eval('[data-file-text]', el => {
    el.focus();
    el.select();
    document.execCommand('insertText', false, 'a'.repeat(300_000));
  });
  assert.ok(await page.$('[data-file-text]:focus'));
  assert.equal(await page.$('[data-file-md]'), null);
  await page.waitForSelector('[data-file-save=saved]');
  assert.equal((await local('Private.md')).length, 300_000);
  await press('file-preview');
  await page.waitForSelector('[data-file-md=plain]');
  await press('file-preview');
  await page.waitForSelector('[data-file-text]');
  await press('file-undo');
  await page.waitForSelector('[data-file-save=saved]');
  assert.match(await local('Private.md'), /keep this edit/);
  console.log('A large Markdown note keeps focus, saves, previews on demand and supports undo.');

  await page.evaluate(async () => {
    await window.fileTable(undefined, true);
    await window.connectLocalRTC();
  });
  await page.waitForFunction(() => window.rtcReady());
  await page.waitForFunction(() => {
    ann.room.onTick();
    bob.room.onTick();
    return ann.canSay && bob.canSay && ann.chatPeople().length && bob.chatPeople().length;
  }, { polling: 150 });
  assert.equal(await page.evaluate(() => ann.say({ kind: 'text', text: 'Meet before play' })), true);
  await page.waitForFunction(() => bob.chat.at(-1)?.text === 'Meet before play');
  await page.evaluate(() => bob.say({ kind: 'roll', expr: 'd6', blind: false }));
  await page.waitForFunction(() => ann.chat.at(-1)?.roll?.total > 0);
  assert.ok(await page.evaluate(() => ann.startedAt === null && bob.startedAt === null
    && ann.chat.at(-1).roll.total === bob.chat.at(-1).roll.total));
  console.log('Two fresh invitations authenticate, chat and share one roll over local WebRTC without a GM.');

  const joinGM = async startedAt => {
    await page.evaluate(at => window.joinGM(at), startedAt);
    await page.waitForFunction(() => window.rtcReady());
    await page.waitForFunction(() => {
      ann.room.onTick();
      bob.room.onTick();
      return ann.canAskGm && bob.canAskGm && gmPage.roster.size === 2;
    }, { polling: 150 });
  };
  await joinGM();
  assert.ok(await page.evaluate(() => gmPage.startedAt === null && !gmPage.chat.length));
  const started = await page.evaluate(() => { gmPage.start(); return gmPage.startedAt; });
  await page.waitForFunction(at => ann.startedAt === at && bob.startedAt === at, {}, started);
  await page.evaluate(() => {
    window.leaveGM();
    ann.room.onTick();
    bob.room.onTick();
    ann.say({ kind: 'text', text: 'Between players' }, ann.chatPeople()[0].id);
    bob.say({ kind: 'roll', expr: 'd20', blind: false });
  });
  await page.waitForFunction(() => bob.chat.some(i => i.text === 'Between players') && ann.chat.some(i => i.roll));
  const rolled = await page.evaluate(() => ann.chat.find(i => i.roll));
  await joinGM(started);
  await page.waitForFunction(() => gmPage.chat.some(i => i.roll));
  await page.evaluate(() => gmPage.capture.ask());
  await page.waitForFunction(() => ann.capture.invited && bob.capture.invited);
  assert.equal(await page.evaluate(() => ann.capture.recording || bob.capture.recording), false);
  await page.evaluate(async () => {
    bob.capture.decline();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    window.draw = setInterval(() => {
      ctx.fillStyle = 'hsl(' + (Date.now() / 30 % 360) + ',75%,50%)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }, 75);
    const audio = window.testAudio = new AudioContext();
    const oscillator = audio.createOscillator(), out = audio.createMediaStreamDestination();
    oscillator.connect(out);
    oscillator.start();
    await audio.resume();
    ann.room.local = canvas.captureStream(10);
    ann.room.local.addTrack(out.stream.getAudioTracks()[0]);
    ann.capture.record(true);
  });
  await page.waitForFunction(() => gmPage.capture.clips.length && ann.capture.clips[0].sent || ann.capture.error || gmPage.capture.error);
  assert.equal(await page.evaluate(() => ann.capture.error || gmPage.capture.error), '');
  await new Promise(resolve => setTimeout(resolve, 1100));
  await page.evaluate(() => gmPage.capture.finish());
  await page.waitForFunction(() => gmPage.capture.clips.length === 2 && !ann.capture.pending);
  await page.waitForFunction(() => !ann.capture.recording && [...gmPage.capture.responses.values()].includes('stopped'));
  assert.ok(await page.evaluate(async () => {
    clearInterval(window.draw);
    if (!ann.room.local.active || bob.capture.clips.length || bob.capture.recording) return false;
    ann.room.local.getTracks().forEach(t => t.stop());
    await testAudio.close();
    for (const clip of gmPage.capture.clips) {
      if (!ann.capture.clips.some(c => c.hash === clip.hash && c.sent) || clip.tracks !== 'audio+video') return false;
      const video = document.createElement('video');
      video.src = URL.createObjectURL(clip.blob);
      video.muted = true;
      await video.play();
      if (!video.videoWidth) return false;
      video.pause();
      URL.revokeObjectURL(video.src);
    }
    return true;
  }));
  console.log('Consent, independent playable clips, direct WebRTC delivery and receipt confirmed.');
  await page.evaluate(() => gmPage.end());
  await page.waitForFunction(() => ann.startedAt === null && bob.startedAt === null);
  assert.equal(await page.evaluate(() => !!(ann.capture.request || bob.capture.request)), false);
  assert.deepEqual(await page.evaluate(() => events.filter(e => e.type === 'chat').map(e => e.item)), [rolled]);
  assert.ok(await page.evaluate(() => ann.say({ kind: 'text', text: 'See you next time' })));
  await page.waitForFunction(() => bob.chat[0]?.text === 'See you next time');
  assert.equal(await page.evaluate(() => events.at(-1).type), 'end');
  const archive = await page.evaluate(async () => (await (await ann.archive.export()).text()).trim().split('\n').map(s => JSON.parse(s)));
  assert.ok(archive.some(e => e.period === started && e.type === 'start'));
  assert.ok(archive.some(e => e.type === 'end'));
  assert.equal(archive.filter(e => e.item?.roll).length, 1);
  assert.ok(!archive.some(e => e.item?.text === 'Meet before play' || e.item?.text === 'See you next time'));
  await page.evaluate(() => window.closeRTC());
  console.log('GM joins idle, starts, leaves and returns. Exactly one public roll recovered. End keeps idle chat open.');

  await page.evaluate(() => window.recordMusic());
  await page.waitForFunction(() => document.querySelector('[data-rec=music] audio')?.srcObject);
  assert.ok(await page.evaluate(() => {
    const audio = document.querySelectorAll('[data-rec=music] audio');
    return audio.length === 1 && audio[0].srcObject === window.music;
  }));
  console.log('The music-only output excludes participant and screen streams.');

  // OBS joins without clicking. A microphone arriving after the roster used to
  // abort play() on the empty stream and mute the next stream permanently.
  await page.evaluate(() => window.recordMix());
  const gmVideo = '[data-rec=all] [data-peer=gm] video';
  await page.waitForFunction(sel => document.querySelector(sel)?.srcObject?.active === false &&
    document.querySelector('[data-rec=all] audio')?.currentTime > 0, {}, gmVideo);
  await page.evaluate(() => window.addMic());
  await page.waitForFunction(sel => document.querySelector(sel)?.currentTime > 0.1, {}, gmVideo);
  assert.ok(await page.evaluate(sel => {
    const gm = document.querySelector(sel), music = document.querySelector('[data-rec=all] audio');
    return [gm, music].every(el => !el.muted && !el.paused && el.volume > 0) &&
      gm.srcObject === window.gmVoice && music.srcObject === window.music;
  }, gmVideo));
  await page.evaluate(() => window.recordMix('all', false));
  await page.waitForFunction(sel => document.querySelector(sel)?.srcObject?.active === false, {}, gmVideo);
  await page.evaluate(() => window.addMic());
  await page.waitForFunction(sel => document.querySelector(sel)?.srcObject === window.gmVoice, {}, gmVideo);
  assert.equal(await page.$eval(gmVideo, el => el.muted), true);
  assert.equal(await page.$('[data-rec=all] audio'), null);
  assert.deepEqual(errors, []);
  console.log('Full table plays a late GM microphone alongside music and honours silent links.');

  // A browser that blocks site storage (strict privacy settings) must still reach the table.
  const blocked = await browser.newPage();
  const blockedErrors = [];
  blocked.on('pageerror', e => blockedErrors.push(e.message));
  await blocked.setRequestInterception(true);
  blocked.on('request', r => /^https?:/.test(r.url()) && !r.url().startsWith(base) ? r.abort() : r.continue());
  await blocked.evaluateOnNewDocument(() => {
    const denied = () => { throw new DOMException('Storage is blocked', 'SecurityError'); };
    for (const name of ['getItem', 'setItem', 'removeItem', 'key']) Storage.prototype[name] = denied;
  });
  await blocked.goto(base + '#room=blockedstorage&name=Private&fake=1&auto=1');
  await blocked.waitForSelector('.table .topbar', { timeout: 15_000 });
  assert.deepEqual(blockedErrors, []);
  console.log('A browser with blocked storage still joins the table.');

  // A chat picture is drawn again before it is sent, so nothing else in the file travels.
  const sent = await blocked.evaluate(async () => {
    const { preparePicture } = await import('/src/ui/picture.ts');
    const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
    const kinds = {};
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      const drawn = await new Promise(resolve => canvas.toBlob(resolve, type));
      // Decoders ignore bytes after the picture, as they ignore camera data inside it.
      const picture = await preparePicture(new File([drawn, 'TAKEN-AT-HOME'], 'small', { type }));
      kinds[type] = [picture.image.type, (await picture.blob.text()).includes('TAKEN-AT-HOME'), picture.image.w, picture.image.h];
    }
    return kinds;
  });
  assert.deepEqual(sent, {
    'image/png': ['image/png', false, 40, 30],
    'image/jpeg': ['image/webp', false, 40, 30],
    'image/webp': ['image/webp', false, 40, 30],
  });
  console.log('Chat pictures are re-saved: a small PNG stays a PNG, and no extra bytes of the file are sent.');
} finally {
  await browser?.close();
  await server.close();
}
