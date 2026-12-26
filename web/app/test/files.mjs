// Automated check of N11: files and notes (the 📁 panel).
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/files.mjs
//   CHROME=/path/to/chromium node test/files.mjs
//   node test/files.mjs --show        with visible windows
//
// The GM page uses "store=test": a private folder inside the browser instead of a real
// folder, so the check can read and change the game's files directly.

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const SHOW = process.argv.includes('--show');
const BASE = arg('url', 'http://127.0.0.1:5173/');
const GAME = 'Auto game ' + Math.random().toString(36).slice(2, 6);

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome', 'brave']) {
    try {
      const p = execSync('command -v ' + name, { encoding: 'utf8' }).trim();
      if (p && existsSync(p)) return p;
    } catch { /* try the next name */ }
  }
  throw new Error('No Chromium or Chrome found. Set CHROME=/path/to/browser');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, timeoutMs = 45000, stepMs = 200) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return Date.now() - t0; } catch { /* not yet */ }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}

const outcome = [];
let stop = false;
async function check(title, fn, { needed = false } = {}) {
  if (stop) return;
  try {
    const note = await fn();
    outcome.push(true);
    console.log(`PASS  ${title}${note ? '  (' + note + ')' : ''}`);
  } catch (e) {
    outcome.push(false);
    console.log(`FAIL  ${title}  -> ${e.message}`);
    if (needed) { stop = true; console.log('STOPPED: the other checks need this one'); }
  }
}

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: !SHOW,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    '--no-first-run',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
  ],
});

const errors = [];
const contexts = [];
/** A page in its own browser profile, like a separate person. */
async function open(label, url, own = true, prefs = null, tab = null) {
  const ctx = own ? await browser.createBrowserContext() : browser.defaultBrowserContext();
  if (own) contexts.push(ctx);
  const page = await ctx.newPage();
  // What this "person" chose earlier in their browser, for example a picture.
  if (prefs) await page.evaluateOnNewDocument((p) => localStorage.setItem('table.prefs.v1', JSON.stringify(p)), prefs);
  // What a guest chose earlier in this tab: a shared link keeps it only in sessionStorage.
  if (tab) await page.evaluateOnNewDocument((t) => {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.get('guest')) return;
    const key = `table.guest.${h.get('room')}.${h.get('guest')}`;
    sessionStorage.setItem(key, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(key) ?? '{}'), ...t }));
  }, tab);
  page.on('pageerror', (e) => errors.push(label + ': ' + e.message));
  await page.goto(url);
  return page;
}
const click = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  el.click();
}, sel);
/** Types into a React input without needing the tab to be in front. */
const fill = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}, sel, value);
const submit = (page, sel) => page.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), sel);
const has = (page, sel) => page.evaluate((s) => !!document.querySelector(s), sel);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel);
const attr = (page, sel, name) => page.evaluate((s, n) => document.querySelector(s)?.getAttribute(n) ?? null, sel, name);
const phase = (page) => attr(page, '.table', 'data-phase');
const test = (link, extra = '') => link + '&fake=1&auto=1' + extra;
const playerLinkOf = (name) => attr(gm, `[data-player="${name}"] [data-link]`, 'data-link');
const showTable = () => click(gm, '[data-act=start-session]');

const view = (page) => page.setViewport({ width: 1280, height: 760 });
/** Types into a textarea (a note) without needing the tab to be in front. */
const type = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);
const openFiles = async (page) => {
  if ((await attr(page, '[data-act=files-toggle]', 'aria-pressed')) !== 'true') await click(page, '[data-act=files-toggle]');
  await until('the files panel', () => has(page, '[data-files]'), 5000);
};
const chooseBrowserStorage = async (page) => {
  await until('first storage choice', () => has(page, '[data-act=files-browser]'), 10000);
  if ((await page.evaluate(() => 'showDirectoryPicker' in window)) && !(await has(page, '[data-act=files-folder]'))) throw new Error('no folder choice on Chromium');
  await click(page, '[data-act=files-browser]');
};
/** The names in the files list now, or null while it loads. */
const listed = (page) => page.evaluate(() => {
  const l = document.querySelector('[data-files-list]');
  if (!l || l.dataset.filesList === 'loading') return null;
  return [...l.querySelectorAll('[data-file]')].map((r) => r.dataset.file);
});
const saveState = (page) => attr(page, '[data-file-save]', 'data-file-save');
/**
 * A note shown formatted. In the wide size the formatted note is always shown beside the
 * text; in the side size a switch shows one or the other.
 */
const showFormatted = async (page) => {
  if ((await has(page, '[data-act=file-preview]')) && (await attr(page, '[data-act=file-preview]', 'aria-pressed')) !== 'true') await click(page, '[data-act=file-preview]');
};
/** A note's text box shown (the side size's switch back from the formatted note; nothing to do in the wide size). */
const showEditor = async (page) => {
  if ((await has(page, '[data-act=file-preview]')) && (await attr(page, '[data-act=file-preview]', 'aria-pressed')) === 'true') await click(page, '[data-act=file-preview]');
};
const textOf = (page) => page.evaluate(() => document.querySelector('[data-file-text]')?.value ?? null);
/** Drops a file made in the page onto the files panel, as a person dragging one in would. */
const dropFile = (page, name, kind, size = 0) => page.evaluate(async (n, k, size) => {
  let blob;
  if (k === 'bytes') {
    // A file of a given size, with a PDF header when needed.
    blob = new Blob([n.endsWith('.pdf') ? '%PDF-1.4\n' : '', new Uint8Array(size)], { type: 'application/octet-stream' });
  } else if (k === 'png') {
    const c = document.createElement('canvas');
    c.width = 300; c.height = 200;
    const x = c.getContext('2d');
    x.fillStyle = '#264'; x.fillRect(0, 0, 300, 200);
    blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  } else {
    blob = new Blob([JSON.stringify({ type: 'excalidraw', version: 2, source: 'test', elements: [
      { id: 'room1', type: 'rectangle', x: 0, y: 0, width: 200, height: 120, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false },
      { id: 'room2', type: 'ellipse', x: 300, y: 0, width: 120, height: 120, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 2, version: 1, versionNonce: 2, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false },
    ], appState: { viewBackgroundColor: '#ffffff' }, files: {} })], { type: 'application/json' });
  }
  const dt = new DataTransfer();
  dt.items.add(new File([blob], n, { type: blob.type }));
  document.querySelector('[data-files]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, name, kind, size);
/** Every matching file in one test profile’s private browser storage. */
const folderFiles = (page, part) => page.evaluate(async (p) => {
  const root = await navigator.storage.getDirectory();
  const out = {};
  async function walk(dir, path) {
    for await (const [name, h] of dir) {
      if (h.kind === 'directory') await walk(h, path + name + '/');
      else if ((path + name).includes(p)) out[path + name] = await (await h.getFile()).text();
    }
  }
  await walk(root, '');
  return out;
}, part);
// Simulate external edits on the owner's OPFS, scoped to this test's isolated profile.
const changeLocalNote = (page, name, value) => page.evaluate(async (n, v) => {
  const matches = [];
  async function find(dir) {
    for await (const [file, h] of dir) {
      if (h.kind === 'directory') {
        if (file !== 'removed-files') await find(h);
      } else if (file === n) matches.push(dir);
    }
  }
  await find(await navigator.storage.getDirectory());
  if (matches.length !== 1) throw new Error('expected one working file ' + n + ', got ' + matches.length);
  const [dir] = matches;
  if (v === null) return dir.removeEntry(n);
  const writer = await (await dir.getFileHandle(n)).createWritable();
  await writer.write(v);
  await writer.close();
}, name, value);
const sheetText = async (page) => Object.values(await folderFiles(page, '/Sheet.md'))[0];
const board = (page) => page.evaluate(() => {
  const b = document.querySelector('[data-board]');
  return b ? { kind: b.dataset.board, els: Number(b.dataset.els ?? -1) } : null;
});

let gm, ann, bob, eye, gus;
let annId;
try {
  gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);
  await view(gm);

  await check('a table with the GM, two players, a guest and a spectator', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
    for (const name of ['Ann', 'Bob']) {
      await fill(gm, '[data-section=players] form input', name);
      await submit(gm, '[data-section=players] form input');
      await until(name + ' in the list', () => has(gm, `[data-player="${name}"]`));
    }
    const annLink = await playerLinkOf('Ann');
    const bobLink = await playerLinkOf('Bob');
    annId = new URLSearchParams(new URL(annLink).hash.slice(1)).get('id');
    const guestUrl = await attr(gm, '[data-guest=guest] [data-link]', 'data-link');
    const watchUrl = await attr(gm, '[data-guest=watch] [data-link]', 'data-link');
    await showTable();
    await until('the GM at the table', async () => (await phase(gm)) === 'in', 30000);
    ann = await open('ann', test(annLink));
    bob = await open('bob', test(bobLink));
    gus = await open('gus', test(guestUrl, '&name=Gus'));
    eye = await open('eye', test(watchUrl, '&name=Eye'));
    for (const p of [ann, bob, gus, eye]) await view(p);
    for (const p of [ann, bob, gus, eye]) await until('a page is let in', async () => (await phase(p)) === 'in', 30000);
  }, { needed: true });

  await check('the GM and players with their own link have 📁 Files; guests and spectators do not', async () => {
    for (const p of [gm, ann, bob]) if (!(await has(p, '[data-act=files-toggle]'))) throw new Error('a page has no files button');
    for (const p of [gus, eye]) if (await has(p, '[data-act=files-toggle]')) throw new Error('a guest or spectator has the files button');
    // One panel at a time: Files takes the chat's place.
    if ((await attr(ann, '[data-act=chat-toggle]', 'aria-pressed')) !== 'true') await click(ann, '[data-act=chat-toggle]');
    await until('Ann\'s chat', () => has(ann, '[data-chat]'), 5000);
    await openFiles(ann);
    await chooseBrowserStorage(ann);
    if (await has(ann, '[data-chat]')) throw new Error('the chat is still open next to the files');
    await until('Ann\'s empty list', async () => (await listed(ann))?.length === 0, 15000);
  });

  await check('Ann makes a note; it saves itself a second after typing, into her local browser storage', async () => {
    await click(ann, '[data-act=file-new-note]');
    await until('the name field', () => has(ann, '[data-files-newname]'), 3000);
    await fill(ann, '[data-files-newname]', 'Sheet');
    await click(ann, '[data-act=file-create]');
    await until('the editor', () => has(ann, '[data-file-text]'), 15000);
    await type(ann, '[data-file-text]', '# Ann\n\nHP **12**\n\n- [x] rope\n\n<b>not html</b>');
    const ms = await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    const files = await folderFiles(ann, '/Sheet.md');
    const got = Object.values(files)[0];
    if (!got?.includes('HP **12**')) throw new Error('the folder has: ' + JSON.stringify(files));
    if ((await text(ann, '.files-open-head .files-fname')) !== 'Sheet.md') throw new Error('missing note title');
    // Opened wide (nothing is shown in the middle); "To the side" keeps the open note and its text.
    if ((await attr(ann, '[data-files]', 'data-files-size')) !== 'wide') throw new Error('the files did not open wide');
    await click(ann, '[data-act=files-size]');
    await until('the files at the side', async () => (await attr(ann, '[data-files]', 'data-files-size')) === 'side', 3000);
    if (!(await has(ann, '[data-file-text]')) || !(await textOf(ann)).includes('HP **12**')) throw new Error('the open note was lost moving to the side');
    await click(ann, '[data-act=files-size]');
    await until('the files wide again', async () => (await attr(ann, '[data-files]', 'data-files-size')) === 'wide', 3000);
    // Undo and redo, as buttons (the text was put in at once, so it is one step).
    await click(ann, '[data-act=file-undo]');
    await until('undone', async () => (await textOf(ann)) === '', 3000);
    await click(ann, '[data-act=file-redo]');
    await until('redone', async () => (await textOf(ann))?.includes('HP **12**'), 3000);
    await until('saved again', async () => (await saveState(ann)) === 'saved', 15000);
    await showFormatted(ann);
    await until('the preview', () => has(ann, '[data-file-md] strong'), 3000);
    if (await has(ann, '[data-file-md] b')) throw new Error('HTML in the note was made into HTML');
    return `saved within ${ms} ms of typing`;
  });

  await check('Bob sees only his own (empty) list', async () => {
    await openFiles(bob);
    await chooseBrowserStorage(bob);
    await until('Bob\'s list', async () => (await listed(bob)) !== null, 15000);
    if ((await listed(bob)).length) throw new Error('Bob sees ' + (await listed(bob)));
  });

  await check('the GM has no player folder picker or automatic copy of Ann’s note', async () => {
    await openFiles(gm);
    await until('the GM’s own list', async () => (await listed(gm)) !== null, 15000);
    if (await has(gm, '[data-files-person]:not([data-files-person=gm])')) throw new Error('a player folder is available to the GM');
    if ((await listed(gm)).includes('Sheet.md') || Object.keys(await folderFiles(gm, '/Sheet.md')).length) throw new Error('Ann’s note reached the GM automatically');
  });

  await check('an external change to Ann’s local file is not written over without asking', async () => {
    await showEditor(ann);
    await until('Ann\'s editor', () => has(ann, '[data-file-text]'), 3000);
    await changeLocalNote(ann, 'Sheet.md', '# Ann\n\nHP 9 (external edit)');
    await sleep(100);
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12, and a sword');
    await until('the warning', async () => (await saveState(ann)) === 'conflict', 15000);
    if (!(await has(ann, '[data-files-conflict]'))) throw new Error('no warning shown');
    const still = await sheetText(ann);
    if (!still.includes('external edit')) throw new Error('written over without asking: ' + still);
    await click(ann, '[data-act=file-overwrite]');
    await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    const now = await sheetText(ann);
    if (!now.includes('a sword')) throw new Error('not saved: ' + now);
  });

  await check('Ann adds a picture, sees it, renames it and deletes it (moved aside, not erased)', async () => {
    await click(ann, '[data-act=file-back]');
    await until('the list', async () => (await listed(ann))?.length === 1, 15000);
    await dropFile(ann, 'map.png', 'png');
    await until('the picture in the list', async () => (await listed(ann))?.includes('map.png'), 20000);
    if (Object.keys(await folderFiles(gm, '/map.png')).length) throw new Error('Ann’s picture reached the GM automatically');
    await click(ann, '[data-file="map.png"] [data-act=file-open]');
    await until('the picture shown', () => ann.evaluate(() => document.querySelector('[data-file-img]')?.naturalWidth === 300), 20000);
    await click(ann, '[data-act=file-back]');
    await until('the list', async () => (await listed(ann))?.includes('map.png'), 15000);
    await click(ann, '[data-file="map.png"] [data-act=file-more]');
    await click(ann, '[data-file="map.png"] [data-act=file-rename]');
    await until('the rename field', () => has(ann, '[data-files-rename]'), 3000);
    await fill(ann, '[data-files-rename]', '../../Old map');
    await submit(ann, '[data-files-rename]');
    await until('renamed', async () => (await listed(ann))?.includes('Old map.png'), 15000);
    await click(ann, '[data-file="Old map.png"] [data-act=file-more]');
    await click(ann, '[data-file="Old map.png"] [data-act=file-delete]');
    await click(ann, '[data-act=file-delete-ok]');
    await until('deleted', async () => !(await listed(ann))?.includes('Old map.png'), 15000);
    const aside = Object.keys(await folderFiles(ann, 'removed-files/'));
    if (!aside.some((p) => p.endsWith(' Old map.png'))) throw new Error('not kept aside: ' + aside);
  });

  await check('a player cannot keep a board file; the GM can, and opens it on the board for everyone', async () => {
    await dropFile(ann, 'plan.excalidraw', 'board');
    await until('Ann is told', () => has(ann, '[data-files-note]'), 5000);
    if ((await listed(ann)).includes('plan.excalidraw')) throw new Error('a player kept a board file');
    await until('the GM\'s own list', async () => (await listed(gm)) !== null, 10000);
    await dropFile(gm, 'Dungeon.excalidraw', 'board');
    await until('the board file in the GM\'s list', async () => (await listed(gm))?.includes('Dungeon.excalidraw'), 10000);
    await click(gm, '[data-file="Dungeon.excalidraw"] [data-act=file-open]');
    await click(gm, '[data-act=file-board-ok]');
    await until('the GM\'s board shows it', async () => (await board(gm))?.els === 2, 40000);
    for (const p of [ann, bob, eye]) await until('everyone sees it', async () => (await board(p))?.els === 2, 40000);
  });

  await check('the limits are told before a file is picked; too big or the wrong kind is said, naming the file (the GM, 2026-12-19)', async () => {
    await until('Ann\'s list', async () => (await listed(ann)) !== null, 10000);
    const limits = (await text(ann, '[data-files-limits]')).trim();
    if (!limits.includes('PDF up to 3.2 MB') || !limits.includes('200 kB')) throw new Error('limits under "Add files": ' + limits);
    if (await has(ann, '[data-files-dropzone]')) throw new Error('permanent drop area duplicates the limits');
    await click(ann, '.files-limits summary');
    await until('limits visible on request', () => has(ann, '.files-limits[open] [data-files-limits]'), 3000);
    // The file dialog offers PDF (the GM, 02:29: "don't see pdfs when trying to add new file").
    const accept = await ann.evaluate(() => new Promise((resolve) => {
      const orig = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this.type !== 'file') return orig.call(this);
        HTMLInputElement.prototype.click = orig;
        resolve(this.accept);
      };
      document.querySelector('[data-act=file-add]').click();
    }));
    for (const x of ['.pdf', '.md', '.png']) if (!accept.split(',').includes(x)) throw new Error('the file dialog does not offer ' + x + ': ' + accept);
    // While a file is dragged over the panel the overlay says the same limits.
    await ann.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], 'a.md'));
      document.querySelector('[data-files]').dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await until('the drop overlay', () => has(ann, '[data-files-drop-limits]'), 3000);
    const over = (await text(ann, '[data-files-drop-limits]')).trim();
    if (over !== limits) throw new Error('overlay: ' + over);
    await dropFile(ann, 'Big rules.pdf', 'bytes', 3_300_000);
    await until('Ann is told it is too big', async () => (await text(ann, '[data-files-note]')).includes('Big rules.pdf'), 5000);
    const big = (await text(ann, '[data-files-note]')).trim();
    if (!big.includes('3.3 MB') || !big.includes('3.2 MB')) throw new Error('too big message: ' + big);
    if ((await listed(ann)).includes('Big rules.pdf')) throw new Error('a too big PDF was kept');
    await dropFile(ann, 'Letter.docx', 'bytes', 1000);
    await until('Ann is told the kind cannot be kept', async () => (await text(ann, '[data-files-note]')).includes('Letter.docx'), 5000);
    const kind = (await text(ann, '[data-files-note]')).trim();
    await dropFile(ann, 'Small rules.pdf', 'bytes', 500_000);
    await until('a 500 kB PDF arrives', async () => (await listed(ann))?.includes('Small rules.pdf'), 20000);
    return `"${limits}"; accept ${accept}; "${big}"; "${kind}"`;
  });

  await check('Bob saves a chat picture to his files', async () => {
    await click(gm, '[data-act=chat-toggle]');
    await until('the GM\'s chat input', () => has(gm, '[data-chat-input]:not([disabled])'), 10000);
    await gm.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 400; c.height = 300;
      c.getContext('2d').fillRect(0, 0, 400, 300);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'clue.png', { type: 'image/png' }));
      document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await click(bob, '[data-act=chat-toggle]');
    await until('the picture in Bob\'s chat', () => has(bob, '[data-act=chat-img]'), 20000);
    await click(bob, '[data-act=chat-img]');
    await until('the full picture', () => bob.evaluate(() => document.querySelector('[data-lightbox]')?.dataset.lightbox === 'ready'), 20000);
    await click(bob, '[data-act=lightbox-keep]');
    await until('saved', async () => (await text(bob, '[data-lightbox-kept]')).includes('Saved to your files'), 15000);
    await click(bob, '[data-act=lightbox-close]');
    await openFiles(bob);
    await until('in Bob\'s list', async () => (await listed(bob))?.some((n) => n.startsWith('Picture from')), 15000);
  });

  await check('a note deleted in the folder while open: "Keep mine" makes it again; leaving asks first (review of N11)', async () => {
    await openFiles(ann);
    await until('her list', async () => (await listed(ann))?.includes('Sheet.md'), 15000);
    await click(ann, '[data-file="Sheet.md"] [data-act=file-open]');
    await until('her editor', () => has(ann, '[data-file-text]'), 15000);
    await changeLocalNote(ann, 'Sheet.md', null);
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12, and a sword, and a lamp');
    await until('the warning', () => has(ann, '[data-files-conflict=missing]'), 15000);
    await click(ann, '[data-act=file-back]');
    await until('asked before leaving', () => has(ann, '[data-files-confirm=leave]'), 3000);
    await click(ann, '[data-act=file-leave-stay]');
    await click(ann, '[data-act=file-overwrite]');
    await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    const now = await sheetText(ann);
    if (!now?.includes('a lamp')) throw new Error('not made again: ' + now);
    await click(ann, '[data-act=file-back]');
  });

  await check('a note with a link whose text names another site shows the real one (review of N11)', async () => {
    await click(ann, '[data-file="Sheet.md"] [data-act=file-open]');
    await until('her editor', () => has(ann, '[data-file-text]'), 15000);
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12, and a sword, and a lamp\n\n[mybank.com](https://example.org/x)');
    await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    await showFormatted(ann);
    await until('the real host', async () => (await text(ann, '[data-link-host]')).includes('example.org'), 3000);
    await showEditor(ann);
    await click(ann, '[data-act=file-back]');
  });

  await check('Ann\'s note is still there after a reload of her page', async () => {
    await ann.reload();
    await until('Ann back in', async () => (await phase(ann)) === 'in', 30000);
    await openFiles(ann);
    await until('her list', async () => (await listed(ann))?.includes('Sheet.md'), 15000);
    await click(ann, '[data-file="Sheet.md"] [data-act=file-open]');
    await until('her text', () => ann.evaluate(() => document.querySelector('[data-file-text]')?.value.includes('a lamp')), 15000);
  });

  await check('the GM\'s page goes and comes back: Ann\'s open note stays open, with its text and caret (the GM, 2026-12-19)', async () => {
    await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    await ann.evaluate(() => {
      const ta = document.querySelector('[data-file-text]');
      window.__note = ta;
      ta.setSelectionRange(7, 7);
      window.__phases = [];
      window.__gone = false;
      // Every change is seen, even a moment of "waiting" too short for polling.
      const look = () => {
        const ph = document.querySelector('.table')?.dataset.phase;
        if (window.__phases[window.__phases.length - 1] !== ph) window.__phases.push(ph);
        if (document.querySelector('[data-file-text]') !== window.__note) window.__gone = true;
      };
      const mo = new MutationObserver(look);
      mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-phase'] });
      window.__stopWatch = () => mo.disconnect();
    });
    await gm.close();
    await until('Ann sees the GM leave', () => has(ann, '[data-gm-away]'), 15000);
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12, and a sword, and a lamp, and a rope while the GM was away');
    await until('saved locally without the GM', async () => (await sheetText(ann))?.includes('while the GM was away'), 15000);
    await ann.evaluate(() => document.querySelector('[data-file-text]').setSelectionRange(7, 7));
    gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);
    await view(gm);

    await until('the GM at the table again', async () => (await phase(gm)) === 'in', 30000);
    await until('Ann let in again', async () => (await phase(ann)) === 'in' && !await has(ann, '[data-gm-away]'), 30000);
    await sleep(1500);
    const st = await ann.evaluate(() => {
      window.__stopWatch();
      const ta = document.querySelector('[data-file-text]');
      return { same: ta === window.__note, gone: window.__gone, text: ta?.value ?? null, caret: ta?.selectionStart ?? null, phases: window.__phases };
    });
    if (st.gone || !st.same) throw new Error('the note was closed or rebuilt: ' + JSON.stringify(st));
    if (!st.text?.includes('while the GM was away')) throw new Error('the text changed: ' + st.text);
    await until('saved once the GM is back', async () => (await saveState(ann)) === 'saved', 30000);
    if (st.caret !== 7) throw new Error('the caret moved to ' + st.caret);
    const kept = await sheetText(ann);
    if (!kept?.includes('while the GM was away')) throw new Error('not in Ann’s local folder: ' + kept);
    return 'phases ' + st.phases.join(' → ');
  });

  await check('switching from files to the chat and back keeps the open note open (2026-12-19)', async () => {
    await until('saved', async () => (await saveState(ann)) === 'saved', 30000);
    await click(ann, '[data-act=chat-toggle]');
    await until('the chat', () => has(ann, '[data-chat-input]'), 5000);
    if (await has(ann, '[data-file-text]')) throw new Error('the files did not give way to the chat');
    await click(ann, '[data-act=files-toggle]');
    await until('the note again, without opening it', () => has(ann, '[data-file-text]'), 10000);
    const t = await ann.evaluate(() => document.querySelector('[data-file-text]').value);
    if (!t.includes('while the GM was away')) throw new Error('another text: ' + t);
  });

  await check('Ann can edit and Bob can reopen his local files without the GM', async () => {
    if ((await attr(bob, '[data-act=files-toggle]', 'aria-pressed')) === 'true') await click(bob, '[data-act=chat-toggle]');
    await bob.reload();
    await view(bob);
    await until('Bob in again', async () => (await phase(bob)) === 'in', 60000);
    await gm.close();
    for (const p of [ann, bob]) await until('the GM away notice', () => has(p, '[data-gm-away]'), 15000);
    if ((await text(ann, '[data-gm-away]')).includes('dice, files,')) throw new Error('notice incorrectly says files are paused');
    await click(ann, '[data-act=chat-toggle]');
    await until('the chat', () => has(ann, '[data-chat-input]'), 5000);
    await openFiles(ann);
    await until('the note remains editable', () => has(ann, 'textarea[data-file-text]:enabled'), 10000);
    if (!(await textOf(ann)).includes('while the GM was away')) throw new Error('lost Ann’s draft');
    await openFiles(bob);
    await until('Bob’s stored picture', async () => (await listed(bob))?.some(n => n.startsWith('Picture from')), 10000);
    gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);
    await view(gm);
    await until('the GM resumes', async () => (await phase(gm)) === 'in' && !await has(ann, '[data-gm-away]'), 60000);
  });

  await check('Ann imports a legacy GM-hosted note and edits her own copy independently', async () => {
    await click(ann, '[data-act=file-back]');
    await until('Ann’s list available', async () => (await listed(ann))?.includes('Sheet.md'));
    await gm.evaluate(async (id) => {
      const root = await navigator.storage.getDirectory();
      const games = await (await root.getDirectoryHandle('table-test')).getDirectoryHandle('games');
      const { value: game } = await games.values().next();
      const files = await game.getDirectoryHandle('files', { create: true });
      const legacy = await files.getDirectoryHandle(id, { create: true });
      const out = await (await legacy.getFileHandle('Old.md', { create: true })).createWritable();
      await out.write('Legacy note');
      await out.close();
    }, annId);
    await click(ann, '[data-act=file-settings]');
    await until('advanced settings', () => has(ann, '[data-files-advanced] summary'));
    await click(ann, '[data-files-advanced] summary');
    await until('legacy import', () => has(ann, '[data-act=files-legacy]'));
    await click(ann, '[data-act=files-legacy]');
    await until('available legacy note', () => has(ann, '[data-import-file="Old.md"]'));
    await click(ann, '[data-import-file="Old.md"]');
    await until('imported note on disk', async () => Object.values(await folderFiles(ann, '/Old.md')).includes('Legacy note'));
    await openFiles(ann);
    await changeLocalNote(ann, 'Old.md', 'Edited locally');
    if (!Object.values(await folderFiles(gm, `files/${annId}/Old.md`)).includes('Legacy note')) throw new Error('legacy original was changed');
  });

  await check('GM queues an independent copy to offline Bob, reloads and delivers it once', async () => {
    const back = bob.url();
    await bob.goto('about:blank');
    await openFiles(gm);
    await until('GM list', async () => (await listed(gm)) !== null);
    await dropFile(gm, 'Gift.png', 'png');
    const share = '[data-file="Gift.png"] [data-act=file-send-copy]';
    await until('copy action', () => has(gm, share));
    await click(gm, share);
    await until('Bob offline', async () => gm.evaluate(() => [...document.querySelectorAll('[data-copy-recipient]')].some(l => /Bob.*offline/i.test(l.textContent))));
    await gm.evaluate(() => [...document.querySelectorAll('[data-copy-recipient]')].find(l => l.textContent.includes('Bob')).querySelector('input').click());
    await click(gm, '[data-act=copy-send]');
    const pending = async () => (await text(gm, '[data-copy-outbox]')).includes('Gift.png');
    await until('pending transfer', pending);
    await gm.reload();
    await until('GM resumed', async () => (await phase(gm)) === 'in', 60000);
    await openFiles(gm);
    await until('queued after reload', pending);
    await bob.goto(back);
    await until('Bob returned', async () => (await phase(bob)) === 'in', 60000);
    await openFiles(bob);
    // A sent file waits for Bob's answer. Nothing is in his files before Accept.
    await until('Bob is asked', () => has(bob, '[data-copy-offer="Gift.png"] [data-act=copy-accept]'), 30000);
    if ((await listed(bob))?.includes('Gift.png')) throw new Error('the file arrived before Bob accepted it');
    await click(bob, '[data-copy-offer="Gift.png"] [data-act=copy-accept]');
    await until('Bob received his copy', async () => (await listed(bob))?.includes('Gift.png'));
    await until('delivery confirmed', async () => !await pending());
    const gifts = (await listed(bob)).filter(name => name.startsWith('Gift'));
    if (gifts.length !== 1 || Object.keys(await folderFiles(ann, '/Gift.png')).length) throw new Error('duplicated or misaddressed gift');
    await click(bob, '[data-file="Gift.png"] [data-act=file-more]');
    await click(bob, '[data-file="Gift.png"] [data-act=file-delete]');
    await click(bob, '[data-act=file-delete-ok]');
    await until('Bob’s copy removed', async () => (await listed(bob))?.includes('Gift.png') === false);
    if (!Object.keys(await folderFiles(gm, '/Gift.png')).length) throw new Error('deleting copy removed original');
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

const TOTAL = 18;
console.log(`\n${outcome.filter(Boolean).length} of ${TOTAL} passed`);
process.exit(outcome.length === TOTAL && outcome.every(Boolean) ? 0 : 1);
