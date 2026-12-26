// Automated check of the chosen picture in two sizes (2026-12-19): a tile drawn bigger than
// the small picture shows the large one, and only then fetches it.
// Needs the built site (npm run build && npm run preview), on 5173 unless --url says
// otherwise, and a Chromium or Chrome on this machine.
//
//   node test/pictures.mjs
//   node test/pictures.mjs --url http://127.0.0.1:5199/

import puppeteer from 'puppeteer-core';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const BASE = arg('url', 'http://127.0.0.1:5173/');
const SHOW = process.argv.includes('--show');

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
async function until(what, fn, timeoutMs = 45000, stepMs = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return Date.now() - t0; } catch { /* not yet */ }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}
const outcome = [];
async function check(title, fn) {
  try {
    const note = await fn();
    outcome.push(true);
    console.log(`PASS  ${title}${note ? '  (' + note + ')' : ''}`);
  } catch (e) {
    outcome.push(false);
    console.log(`FAIL  ${title}  -> ${e.message}`);
  }
}

/** A 1600×1400 picture with detail in it (a 24-bit BMP, which needs no library to write). */
function testPicture() {
  const w = 1600, h = 1400, row = Math.ceil((w * 3) / 4) * 4;
  const buf = Buffer.alloc(54 + row * h);
  buf.write('BM', 0); buf.writeUInt32LE(buf.length, 2); buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14); buf.writeInt32LE(w, 18); buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26); buf.writeUInt16LE(24, 28); buf.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = 54 + y * row + x * 3;
    const ring = Math.hypot(x - w / 2, y - h / 2);
    buf[o] = (x * 255) / w; buf[o + 1] = (y * 255) / h; buf[o + 2] = (Math.sin(ring / 6) + 1) * 127;
  }
  const dir = mkdtempSync(join(tmpdir(), 'pictures-'));
  const file = join(dir, 'face.bmp');
  writeFileSync(file, buf);
  return file;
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
async function open(label, url, { w = 1280, h = 800 } = {}) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: w, height: h });
  page.on('pageerror', (e) => errors.push(label + ': ' + e.message));
  // Counts the large-picture messages this page receives.
  await page.evaluateOnNewDocument(() => {
    window.__ppart = 0;
    const d = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'onmessage');
    Object.defineProperty(RTCDataChannel.prototype, 'onmessage', {
      configurable: true,
      get() { return d.get.call(this); },
      set(fn) {
        d.set.call(this, fn && ((e) => {
          if (typeof e.data === 'string' && e.data.includes('"ppart"')) window.__ppart++;
          return fn.call(this, e);
        }));
      },
    });
  });
  await page.goto(url);
  return page;
}
const click = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  el.click();
}, sel);
const has = (page, sel) => page.evaluate((s) => !!document.querySelector(s), sel);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel);
const attr = (page, sel, name) => page.evaluate((s, n) => document.querySelector(s)?.getAttribute(n) ?? null, sel, name);
const fill = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);
const submit = (page, sel) => page.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), sel);
/** The picture in the tile of `name` on `page`: its real size, its size on the page, and which version. */
const pictureIn = (page, name) => page.evaluate((n) => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.nameplate')?.textContent?.includes(n));
  const img = t?.querySelector('img.avatar.picture');
  if (!img) return null;
  const r = img.getBoundingClientRect();
  return { natural: img.naturalWidth, drawn: Math.round(r.width), x: Math.round(r.x), y: Math.round(r.y), pic: img.dataset.pic, big: t.dataset.big === '1' };
}, name);

const file = testPicture();
try {
  const gm = await open('gm', `${BASE}#store=test&auto=1`);
  await until('the new game form', () => has(gm, '[data-section=new-game] input'));
  const game = 'Pictures ' + Math.random().toString(36).slice(2, 6);
  await fill(gm, '[data-section=new-game] input', game);
  await submit(gm, '[data-section=new-game] input');
  await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(game));
  await fill(gm, '[data-section=players] form input', 'Ann');
  await submit(gm, '[data-section=players] form input');
  await until('Ann in the list', () => has(gm, '[data-player="Ann"]'));
  await until('large avatars by default', () => has(gm, '[data-game-big-avatars]:checked'), 10000);
  await click(gm, '[data-game-big-avatars]');
  await until('small avatars selected', () => has(gm, '[data-game-big-avatars]:not(:checked)'), 10000);
  const annLink = await attr(gm, '[data-player="Ann"] [data-link]', 'data-link');
  await click(gm, '[data-act=start-session]');
  await until('GM at the table', async () => (await attr(gm, '.table', 'data-phase')) === 'in', 30000);

  const ann = await open('ann', annLink + '&auto=1&fake=1');
  await until('Ann in', async () => (await attr(ann, '.table', 'data-phase')) === 'in', 60000);

  await check('Ann chooses a 1600×1400 picture and saves it; two sizes are made', async () => {
    await click(ann, '[data-act=settings-toggle]');
    await until('the settings panel', () => has(ann, '[data-act=set-avatar]'), 10000);
    const [chooser] = await Promise.all([ann.waitForFileChooser(), click(ann, '[data-act=set-avatar]')]);
    await chooser.accept([file]);
    await until('a draft', () => has(ann, '[data-act=profile-save]'), 10000);
    await click(ann, '[data-act=profile-save]');
    await until('saved', async () => !(await has(ann, '[data-act=profile-save]')), 10000);
    const kept = await ann.evaluate(() => {
      const keys = JSON.parse(localStorage.getItem('table.bigpic') ?? '[]');
      const url = keys[0] ? localStorage.getItem('table.bigpic.' + keys[0]) : null;
      return url ? new Promise((r) => { const i = new Image(); i.onload = () => r({ w: i.naturalWidth, chars: url.length }); i.src = url; }) : null;
    });
    if (!kept || kept.w !== 1280) throw new Error('large one kept: ' + JSON.stringify(kept));
    await click(ann, '[data-act=settings-toggle]');
    await click(ann, '.split[data-kind=cam] .split-main');
    return `large ${kept.w} px, ${Math.round(kept.chars / 1000)}k chars`;
  });

  await check('big pictures off: the GM shows Ann\'s small picture and fetches nothing', async () => {
    await until('Ann\'s picture on the GM page', async () => (await pictureIn(gm, 'Ann'))?.natural === 256, 15000);
    await sleep(3000);
    const p = await pictureIn(gm, 'Ann');
    const got = await gm.evaluate(() => window.__ppart);
    if (p.pic !== 'small' || p.natural !== 256 || got !== 0) throw new Error(JSON.stringify({ ...p, got }));
    return `drawn ${p.drawn} px, natural ${p.natural} px, ${got} pieces`;
  });

  await check('big pictures on: the big tile ends up with the 1280 px picture, in the same place', async () => {
    await click(gm, '[data-act=open-settings]');
    await until('game settings', () => has(gm, '[data-game-big-avatars]'), 10000);
    await click(gm, '[data-game-big-avatars]');
    await sleep(300);
    await click(gm, '[data-act=go-table]');
    await until('big tile with the small picture first', async () => (await pictureIn(gm, 'Ann'))?.big, 10000);
    const before = await pictureIn(gm, 'Ann');
    const ms = await until('the large picture', async () => (await pictureIn(gm, 'Ann'))?.natural === 1280, 15000, 100);
    const after = await pictureIn(gm, 'Ann');
    const got = await gm.evaluate(() => window.__ppart);
    if (after.pic !== 'large') throw new Error(JSON.stringify(after));
    if (before.natural === 256 && (before.drawn !== after.drawn || before.x !== after.x || before.y !== after.y)) throw new Error('moved: ' + JSON.stringify({ before, after }));
    return `drawn ${after.drawn} px, natural ${after.natural} px, in ${ms} ms, ${got} pieces`;
  });

  await check('Ann\'s own big tile shows her large picture from her browser, and the GM\'s page sends nothing', async () => {
    await until('Ann big', async () => (await pictureIn(ann, 'Ann'))?.natural === 1280, 15000);
    const got = await ann.evaluate(() => window.__ppart);
    if (got !== 0) throw new Error(got + ' pieces');
  });

  await check('a picture chosen before (small only) still shows, without errors', async () => {
    // Ann's browser forgets the large one and she joins again: her page announces none.
    await ann.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('table.bigpic')) localStorage.removeItem(k); });
    await ann.reload();
    await until('Ann in again', async () => (await attr(ann, '.table', 'data-phase')) === 'in', 60000);
    await sleep(1500);
    if ((await attr(ann, '.tile[data-me]', 'data-cam')) === '1') await click(ann, '.split[data-kind=cam] .split-main');
    await until('small picture on the GM page', async () => { const p = await pictureIn(gm, 'Ann'); return p && p.big && p.natural === 256; }, 20000);
    await sleep(3000);
    const p = await pictureIn(gm, 'Ann');
    if (p.natural !== 256 || p.pic !== 'small') throw new Error(JSON.stringify(p));
    return `natural ${p.natural} px (${p.pic})`;
  });

  await check('no page errors', async () => {
    if (errors.length) throw new Error(errors.slice(0, 5).join(' | '));
  });
} finally {
  await browser.close();
}
const failed = outcome.filter((x) => !x).length;
console.log(failed ? `\n${failed} of ${outcome.length} checks failed` : `\nall ${outcome.length} checks passed`);
process.exit(failed ? 1 : 0);
