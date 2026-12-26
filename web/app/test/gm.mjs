// Automated check of M2: games, links, the storage folder and the GM's controls.
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/gm.mjs
//   CHROME=/path/to/chromium node test/gm.mjs
//   node test/gm.mjs --show        with visible windows
//
// The GM page uses "store=test": a private folder inside the browser instead of a real
// folder, because a script cannot click through the browser's folder dialog.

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

// A 1x1 JPEG, standing in for a picture someone chose.
const PICTURE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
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
const tiles = (page) => page.evaluate(() =>
  [...document.querySelectorAll('.tile:not([data-me])')].map((t) => ({
    name: t.querySelector('.nameplate')?.textContent ?? '',
    playing: (() => { const v = t.querySelector('video'); return !!v && v.videoWidth > 0 && !v.paused; })(),
  })));
const sees = async (page, name, playing = true) => (await tiles(page)).some((t) => t.name.includes(name) && (!playing || t.playing));
const phase = (page) => attr(page, '.table', 'data-phase');
const left = (page) => attr(page, '[data-left]', 'data-left');
const test = (link, extra = '') => link + '&fake=1&auto=1' + extra;
const playerLinkOf = (name) => attr(gm, `[data-player="${name}"] [data-link]`, 'data-link');
const showSettings = () => click(gm, '[data-act=open-settings]');
const disabled = (page, sel) => page.evaluate((s) => !!document.querySelector(s)?.disabled, sel);
const showTable = () => click(gm, '[data-act=start-session]');

let gm, ann, bob, bob2, gus, eye;
let annLink, bobLink, guestUrl, watchUrl;
try {
  gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);

  await check('the GM creates a game and it gets a storage folder with format v1', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
    // The format number is in the tooltip of the workspace's Change… button (second pass of the Game settings page).
    const storage = await attr(gm, '[data-section=storage] .ws-btn', 'title');
    if (!storage?.includes('format v1')) throw new Error('storage row says: ' + storage);
  }, { needed: true });

  await check('adding two players gives each their own link', async () => {
    await until('the players section', () => has(gm, '[data-section=players] .add input'), 10000);
    for (const name of ['Ann', 'Bob']) {
      await fill(gm, '[data-section=players] .add input', name);
      await submit(gm, '[data-section=players] .add input');
      await until('row for ' + name, () => has(gm, `[data-player="${name}"]`));
    }
    annLink = await playerLinkOf('Ann');
    bobLink = await playerLinkOf('Bob');
    if (!annLink || !bobLink || annLink === bobLink) throw new Error('links missing or equal');
    if (!/[#&]k=/.test(annLink) || !/[#&]gm=/.test(annLink)) throw new Error('link has no key: ' + annLink);
    if ((await text(gm, '[data-player="Ann"] .status')) !== '') throw new Error('a player who is not in the session has a status text');
  }, { needed: true });

  await check('the left list of Game settings marks the part in view while scrolling, and a clicked entry at once', async () => {
    await gm.setViewport({ width: 1400, height: 900 });
    const current = () => gm.evaluate(() => [...document.querySelectorAll('.gs-nav [aria-current]')].map((b) => b.dataset.nav).join(','));
    const scrollTo = (anchor) => gm.evaluate((a) => {
      const el = document.querySelector(`[data-anchor="${a}"]`);
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 40, behavior: 'instant' });
    }, anchor);
    try {
      await gm.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await until('People is marked at the top', async () => (await current()) === 'people', 3000);
      await scrollTo('devices');
      await until('Mic, camera and sound is marked', async () => (await current()) === 'devices', 3000);
      await scrollTo('theme');
      await until('Appearance stays marked within Theme', async () => (await current()) === 'look', 3000);
      await gm.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await until('the last section is marked at the very bottom', async () => (await current()) === 'game', 3000);
      // A click: marked at once, and still marked once the page has glided there.
      const atOnce = await gm.evaluate(async () => { document.querySelector('.gs-nav [data-nav=you]').click(); await new Promise((r) => setTimeout(r, 30)); return document.querySelector('.gs-nav [aria-current]')?.dataset.nav; });
      if (atOnce !== 'you') throw new Error('right after the click the list marks ' + atOnce);
      await sleep(1500);
      if ((await current()) !== 'you') throw new Error('after the glide the list marks ' + (await current()));
      // The person scrolls on: the list follows again.
      await scrollTo('devices');
      await until('the list follows the scrolling again', async () => (await current()) === 'devices', 3000);
    } finally {
      await gm.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await gm.setViewport({ width: 800, height: 600 });
    }
  });

  await check('settings list only sections, with separate streams available in Recording & Logs', async () => {
    const ids = await gm.$$eval('.gs-nav [data-nav]', nodes => nodes.map(n => n.dataset.nav));
    if (ids.join() !== 'people,files,you,devices,look,quality,recording,game') throw new Error('navigation: ' + ids);
    await click(gm, '.gs-nav [data-nav=files]');
    if (!await has(gm, '[data-anchor=files] [data-backups]') || await has(gm, '[data-gm-row] [data-act=files]')) throw new Error('file settings must be separate');
    await click(gm, '.gs-nav [data-nav=recording]');
    for (const state of ['true', 'false']) {
      await click(gm, '[data-act=streams]');
      await until('streams expanded=' + state, async () => (await attr(gm, '[data-act=streams]', 'aria-expanded')) === state, 3000);
    }
  });

  await check('before Start session a permanent player can enter the idle table alone', async () => {
    if ((await has(gm, '[data-act=go-table]')) || !(await has(gm, '[data-act=start-session]'))) throw new Error('a way to the table before Start session');
    await fill(gm, '[data-section=start] input', 'Master');
    await click(gm, '[data-section=start] [data-act=profile-save]');
    ann = await open('ann', test(annLink));
    await until('idle table', () => has(ann, '.table[data-session=idle]'), 60000);
    if (!(await text(ann, '.table-state')).includes('Session not started')) throw new Error('missing idle state');
  }, { needed: true });

  await check('Start session opens the table in one click; the waiting player joins and both see each other', async () => {
    await showTable();
    await until('GM table', () => has(gm, '.table[data-status=connected]'), 60000);
    await until('Ann sees play start', () => has(ann, '.table[data-session=active]'), 90000);
    await until('GM sees Ann', () => sees(gm, 'Ann'), 60000);
    await until('Ann sees the GM under the name set in Game settings', () => sees(ann, 'Master'), 60000);
  }, { needed: true });

  await check('a GM alone at the table: "Nobody else is here yet." lies inside the stage, under the tile, off every tile and the bar, in three window sizes', async () => {
    // A second GM in a profile of its own, with a game of its own, so nobody else comes (GM, 2026-12-19 09:13:
    // the line sat half on the bottom edge of his tile, half in the gap above the bar).
    const solo = await open('solo', `${BASE}#store=test&fake=1`);
    try {
      await until('new game form', () => has(solo, '[data-section=new-game] input'));
      await fill(solo, '[data-section=new-game] input', GAME + ' solo');
      await submit(solo, '[data-section=new-game] input');
      await until('solo game', () => has(solo, '[data-act=start-session]'));
      await click(solo, '[data-act=start-session]');
      await until('solo table', () => has(solo, '.table[data-status=connected]'), 60000);
      await until('the line', () => has(solo, '[data-stage-hint]'), 10000);
      const notes = [];
      // The chat closed makes the own tile as tall as the stage: the case that failed before.
      for (const [w, h, chat] of [[1440, 900, false], [2560, 1440, true], [1280, 720, true]]) {
        await solo.setViewport({ width: w, height: h });
        if ((await attr(solo, '[data-act=chat-toggle]', 'aria-pressed')) !== String(chat)) await click(solo, '[data-act=chat-toggle]');
        await sleep(600);
        const m = await solo.evaluate(() => {
          const box = (e) => e.getBoundingClientRect();
          const line = box(document.querySelector('[data-stage-hint] > span'));
          const stage = box(document.querySelector('.stage-area'));
          const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          const tiles = [...document.querySelectorAll('.stage-area .tile')].map(box);
          return {
            text: document.querySelector('[data-stage-hint]').textContent,
            inside: line.left >= stage.left && line.right <= stage.right && line.top >= stage.top && line.bottom <= stage.bottom,
            overTile: tiles.some((t) => hit(line, t)),
            overBar: hit(line, box(document.querySelector('.bottombar'))),
            under: tiles.length > 0 && line.top >= Math.max(...tiles.map((t) => t.bottom)),
            off: Math.round((line.left + line.right) / 2 - (stage.left + stage.right) / 2),
          };
        });
        if (m.text !== 'Nobody else is here yet.') throw new Error(`${w}x${h}: the line says "${m.text}"`);
        if (!m.inside || m.overTile || m.overBar || !m.under || Math.abs(m.off) > 2) throw new Error(`${w}x${h} chat ${chat}: ${JSON.stringify(m)}`);
        notes.push(`${w}x${h}${chat ? ' chat' : ''} ok`);
      }
      return notes.join(', ');
    } finally {
      await solo.close();
    }
  });

  await check('the session timer runs on the GM and on the player', async () => {
    await until('timers', async () => /\d:\d\d:\d\d/.test(await text(gm, '.timer')) && /\d:\d\d:\d\d/.test(await text(ann, '.timer')), 10000);
  });

  await check('"Report a problem" opens one form in the middle for the GM and a player: says where it goes, keeps the text on Escape or a click outside, copies the whole report (N8)', async () => {
    const reportOf = async (page, scope, role) => {
      const form = 'body > .overlay[data-report-overlay] [role=dialog][data-report-box]';
      const open = async () => {
        await click(page, `${scope} [data-report] [data-act=report-problem]`);
        await until('the form', () => has(page, `${form} textarea[data-report-text]`), 5000);
      };
      const shut = () => until('the form closes', async () => !(await has(page, form)), 5000);
      const typed = () => page.evaluate((f) => document.querySelector(`${f} textarea[data-report-text]`).value, form);
      await until('the report line', () => has(page, `${scope} [data-report] [data-act=report-problem]`), 5000);
      // Copying is caught here, so the check sees what would go to the clipboard.
      await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
      await open();
      await until('the cursor is in the text box', () => page.evaluate(() => document.activeElement?.hasAttribute('data-report-text')), 3000);
      const off = await page.evaluate((f) => { const r = document.querySelector(f).getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2) + Math.abs(r.top + r.height / 2 - innerHeight / 2); }, form);
      if (off > 60) throw new Error('the form is not in the middle (' + Math.round(off) + ' px off)');
      const where = await text(page, `${form} [data-report-where]`);
      if (await has(page, `${form} [data-act=report-send]`)) {
        if (!/mail program/.test(where)) throw new Error('with an address the form does not say it opens the mail program: ' + where);
      } else {
        if (!/no address/i.test(where) || !/nothing is sent/i.test(where)) throw new Error('without an address the form does not say plainly that nothing is sent: ' + where);
        if (!(await text(page, `${form} [data-act=report-copy]`)).includes('Copy report')) throw new Error('the main button does not say Copy report');
      }
      await page.evaluate((f) => {
        const el = document.querySelector(`${f} textarea[data-report-text]`);
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'The dice froze.');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, form);
      await until('typed', async () => (await typed()) === 'The dice froze.', 3000);
      // Escape closes, the cursor goes back to the button, the text waits.
      await page.evaluate((f) => document.querySelector(`${f} textarea[data-report-text]`).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), form);
      await shut();
      await until('the cursor is back on the button', () => page.evaluate(() => document.activeElement?.dataset.act === 'report-problem'), 3000);
      await open();
      if ((await typed()) !== 'The dice froze.') throw new Error('the text was lost after Escape');
      // A click on the dimmed background closes too.
      await page.evaluate(() => { const o = document.querySelector('body > .overlay[data-report-overlay]'); o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
      await shut();
      await open();
      if ((await typed()) !== 'The dice froze.') throw new Error('the text was lost after a click outside');
      await click(page, `${form} [data-act=report-copy]`);
      await until('copied', () => page.evaluate(() => window.__copied !== null), 3000);
      const letter = await page.evaluate(() => window.__copied);
      if (!letter.includes('What happened:\nThe dice froze.') || !letter.includes('Role: ' + role) || !/App: \d/.test(letter) || !letter.includes('Browser: ')) throw new Error('letter: ' + letter);
      if (!(await has(page, `${form} [data-report-done]`))) throw new Error('the form does not say it was copied');
      await click(page, `${form} [data-act=report-cancel]`);
      await shut();
      // A report that went out is finished: the next one starts empty.
      await open();
      if ((await typed()) !== '') throw new Error('the copied report is still in the box');
      await click(page, `${form} [data-act=report-cancel]`);
      await shut();
    };
    await showSettings();
    // The list with the line is shown from 900 px wide.
    await gm.setViewport({ width: 1400, height: 900 });
    try { await reportOf(gm, '.settings-page', 'GM (Game settings)'); } finally { await gm.setViewport({ width: 800, height: 600 }); }
    await click(gm, '[data-act=go-table]');
    await until('GM table again', () => has(gm, '.table[data-status=connected]'), 10000);
    if ((await attr(ann, '[data-act=settings-toggle]', 'aria-pressed')) !== 'true') await click(ann, '[data-act=settings-toggle]');
    await reportOf(ann, '.table', 'player');
    await click(ann, '[data-act=settings-toggle]');
  });

  await check('a link with a wrong key is refused, and that page sees nobody', async () => {
    const bad = await open('bad', test(bobLink.replace(/([#&]k=)[^&]*/, '$1wrongkey')));
    try {
      await until('refusal screen', async () => (await left(bad)) === 'denied', 60000);
      if (await sees(gm, 'Bob', false)) throw new Error('the GM shows a tile for the refused page');
    } finally { await bad.close(); }
  });

  await check('without the right room password a page never reaches the table, also when the link is edited on the join screen', async () => {
    const noPass = bobLink.replace(/([#&])pass=[^&]*&?/, '$1');
    const wrong = await open('nopass', test(noPass.replace('#', '#pass=wrongpass&')));
    // Opened without auto-join, then the password is cut out of the address while the
    // join screen is showing: the screen must not keep the old password.
    const edited = await open('edited', bobLink + '&fake=1');
    try {
      await until('join screen', () => has(edited, '.card.join'), 15000);
      await edited.evaluate((h) => { location.hash = h; }, new URL(noPass + '&fake=1').hash);
      await until('password field is shown and empty', () => edited.evaluate(() => document.querySelector('.card.join input[type=password]')?.value === ''), 10000);
      await click(edited, '.card.join button.primary');
      for (const page of [wrong, edited]) {
        await until('personal invitation refuses the wrong room password', async () => (await left(page)) === 'denied', 60000);
      }
      if (await sees(gm, 'Bob', false)) throw new Error('the GM shows a tile for a page without the password');
    } finally { await wrong.close(); await edited.close(); }
  });

  await check('a second player joins and the players see each other', async () => {
    bob = await open('bob', test(bobLink));
    await until('Bob is let in', async () => (await phase(bob)) === 'in', 90000);
    await until('Ann sees Bob', () => sees(ann, 'Bob'), 60000);
    await until('Bob sees Ann', () => sees(bob, 'Ann'), 60000);
  });

  await check('at the table the GM has the switch Table / Game settings; Game settings has no switch, "Go to the table" in the game\'s row is the way back', async () => {
    await until('GM at the table', () => has(gm, '.table[data-status=connected]'), 10000);
    const halves = await gm.evaluate(() => [...document.querySelectorAll('.table .switch[role=tablist] button[role=tab]')].map((b) => [b.textContent.trim(), b.getAttribute('aria-selected')]));
    if (JSON.stringify(halves) !== JSON.stringify([['🎲 Table', 'true'], ['⚙ Game settings', 'false']])) throw new Error('switch at the table: ' + JSON.stringify(halves));
    await showSettings();
    await until('Game settings shown', () => gm.evaluate(() => !!document.querySelector('.settings-page')?.offsetParent || !!document.querySelector('.settings-page')?.getClientRects().length), 10000);
    if (await has(gm, '.settings-page .switch')) throw new Error('a switch on Game settings');
    if (!(await has(gm, '[data-act=go-table]'))) throw new Error('no Go to the table in the game\'s row');
    await click(gm, '[data-act=go-table]');
    await until('back at the table, Table half on', async () => (await attr(gm, '.table .switch [data-act=show-table]', 'aria-selected')) === 'true' && (await has(gm, '.table[data-status=connected]')), 10000);
  });

  await check('Game settings can be opened during the call: it shows who is in, and the call goes on', async () => {
    await showSettings();
    await until('Ann marked as in the session', async () => (await text(gm, '[data-player="Ann"] .status')).includes('in the session'), 10000);
    await sleep(3000);
    if (!(await sees(ann, 'Master'))) throw new Error('Ann lost the GM while the GM looked at settings');
  });

  await check('a new GM name in Game settings reaches the players at once, without a reload', async () => {
    const rename = async (v) => {
      await fill(gm, 'input.gm-name', v);
      await click(gm, '[data-section=start] [data-act=profile-save]');
    };
    if (await sees(ann, 'Keeper', false)) throw new Error('Ann sees the new name before it was set');
    await rename('Keeper');
    const ms = await until('Ann sees the GM as Keeper', () => sees(ann, 'Keeper'), 5000);
    // Back to the old name: the later checks look for it.
    await rename('Master');
    await until('Ann sees the GM as Master again', () => sees(ann, 'Master'), 5000);
    return 'seen after ' + ms + ' ms';
  });

  await check('a name or picture typed but not saved reaches nobody; Cancel and Escape put it back, the draft is the same at the table', async () => {
    const value = () => gm.evaluate(() => document.querySelector('input.gm-name').value);
    const marked = () => has(gm, '[data-section=start] [data-profile-unsaved]');
    if ((await marked()) || (await has(gm, '[data-section=start] [data-act=profile-save]'))) throw new Error('Save or the mark is shown with nothing changed');
    await fill(gm, 'input.gm-name', 'Nobody');
    await gm.evaluate(() => document.querySelector('input.gm-name').dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await until('the "not saved" mark and buttons', async () => (await marked()) && (await has(gm, '[data-section=start] [data-profile-draft]')), 3000);
    const bar = await gm.evaluate(() => document.querySelector('[data-section=start] [data-profile-draft]')?.textContent ?? 'none'); if (!bar.includes('Others still see “Master”')) throw new Error('the bar does not say what the others see: ' + bar);
    await sleep(1500);
    if (await sees(ann, 'Nobody', false)) throw new Error('Ann sees a name that was not saved');
    await click(gm, '[data-section=start] [data-act=profile-cancel]');
    await until('Cancel puts the name back', async () => (await value()) === 'Master' && !(await marked()), 3000);
    // Escape cancels too.
    await fill(gm, 'input.gm-name', 'Nobody');
    await until('a draft again', () => marked(), 3000);
    await gm.evaluate(() => document.querySelector('input.gm-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await until('Escape puts the name back', async () => (await value()) === 'Master' && !(await marked()), 3000);
    // A draft started here is the same draft in the Settings panel at the table, and Cancel there ends it here.
    await fill(gm, 'input.gm-name', 'Drafty');
    await until('a draft to carry', () => marked(), 3000);
    await click(gm, '[data-act=go-table]');
    await until('GM table', () => has(gm, '.table[data-status=connected]'), 10000);
    if ((await attr(gm, '[data-act=settings-toggle]', 'aria-pressed')) !== 'true') await click(gm, '[data-act=settings-toggle]');
    await until('the panel', () => has(gm, '[data-set-name]'), 5000);
    await until('the panel at the table shows the same draft', async () => (await gm.evaluate(() => document.querySelector('[data-set-name]').value)) === 'Drafty' && (await has(gm, '[data-set=you] [data-profile-unsaved]')), 3000);
    await click(gm, '[data-set=you] [data-act=profile-cancel]');
    await until('Cancel in the panel puts the name back', async () => (await gm.evaluate(() => document.querySelector('[data-set-name]').value)) === 'Master', 3000);
    await click(gm, '[data-act=settings-toggle]');
    await showSettings();
    await until('Game settings', () => has(gm, 'input.gm-name'), 5000);
    if ((await value()) !== 'Master' || (await marked())) throw new Error('Game settings still shows the cancelled draft');
    if (await sees(ann, 'Drafty', false)) throw new Error('Ann saw the draft');
  });

  await check('making a new link puts the old link out; the new link works', async () => {
    await click(gm, '[data-player="Bob"] [aria-label="More for Bob"]');
    await click(gm, '[data-player="Bob"] [data-act=new-link]');
    await click(gm, '[data-act=new-link-yes]');
    const ms = await until('old Bob page is refused', async () => (await left(bob)) === 'denied', 15000);
    const fresh = await playerLinkOf('Bob');
    if (fresh === bobLink) throw new Error('the link did not change');
    bobLink = fresh;
    bob2 = await open('bob2', test(bobLink));
    await until('Bob is let in with the new link', async () => (await phase(bob2)) === 'in', 90000);
    await until('Ann sees Bob again', () => sees(ann, 'Bob'), 60000);
    return 'old link out after ' + ms + ' ms';
  });

  await check('the guest player link lets a guest in, shown to everyone as "Name (Guest)"', async () => {
    guestUrl = await attr(gm, '[data-guest=guest] [data-link]', 'data-link');
    gus = await open('gus', test(guestUrl, '&name=Gus'), true, null, { avatar: PICTURE });
    await until('Gus is let in', async () => (await phase(gus)) === 'in', 90000);
    await until('Ann sees Gus (Guest)', () => sees(ann, 'Gus (Guest)'), 60000);
    await until('the GM sees Gus (Guest)', () => sees(gm, 'Gus (Guest)', false), 60000);
  });

  await check('with the camera off, the others see the picture that person chose', async () => {
    const picture = (page) => page.evaluate(() => {
      const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.nameplate')?.textContent.includes('Gus'));
      return t?.querySelector('img.avatar.picture')?.src ?? null;
    });
    await click(gus, '.split[data-kind=cam] .split-main');
    await until('Ann sees the picture of Gus', async () => (await picture(ann)) === PICTURE, 10000);
    await until('the GM sees the picture of Gus', async () => (await picture(gm)) === PICTURE, 10000);
    await click(gus, '.split[data-kind=cam] .split-main');
    await until('camera picture is back', () => sees(ann, 'Gus (Guest)'), 10000);
  });

  await check('a spectator sees the table, is told they only watch, has no tile, and is counted for the others', async () => {
    watchUrl = await attr(gm, '[data-guest=watch] [data-link]', 'data-link');
    if (!/role=watch/.test(watchUrl)) throw new Error('not a spectator link: ' + watchUrl);
    eye = await open('eye', test(watchUrl, '&name=Eye'));
    await until('spectator is let in', async () => (await phase(eye)) === 'in', 90000);
    await until('spectator sees Ann', () => sees(eye, 'Ann'), 60000);
    if (!(await text(eye, '.spectator')).includes('Spectator')) throw new Error('the spectator page does not say it only watches');
    if (await has(eye, '.split[data-kind=mic]')) throw new Error('the spectator has a microphone button');
    await until('Ann sees the spectator count', async () => /1 spectator/.test(await text(ann, '.topbar')), 15000);
    if (await sees(ann, 'Eye', false)) throw new Error('Ann shows a tile for the spectator');
  });

  await check('a second guest on the same link starts with a blank name and picture', async () => {
    const other = await open('guest2', guestUrl + '&fake=1');
    try {
      await until('join screen', () => has(other, '.card.join'), 15000);
      const name = await other.evaluate(() => document.querySelector('.join-fields input').value);
      if (name !== '') throw new Error('the name field is filled with "' + name + '"');
      if (await has(other, '.card.join img.avatar.picture')) throw new Error('a picture is already chosen');
    } finally { await other.close(); }
    // The first guest's own tab still knows them after a reload.
    await gus.reload();
    await until('Gus is back under his name', () => sees(ann, 'Gus (Guest)'), 60000);
  });

  await check('reloading the GM page keeps the session: same timer, and everyone is back by themselves', async () => {
    const secs = async () => { const m = (await text(gm, '.timer')).match(/(\d+):(\d\d):(\d\d)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : -1; };
    await click(gm, '[data-act=go-table]').catch(() => undefined);
    const before = await secs();
    await gm.reload();
    await until('GM is at the table again', () => has(gm, '.table[data-status=connected]'), 60000);
    await until('GM sees Ann again', () => sees(gm, 'Ann'), 60000);
    await until('Ann is in again and sees the GM', async () => (await phase(ann)) === 'in' && (await sees(ann, 'Master')), 60000);
    await until('Gus is in again', async () => (await phase(gus)) === 'in', 60000);
    const after = await secs();
    if (after < before) throw new Error(`the timer went back from ${before} s to ${after} s`);
  });

  await check('closing the GM page keeps the session: opened again, the GM is at the table by himself, same timer, nobody reloads', async () => {
    const secs = async (p) => { const m = (await text(p, '.timer')).match(/(\d+):(\d\d):(\d\d)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : -1; };
    const before = await secs(gm);
    await ann.evaluate(() => { window.__notReloaded = true; });
    await gm.close();
    await until('Ann sees the GM is away', () => ann.evaluate(() => [...document.querySelectorAll('.banner')].some((b) => b.textContent.includes('GM'))), 15000);
    const t0 = Date.now();
    gm = await open('gm (opened again)', `${BASE}#store=test&fake=1&auto=1`, false);
    await until('GM is at the table again without pressing anything', () => has(gm, '.table[data-status=connected]'), 60000);
    const atTable = Date.now() - t0;
    await until('GM sees Ann again', () => sees(gm, 'Ann'), 60000);
    await until('Ann is in again and sees the GM', async () => (await phase(ann)) === 'in' && (await sees(ann, 'Master')), 60000);
    const seen = Date.now() - t0;
    if (!(await ann.evaluate(() => window.__notReloaded === true))) throw new Error("Ann's page was reloaded");
    const after = await secs(gm);
    if (after < before) throw new Error(`the timer went back from ${before} s to ${after} s`);
    return `GM at the table ${atTable} ms, Ann sees him ${seen} ms after opening; timer ${before} s -> ${after} s`;
  });

  await check('a second GM tab says the session runs in another tab and takes it over only when asked; the session goes on', async () => {
    const gm2 = await open('gm (second tab)', `${BASE}#store=test&fake=1&auto=1`, false);
    let keep = false;
    try {
      await until('the second tab says where the session is', () => has(gm2, '[data-act=take-over]'), 15000);
      if (await has(gm2, '.table')) throw new Error('the second tab opened the table as well');
      if (!(await has(gm, '.table[data-status=connected]'))) throw new Error('the first tab left the table by itself');
      await click(gm2, '[data-act=take-over]');
      await until('the first tab says the table moved', () => has(gm, '[data-act=take-back]'), 10000);
      await until('the second tab is at the table', () => has(gm2, '.table[data-status=connected]'), 60000);
      await until('Ann sees the GM again', async () => (await phase(ann)) === 'in' && (await sees(ann, 'Master')), 60000);
      await until('the second tab sees Ann', () => sees(gm2, 'Ann'), 60000);
      if ((await left(ann)) === 'ended') throw new Error('the session ended for Ann');
      keep = true;
    } finally {
      if (keep) { await gm.close(); gm = gm2; } else await gm2.close();
    }
  });

  await check('the GM can disconnect a player without revoking their invitation', async () => {
    await click(gm, '[data-act=go-table]').catch(() => undefined);
    const tile = await gm.evaluateHandle(() => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.nameplate')?.textContent.includes('Ann')));
    await tile.evaluate((t) => t.querySelector('.tile-menu').click());
    await tile.evaluate((t) => [...t.querySelectorAll('.popover .item')].find((b) => b.textContent.includes('Disconnect from table')).click());
    await tile.evaluate((t) => t.querySelector('[data-act=remove]').click());
    const ms = await until('Ann sees she was removed', async () => (await left(ann)) === 'removed', 10000);
    await until('Ann is gone for the GM', async () => !(await sees(gm, 'Ann', false)), 10000);
    await ann.reload();
    await until('Ann can return with the same invitation', () => has(ann, '.table[data-session=active]'), 60000);
    return ms + ' ms';
  });

  await check('End dismisses guests and keeps permanent players at the same table', async () => {
    await click(gm, '[data-act=end]');
    await click(gm, '[data-act=end-yes]');
    const ms = await until('Bob stays at the table', () => has(bob2, '.table[data-session=idle]'), 10000);
    await until('guest sees the session ended', async () => (await left(gus)) === 'ended', 10000);
    await until('GM stays at the table', () => has(gm, '.table[data-session=idle]'), 10000);
    await showSettings();
    await bob2.close();
    await until('GM is back on Game settings', () => has(gm, '[data-section=players]'), 10000);
    if ((await attr(gm, '[data-guest=guest] [data-link]', 'data-link')) !== guestUrl) throw new Error('the guest link changed');
    return ms + ' ms';
  });

  await check('after End session, opening the GM page again shows Start session, not the old session', async () => {
    await gm.close();
    gm = await open('gm (after end)', `${BASE}#store=test&fake=1&auto=1`, false);
    await until('Game settings with Start session', () => has(gm, '[data-act=start-session]'), 20000);
    await sleep(1500);
    if (await has(gm, '.table[data-status=connected]')) throw new Error('the ended session came back');
  });

  await check('End session in Game settings asks first, then ends the session for everyone', async () => {
    await showTable();
    await until('GM is at the table again', () => has(gm, '.table[data-status=connected]'), 60000);
    const bob3 = await open('bob3', test(bobLink));
    try {
      await until('Bob is let in to the new session', async () => (await phase(bob3)) === 'in', 90000);
      await showSettings();
      await until('End session button in settings', () => has(gm, '[data-act=end-session]'), 10000);
      if (await has(gm, '[data-act=start-session]')) throw new Error('Start session is shown while the session runs');
      if (!(await has(gm, '[data-act=go-table]'))) throw new Error('no Go to the table button beside End session');
      await click(gm, '[data-act=go-table]');
      await until('Go to the table shows the table again', () => has(gm, '.table[data-status=connected]'), 10000);
      await showSettings();
      await until('End session button in settings again', () => has(gm, '[data-act=end-session]'), 10000);
      await click(gm, '[data-act=end-session]');
      await sleep(1000);
      if (!(await has(bob3, '.table[data-session=active]'))) throw new Error('the session ended before the confirmation');
      await click(gm, '[data-act=end-session-yes]');
      const ms = await until('Bob sees the idle table', () => has(bob3, '.table[data-session=idle]'), 10000);
      await until('GM shows Start session again', () => has(gm, '[data-act=start-session]'), 10000);
      return ms + ' ms';
    } finally { await bob3.close(); }
  });

  await check('after a reload the game, its players and their links are still there', async () => {
    await gm.reload();
    await until('game is back', async () => (await text(gm, '[data-act=picker]')).includes(GAME), 15000);
    if ((await playerLinkOf('Bob')) !== bobLink) throw new Error("Bob's link changed");
    if ((await attr(gm, '[data-guest=guest] [data-link]', 'data-link')) !== guestUrl) throw new Error('the guest link changed after a reload');
    if (!(await has(gm, '[data-player="Ann"]'))) throw new Error('Ann is gone');
  });

  await check('Reset all links asks first, then every link is new and the people are kept', async () => {
    const before = { bob: await playerLinkOf('Bob'), guest: await attr(gm, '[data-guest=guest] [data-link]', 'data-link'), watch: await attr(gm, '[data-guest=watch] [data-link]', 'data-link'), rec: await attr(gm, '[data-section=recording] [data-link]', 'data-link') };
    const pass = (l) => new URLSearchParams(new URL(l).hash.slice(1)).get('pass');
    const key = (l) => new URLSearchParams(new URL(l).hash.slice(1)).get('k');
    await click(gm, '[data-act=reset-links]');
    if ((await playerLinkOf('Bob')) !== before.bob) throw new Error('links changed before the confirmation');
    await click(gm, '[data-act=reset-links-yes]');
    await until('new links', async () => (await playerLinkOf('Bob')) !== before.bob, 5000);
    const after = { bob: await playerLinkOf('Bob'), guest: await attr(gm, '[data-guest=guest] [data-link]', 'data-link'), watch: await attr(gm, '[data-guest=watch] [data-link]', 'data-link'), rec: await attr(gm, '[data-section=recording] [data-link]', 'data-link') };
    if (pass(after.bob) === pass(before.bob)) throw new Error('the room secret did not change');
    for (const k of ['bob', 'guest', 'watch', 'rec']) if (key(after[k]) === key(before[k])) throw new Error(k + ' link kept its key');
    if (!(await has(gm, '[data-player="Ann"]'))) throw new Error('a player was lost');
    await gm.reload();
    await until('game is back', async () => (await text(gm, '[data-act=picker]')).includes(GAME), 15000);
    if ((await playerLinkOf('Bob')) !== after.bob) throw new Error('the new link was not saved');
  });

  await check('Remove game asks for the name first, then the game is gone and stays gone', async () => {
    await click(gm, '[data-act=remove-game]');
    await until('the question', () => has(gm, '[role=dialog]'));
    if (!(await gm.evaluate(() => document.querySelector('[data-act=remove-game-yes]').disabled))) throw new Error('Remove is enabled before the name is typed');
    await fill(gm, '[role=dialog] input', GAME);
    await click(gm, '[data-act=remove-game-yes]');
    await until('first-game form', () => has(gm, '[data-section=new-game]'), 10000);
    await gm.reload();
    await until('still no game', () => has(gm, '[data-section=new-game]'), 15000);
    if (await has(gm, '[data-act=picker]')) throw new Error('the game is back after a reload');
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

const TOTAL = 31;
console.log(`\n${outcome.filter(Boolean).length} of ${TOTAL} passed`);
process.exit(outcome.length === TOTAL && outcome.every(Boolean) ? 0 : 1);
