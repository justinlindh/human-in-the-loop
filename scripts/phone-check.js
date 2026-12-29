// Phone and tablet playability check: plays the real game on touch device descriptors and fails on
// anything that makes it unplayable by finger. Exits 1 on a failed check or a console error.
//
// node scripts/phone-check.js [--devices iphone14,iphone14-land,android,ipad] [--checks a,b]
//   [--query "seed=7"] [--out shots/phone] [--jobs 4] [--software|--gpu]
// --jobs runs that many device and check pairs at once, each job in a Chromium of its own (pages in
// one browser share its GPU process) against one dev server; output stays in device then check order.
// Fix loop: --only <check[,check]> is --checks; --failed reruns just the device and check pairs that
// failed in the last run (recorded in <out>/last-run.json, updated by every run, so a pair that
// passes on a rerun drops off); --list prints the check and device names. Run the whole thing once
// before pushing.
//
// Devices: iphone14 (390x664), iphone14-land (750x340), iphone-se-land (667x375), android (360x800),
// android-land (800x360), ipad (768x1024), desktop (1440x900, mouse; layout checks only).
// Checks (all by default):
//   pinch      two-finger pinch zooms the camera, never the page; two-finger pan, one-finger drag, and
//              lifting one finger of a pinch does not jump the camera; pinch on the HUD and double-tap
//              leave the page at scale 1
//   hud        the top bar, tray strip, Yak and menu don't overlap, and nothing runs off the right edge
//   panels     every menu panel fits on screen, nothing inside is cut off, and its close button works
//   decision   a real decision card fits, and its last choice can be reached and tapped
//   toasts     phones show at most two toasts and they don't block taps
//   skip       a spotlight moment (the Waffle Party) shows its caption and a Skip a tap ends it with
//   nextskip   in the HUD, a filmed scene's Skip is on screen, under nothing and pressable, at
//              phone sizes and (on desktop) 1920x1080, 1280x800 and 1024x640, with and without a drawer
//   placement  Office, Place, then furniture goes down: a mouse click; on touch, tap to aim, Rotate,
//              pan, then Place (the ghost must stay put and turn)
//   taps       a plain tap on a person opens them; two fingers resting on a person pop no long-press tip
//   audio      audio unlocks on the first tap under an iOS-like gesture rule (pointerup, touchend, click)
//   founding   "Your company": both founders can be changed by tap, Back, the keys and the name field
//              are uncovered, and nothing on the card is cut off (a default run adds iphone-se-land)
//   saves      the title and Save files with six companies: no key loses an edge, lip or focus ring to
//              the list around it (a default run adds iphone-se-land)
//   stillcards launch results and a new era: no button on the card moves in the second after it can first
//              be pressed (a default run adds desktop)
//   score      the end-of-run screen with six ending lines: its buttons stay whole, "More below" shows
//              while the card has more under it, and the last line clears the buttons; its two parts, with
//              nothing of the interface behind (a default run adds iphone-se-land)
//   yak        the chat opens from the phone's chat button or the chat box's Reply, with its header
//              controls inside it, and its big view opens and closes without leaving anything over
//              the game
//   yakdecision  no question card comes up while the chat is full screen; once it is minimized the
//              card shows, answering it works, the clock is released, and the minimize button is at
//              least 44 px
//   testline   phones: no notice lies over the first user test's result line
//   smallask   phones: a small question leaves Yak shut and the clock running, and can be answered in its
//              own box or from the chat button
//   fit        desktop only, at 1000 to 1920 px wide: with the longest HUD (boxed era, long company name,
//              three-digit meters, a weekly change, paused) nothing spills out of a top-bar tile, and with
//              that company saved nothing spills out of a title button
//   needsyak   desktop only, at 1280 to 1920 px wide: with three rows to deal with, the chat box never
//              lies on the list and every key in a row can be pressed, with the longest sales line and
//              with a question in the box
// Uses CDP Input.dispatchTouchEvent for real multi-touch. GL follows scripts/lib/gl.js, and the run
// holds the matching render lock.
import { waitForBoot } from './lib/boot.js';
import { createServer } from 'vite';
import { chromium, devices } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { glMode, holdRenderLock, launchChromium } from './lib/gl.js';
import { guardCrash } from './studio/crash-retry.mjs';
import { graphBase, graphPassedAt, recordGraphPass, requestedFiles } from '../blender/checks/cache.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
    else { out[a.slice(2)] = next; i++; }
  }
  return out;
}

const DEVICES = {
  iphone14: devices['iPhone 14'],
  'iphone14-land': devices['iPhone 14 landscape'],
  'iphone-se-land': { ...devices['iPhone SE landscape'], viewport: { width: 667, height: 375 } },
  android: { ...devices['Galaxy S8'], viewport: { width: 360, height: 800 } },
  'android-land': { ...devices['Galaxy S8 landscape'], viewport: { width: 800, height: 360 } },
  ipad: devices['iPad Mini'],
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};
// Touch build mode, one gesture per job: a tap aims the ghost, Rotate turns it in place (even with
// a finger that jitters), a drag elsewhere pans without moving it, and Place puts it down.
async function touchPlacement({ page, tap, touch, vp, shot, n0 }) {
  const fails = [];
  const target = () => page.evaluate(() => { const t = window.__HITL.controls.renderer?.buildTarget; return t ? { x: t.x, y: t.y, rot: t.rot, ok: t.ok } : null; });
  let aimed = null;
  for (const [fx, fy] of [[0.5, 0.55], [0.4, 0.6], [0.6, 0.5], [0.45, 0.45], [0.55, 0.65], [0.35, 0.5], [0.5, 0.4], [0.65, 0.6]]) {
    await page.touchscreen.tap(vp.width * fx, vp.height * fy); await wait(page, 300);
    const t = await target();
    if (t?.ok) { aimed = t; break; }
  }
  if (!aimed) return ['a tap on the floor never aimed the item at a free spot'];
  let t = aimed;
  for (let i = 0; i < 2; i++) {
    const b = await page.locator('.buildbar .btn', { hasText: 'Rotate' }).boundingBox();
    if (!b) return [...fails, 'no Rotate button in the build bar'];
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await touch('touchStart', [[x, y, 0]]); await touch('touchMove', [[x + 3, y + 2, 0]]); await touch('touchEnd', []);
    await wait(page, 350);
    const n = await target();
    if (!n) { fails.push('the item vanished after Rotate'); return fails; }
    if (n.rot === t.rot) fails.push('Rotate did not turn the item');
    t = n;
  }
  const sx = vp.width * 0.15, sy = vp.height * 0.35;
  await touch('touchStart', [[sx, sy, 0]]);
  for (let k = 1; k <= 8; k++) { await touch('touchMove', [[sx + k * 8, sy + k * 5, 0]]); await wait(page, 16); }
  await touch('touchEnd', []); await wait(page, 400);
  const after = await target();
  if (!after || after.x !== t.x || after.y !== t.y) fails.push('a pan drag moved or hid the item being placed');
  await shot('placement-aimed');
  try { await tap(page.locator('.buildbar .bplace')); } catch { fails.push('no Place button on touch'); return fails; }
  await wait(page, 400);
  const last = await page.evaluate(() => { const p = window.__HITL.state.office.placed; return { n: p.length, rot: p.at(-1)?.rot }; });
  if (last.n <= n0) fails.push('Place did not put the item down');
  else if (last.rot !== t.rot) fails.push(`placed at rotation ${last.rot}, aimed at ${t.rot}`);
  await page.keyboard.press('Escape'); await wait(page, 300);
  return fails;
}

const ALL_CHECKS = ['pinch', 'hud', 'panels', 'decision', 'toasts', 'placement', 'taps', 'audio', 'yak', 'yakdecision', 'smallask', 'testline', 'captip', 'skip','nextskip', 'compare', 'costing', 'startbar', 'shortform', 'nextmenu', 'fit', 'next', 'founding', 'saves', 'score', 'stillcards', 'tabletbar', 'cardpress', 'notices', 'needsyak'];
const TOUCH_ONLY = new Set(['pinch', 'toasts', 'taps', 'audio', 'founding', 'cardpress']);
// Open bugs a case runs into. A result that is exactly one of these is printed as KNOWN with its
// issue and does not fail the run; anything else in the same case still does.
const KNOWN = {};

const args = parseArgs(process.argv.slice(2));
if (args.list) {
  console.log(`checks:  ${ALL_CHECKS.join(' ')}\ndevices: ${Object.keys(DEVICES).join(' ')}`);
  process.exit(0);
}
const outDir = resolve(String(args.out ?? 'shots/phone'));
const recordPath = `${outDir}/last-run.json`;
const readRecord = () => { try { return JSON.parse(readFileSync(recordPath, 'utf8')).failed ?? []; } catch { return []; } };
const previouslyFailed = readRecord();
let pairs = null; // [{ d, c }] when --failed narrows the run
if (args.failed) {
  if (!existsSync(recordPath)) { console.error(`phone-check: no ${recordPath}: run once first`); process.exit(2); }
  pairs = previouslyFailed;
  if (!pairs.length) { console.log('phone-check: the last run had no failures; run without --failed to check everything'); process.exit(0); }
  console.log(`phone-check: rerunning ${pairs.length} failed: ${pairs.map((p) => `${p.d}/${p.c}`).join(' ')}`);
}
const deviceNames = pairs ? [...new Set(pairs.map((p) => p.d))] : String(args.devices ?? 'iphone14,iphone14-land,android,ipad').split(',');
const checks = pairs ? [...new Set(pairs.map((p) => p.c))] : String(args.only ?? args.checks ?? ALL_CHECKS.join(',')).split(',');
const query = typeof args.query === 'string' ? args.query : 'seed=7';
const jobs = args.jobs === undefined ? 4 : Number(args.jobs);
if (!Number.isInteger(jobs) || jobs < 1) { console.error(`phone-check: --jobs wants a whole number of at least 1, not ${args.jobs}`); process.exit(2); }
for (const d of deviceNames) if (!DEVICES[d]) { console.error(`phone-check: unknown device ${d}`); process.exit(2); }
for (const c of checks) if (!ALL_CHECKS.includes(c)) { console.error(`phone-check: unknown check ${c}`); process.exit(2); }
mkdirSync(outDir, { recursive: true });

const GL = glMode();
// A clean full run is recorded in the check cache (blender/checks/cache.mjs) with every file its pages
// requested and this script's own imports; the key adds the GL mode, Node, the installed Playwright,
// Chromium, three and vite, and the page shell. A rerun skips, before taking a GPU slot, while all of
// them are unchanged. A narrowed run (--failed, --devices, --checks, --only, --query) never skips or
// records. HITL_NO_CHECK_CACHE=1 forces a run.
const narrowed = ['failed', 'devices', 'checks', 'only', 'query'].some((k) => args[k] !== undefined);
const cacheKey = narrowed ? null : graphBase('phone-check', `gl ${GL}`);
const passedAt = cacheKey ? graphPassedAt('phone-check', cacheKey) : null;
if (passedAt) {
  writeFileSync(recordPath, JSON.stringify({ failed: [] }));
  console.log(`phone-check: skipped, reusing the clean pass recorded at ${passedAt}: nothing the pages load has changed since (HITL_NO_CHECK_CACHE=1 runs it); no new screenshots`);
  process.exit(0);
}
const requested = new Set();
holdRenderLock(GL);
await guardCrash('phone-check');

// With __strictAudio set, the page's AudioContext acts like iOS Safari's: it starts or resumes only
// inside a pointerup, touchend, click or keydown.
const INIT = () => {
  const AC = window.AudioContext;
  if (!AC) return;
  window.__ctxs = [];
  const ok = () => ['pointerup', 'touchend', 'click', 'keydown'].includes(window.event?.type);
  window.AudioContext = class extends AC {
    constructor(...a) { super(...a); window.__ctxs.push(this); if (window.__strictAudio && !ok()) super.suspend(); }
    resume() { if (window.__strictAudio && !ok()) return Promise.reject(new Error('not a gesture')); return super.resume(); }
  };
};

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browsers = [];
const launch = async (w) => {
  const { browser } = await launchChromium(chromium, { mode: GL, label: w ? `phone-check ${w + 1}` : 'phone-check', args: ['--autoplay-policy=user-gesture-required'] });
  browsers.push(browser);
  // Every context's pages report what they request, for the cache record.
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => { const ctx = await newContext(...a); ctx.on('request', (r) => requested.add(r.url())); return ctx; };
  return browser;
};

const results = [];
// A pause long enough to mean "let it react" also waits for drawn frames, which a busy machine is slow to give.
const wait = async (page, ms) => {
  await page.waitForTimeout(ms);
  if (ms >= 200) await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
};

// Every check brings an element into view the way a finger can: only boxes that scroll by hand move. An
// `overflow: hidden` box scrolls from script (and from Playwright's own tap), which a player can't do.
const FINGER = () => {
  window.__fingerScroll = (el) => {
    // The browser scrolls as it would for a key press, then every box a finger can't move is put back.
    const held = [];
    for (let q = el.parentElement; q; q = q.parentElement) {
      const styles = (q === document.scrollingElement ? [document.documentElement, document.body] : [q]).map((e) => getComputedStyle(e));
      const fixed = (axis) => styles.some((s) => (q === document.scrollingElement ? /hidden|clip/ : /hidden|clip|visible/).test(s[axis]));
      if (fixed('overflowX')) held.push([q, 'scrollLeft', q.scrollLeft]);
      if (fixed('overflowY')) held.push([q, 'scrollTop', q.scrollTop]);
    }
    const restore = () => { for (const [q, key, value] of held) if (q[key] !== value) q[key] = value; };
    // Twice: a box that scrolls by hand settles around the held ones.
    for (let i = 0; i < 2; i++) { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); restore(); }
  };
};

// A tap waits for what it needs, not for a set time: the element in the page, still from one drawn frame to
// the next and on top at its middle. A busy machine only makes that take longer (up to READY_MS). An element
// that stays covered or unshown for COVERED_MS and COVERED_FRAMES frames is broken, and fails then. It
// resolves to the point to tap, so nothing between here and the tap scrolls.
const READY_MS = 60000, ATTACH_MS = 30000, COVERED_MS = 5000, COVERED_FRAMES = 30;
async function tappable(loc) {
  const end = Date.now() + READY_MS;
  for (;;) {
    await loc.waitFor({ state: 'attached', timeout: ATTACH_MS }).catch((e) => { throw new Error(e.name === 'TimeoutError' ? `not in the page after ${ATTACH_MS / 1000} s` : e.message.split('\n')[0]); });
    const why = await loc.evaluate((el, o) => new Promise((done) => {
      const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).join('.')}` : ''}`;
      const start = performance.now();
      let last = '', since = 0, frames = 0;
      const look = () => {
        if (!el.isConnected) return done('replaced');
        window.__fingerScroll(el);
        const r = el.getBoundingClientRect();
        const box = `${r.x} ${r.y} ${r.width} ${r.height}`;
        const still = box === last;
        last = box;
        let wrong = null;
        if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') wrong = 'not shown';
        else if (el.disabled) wrong = 'disabled';
        else if (still) {
          const point = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          const hit = document.elementFromPoint(point.x, point.y);
          if (hit && el.contains(hit)) return done({ point });
          wrong = hit ? `covered by ${name(hit)}` : 'off the screen';
        }
        if (!wrong) frames = 0;
        else {
          if (!frames++) since = performance.now();
          if (frames >= o.frames && performance.now() - since >= o.ms) return done(wrong);
        }
        if (performance.now() - start >= o.left) return done(wrong ?? 'never still');
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }), { frames: COVERED_FRAMES, ms: COVERED_MS, left: Math.max(0, end - Date.now()) });
    if (why.point) return why.point;
    if (why !== 'replaced' || Date.now() >= end) throw new Error(why);
  }
}
const PEOPLE_MS = 60000; // how long the renderer gets to put people in the office
// The renderer puts people in the office once its models have loaded, which on a busy machine is well after
// the game is ready. Until then nobody can be tapped and an event about a person is ignored. Every case that
// touches a person or an item in the scene waits here first; resolves to the failure to report, or null.
const awaitPeople = (page, what) => page.waitForFunction(() => {
  const H = window.__HITL;
  const p = H.state.staff.find((x) => x.mood !== 'away') ?? H.state.staff[0];
  return !!H.controls.renderer?.walkOf(p.id);
}, null, { timeout: PEOPLE_MS }).then(() => null, () => `nobody was in the office after ${PEOPLE_MS / 1000} s, so ${what} wasn't checked (did the models load?)`);

// What a finger at a point would land on: the canvas, or whatever part of the interface is over it.
const under = (page, { x, y }) => page.evaluate(([px, py]) => {
  const e = document.elementFromPoint(px, py);
  return e ? `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).join('.')}` : ''}` : 'nothing';
}, [x, y]);

// A game that doesn't come up (a loaded CI machine) gets one more try; after that the check
// reports it instead of crashing on a missing window.__HITL.
async function openGame(browser, deviceName, log, extraQuery = '') {
  for (let attempt = 1; ; attempt++) {
    try {
      return await openGameOnce(browser, deviceName, extraQuery);
    } catch (e) {
      if (!e.gameDidNotLoad || attempt >= 2) throw e;
      log(`retry  ${deviceName.padEnd(15)} the game did not come up; trying once more`);
    }
  }
}

async function openGameOnce(browser, deviceName, extraQuery = '') {
  const ctx = await browser.newContext({ ...DEVICES[deviceName] });
  await ctx.addInitScript(INIT);
  await ctx.addInitScript(FINGER);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const q = new URLSearchParams(query);
  for (const [k, v] of new URLSearchParams(extraQuery)) q.set(k, v);
  try {
    await page.goto(`${base}?${q}`, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
  } catch (e) {
    await ctx.close().catch(() => {});
    const err = new Error(`the game did not come up (${String(e.message ?? e).split('\n')[0]})`);
    err.gameDidNotLoad = true;
    throw err;
  }
  await wait(page, 800);
  await page.evaluate(() => document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); }));
  await wait(page, 300);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id], i) => ({ x, y, id: id ?? i })) });
  const touchy = deviceName !== 'desktop';
  // Why each tap that failed did, for the check's line.
  const missed = [];
  const tap = async (loc) => {
    try {
      const { x, y } = await tappable(loc);
      await (touchy ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    } catch (e) {
      missed.push(`${String(loc).replace(/^locator\('(.*)'\).*/, '$1')}: ${String(e.message).split('\n')[0]}`);
      throw e;
    }
  };
  return { ctx, page, errors, touch, tap, missed, touchy, vp: page.viewportSize() };
}

// Keeps the company solvent and answers any decision with its first available choice.
const stepWeek = (page) => page.evaluate(() => {
  const h = window.__HITL;
  if (h.state.cash < 50000) h.state.cash += 200000;
  for (let c = 0; c < 4 && h.state.pendingDecision; c++) h.dispatch({ type: 'resolveDecision', choice: c });
  h.tickN(1);
});
// A question put to the player in Yak opens the chat over the whole screen of a phone; this puts it away.
const closeChat = (page) => page.evaluate(() => document.querySelector('.hitl .chat.max .ymax')?.click());

// Closes every card on screen (announcements, modals, decisions) by pressing its buttons; returns
// the class names of any still showing after a few rounds.
async function clearCards(page) {
  await closeChat(page);
  for (let i = 0; i < 12; i++) {
    const open = await page.evaluate(() => {
      const h = window.__HITL;
      for (let c = 0; c < 4 && h.state.pendingDecision; c++) h.dispatch({ type: 'resolveDecision', choice: c });
      const shown = [...document.querySelectorAll('.announce-back, .modal-back')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width);
      for (const card of shown) {
        const btn = [...card.querySelectorAll('button')].reverse().find((b) => !b.disabled && b.offsetParent);
        btn?.click();
      }
      return shown.length;
    });
    if (!open) return [];
    await page.waitForTimeout(400);
  }
  return page.evaluate(() => [...document.querySelectorAll('.announce-back, .modal-back')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width).map((e) => e.className));
}

// One week toward a decision. With the ask queue on a decision opens only when the attention clock
// presents it, and these checks stop the clock, so a waiting decision is presented by hand.
const stepToDecision = (page) => page.evaluate(() => {
  const h = window.__HITL;
  if (h.state.cash < 50000) h.state.cash += 200000;
  if (!h.state.pendingDecision) h.tickN(1);
  const ask = (h.state.asks ?? []).find((a) => a.kind === 'decision');
  if (!h.state.pendingDecision && ask) h.dispatch({ type: 'presentAsk', askId: ask.id });
  return !!h.state.pendingDecision;
});
const clearDecisions = (page) => page.evaluate(() => { const h = window.__HITL; for (let c = 0; c < 4 && h.state.pendingDecision; c++) h.dispatch({ type: 'resolveDecision', choice: c }); });
const camera = (page) => page.evaluate(() => { const c = window.__HITL.controls.renderer.camera; return { h: c.top - c.bottom, x: c.position.x, z: c.position.z, scale: visualViewport.scale }; });
// A company that has a chat, with nothing open over it.
async function readyChat(page) {
  await longHud(page);
  await wait(page, 800);
  await clearCards(page);
  await page.evaluate(() => {
    window.__HITL.emit([{ type: 'chat', id: 'phone-check-line', channel: 'incidents', from: '@pagerbot', text: 'Customers have started a group chat about it, and they sound organised.' }]);
    for (let i = 0; i < 20; i++) window.__HITL.yakStep(1);
  });
  await wait(page, 800);
}
// Opens the chat as a player does: a phone's chat button, or Reply on the chat box.
async function openYak(page, tap) {
  await tap(page.locator('.hud-yakkey:visible, .hud-yakhead button:visible').first());
  await wait(page, 600);
}
// A question's card: the interface's own, or the interview feed's.
const CARD = '.hud-card, .modal.decision';
// Presses the last choice that can be had. A company-changing question also waits for Agree.
async function answerLast(page, tap) {
  const last = page.locator('.hud-card .hud-choice:not(.hud-off), .modal.decision button.choice:not(.unavail)').last();
  await last.scrollIntoViewIfNeeded({ timeout: 2000 });
  await tap(last);
  if (await page.locator('.hud-card.hud-band').count()) await tap(page.locator('.hud-card .hud-agree'));
}
const yakMaxShown = (page) => page.evaluate(() => [...document.querySelectorAll('.yak-back')].some((e) => e.getBoundingClientRect().width && getComputedStyle(e).display !== 'none'));
const isPhone = (vp) => vp.width <= 480 || vp.height <= 500;

// Visible boxes of the fixed HUD pieces, and the pairs that overlap by more than 2 px.
const hudOverlaps = (page) => page.evaluate(() => {
  const pick = { topbar: '.hud-top', keys: '.hud-keys', needs: '.hud-needs', yak: '.hud-yak', menu: '.hud-menu' };
  const shown = (e) => { for (let p = e; p; p = p.parentElement) if (getComputedStyle(p).display === 'none') return false; return true; };
  const boxes = [];
  for (const [k, sel] of Object.entries(pick)) {
    let el = document.querySelector(sel);
    if (!el || !shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) boxes.push({ k, r, el });
  }
  // The bar and the menu are always up, so fewer means the selectors matched nothing.
  const out = ['topbar', 'menu'].filter((k) => !boxes.some((b) => b.k === k)).map((k) => `no ${k} to measure`);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].r, b = boxes[j].r;
    // An upright phone's keys stand inside its bar.
    if (boxes[i].el.contains(boxes[j].el)) continue;
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 2 && h > 2) out.push(`${boxes[i].k}/${boxes[j].k} ${Math.round(w)}x${Math.round(h)}`);
  }
  return out;
});
// Elements under root that end past the right edge and aren't inside a sideways scroller.
const cutOff = (page, rootSel) => page.evaluate((sel) => {
  const root = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width) ?? null;
  if (!root) return [];
  const out = new Set();
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect();
    if (!r.width || r.right <= innerWidth + 1) continue;
    let scrolled = false;
    for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) {
      const cs = getComputedStyle(q);
      if (/auto|scroll|hidden/.test(cs.overflowX) && q.getBoundingClientRect().right <= innerWidth + 1) { scrolled = true; break; }
    }
    if (!scrolled) out.add(String(e.className).slice(0, 30) || e.tagName);
  }
  return [...out].slice(0, 6);
}, rootSel);

// The longest of everything the desktop top bar and the title's saved-game button can hold: a boxed-era
// company with a long name, three-digit meters with a weekly change, every meter and tile showing, paused.
const longHud = (page) => page.evaluate(async () => {
  const { createGame } = await import('/src/sim/state.js');
  const { newInventory } = await import('/src/sim/boxed.js');
  const s = window.__HITL.state;
  for (const k of Object.keys(s)) delete s[k];
  Object.assign(s, createGame({ seed: 17, startEra: 'preinternet', companyName: 'Single Pane Of Glass Co.' }));
  // Products are written out here: the page may only import from src/, or Vite reloads it mid-check.
  const addProduct = (over) => s.products.push({
    id: `p${s.nextId++}`, name: 'Inboxer', category: 'email', angle: 'summarizer', model: 'chatgbt', modelVersion: 1,
    version: 1, size: 'small', stats: { features: 150, polish: 100, reliability: 100, novelty: 50 }, score: 7, reviewBase: 7,
    reviews: [], customers: 0, mrr: 0, hype: 0, novelty: 5, health: 90, baseHealth: 90, uptime: 1,
    launchedWeek: s.week, copyAtWeek: s.week + 40, copied: false, wrapperHit: false, ownerId: null,
    migrationDueWeek: null, killed: false, ...over,
  });
  addProduct({ angle: 'boxed', boxed: Object.assign(newInventory(), { stock: 232, delivered: 1000, unitsSold: 768, weeklyNet: 12400, salesWeek: s.week }) });
  addProduct({ mrr: 888888 });
  Object.assign(s, { cash: 88888888, brand: 100, institutionalKnowledge: 100, comprehensionDebt: 100, fame: 100, debtFlow: { net: 10.4, work: 10.4 } });
  window.__HITL.setSpeed(0);
});

// What spills out of its box: the drawn rectangle of every text run, icon and bar inside each element
// matching `sel` (clipped by any scrolling or clipping parent between), and boxes that leave the window or
// cover a neighbour. Absolutely placed badges sit on their box's corner by design and are skipped.
const spills = (page, sel) => page.evaluate((selector) => {
  const out = new Set();
  const boxes = [...document.querySelectorAll(selector)].filter((e) => e.getBoundingClientRect().width > 0);
  const name = (e) => e.className.toString().replace(/^btn /, '').split(' ').slice(0, 3).join('.') || e.tagName;
  const clipped = (node, box, r) => {
    let { left, right, top, bottom } = r;
    for (let q = node.parentElement; q && q !== box; q = q.parentElement) {
      if (getComputedStyle(q).overflowX === 'visible') continue;
      const c = q.getBoundingClientRect();
      left = Math.max(left, c.left); right = Math.min(right, c.right); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
    }
    return { left, right, top, bottom };
  };
  const placed = (e, box) => { for (let q = e; q && q !== box; q = q.parentElement) if (getComputedStyle(q).position === 'absolute') return true; return false; };
  for (const box of boxes) {
    const b = box.getBoundingClientRect();
    if (b.left < -1 || b.right > innerWidth + 1) out.add(`${name(box)} leaves the window`);
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.nodeType === 1 ? n : n.parentElement;
      if (placed(el, box) || getComputedStyle(el).visibility === 'hidden') continue;
      let r;
      if (n.nodeType === 1) r = n.getBoundingClientRect();
      else { const range = document.createRange(); range.selectNodeContents(n); r = range.getBoundingClientRect(); }
      if (!r.width || !r.height) continue;
      const c = clipped(n, box, r);
      if (c.right > c.left && (c.left < b.left - 1 || c.right > b.right + 1)) out.add(`${name(box)}: "${(n.textContent || name(el)).trim().slice(0, 24)}" spills out`);
    }
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].getBoundingClientRect(), b = boxes[j].getBoundingClientRect();
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.add(`${name(boxes[i])} covers ${name(boxes[j])}`);
  }
  return { found: boxes.length, out: [...out].slice(0, 6) };
}, sel);

const FIT_SIZES = [[1000, 700], [1100, 700], [1280, 720], [1440, 900], [1600, 900], [1920, 1080]];

// Which of the elements matching `sel` the scrolling box around them cuts once scrolled into view, as a
// keyboard or a swipe leaves them: each needs room for its focus ring on every side and its lip below.
const clipped = (page, sel) => page.evaluate((selector) => {
  const shown = [...document.querySelectorAll(selector)].filter((e) => e.getBoundingClientRect().width > 0);
  const out = [];
  for (const e of shown) {
    let box = e.parentElement;
    while (box && !/auto|scroll|hidden/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!box) continue;
    const lip = Math.max(4, parseFloat(getComputedStyle(e).marginBottom) || 0);
    const byHand = /auto|scroll/.test(getComputedStyle(box).overflowY);
    for (const from of [0, box.scrollHeight]) {
      if (byHand) box.scrollTop = from;
      window.__fingerScroll(e);
      const r = e.getBoundingClientRect(), c = box.getBoundingClientRect();
      const sides = Object.entries({ left: r.left - 4 - c.left, right: c.right - r.right - 4, top: r.top - 4 - c.top, bottom: c.bottom - r.bottom - lip }).filter(([, room]) => room < -0.5).map(([side]) => side);
      if (sides.length) { out.push(`${(e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 24)} (${sides.join(', ')})`); break; }
    }
    if (byHand) box.scrollTop = 0;
  }
  return out;
}, sel);

// Which of the elements matching `sel` a finger can't reach: something else is on top of the middle of
// it, or it is off the screen. An element inside a box that scrolls by hand is scrolled into view first.
const outOfReach = (page, sel) => page.evaluate((selector) => {
  const shown = [...document.querySelectorAll(selector)].filter((e) => e.getBoundingClientRect().width > 0);
  const lost = shown.filter((e) => {
    window.__fingerScroll(e);
    const r = e.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !top || !e.contains(top);
  }).map((e) => (e.textContent || e.getAttribute('aria-label') || e.className).trim().slice(0, 20));
  return { found: shown.length, lost };
}, sel);

const CHECKS = {
  // On a desktop with three rows to deal with, the chat box gives way to the list: neither it nor its head
  // ever lies on the list, and every key in a row can be reached and pressed, with the longest sales line
  // and with a question asked in the box.
  async needsyak({ page, shot }) {
    const fails = [];
    await page.evaluate(() => {
      const H = window.__HITL, s = H.state;
      // Held still, so the rows stay as set.
      H.setSpeed(0);
      s.cash = -5000;
      for (const p of s.staff) p.assignment = { kind: 'idle' };
      s.staff[0].mood = 'burnout';
      s.staff[1].mood = 'coasting';
      s.products.push({
        id: 'pj_sold', name: 'The Extremely Thorough Inbox Zero Companion', category: 'email', angle: 'summarizer', model: 'chatgbt', modelVersion: 1,
        version: 1, size: 'small', stats: { features: 150, polish: 100, reliability: 100, novelty: 50 }, score: 7, reviewBase: 7,
        reviews: [], customers: 40, mrr: 3000, hype: 0, novelty: 5, health: 90, baseHealth: 90, uptime: 1,
        launchedWeek: s.week, copyAtWeek: s.week + 40, copied: false, wrapperHit: false, ownerId: null,
        migrationDueWeek: null, killed: false,
      });
    });
    const feed = () => page.evaluate(() => {
      const H = window.__HITL, s = H.state;
      H.emit([
        { type: 'toast', text: 'The printer has jammed again and nobody will admit to having been the last one to use it.', tone: 'warn' },
        { type: 'toast', text: 'A customer in Ontario wrote a very long thank-you letter about the export button.', tone: 'info' },
        { type: 'deal', productId: 'pj_sold', customer: 'The Intergalactic Bureau of Paperwork and Permits', customers: 3, mrr: 12055, week: s.week, sellerId: null, first: false },
      ]);
    });
    const look = async (label) => {
      for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        await wait(page, 900);
        const head = page.locator('.hud-needs.hud-folded .hud-needhead');
        if (await head.count()) { await head.click(); await wait(page, 600); }
        await shot(`needsyak-${label.replace(/\W+/g, '-')}-${width}`);
        const bad = await page.evaluate(() => {
          const out = [];
          const needs = document.querySelector('.hud-needs');
          const rows = [...needs.querySelectorAll('.hud-row')];
          if (rows.length < 3) return [`only ${rows.length} rows`];
          const a = needs.getBoundingClientRect();
          for (const el of document.querySelectorAll('.hud-yak, .hud-yak > .hud-mascot')) {
            const b = el.getBoundingClientRect();
            if (b.width && b.left < a.right && a.left < b.right && b.top < a.bottom - 1 && a.top < b.bottom) out.push(`${el.classList[0]} lies on the list by ${Math.round(a.bottom - b.top)}px`);
          }
          for (const row of rows.slice(0, 3)) {
            for (const key of row.querySelectorAll('.hud-btn')) {
              key.scrollIntoView({ block: 'nearest' });
              const r = key.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              if (!hit || !key.contains(hit)) out.push(`"${key.textContent}" cannot be pressed`);
            }
          }
          needs.scrollTop = 0;
          return out;
        });
        fails.push(...bad.map((b) => `${label} at ${width}x${height}: ${b}`));
      }
    };
    await feed();
    await look('sales line');
    await page.evaluate(async () => {
      const { EVENTS } = await import('/src/data/events.js');
      const ev = Object.values(EVENTS).filter((e) => e.choices?.length === 3).sort((a, b) => b.text.length - a.text.length)[0];
      const s = window.__HITL.state;
      (s.chatLog ??= []).push({ id: 'msg-needs', channel: 'general', from: '@officebot', text: `${ev.title}: ${ev.text}`, week: s.week });
      s.chatPrompts = [{ id: 'cp-needs', chatId: 'msg-needs', kind: ev.id, size: 'small', channel: 'general', week: s.week, expiresWeek: s.week + 4, shownWeek: null, resolved: null,
        subjectId: s.staff[0].id, options: ev.choices.map((c) => ({ label: c.label, hint: c.hint, available: true, reason: null })) }];
    });
    await look('a question');
    return { fails };
  },

  // On an upright tablet with its longest figures and an outage, the top bar's cells stay apart and inside
  // the bar, and the needs line lies clear of the outage card.
  async tabletbar({ page, shot }) {
    const fails = [];
    const before = page.viewportSize();
    if (before.width < 700 || before.width >= before.height) return { fails };
    await longHud(page);
    await page.evaluate(async () => {
      const { startOutage } = await import('/src/sim/incidents.js');
      const s = window.__HITL.state;
      // Something being built moves the card and the notices over.
      window.__HITL.dispatch({ type: 'startProject', kind: 'new', name: 'Chartster', category: 'email', angle: 'boxed', model: null, size: 'small' });
      startOutage({ state: s, rng: { next: () => 0.3, int: (a) => a, pick: (a) => a[0], chance: () => false }, emit: () => {} },
        { productId: s.products[s.products.length - 1].id, kind: 'outage', severity: 3, cause: 'A bad deploy took the database down.' });
    });
    for (const size of [before, { width: 700, height: 1000 }, { width: 900, height: 1200 }, { width: 960, height: 540 }]) {
      await page.setViewportSize(size);
      await page.evaluate(() => { const s = window.__HITL.state; s.pendingDecision = null; s.asks = []; });
      await wait(page, 1500);
      await shot(`tabletbar-${size.width}`);
      const seen = await page.evaluate(() => {
        const box = (e) => e?.getBoundingClientRect();
        const bar = document.querySelector('.hitl .hud-top');
        const edge = box(bar);
        const inner = edge.right - parseFloat(getComputedStyle(bar).borderRightWidth);
        const cells = [...bar.children].filter((e) => !e.classList.contains('hud-calendar') && box(e).width).map(box).sort((a, b) => a.left - b.left);
        const touching = cells.filter((c, i) => i && c.left - cells[i - 1].right < 4).length;
        const out = [...bar.querySelectorAll('.hud-fig')].filter((e) => box(e).width && box(e).right > inner + 1).map((e) => e.textContent);
        const card = box(document.querySelector('.hitl .inccard'));
        const line = box(document.querySelector('.hitl .hud-needs'));
        const over = !!card?.width && !!line?.width && line.left < card.right && card.left < line.right && line.top < card.bottom && card.top < line.bottom;
        const covered = [...document.querySelectorAll('.hitl .inccard .incfoot .btn')].filter((b) => {
          const r = box(b);
          return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }).map((b) => b.textContent);
        const notices = document.querySelector('.hitl .toasts');
        // Upright, the card stands where notices do; on its side it is under them as on a desktop.
        const under = window.innerHeight > window.innerWidth && !!card?.width && !!notices && window.innerWidth -parseFloat(getComputedStyle(notices).right) > card.left;
        return { touching, out, card: !!card?.width, over, covered, under };
      });
      if (seen.covered.length) fails.push(`${size.width}: the card's buttons are out of sight: ${seen.covered.join(', ')}`);
      if (seen.under) fails.push(`${size.width}: a notice runs under the outage card`);
      if (seen.touching) fails.push(`${size.width}: ${seen.touching} of the top bar's cells touch the one before`);
      if (seen.out.length) fails.push(`${size.width}: figures stick out of the top bar: ${seen.out.join(', ')}`);
      if (!seen.card) fails.push(`${size.width}: the outage has no card`);
      if (seen.over) fails.push(`${size.width}: the needs line lies on the outage card`);
    }
    await page.setViewportSize(before);
    return { fails };
  },

  // The cards that come up on their own (launch results, a new era): from the frame a button can first be
  // pressed to a second later, it stays where it is.
  async stillcards({ page, shot }) {
    const fails = [];
    for (const kind of ['launch', 'era']) {
      const url = new URL(page.url());
      url.searchParams.set('mock', 'floor');
      await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
      await waitForBoot(page, { timeout: 90000 });
      await wait(page, 800);
      await page.evaluate(() => document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); }));
      const seen = await page.evaluate(async (k) => {
        const H = window.__HITL, s = H.state;
        const card = '.modal.launch, .announce';
        H.setSpeed(1);
        if (k === 'launch') {
          const list = s.products.filter((p) => !p.killed).slice(0, 3);
          for (const p of list) {
            p.version = 1;
            // Launched this week: an older launch leaves a note instead of a card.
            p.launchedWeek = s.week;
            delete p.release;
            p.reviews = [1, 2, 3, 4].map(() => ({ outlet: 'techpress', score: 7, quote: 'A quote long enough to take two lines on a narrow screen, maybe three.' }));
          }
          H.emit(list.map((p) => ({ type: 'launch', productId: p.id })));
        } else H.emit([{ type: 'era', eraId: 'agents' }]);
        const first = new Map(), moved = new Map();
        const began = performance.now();
        let up = 0;
        await new Promise((done) => {
          const step = () => {
            const now = performance.now();
            for (const b of document.querySelectorAll(card)) for (const btn of b.querySelectorAll('button')) {
              if (!btn.getClientRects().length) continue;
              up ||= now;
              const r = btn.getBoundingClientRect(), box = [r.x, r.y, r.width, r.height];
              const was = first.get(btn);
              if (!was) first.set(btn, box);
              else {
                const by = Math.max(...box.map((v, i) => Math.abs(v - was[i])));
                if (by > 2) moved.set(btn.textContent.trim(), Math.round(Math.max(by, moved.get(btn.textContent.trim()) ?? 0)));
              }
            }
            if (up ? now - up > 1000 : now - began > 8000) done(); else requestAnimationFrame(step);
          };
          // Sampled once per frame, so only what reaches the screen counts.
          requestAnimationFrame(step);
        });
        return { buttons: first.size, moved: [...moved] };
      }, kind);
      // An era told in the news list, without a card, has nothing to hold still.
      if (!seen.buttons && kind !== 'era') fails.push(`${kind} card: no card came up`);
      for (const [name, by] of seen.moved) fails.push(`${kind} card: "${name}" moved ${by} px`);
      if (seen.moved.length) await shot(`stillcards-${kind}`);
    }
    return { fails };
  },

  // The HUD at its longest: what a player taps during an outage and on a
  // question can be reached, and nothing in the top bar spills or is covered.
  async next({ page, tap, shot }) {
    const fails = [];
    const url = new URL(page.url());
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); }));
    const reach = async (what, sel, min = 1) => {
      const { found, lost } = await outOfReach(page, sel);
      if (found < min) fails.push(`${what}: ${found} on screen, wanted ${min}`);
      if (lost.length) fails.push(`${what} out of reach: ${lost.join(', ')}`);
    };
    const bar = async (when) => {
      const { out } = await spills(page, '.hud-top > :not(.hud-calendar)');
      for (const o of out) fails.push(`${when}, top bar: ${o}`);
      const under = await page.evaluate(() => {
        const a = document.querySelector('.hud-top').getBoundingClientRect(), b = document.querySelector('.hud-keys').getBoundingClientRect();
        // An upright phone's keys stand inside the bar, which is no covering.
        if (document.querySelector('.hud-top').contains(document.querySelector('.hud-keys'))) return false;
        return b.width > 0 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      });
      if (under) fails.push(`${when}: the keys cover the top bar`);
      // An upright phone's keys hold their place beside the money, whatever the bar has to say.
      const moved = await page.evaluate(() => {
        if (!document.querySelector('.hitl.hud-calm')) return [];
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        const keys = box('.hud-keys'), money = box('.hud-money'), out = [];
        // A question card puts the keys away, which is no move.
        if (keys.width && Math.abs((keys.top + keys.bottom) - (money.top + money.bottom)) > 32) out.push('the keys left the money\'s line');
        for (const el of document.querySelectorAll('.hud-top .hud-fig, .hud-top .hud-runway')) {
          const r = el.getBoundingClientRect();
          if (r.width && Math.min(r.right, keys.right) - Math.max(r.left, keys.left) > 1 && Math.min(r.bottom, keys.bottom) - Math.max(r.top, keys.top) > 1) out.push(`the keys cover "${el.textContent}"`);
        }
        return out;
      });
      for (const m of moved) fails.push(`${when}: ${m}`);
      // A phone's bar has no room for them; wherever the name and date show, they show whole.
      const cut = await page.evaluate(() => {
        const out = [];
        const name = document.querySelector('.hud-name'), date = document.querySelector('.hud-date');
        // Tall letters overflow a tight line box by a few pixels; a hidden line overflows it by most of one.
        // An upright phone's row gives up the name's end before anything that warns.
        if (name?.offsetWidth && !document.querySelector('.hitl.hud-calm') && (name.scrollWidth > name.clientWidth + 1
          || name.scrollHeight - name.clientHeight > parseFloat(getComputedStyle(name).fontSize) / 2)) out.push('the company name is cut off');
        if (date?.offsetWidth && date.offsetHeight > parseFloat(getComputedStyle(date).fontSize) * 2) out.push('the date wraps');
        return out;
      });
      for (const c of cut) fails.push(`${when}: ${c}`);
    };
    await longHud(page);
    await wait(page, 800);
    await clearCards(page);
    // Upright, the pause and speed keys hold one place whatever the bar has to say.
    if (await page.$('.hitl.hud-calm')) {
      const whole = page.viewportSize();
      const was = await page.evaluate(() => {
        const s = window.__HITL.state;
        return { comprehensionDebt: s.comprehensionDebt, brand: s.brand, cash: s.cash, lowCashWeeks: s.lowCashWeeks, mrr: s.products.at(-1).mrr };
      });
      const set = async (values) => {
        await page.evaluate(({ mrr, ...rest }) => {
          const s = window.__HITL.state;
          Object.assign(s, rest);
          if (mrr !== undefined) s.products.at(-1).mrr = mrr;
          s.pendingDecision = null;
          s.asks = [];
        }, values);
        await wait(page, 600);
      };
      for (const size of [whole, { width: 320, height: 568 }]) {
        await page.setViewportSize(size);
        await wait(page, 600);
        let seat = null;
        const sits = async (when) => {
          const top = await page.evaluate(() => Math.round(document.querySelector('.hud-keys').getBoundingClientRect().top));
          seat ??= top;
          if (Math.abs(top - seat) > 1) fails.push(`${size.width}x${size.height}, ${when}: the keys moved ${top - seat}px`);
        };
        await sits('as it starts');
        await set({ comprehensionDebt: 0 });
        await sits('no messy code');
        await set({ brand: 2 });
        await sits('a fallen brand');
        try {
          await tap(page.locator('.hud-menu .hud-item').first());
          await wait(page, 600);
          await sits('a panel open');
          await tap(page.locator('.hitl > .panel-wrap .x'));
          await wait(page, 400);
        } catch { fails.push(`${size.width}x${size.height}: a panel cannot be opened and closed`); }
        await set({ cash: -8400, lowCashWeeks: 2, mrr: 5e6 });
        await sits('holding with the money out');
        const holding = await page.evaluate(() => {
          const el = document.querySelector('.hud-top .hud-runway');
          return { text: el.textContent, lines: el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight) };
        });
        if (!/holding/.test(holding.text) || holding.lines > 1.5) fails.push(`${size.width}x${size.height}: the holding line reads "${holding.text}" on ${Math.round(holding.lines)} lines`);
        await set(was);
      }
      await page.setViewportSize(whole);
      await wait(page, 600);
    }
    await page.evaluate(async () => {
      const { startOutage } = await import('/src/sim/incidents.js');
      const s = window.__HITL.state;
      startOutage({ state: s, rng: { next: () => 0.3, int: (a) => a, pick: (a) => a[0], chance: () => false }, emit: () => {} },
        { productId: s.products[s.products.length - 1].id, kind: 'outage', severity: 3, cause: 'A bad deploy took the database down.' });
    });
    await wait(page, 1500);
    // The outage can bring a question with it, which would cover what is measured first. A company this far
    // along has every menu.
    await page.evaluate(() => { const s = window.__HITL.state; s.pendingDecision = null; s.asks = []; s.unlocks.office ??= 1; s.unlocks.company ??= 1; });
    await wait(page, 800);
    await shot('next-outage');
    await bar('outage');
    await reach('menu', '.hud-item', 4);
    await reach('keys', '.hud-keys .hud-btn', 3);
    // An upright phone keeps the advisors behind the menu key, and Walk and the turn buttons behind a camera key.
    const calm = async () => !!await page.$('.hitl.hud-calm');
    const turns = async (when, { warn = false } = {}) => {
      try { await tap(page.locator('.hud-cam')); await wait(page, 300); } catch { fails.push(`${when}: the camera key cannot be tapped`); return; }
      // A warning raised while the keys are out outlasts its own time, and shows once they are put away.
      if (warn) {
        await page.evaluate(() => window.__HITL_UI.toast('Raised behind the camera keys', 'bad'));
        await wait(page, 10000);
      }
      await reach(`turn buttons ${when}`, '.camrot-b', 2);
      const hit = await page.evaluate(() => {
        const count = document.querySelector('.hud-yakkey .hud-badge')?.getBoundingClientRect();
        return !!count?.width && [...document.querySelectorAll('.camrot-b, .fp-walk')].some((el) => {
          const r = el.getBoundingClientRect();
          return r.width && Math.min(r.right, count.right) - Math.max(r.left, count.left) > 1 && Math.min(r.bottom, count.bottom) - Math.max(r.top, count.top) > 1;
        });
      });
      if (hit) fails.push(`${when}: the camera's keys cover the chat key's count`);
      // A tip or a notice passes taps through, so a key under one still answers but cannot be seen.
      const under = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.hud-tip, .toasts .toast')].filter((c) => c.offsetParent && getComputedStyle(c).visibility !== 'hidden').map((c) => c.getBoundingClientRect());
        return [...document.querySelectorAll('.camrot-b, .fp-walk')].some((el) => {
          const r = el.getBoundingClientRect();
          return r.width && cards.some((c) => Math.min(r.right, c.right) - Math.max(r.left, c.left) > 1 && Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 1);
        });
      });
      if (under) fails.push(`${when}: a tip or a notice covers the camera's keys`);
      await tap(page.locator('.hud-cam'));
      await wait(page, 300);
      if (warn && !await page.locator('.toasts .toast', { hasText: 'Raised behind the camera keys' }).count()) fails.push(`${when}: a warning raised behind the camera's keys was lost`);
    };
    if (await calm()) {
      try {
        await tap(page.locator('.hud-menukey'));
        await wait(page, 300);
        await reach('advisors and settings behind the menu key', '.hud-morepop .hud-btn', 2);
        const astray = await page.evaluate(() => {
          const mail = document.querySelector('.hud-morepop .hud-mail:not([hidden])'), count = mail?.querySelector('.hud-badge');
          if (!count) return false;
          const was = count.hidden;
          count.hidden = false;
          count.textContent ||= '3';
          const a = mail.getBoundingClientRect(), b = count.getBoundingClientRect();
          count.hidden = was;
          return b.top < a.top - 1 || b.bottom > a.bottom + 1 || b.left < a.left || b.right > a.right;
        });
        if (astray) fails.push('the mail count stands outside the Mail button');
        await tap(page.locator('.hud-menukey'));
        await wait(page, 300);
      } catch { fails.push('the menu key cannot be tapped'); }
    } else await reach('advisors', '.hud-keys .advbtn');
    // Money running out under the outage card opens nothing over it.
    if (await calm()) {
      const cash = await page.evaluate(() => { const s = window.__HITL.state, was = s.cash; s.cash = -8400; s.lowCashWeeks = 2; return was; });
      await wait(page, 1000);
      await shot('next-outage-broke');
      await reach('outage card with the money out', '.inccard .incfoot button', 2);
      await reach('outage costs with the money out', '.inccard .inccost b', 3);
      await page.evaluate((was) => { const s = window.__HITL.state; s.cash = was; s.lowCashWeeks = 0; }, cash);
      await wait(page, 600);
    }
    await reach('needs list', '.hud-needhead');
    await reach('outage card', '.inccard .incfoot button');
    if (await calm()) await turns('with the outage card up');
    await reach('menu after the card', '.hud-item', 4);
    if (await page.$('.hud[data-size="phone"]')) await reach('chat button', '.hud-yakkey');
    // What a phone's bar has no room for is one press away.
    if (await page.$('.hud[data-size="phone"]')) {
      // An upright phone's bar opens them itself, and shows their key only while the key has something to flag.
      const way = await calm() && !await page.locator('.hud-numbers:visible').count() ? '.hud-name' : '.hud-numbers';
      await reach('way to the company numbers', way);
      try {
        await tap(page.locator(way));
        await wait(page, 600);
        await shot('next-numbers');
        if (!await page.locator('.hud-sheet').count()) fails.push('the company numbers key opens nothing');
        else await tap(page.locator('.modal:has(.hud-sheet) .btn.x'));
        await wait(page, 400);
      } catch { fails.push('the company numbers key cannot be tapped'); }
    }
    // With the card tucked away, the list's own buttons are the way to the outage, with a line in the chat.
    await page.evaluate(() => {
      window.__HITL.emit([{ type: 'chat', id: 'phone-check-line', channel: 'incidents', from: '@pagerbot', text: 'Still down. Customers have started a group chat about it, and they sound organised.' }]);
      // The clock may be stopped, so let the chat deliver by hand.
      for (let i = 0; i < 20; i++) window.__HITL.yakStep(1);
    });
    await wait(page, 800);
    const press = async (what, loc) => {
      if (!await loc.count()) return;
      try { await tap(loc.first()); await wait(page, 400); } catch { fails.push(`${what} cannot be tapped`); }
    };
    // The shortest upright phone: a launch note waits while the card is up, and the costs stay in view.
    const upright = page.viewportSize().width <= 480 && await page.$('.hud[data-size="phone"]') ? page.viewportSize() : null;
    if (upright) {
      await page.evaluate(() => { window.__HITL.state.products.at(-1).launchNote = true; });
      await page.setViewportSize({ width: 320, height: 568 });
      await wait(page, 800);
      await shot('next-note-outage');
      await reach('outage card beside a launch note', '.inccard .incfoot button', 2);
      await reach('outage costs beside a launch note', '.inccard .inccost b', 3);
      // Sideways a note stands in the top bar: it stays on the screen and clear of a figure that is falling,
      // with "Clear all" under its longest words too.
      const was = await page.evaluate(() => {
        const s = window.__HITL.state, p = s.products.at(-1);
        const kept = JSON.stringify([s.history, s.products, s.pendingDecision]);
        s.pendingDecision = null;
        p.name = 'Ledgerster Pro Cloud';
        p.scoreReason = { text: 'Reviewers expect more by now' };
        s.products.push({ ...p, id: 'phone-check-second' });
        s.history = [{ week: s.week - 52, brand: s.brand + 20, ik: s.institutionalKnowledge + 20 }];
        return kept;
      });
      for (const [width, height] of [[568, 320], [667, 375], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await wait(page, 800);
        await shot(`next-note-falling-${width}`);
        const bad = await page.evaluate(() => {
          const note = document.querySelector('.hud-launchnote');
          if (!note?.offsetWidth) return 'no note to measure';
          const a = note.getBoundingClientRect();
          if (a.top < 0) return `the note starts ${Math.round(-a.top)}px above the screen`;
          const falls = [...document.querySelectorAll('.hud-numbers.hud-low b')].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
          if (!falls.length) return 'no falling figure to measure';
          const under = falls.find((b) => a.right > b.left + 1 && a.left < b.right && a.bottom > b.top + 1 && a.top < b.bottom);
          return under ? `the note covers ${Math.round(a.right - under.left)}px of a falling figure` : null;
        });
        if (bad) fails.push(`${width}x${height}: ${bad}`);
      }
      await page.evaluate((kept) => {
        const s = window.__HITL.state;
        [s.history, s.products, s.pendingDecision] = JSON.parse(kept);
      }, was);
      await page.setViewportSize({ width: 375, height: 600 });
      // Taller, there is a height where the card only just fails to fit above the news, and it moves with what
      // the card and the news line say: at every one it must settle one way and stay.
      for (let height = 600; height <= 712; height += 8) {
        await page.setViewportSize({ width: 375, height });
        await wait(page, 500);
        const seen = await page.evaluate(async () => {
          const out = new Set();
          for (let i = 0; i < 12; i++) {
            const layer = document.querySelector('.hitl');
            out.add(`${layer.classList.contains('hud-cardfirst')} ${document.querySelector('.inccard').offsetHeight}`);
            await new Promise((done) => setTimeout(done, 50));
          }
          return [...out];
        });
        if (seen.length > 1) fails.push(`375x${height}: the outage card and the news keep changing places (${seen.join(', ')})`);
      }
    }
    await press('the outage card\'s Hide', page.locator('.inccard .incfoot button:visible', { hasText: /^Hide$/ }));
    if (upright) {
      await wait(page, 800);
      // An opened needs list holds the note back too.
      if (!await page.locator('.hud-needs .hud-acts').count() && !await page.locator('.hud-launchnote:visible').count()) fails.push('the launch note does not come back after Hide');
      await page.evaluate(() => { window.__HITL.state.products.at(-1).launchNote = false; });
      await page.setViewportSize(upright);
      await wait(page, 800);
    }
    if (!await page.locator('.hud-needs .hud-acts').count()) await press('the needs heading', page.locator('.hud-needhead:visible'));
    await wait(page, 800);
    await shot('next-needs');
    await reach('needs list buttons', '.hud-needs .hud-acts .hud-btn');
    // Upright, these are the only way to turn the view by touch. An open list lies over the row until folded.
    if (await calm()) {
      await press('the needs heading', page.locator('.hud-needhead:visible'));
      await turns('with the list folded', { warn: true });
      await press('the needs heading', page.locator('.hud-needhead:visible'));
    } else if (page.viewportSize().width <= 480) await reach('turn buttons under the list', '.camrot-b', 2);
    const asked = await page.evaluate(async () => {
      const { raiseDecision } = await import('/src/sim/events.js');
      const s = window.__HITL.state;
      s.pendingDecision = null;
      const ctx = { state: s, rng: { next: () => 0.3, int: (a) => a, pick: (a) => a[0], chance: () => false }, emit: () => {} };
      for (const id of ['mission_statement', 'four_day_week', 'big_customer_threat']) {
        try { if (raiseDecision(ctx, id, null, { asked: true, quiet: true })) return true; } catch { /* not for this company */ }
      }
      return false;
    });
    if (!asked) fails.push('no question could be raised');
    await wait(page, 1500);
    await shot('next-question');
    await bar('question');
    await reach('choices', '.hud-card .hud-choice', 2);
    // A losing week puts the weeks left beside one figure while box sales stand beside another.
    await page.evaluate(() => { const s = window.__HITL.state; s.pendingDecision = null; s.cash = -88888888; s.lowCashWeeks = 2; });
    await wait(page, 800);
    await bar('a losing week');
    await page.setViewportSize({ width: 1024, height: 640 });
    await wait(page, 800);
    await shot('next-losing-small');
    await bar('a losing week at 1024x640');
    // The narrowest full bars, with a company name as long as the founding field takes.
    await page.evaluate(() => { window.__HITL.state.companyName = 'Single Pane Of Glass Co.'.padEnd(24, 'M').slice(0, 24); });
    for (const [width, height] of [[1400, 900], [1440, 900], [1536, 864], [1700, 956], [1728, 1117], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await wait(page, 800);
      await shot(`next-losing-${width}`);
      await bar(`a losing week at ${width}x${height}`);
    }
    // A press on a figure or meter says what it does, on the screen, and a second press puts it away.
    for (const [width, height] of [[1400, 900], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await wait(page, 800);
      const figures = page.locator('.hud-top .hud-explains:visible');
      const count = await figures.count();
      if (!count) fails.push(`${width}x${height}: no figure to press`);
      for (let i = 0; i < count; i++) {
        const figure = figures.nth(i);
        try { await tap(figure); } catch { fails.push(`${width}x${height}: figure ${i + 1} cannot be tapped`); continue; }
        await wait(page, 300);
        const tip = await page.evaluate(() => {
          const t = document.querySelector('.hud-figtip');
          if (!t?.offsetWidth) return null;
          const r = t.getBoundingClientRect();
          return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        });
        if (tip === null) fails.push(`${width}x${height}: figure ${i + 1} explains nothing when pressed`);
        else if (!tip) fails.push(`${width}x${height}: figure ${i + 1}'s explanation is off the screen`);
        if (i === 0) await shot(`next-figure-${width}`);
        await tap(figure);
        await wait(page, 300);
        if (await page.locator('.hud-figtip:visible').count()) fails.push(`${width}x${height}: figure ${i + 1}'s explanation stays after a second press`);
      }
    }
    // A phone keeps every key and the frame round them on the screen.
    for (const [width, height] of [[390, 844], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await wait(page, 800);
      const off = await page.evaluate(() => [...document.querySelectorAll('.hud-keys, .hud-keys .hud-btn')]
        .filter((b) => b.offsetWidth && b.getBoundingClientRect().right > innerWidth)
        .map((b) => b.getAttribute('aria-label') ?? 'their frame'));
      if (off.length) fails.push(`${width}x${height}: keys off the screen: ${off.join(', ')}`);
    }
    // A phone's notice stands where it can be read, and with two raised none lies over a key.
    for (const [width, height] of [[390, 844], [320, 568], [844, 390], [568, 320]]) {
      await page.setViewportSize({ width, height });
      await clearCards(page);
      await wait(page, 800);
      await page.evaluate(() => {
        window.__HITL_UI?.freezeToasts?.(true);
        const H = window.__HITL;
        // Right after a press a notice counts as its answer, and shows even over a playing scene.
        for (const severity of [4, 3]) {
          dispatchEvent(new PointerEvent('pointerdown'));
          H.emit([{ type: 'incident', productId: H.state.products.at(-1).id, severity, caught: false }]);
        }
      });
      await wait(page, 800);
      await shot(`next-notice-${width}`);
      const covered = await page.evaluate(() => {
        const t = [...document.querySelectorAll('.toasts .toast')].find((e) => e.getClientRects().length);
        if (!t) return 'no notice shows';
        const r = t.getBoundingClientRect();
        // A notice with nothing to press lets taps through, so it is given them while it is looked for.
        const was = t.style.pointerEvents;
        t.style.pointerEvents = 'auto';
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        t.style.pointerEvents = was;
        if (!t.contains(hit)) return `the notice lies under ${hit?.closest('[class]')?.className ?? 'something'}`;
        const keys = [...document.querySelectorAll('.hud-keys .hud-btn, .hud-menukey, .hud-item')].filter((k) => k.getClientRects().length);
        const over = [...document.querySelectorAll('.toasts .toast')].flatMap((n) => {
          const a = n.getBoundingClientRect();
          return keys.filter((k) => {
            const b = k.getBoundingClientRect();
            return Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
          }).map((k) => k.getAttribute('aria-label') ?? k.textContent.trim());
        });
        return over.length ? `a notice covers ${[...new Set(over)].join(', ')}` : null;
      });
      if (covered) fails.push(`${width}x${height}: ${covered}`);
      await page.evaluate(() => window.__HITL_UI?.freezeToasts?.(false));
    }
    return { fails };
  },

  async fit({ page, tap, shot }) {
    const fails = [];
    const measure = async (what, sel) => {
      for (const [width, height] of FIT_SIZES) {
        await page.setViewportSize({ width, height });
        await wait(page, 500);
        const { found, out } = await spills(page, sel);
        if (!found) fails.push(`${what} at ${width}x${height}: nothing to measure`);
        for (const o of out) fails.push(`${what} at ${width}x${height}: ${o}`);
        await shot(`fit-${what}-${width}`);
      }
    };
    await longHud(page);
    await wait(page, 800);
    await measure('hud', '.hud-top > :not(.hud-calendar)');
    // With a build and an outage going, the needs list stays on screen and no fixed piece lies on another.
    await page.evaluate(async () => {
      const { startOutage } = await import('/src/sim/incidents.js');
      const s = window.__HITL.state;
      window.__HITL.dispatch({ type: 'startProject', kind: 'new', name: 'Chartster', category: 'email', angle: 'boxed', model: null, size: 'small' });
      startOutage({ state: s, rng: { next: () => 0.3, int: (a) => a, pick: (a) => a[0], chance: () => false }, emit: () => {} },
        { productId: s.products[s.products.length - 1].id, kind: 'outage', severity: 3, cause: 'A bad deploy took the database down.' });
      s.pendingDecision = null;
      s.asks = [];
    });
    for (const [width, height] of [[1024, 640], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await wait(page, 800);
      const off = await page.evaluate(() => {
        const r = document.querySelector('.hud-needs')?.getBoundingClientRect();
        return !r?.width || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
      });
      await shot(`fit-busy-${width}`);
      if (off) fails.push(`${width}x${height}: the needs list is missing or off screen`);
      for (const o of await hudOverlaps(page)) fails.push(`${width}x${height} with an outage: ${o}`);
    }
    // With a panel open the project cards move under the bar's end, and never over it: one card, then four.
    for (const cards of [1, 4]) {
      await page.evaluate((n) => {
        const s = window.__HITL.state;
        const first = s.projects[0];
        s.projects = Array.from({ length: n }, (_, i) => (i ? { ...first, id: `${first.id}-${i}` } : first));
        window.__HITL_UI.openStaff(s.staff[0].id);
      }, cards);
      for (const [width, height] of [[1280, 720], [1600, 900], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        await wait(page, 800);
        const over = await page.evaluate(() => {
          const bar = document.querySelector('.hud-top').getBoundingClientRect();
          const column = [...document.querySelectorAll('.hud-build')].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
          // A smaller window puts the cards away while a panel is open.
          const wide = document.querySelector('.hud').dataset.size === 'desktop';
          return { wide, seen: column.length, on: column.filter((r) => r.top < bar.bottom - 1 && r.left < bar.right - 1 && r.right > bar.left + 1).length };
        });
        await shot(`fit-cards-${cards}-${width}`);
        if (over.wide && !over.seen) fails.push(`${width}x${height} with a panel open: no project card to measure`);
        if (over.on) fails.push(`${width}x${height} with a panel open: ${over.on} of ${over.seen} project cards cover the top bar`);
      }
    }
    await page.evaluate(() => window.__HITL_UI.closeAll?.());
    await page.keyboard.press('Escape');
    await page.evaluate(async () => (await import('/src/save/save.js')).saveGame(window.__HITL.state, localStorage));
    const url = new URL(page.url());
    url.searchParams.set('title', '1');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await page.locator('.tl-slot').first().waitFor({ timeout: READY_MS });
    await measure('title', '.tc-card .btn, .tc-menu');
    // The company screen with everything opened: its keys stay on screen at every size.
    try {
      await tap(page.locator('.tc-pair .btn', { hasText: 'New company' }));
      await tap(page.locator('.fc-more'));
    } catch { fails.push('New company or its options cannot be tapped'); return { fails }; }
    await measure('founding', '.fc-back, .fc-foot .btn, .fc-name');
    return { fails };
  },

  // The company screen on a touch device: both founders can be changed by a finger, and the card's keys and
  // the company name can be brought fully into view, before and after "Color and more". The year timeline
  // picks by tap and returns to the card.
  async founding({ page, tap, shot }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('title', '1');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await tap(page.locator('.tc-card .btn', { hasText: /New (game|company)/ }).first());
    await page.locator('.fc-card').waitFor({ timeout: READY_MS });
    await wait(page, 1500);
    // Every corner of an element, a little inside it, hits the element itself.
    const covered = (sel) => page.evaluate((selector) => [...document.querySelectorAll(selector)].filter((e) => e.getBoundingClientRect().width > 0).map((e) => {
      window.__fingerScroll(e);
      const r = e.getBoundingClientRect();
      const hit = [[0.5, 0.5], [0.08, 0.15], [0.92, 0.15], [0.08, 0.85], [0.92, 0.85]]
        .every(([x, y]) => e.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)));
      return hit ? null : (e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 30);
    }).filter(Boolean), sel);
    const swaps = async (when) => {
      const n = await page.locator('.fc-swap:visible').count();
      if (n !== 2) { fails.push(`${when}: ${n} Swap keys showing, wanted 2`); return; }
      for (let i = 0; i < 2; i++) {
        const key = page.locator('.fc-swap:visible').nth(i);
        try { await tap(key); } catch { fails.push(`${when}: Swap ${i + 1} can't be tapped`); continue; }
        await wait(page, 300);
        if (!await page.locator('.fc-drawer:visible').count()) { fails.push(`${when}: tapping Swap ${i + 1} opened nothing`); continue; }
        await tap(page.locator('.fc-drawhead .x'));
        await wait(page, 300);
      }
    };
    await swaps('founding');
    for (const what of await clipped(page, '.fc-card .btn, .fc-card input')) fails.push(`founding: cut off: ${what}`);
    for (const what of await covered('.fc-back, .fc-foot .btn, .fc-name')) fails.push(`founding: ${what} covered`);
    await shot('founding');
    await tap(page.locator('.fc-more'));
    await wait(page, 1000);
    await swaps('more options');
    for (const what of await clipped(page, '.fc-card .btn, .fc-card input')) fails.push(`more options: cut off: ${what}`);
    for (const what of await covered('.fc-back, .fc-foot .btn, .fc-name')) fails.push(`more options: ${what} covered`);
    await shot('founding-more');
    await tap(page.locator('.fc-year'));
    await page.locator('.yt-card').waitFor({ timeout: READY_MS });
    await wait(page, 800);
    for (const id of ['preinternet', 'agents']) {
      await tap(page.locator(`.yt-era[data-era="${id}"]`));
      await wait(page, 800);
      if (await page.locator(`.yt-era[data-era="${id}"][aria-pressed="true"]`).count() !== 1) fails.push(`timeline: tapping ${id} did not pick it`);
    }
    for (const what of await covered('.fc-back, .yt-choose, .fc-takeover, .yt-era.on')) fails.push(`timeline: ${what} covered`);
    for (const what of await clipped(page, '.yt-card .btn')) fails.push(`timeline: cut off: ${what}`);
    await shot('founding-timeline');
    await tap(page.locator('.yt-choose'));
    await wait(page, 500);
    if (!/2025/.test(await page.locator('.fc-year').textContent())) fails.push('timeline: choosing 2025 did not reach the card');
    return { fails };
  },

  // The end of a run with six ending lines: the buttons stay whole and uncovered, a card that scrolls says
  // there is more below until the bottom, and the last line clears the buttons there.
  async score({ page, tap, shot }) {
    const fails = [];
    await page.evaluate(() => {
      window.__HITL.setSpeed(0);
      window.__HITL.state.gameOver = { won: true, reason: 'anniversary', score: 123456, epilogue: [1, 2, 3, 4, 5, 6].map((i) => `Ending line ${i}: the company went on in a way nobody had planned for, and the server stayed up.`) };
    });
    await page.locator('.go-card').waitFor({ timeout: READY_MS });
    await wait(page, 1000);
    const look = () => page.evaluate(() => {
      const card = document.querySelector('.go-card');
      const foot = card.querySelector('.go-foot');
      const out = [];
      for (const b of foot.querySelectorAll('.btn')) {
        const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${b.textContent.trim()} is off screen`);
        else if (!b.contains(hit)) out.push(`${b.textContent.trim()} is covered`);
      }
      const mark = card.querySelector('.more-below');
      const last = [...card.querySelectorAll('.epi')].at(-1).getBoundingClientRect();
      return { out, left: card.scrollHeight - card.clientHeight - card.scrollTop, mark: getComputedStyle(mark).visibility === 'visible', clear: last.bottom <= foot.getBoundingClientRect().top + 1 };
    });
    const first = await look();
    fails.push(...first.out);
    if (first.mark !== first.left > 8) fails.push(first.mark ? '"More below" shows with nothing below' : 'the card scrolls and nothing says so');
    await shot('score');
    const stuck = await page.evaluate(() => {
      const c = document.querySelector('.go-card');
      // A line still to fade in sits below its place, so bring them all in before measuring the bottom.
      for (const e of c.querySelectorAll('.epi')) { e.style.transition = 'none'; e.classList.add('in'); }
      if (c.scrollHeight - c.clientHeight > 1 && !/auto|scroll/.test(getComputedStyle(c).overflowY)) return true;
      c.scrollTop = c.scrollHeight;
      return false;
    });
    if (stuck) fails.push('the card is cut off and does not scroll by hand');
    await wait(page, 400);
    const end = await look();
    fails.push(...end.out);
    if (end.mark) fails.push('"More below" still shows at the bottom');
    if (first.left > 8 && !end.clear) fails.push('the last ending line stays under the buttons');
    await shot('score-end');

    // The HUD has it in two parts: the story, then the score, with the buttons whole on both.
    const url = new URL(page.url());
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await page.waitForFunction(() => window.__HITL?.state, null, { timeout: READY_MS });
    await page.evaluate(() => {
      window.__HITL.setSpeed(0);
      window.__HITL.state.pendingDecision = null;
      window.__HITL.state.gameOver = { won: true, reason: 'anniversary', score: 123456, epilogue: [1, 2, 3, 4, 5, 6].map((i) => `Ending line ${i}: the company went on in a way nobody had planned for, and the server stayed up.`) };
    });
    await page.locator('.go-card').waitFor({ timeout: READY_MS });
    await wait(page, 1000);
    if (await page.locator('.hud-menu:visible, .camrot:visible, .toast:visible, .hitl-lbl:visible').count()) fails.push('next: something live shows behind the end of the run');
    const story = await look();
    fails.push(...story.out.map((f) => `next, the story: ${f}`));
    await shot('score-next-story');
    try { await tap(page.locator('.go-turn')); } catch { fails.push('next: "See the score" cannot be tapped'); return { fails }; }
    await wait(page, 500);
    if (await page.locator('.go-share:visible').count() !== 1) fails.push('next: no score to share after "See the score"');
    const score = await page.evaluate(() => {
      const card = document.querySelector('.go-card');
      return [...card.querySelectorAll('.go-foot .btn')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).map((b) => b.textContent.trim());
    });
    fails.push(...score.map((b) => `next, the score: ${b} is not whole`));
    await shot('score-next-score');
    return { fails };
  },

  // The title and its save files with every slot taken, long names, a finished company and one from another
  // build: no key loses an edge, its lip or its focus ring to the list around it.
  async saves({ page, tap, shot }) {
    const fails = [];
    await page.evaluate(async () => {
      const { saveGame, MAX_SLOTS } = await import('/src/save/save.js');
      const names = ['Pivot Table Labs', 'The Extremely Long Compa', 'Seat Warmers Software', 'Quarterly Goals Consolid', 'Pair Software', 'Low Code, High Hopes Gro'];
      const h = window.__HITL;
      localStorage.clear();
      for (let i = 0; i < MAX_SLOTS; i++) {
        h.controls.newGame({ companyName: names[i % names.length], seed: i + 1 });
        const s = h.state;
        s.pendingDecision = null;
        delete s.flags.saveSlot;
        if (i === 2) s.gameOver = { won: false, reason: 'cash', week: s.week };
        saveGame(s, localStorage);
      }
      const key = Object.keys(localStorage).find((k) => /s1$/.test(k));
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), version: 1 }));
    });
    const url = new URL(page.url());
    url.searchParams.set('title', '1');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await page.locator('.tc-others').waitFor({ timeout: READY_MS });
    await wait(page, 800);
    for (const what of await clipped(page, '.tc-body .btn')) fails.push(`title: cut off: ${what}`);
    await shot('saves-title');
    await tap(page.locator('.tc-pair .btn', { hasText: 'Save files' }));
    await page.locator('.tl-slotrow').first().waitFor({ timeout: READY_MS });
    await wait(page, 800);
    const rows = await page.locator('.tl-slotrow').count();
    if (rows < 6) fails.push(`save files: ${rows} rows, wanted 6`);
    for (const what of await clipped(page, '.tc-body .btn')) fails.push(`save files: cut off: ${what}`);
    await shot('saves-files');
    return { fails };
  },

  async pinch({ page, touch, vp }) {
    const fails = [];
    const cx = vp.width / 2;
    // Both fingers have to start on the office, so take the first height where every start point is clear.
    // A touch close to a button goes to the button, so a finger needs clear office around it too.
    const cy = await page.evaluate((x) => [0.55, 0.6, 0.65, 0.5, 0.45, 0.4, 0.7].map((f) => innerHeight * f)
      .find((y) => [-140, -60, -40, 40, 60, 140].every((d) => [-20, 0, 20].every((e) => document.elementFromPoint(x + d, y + e)?.tagName === 'CANVAS'))) ?? null, cx);
    if (cy === null) return { fails: ['no clear strip of office to pinch on'] };
    const pinch = async(x, y, from, to) => {
      await touch('touchStart', [[x - from, y], [x + from, y]]);
      for (let i = 1; i <= 12; i++) { const r = from + (to - from) * i / 12; await touch('touchMove', [[x - r, y], [x + r, y]]); await wait(page, 16); }
      await touch('touchEnd', []); await wait(page, 500);
    };
    const c0 = await camera(page);
    await pinch(cx, cy, 40, 140);
    const c1 = await camera(page);
    if (!(c1.h < c0.h * 0.8)) fails.push(`pinch out did not zoom the camera (view height ${c0.h.toFixed(1)} to ${c1.h.toFixed(1)})`);
    if (c1.scale !== 1) fails.push(`pinch zoomed the page to ${c1.scale}`);
    await pinch(cx, cy, 140, 60);
    const c2 = await camera(page);
    if (!(c2.h > c1.h)) fails.push(`pinch in did not zoom out (view height ${c1.h.toFixed(1)} to ${c2.h.toFixed(1)}, at y ${Math.round(cy)})`);
    await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', [[cx - 40 + 8 * i, cy + 6 * i], [cx + 40 + 8 * i, cy + 6 * i]]); await wait(page, 16); }
    await touch('touchEnd', []); await wait(page, 500);
    const c3 = await camera(page);
    if (Math.hypot(c3.x - c2.x, c3.z - c2.z) < 0.2) fails.push('two-finger pan did not move the camera');
    await touch('touchStart', [[cx, cy]]);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', [[cx - 8 * i, cy - 6 * i]]); await wait(page, 16); }
    await touch('touchEnd', []); await wait(page, 500);
    const c4 = await camera(page);
    if (Math.hypot(c4.x - c3.x, c4.z - c3.z) < 0.2) fails.push('one-finger drag did not move the camera');
    // Lift one finger mid-pinch; the other keeps still, so the camera should not move.
    await touch('touchStart', [[cx - 60, cy, 0], [cx + 60, cy, 1]]);
    for (let i = 1; i <= 4; i++) { await touch('touchMove', [[cx - 60 - 5 * i, cy, 0], [cx + 60 + 5 * i, cy, 1]]); await wait(page, 16); }
    await wait(page, 300);
    const c5 = await camera(page);
    await touch('touchEnd', [[cx - 80, cy, 0]]); await wait(page, 16);
    await touch('touchMove', [[cx - 80, cy, 0]]); await wait(page, 300);
    const c6 = await camera(page);
    await touch('touchEnd', []); await wait(page, 300);
    if (Math.hypot(c6.x - c5.x, c6.z - c5.z) > 0.5) fails.push(`lifting one finger jumped the camera by ${Math.hypot(c6.x - c5.x, c6.z - c5.z).toFixed(2)}`);
    await pinch(vp.width / 2, 50, 30, 120);
    for (let k = 0; k < 2; k++) { await touch('touchStart', [[cx, cy]]); await touch('touchEnd', []); await wait(page, 80); }
    await wait(page, 400);
    const c7 = await camera(page);
    if (c7.scale !== 1) fails.push(`a pinch on the HUD or a double-tap zoomed the page to ${c7.scale}`);
    return { fails, note: `view height ${c0.h.toFixed(1)} to ${c1.h.toFixed(1)}` };
  },

  async hud({ page }) {
    const fails = [];
    const o = await hudOverlaps(page);
    if (o.length) fails.push(`HUD overlaps: ${o.join(', ')}`);
    const cut = await cutOff(page, '.hitl');
    if (cut.length) fails.push(`past the right edge: ${cut.join(', ')}`);
    return { fails };
  },

  async panels({ page, tap, shot }) {
    const fails = [];
    const menus = ['build', 'staff', 'office', 'reports', 'models']; // the menu bar's order
    const expected = [...menus, 'marketing', 'ops', 'goals', 'policies', 'automation'];
    const seen = new Set();
    if (!await page.locator('.hitl.has-hud').count()) return { fails: ['this case is for the HUD'] };
    // A new company shows two menus and few tabs, so it is given everything there is to earn.
    await page.evaluate(async () => {
      const { UNLOCK_KEYS } = await import('/src/data/unlocks.js');
      const { POLICIES } = await import('/src/data/policies.js');
      for (const k of [...UNLOCK_KEYS, 'office', 'company', ...Object.keys(POLICIES).map((id) => `policy.${id}`)]) window.__HITL.state.unlocks[k] ??= 1;
    });
    await wait(page, 800);
    const measure = async (id) => {
      const p = await page.evaluate(() => { const e = [...document.querySelectorAll('.panel')].find((x) => x.getBoundingClientRect().width); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });
      await shot(`panel-${id}`);
      if (!p) { fails.push(`${id}: no panel opened`); return; }
      seen.add(id);
      if (!await page.evaluate(() => [...document.querySelectorAll('.panel .panel-body')].some((b) => b.textContent.trim()))) fails.push(`${id}: panel is empty`);
      const vp = page.viewportSize();
      if (p.left < -1 || p.right > vp.width + 1 || p.top < -1 || p.bottom > vp.height + 1) fails.push(`${id}: panel runs off screen`);
      const cut = await cutOff(page, '.panel');
      if (cut.length) fails.push(`${id}: cut off at the right: ${cut.join(', ')}`);
    };
    for (const [i, m] of menus.entries()) {
      try { await tap(page.locator('.hud-menu .hud-item').nth(i)); } catch { fails.push(`${m}: menu button not tappable`); continue; }
      await wait(page, 700);
      const tabs = await page.locator('.panel .panel-sections button').evaluateAll((all) => all.map((b) => b.dataset.section));
      if (!tabs.length) await measure(m);
      for (const id of tabs) {
        try { await tap(page.locator(`.panel .panel-sections button[data-section="${id}"]`)); } catch { fails.push(`${id}: tab not tappable`); continue; }
        await wait(page, 700);
        // Otherwise the panel already open would be measured under this one's name.
        if (!await page.locator(`.panel .panel-sections button[data-section="${id}"][aria-pressed="true"]`).count()) { fails.push(`${id}: tab does not open its panel`); continue; }
        await measure(id);
      }
      const close = page.locator('.panel .btn.x >> visible=true').first();
      try { await tap(close); } catch { fails.push(`${m}: close button not tappable`); await page.keyboard.press('Escape'); }
      await wait(page, 400);
    }
    const missed = expected.filter((id) => !seen.has(id));
    if (missed.length) fails.push(`never measured: ${missed.join(', ')}`);
    return { fails, note: `${seen.size} panels` };
  },

  async decision({ page, tap, shot, vp }) {
    const fails = [];
    let found = false;
    for (let i = 0; i < 200 && !found; i++) {
      found = await stepToDecision(page);
    }
    if (!found) return { fails: ['no decision came up in 200 weeks'] };
    await wait(page, 900);
    const card = await page.evaluate((sel) => { const c = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width); if (!c) return null; const r = c.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }, CARD);
    await shot('decision');
    if (!card) return { fails: ['no decision card on screen'] };
    if (card.l < -1 || card.r > vp.width + 1 || card.t < -1 || card.b > vp.height + 1) fails.push('decision card runs off screen');
    try { await answerLast(page, tap); } catch { fails.push('last choice not tappable'); }
    await wait(page, 500);
    if (await page.evaluate(() => !!window.__HITL.state.pendingDecision)) fails.push('tapping a choice did not resolve the decision');
    return { fails };
  },

  async toasts({ page, vp, shot, tap }) {
    const fails = [];
    let most = 0, blocking = 0;
    for (let i = 0; i < 60; i++) {
      await stepWeek(page); await wait(page, 100);
      const t = await page.evaluate(() => { const ts = [...document.querySelectorAll('.toast:not(.out)')].filter((e) => e.getBoundingClientRect().width && getComputedStyle(e.parentElement).display !== 'none'); return { n: ts.length, blocking: ts.filter((e) => getComputedStyle(e).pointerEvents !== 'none' && !e.classList.contains('clickable') && !e.classList.contains('cut')).length }; });
      if (t.n > most) { most = t.n; await shot('toasts'); }
      blocking = Math.max(blocking, t.blocking);
    }
    await clearDecisions(page);
    // A long toast: if it is cut off, it shows a cue and opens in full after one tap.
    const longText = 'A very long message from the office that will not fit on one line on a phone, so it has to open when tapped.';
    await page.evaluate(() => window.__HITL.setSpeed(0)); await clearDecisions(page);
    // The weeks above queue goal and era cards; on a phone an open card hides the toasts, so one
    // arriving late would swallow the tap. Clear them all first (the clock is stopped, so no more come).
    const leftCards = await clearCards(page);
    await wait(page, 300);
    // Toasts queued by the weeks above can still arrive (or push this one out) on a loaded machine,
    // so first wait until the stack stops changing, then try the long toast up to three times: a toast
    // that left the screen before the tap is shown again rather than counted as a failure of the tap.
    const stackSig = () => page.evaluate(() => [...document.querySelectorAll('.toasts .toast, .dtoast')].map((e) => e.textContent.slice(0, 20)).join('|'));
    for (let still = 0, last = null, i = 0; still < 4 && i < 40; i++) { const s = await stackSig(); still = s === last ? still + 1 : 0; last = s; await wait(page, 150); }
    const toastState = (sel) => sel.evaluate((e) => { const tt = e.querySelector('.tt'); return { cut: e.classList.contains('cut'), open: e.classList.contains('open'), overflows: tt.scrollWidth > tt.clientWidth + 1 || tt.scrollHeight > tt.clientHeight + 1, fits: tt.scrollWidth <= tt.clientWidth + 1 && tt.scrollHeight <= tt.clientHeight + 1 }; });
    const long = page.locator('.toasts .toast', { hasText: 'A very long message' }).first();
    let outcome = 'never showed';
    for (let attempt = 0; attempt < 3; attempt++) {
      // Held on screen for the check, so a loaded machine cannot time it out before the tap.
      await page.evaluate((text) => { window.__HITL_UI.freezeToasts(true); window.__HITL_UI.toast(text, 'bad'); }, longText); // a bad toast shows at once; a warn waits out the toast gap
      await wait(page, 600);
      if (!(await long.count())) { outcome = 'never showed'; continue; }
      const st = await toastState(long).catch(() => null);
      if (!st) { outcome = 'gone before the tap'; continue; }
      if (st.overflows && !st.cut) { outcome = 'cut with no cue'; break; }
      if (!st.cut) { outcome = 'fits'; break; }
      try { await tap(long); } catch { outcome = 'gone before the tap'; continue; }
      // A loaded machine can take a while to lay the opened toast out: poll rather than guess.
      await page.waitForFunction(() => { const e = [...document.querySelectorAll('.toasts .toast')].find((x) => x.textContent.includes('A very long message')); const tt = e?.querySelector('.tt'); return !!tt && e.classList.contains('open') && tt.scrollWidth <= tt.clientWidth + 1 && tt.scrollHeight <= tt.clientHeight + 1; }, null, { timeout: ATTACH_MS }).catch(() => {});
      const seen = await toastState(long).catch(() => ({ gone: true }));
      if (seen.open && seen.fits) { outcome = 'opened'; await shot('toast-long'); break; }
      const why = await page.evaluate(() => ({ popupOpen: document.querySelector('.hitl')?.classList.contains('popup-open'), cards: [...document.querySelectorAll('.announce-back, .modal-back, .decision')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width).map((e) => e.className), toasts: [...document.querySelectorAll('.toasts .toast')].map((t) => t.className + ':' + t.textContent.slice(0, 30)) }));
      outcome = `tapping a cut toast does not show it in full (${seen.gone ? 'it was gone after the tap' : seen.open ? 'open but still cut' : 'it did not open'}) ${JSON.stringify({ ...why, cardsLeftBeforeTap: leftCards })}`;
    }
    if (outcome === 'never showed') fails.push('the long test toast never showed');
    else if (outcome === 'gone before the tap') fails.push('the long test toast left the screen before every tap (3 tries)');
    else if (outcome === 'cut with no cue') fails.push('a toast is cut off with no cue and no way to read the rest');
    else if (outcome.startsWith('tapping')) fails.push(outcome);
    await page.evaluate(() => window.__HITL_UI?.freezeToasts?.(false));
    if (isPhone(vp)) {
      if (most > 2) fails.push(`${most} toasts at once on a phone (at most 2)`);
      if (blocking) fails.push(`${blocking} toasts take taps without an action`);
    }
    return { fails, note: `most at once: ${most}` };
  },

  // The HUD during a launch, an outage and a training scene: Skip is on the screen,
  // nothing lies over it, it covers no warning, and pressing it ends the scene, with and without a drawer.
  async nextskip({ page, tap, touchy, vp, shot }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('mock', 'incident');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      const H = window.__HITL;
      if (H.state.pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 });
    });
    const sizes = touchy ? [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 568 }, { width: 667, height: 375 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }]
      : [{ width: 1920, height: 1080 }, { width: 1280, height: 800 }, { width: 1024, height: 640 }];
    // Good news arriving in a scene longer than a line's own time still shows when the scene ends. It runs
    // first, before any warning is waiting to be read and holds the line up by itself.
    if (touchy) {
      await page.setViewportSize(sizes[0]);
      await page.evaluate(() => {
        const H = window.__HITL;
        window.__spot = { kind: 'visitor', key: 'check-long', caption: '', holds: false };
        H.controls.renderer.spotlight = () => window.__spot;
        H.controls.renderer.endSpotlight = () => { window.__spot = null; dispatchEvent(new CustomEvent('hitl:spotlight')); };
        dispatchEvent(new CustomEvent('hitl:spotlight'));
        window.__HITL_UI.handleEvents([{ type: 'toast', tone: 'good', text: 'A goal is finished' }], H.state);
      });
      await wait(page, 11000);
      await page.evaluate(() => window.__HITL.controls.renderer.endSpotlight());
      await wait(page, 600);
      const late = await page.evaluate(() => [...document.querySelectorAll('.hud-yak .hud-line')]
        .some((e) => e.textContent.includes('A goal is finished') && e.checkVisibility({ visibilityProperty: true, opacityProperty: true })));
      if (!late) fails.push('good news from a long scene never showed');
    }
    for (const size of sizes) {
      await page.setViewportSize(size);
      // The outage card's own buttons, without scrolling it, on a card as tall as a real outage makes it.
      await page.evaluate(() => {
        const H = window.__HITL, o = H.state.outage;
        if (!o) return;
        o.cause = 'A burst pipe over the server cupboard took the database with it, and the backup had not run since the spring';
        o.responderIds = H.state.staff.slice(0, 4).map((p) => p.id);
      });
      await page.keyboard.press('Escape');
      await wait(page, 400);
      await wait(page, 400);
      const card = await page.evaluate(() => {
        const all = [...document.querySelectorAll('.inccard .incfoot button')].filter((b) => b.getBoundingClientRect().width > 0);
        const lost = all.filter((b) => {
          const r = b.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !hit || !b.contains(hit);
        }).map((b) => b.textContent.trim());
        return { found: all.length, lost };
      });
      if (card.found < 2 || card.lost.length) fails.push(`${size.width}x${size.height} outage card: ${card.found} buttons, out of reach without scrolling: ${card.lost.join(', ') || 'none'}`);
      for (const drawer of [false, true]) {
        await page.evaluate((open) => { if (open) window.__HITL_UI.openStaff(window.__HITL.state.staff[0].id); else window.__HITL_UI.closeAll?.(); }, drawer);
        if (!drawer) await page.keyboard.press('Escape');
        // The last has no line, so Skip stands alone.
        for (const kind of ['launch', 'outage', 'training', 'visitor']) {
          const where = `${size.width}x${size.height} ${kind}${drawer ? ' with the drawer' : ''}`;
          await page.evaluate((k) => {
            const r = window.__HITL.controls.renderer;
            const spot = { kind: k, key: `check-${k}-${Math.random()}`, caption: k === 'visitor' ? '' : 'A scene is playing, with a line long enough to wrap', holds: false };
            window.__spot = spot;
            r.spotlight = () => window.__spot;
            r.endSpotlight = () => { window.__spot = null; dispatchEvent(new CustomEvent('hitl:spotlight')); };
            dispatchEvent(new CustomEvent('hitl:spotlight'));
          }, kind);
          await wait(page, 700);
          // A news line arriving while the scene plays does not move Skip from under a finger. The line is in
          // place for the look below at what the caption covers.
          const place = () => page.evaluate(() => {
            const r = document.querySelector('.moment-cap.spot.show .mcap-skip')?.getBoundingClientRect();
            return r ? `${Math.round(r.left)},${Math.round(r.top)}` : 'gone';
          });
          const aimed = await place();
          await page.evaluate((n) => window.__HITL_UI.handleEvents([{ type: 'toast', tone: 'warn',
            text: `News ${n}: a customer has written in at some length about the invoices, the export button and the weekend` }], window.__HITL.state), where);
          await wait(page, 700);
          const moved = await place();
          if (moved !== aimed) fails.push(`${where}: a news line moved Skip from ${aimed} to ${moved}`);
          const bad = await page.evaluate((bare) => {
            const atFoot = bare && innerWidth >= 900 && innerHeight > 500 && document.querySelector('.hud')?.dataset.size === 'small';
            const b = document.querySelector('.moment-cap.spot.show .mcap-skip');
            if (!b) return 'no Skip';
            const r = b.getBoundingClientRect();
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return 'Skip is off the screen';
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!hit || !b.contains(hit)) return `Skip is under .${String(hit?.className).split(' ')[0]}`;
            // In a small desktop window a Skip with no line stays at the foot, under the shot and its cards.
            if (atFoot && r.top < innerHeight - 80) return `Skip stands ${Math.round(innerHeight - r.top)}px up the scene`;
            const cap = b.closest('.moment-cap').getBoundingClientRect();
            for (const sel of ['.inccard', '.hud-needs', '.hud-redline']) {
              const w = document.querySelector(sel);
              const q = w && getComputedStyle(w).display !== 'none' && !w.hidden ? w.getBoundingClientRect() : null;
              if (q?.width && cap.left < q.right && cap.right > q.left && cap.top < q.bottom && cap.bottom > q.top) return `the caption covers ${sel}`;
            }
            // Nor any button or name in sight. The office's own tags move with the scene and are left out.
            const own = b.closest('.moment-cap');
            for (const el of document.querySelectorAll('.hitl button, .hitl .hud-name, .hitl .toast')) {
              if (own.contains(el) || el.closest('.hud-office') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
              const q = el.getBoundingClientRect();
              const w = Math.min(q.right, cap.right) - Math.max(q.left, cap.left), t = Math.min(q.bottom, cap.bottom) - Math.max(q.top, cap.top);
              if (w <= 1 || t <= 1) continue;
              // Listed only if it is painted there: not scrolled out of its list, nor under a drawer.
              const stack = document.elementsFromPoint(Math.max(q.left, cap.left) + w / 2, Math.max(q.top, cap.top) + t / 2);
              const top = stack.find((x) => !own.contains(x));
              if (top && el.contains(top)) return `the caption covers .${String(el.className).split(' ').join('.')} "${el.textContent.trim().slice(0, 30)}"`;
            }
            return '';
          }, !drawer && kind === 'visitor');
          if (bad) { fails.push(`${where}: ${bad}`); await shot(`nextskip-${size.width}-${kind}-${drawer ? 'drawer' : 'bare'}`); continue; }
          if (kind === 'outage') await shot(`nextskip-${size.width}-${drawer ? 'drawer' : 'bare'}`);
          try { await tap(page.locator('.moment-cap .mcap-skip')); } catch { fails.push(`${where}: Skip cannot be pressed`); continue; }
          await wait(page, 200);
          if (await page.evaluate(() => !!window.__spot)) fails.push(`${where}: pressing Skip did not end the scene`);
        }
      }
    }
    // With a question up, the caption stands aside and keeps its place. The question is a real one, held long
    // enough for the screen to measure itself while it is up: a phone's menu is hidden under it.
    const menuUp = () => page.evaluate(() => document.querySelector('.hitl.has-hud').style.getPropertyValue('--hud-menu-up'));
    const before = await menuUp();
    await page.evaluate(() => {
      const H = window.__HITL;
      window.__spot = { kind: 'visitor', key: 'check-asking', caption: 'Someone is at the door', holds: false };
      H.controls.renderer.spotlight = () => window.__spot;
      dispatchEvent(new CustomEvent('hitl:spotlight'));
      H.state.pendingDecision = { eventId: 'senior_grumble', title: 'A senior engineer has concerns', text: 'Is my job just reviewing robot PRs now?',
        subjectId: null, choices: [{ label: 'Give them a hard problem', hint: 'Meaning up' }, { label: 'Ignore it', hint: 'Meaning down' }] };
    });
    await wait(page, 700);
    const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('.moment-cap')).visibility === 'hidden');
    if (!hidden) fails.push('the scene caption lies over a question');
    const during = await menuUp();
    if (during !== before) fails.push(`the caption's place moved from ${before} to ${during} under a question, so Skip comes back off the screen`);
    await page.evaluate(() => { window.__HITL.state.pendingDecision = null; });
    await wait(page, 400);
    // A small question in the chat, with a scene playing and a product down: its replies and what happens
    // unanswered can be seen, the caption lies over none of it, and the red warning stays in sight.
    const asks = touchy ? [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 667, height: 375 }, { width: 768, height: 1024 }]
      : [{ width: 1920, height: 1080 }, { width: 1024, height: 640 }];
    const closer = page.locator('.panel-wrap .panel-head button:visible').first();
    if (await closer.count()) {
      try { await tap(closer); } catch { fails.push('the open panel cannot be closed'); }
    }
    await page.evaluate(async () => {
      const { EVENTS } = await import('/src/data/events.js');
      // As long as a real one gets: three replies and the longest words that come with them.
      const ev = Object.values(EVENTS).filter((e) => e.choices?.length === 3).sort((a, b) => b.text.length - a.text.length)[0];
      const H = window.__HITL;
      (H.state.chatLog ??= []).push({ id: 'msg-check', channel: 'general', from: '@officebot', text: `${ev.title}: ${ev.text}`, week: H.state.week });
      H.state.chatPrompts = [{ id: 'cp-check', chatId: 'msg-check', kind: ev.id, size: 'small', channel: 'general',week: H.state.week, expiresWeek: H.state.week + 4, shownWeek: null, resolved: null,
        subjectId: H.state.staff[0].id, options: ev.choices.map((c) => ({ label: c.label, hint: c.hint, available: true, reason: null })) }];
    });
    for (const size of asks) {
      await page.setViewportSize(size);
      await wait(page, 900);
      const bad = await page.evaluate(() => {
        const out = [];
        const on = (el) => {
          const r = el?.getBoundingClientRect();
          if (!r?.width || r.top < 0 || r.bottom > innerHeight) return false;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit && el.contains(hit);
        };
        const box = document.querySelector('.hud-small:not([hidden])');
        if (!box) return ['no small question'];
        for (const b of box.querySelectorAll('.hud-reply .hud-btn')) if (!on(b)) out.push(`reply "${b.textContent}" cannot be seen`);
        if (!on(box.querySelector('.hud-if'))) out.push('the line saying what happens unanswered cannot be seen');
        // The red line takes no taps, so it is given them while it is looked for.
        const line = document.querySelector('.hud-redline');
        if (line) line.style.pointerEvents = 'auto';
        if (![...document.querySelectorAll('.hud-redline, .hud-needs > :first-child')].some(on)) out.push('the red warning is hidden');
        if (line) line.style.pointerEvents = '';
        const cap = document.querySelector('.moment-cap.show');
        if (cap && getComputedStyle(cap).visibility !== 'hidden') {
          const a = cap.getBoundingClientRect(), q = box.getBoundingClientRect();
          if (a.left < q.right && a.right > q.left && a.top < q.bottom && a.bottom > q.top) out.push('the scene caption lies over the question');
        }
        return out;
      });
      if (bad.length) fails.push(`${size.width}x${size.height} small question: ${bad.join(', ')}`);
      await shot(`nextskip-ask-${size.width}`);
    }
    // A short question is never cut: all its words are there without scrolling.
    await page.evaluate(async () => {
      const { EVENTS } = await import('/src/data/events.js');
      const ev = EVENTS.tabs_or_spaces;
      const H = window.__HITL;
      H.state.chatLog.push({ id: 'msg-short', channel: 'general', from: '@officebot', text: `${ev.title}: ${ev.text.replace(/\{\w+\}/g, 'Arjun Reddy')}`, week: H.state.week });
      const p = H.state.chatPrompts[0];
      H.state.chatPrompts = [{ ...p, id: 'cp-short', chatId: 'msg-short', kind: ev.id,
        options: ev.choices.map((c) => ({ label: c.label, hint: c.hint, available: true, reason: null })) }];
    });
    for (const size of touchy ? [...asks, { width: 360, height: 740 }, { width: 360, height: 640 }] : asks) {
      await page.setViewportSize(size);
      await wait(page, 900);
      const cut = await page.evaluate(() => {
        const who = document.querySelector('.hud-small:not([hidden]) .hud-who');
        const words = who?.querySelector('div:not(.hud-face) > span');
        if (!words) return 'no small question';
        for (const b of document.querySelectorAll('.hud-small .hud-reply .hud-btn')) {
          const q = b.getBoundingClientRect();
          if (!b.contains(document.elementFromPoint(q.left + q.width / 2, q.bottom - 6))) return `the foot of reply "${b.textContent}" is covered`;
        }
        const r = words.getBoundingClientRect();
        for (let el = words.parentElement; el; el = el.parentElement) {
          if (getComputedStyle(el).overflowY === 'visible') continue;
          const box = el.getBoundingClientRect();
          if (r.bottom > box.bottom + 1 || r.top < box.top - 1) return `the question's words are cut by ${Math.round(Math.max(r.bottom - box.bottom, box.top - r.top))}px`;
        }
        return null;
      });
      if (cut) fails.push(`${size.width}x${size.height} short question: ${cut}`);
      await shot(`nextskip-short-${size.width}x${size.height}`);
    }
    await page.setViewportSize(vp);
    return { fails };
  },

  // Compare on the screen: a heading takes a tap and sorts. A phone does not offer it.
  async compare({ page, tap, touchy, vp, shot }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('mock', 'floor');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      const H = window.__HITL;
      H.state.pendingDecision = null;
      H.state.asks = [];
    });
    await wait(page, 500);
    await tap(page.locator('.hud-item', { hasText: 'People' }));
    await wait(page, 900);
    const open = page.locator('.hud-p-compare');
    const phone = vp.width <= 480 || (touchy && vp.height <= 500);
    if (phone) {
      if (await open.isVisible()) fails.push('Compare is offered on a phone');
      return { fails };
    }
    await tap(open);
    await wait(page, 600);
    const head = page.locator('.hud-cmp th .btn', { hasText: 'Level' });
    try { await tap(head); } catch { fails.push('a column heading cannot be pressed'); }
    await wait(page, 600);
    const bad = await page.evaluate(() => {
      const out = [];
      const levels = [...document.querySelectorAll('.hud-cmp tbody .hud-c-level')].map((c) => Number(c.textContent));
      if (!levels.length || levels.some((v, i) => i && v > levels[i - 1])) out.push(`Level does not sort from the top (${levels.join()})`);
      const box = document.querySelector('.hud-c-scroll').getBoundingClientRect();
      if (box.right > innerWidth + 1 || box.left < -1) out.push('the table runs off the screen');
      return out;
    });
    fails.push(...bad);
    await shot('compare');
    // An upright tablet, with every column showing: they all fit.
    await page.evaluate(() => { window.__HITL.state.unlocks.meaning ??= 1; });
    await page.setViewportSize({ width: 768, height: 1024 });
    await wait(page, 900);
    const spare = await page.evaluate(() => document.querySelector('.hud-c-scroll').clientWidth - document.querySelector('.hud-cmp').offsetWidth);
    if (spare < -1) fails.push(`an upright tablet cuts off ${-spare}px of the table`);
    await shot('compare-upright');
    await page.setViewportSize(vp);
    return { fails };
  },

  // A product's card in the screen's reports keeps every button's words whole, down to 320 wide.
  async costing({ page, tap, shot }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('mock', 'floor');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      const H = window.__HITL;
      H.state.pendingDecision = null;
      H.state.asks = [];
    });
    await wait(page, 500);
    await page.keyboard.press('r');
    await wait(page, 700);
    try { await tap(page.locator('.panel button:visible', { hasText: /Products \(/ }).first()); } catch { return { fails: ['the Products tab cannot be pressed'] }; }
    // Owners with names of several widths, and nobody, since the picker's width decides where the buttons fall.
    const owners = ['', 'Arjun Reddy', 'Yann Petrov', 'Ada'];
    await page.evaluate((names) => names.slice(1).forEach((n, i) => { window.__HITL.state.staff[i].name = n; }), owners);
    for (const size of [null, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1400, height: 900 }]) {
      const where = size ? `${size.width}x${size.height}` : 'the device size';
      if (size) await page.setViewportSize(size);
      await wait(page, 700);
      const cut = await page.evaluate(() => {
        const all = [...document.querySelectorAll('.pacts > button')].filter((b) => b.offsetWidth);
        return all.length ? all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()) : ['no product buttons'];
      });
      if (cut.length) fails.push(`${where}: cut off: ${[...new Set(cut)].join(', ')}`);
      await page.evaluate(() => document.querySelector('.pacts')?.scrollIntoView({ block: 'center' }));
      await shot(`costing${size ? `-${size.width}` : ''}`);
      // The second press of a two-press button lands where the first did, whoever owns the product.
      for (const [n, name] of owners.entries()) {
        await page.evaluate((i) => {
          const s = window.__HITL.state;
          s.products.forEach((p) => { p.ownerId = i ? s.staff[i - 1].id : null; });
        }, n);
        await wait(page, 700);
        const kill = page.locator('.pacts > button.danger:visible').first();
        await kill.scrollIntoViewIfNeeded();
        const was = await kill.boundingBox();
        const at = { x: was.x + was.width / 2, y: was.y + was.height / 2 };
        try { await tap(kill); } catch { fails.push('Kill cannot be pressed'); break; }
        await wait(page, 200);
        const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent.trim(), at);
        if (under !== 'Really kill?') fails.push(`${where}, owner ${name || 'nobody'}: a second press on Kill lands on ${under ?? 'nothing'}`);
        // A press elsewhere lets the confirm go, so the next name starts from "Kill".
        try { await tap(page.locator('.prodcard .pname:visible').first()); } catch { /* the gate also lapses by itself */ }
        await wait(page, 300);
      }
    }
    return { fails };
  },

  // New Product on a short phone: Start building shows without a scroll, and the warnings are one line
  // beside it that opens them.
  async startbar({ page, tap, shot }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('mock', 'floor');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      const s = window.__HITL.state;
      s.pendingDecision = null;
      s.asks = [];
      const eng = s.staff.find((p) => p.role === 'engineer');
      eng.away = null;
      eng.assignment = { type: 'maintenance', targetId: null };
    });
    await wait(page, 500);
    await page.setViewportSize({ width: 375, height: 667 });
    await wait(page, 500);
    try {
      await tap(page.locator('.hud-menu .hud-item:visible', { hasText: 'Products' }).first());
      await wait(page, 700);
      await tap(page.locator('.yp-new:visible').first());
      await wait(page, 500);
      await tap(page.locator('.hud-slot-team:visible').first());
    } catch { return { fails: ['New Product cannot be opened'] }; }
    await page.evaluate(() => document.querySelectorAll('.hud-pictures .picker .pick:not(.on)').forEach((b) => b.click()));
    // The team is picked; the kinds of app are the pictures the bar must leave in view.
    await tap(page.locator('.hud-slot:visible').first());
    await wait(page, 400);
    // Whether the middle of the element is the element itself, so nothing lies over it and it is on screen.
    const shown = (sel) => page.evaluate((q) => {
      const e = [...document.querySelectorAll(q)].find((n) => n.getBoundingClientRect().height);
      if (!e) return false;
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 8)));
    }, sel);
    for (const [width, height] of [[320, 568], [375, 667], [667, 375], [844, 390]]) {
      const where = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      await wait(page, 700);
      if (!await shown('.hud-pictures .hud-figures .btn')) fails.push(`${where}: Start building is not in view`);
      if (!await shown('.hud-pictures .hud-tile')) fails.push(`${where}: no picture is in view`);
      if (!await shown('.hud-riskkey')) { fails.push(`${where}: the warning line is not in view`); await shot(`startbar-${width}`); continue; }
      await tap(page.locator('.hud-riskkey'));
      await wait(page, 500);
      if (!await shown('.hud-risks > div')) fails.push(`${where}: pressing the warning line shows no warning`);
      if (!await shown('.hud-pictures .hud-figures .btn')) fails.push(`${where}: Start building leaves the view with the warnings open`);
      await shot(`startbar-${width}`);
      await tap(page.locator('.hud-riskkey'));
      await wait(page, 300);
    }
    // The smallest phone on its side, with "who is it for" asked: every answer reads and Start can be had.
    await page.setViewportSize({ width: 568, height: 320 });
    await page.evaluate(async () => { (await import('/src/sim/balance.js')).B.audience.enabled = true; });
    await wait(page, 500);
    try {
      // A picked picture redraws the form, which brings the slot the rule adds.
      await tap(page.locator('.hud-pictures .hud-tile:visible:not(:disabled)').first());
      await wait(page, 300);
      await tap(page.locator('.hud-slot:visible', { hasText: 'For whom' }).first());
      await wait(page, 400);
      const names = await page.evaluate(() => [...document.querySelectorAll('.whotiles .hud-tile > b')]
        .map((b) => ({ name: b.textContent, lines: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight || '16')) })));
      if (names.length !== 3) fails.push('568x320: the three answers to who it is for are not offered');
      for (const n of names) if (n.lines > 1) fails.push(`568x320: "${n.name}" breaks over ${n.lines} lines`);
      // A project nobody is on puts its line over the form too, and the clock's note stands beside the drawer.
      await page.evaluate(() => {
        const s = window.__HITL.state;
        for (const p of s.staff) if (p.assignment.type === 'project') p.assignment = { type: 'idle', targetId: null };
        if (s.automation.engineering) s.automation.engineering.level = 0;
        if (!s.projects.some((j) => j.kind === 'new')) s.projects.push({ id: 'pj_nobody', kind: 'new', name: 'Mailwise', category: 'email', angle: 'summarizer', size: 'small', progress: 0, pointsNeeded: 100, stats: { features: 0, polish: 0, reliability: 0, novelty: 0 } });
      });
      for (const [width, height] of [[568, 320], [640, 360]]) {
        const where = `${width}x${height}`;
        await page.setViewportSize({ width, height });
        await wait(page, 700);
        const answer = page.locator('.whotiles .hud-tile:visible', { hasText: 'Companies' }).first();
        const bring = async (loc) => { await loc.evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(page, 300); };
        if (!await answer.count()) {
          const slot = page.locator('.hud-slot:visible', { hasText: /For whom|Companies/ }).first();
          await bring(slot);
          await tap(slot);
          await wait(page, 400);
        }
        await bring(answer);
        await tap(answer);
        await wait(page, 500);
        const warn = page.locator('.hud-riskkey:visible').first();
        if (await warn.count()) {
          await bring(warn);
          if (!await shown('.hud-riskkey')) fails.push(`${where}: the warning line cannot be brought into view`);
        } else fails.push(`${where}: no warning line`);
        const go = page.locator('.hud-figures .btn.go:visible').first();
        await bring(go);
        await shot(`startbar-who-${width}`);
        if (!await shown('.hud-figures .btn.go')) fails.push(`${where}: Start building cannot be brought into view`);
        else if (await go.isDisabled()) fails.push(`${where}: Start building stays grey with everything picked`);
        const over = await page.evaluate(() => {
          const note = document.querySelector('.hud-stopped:not([hidden])')?.getBoundingClientRect();
          const drawer = document.querySelector('.panel-wrap > .panel')?.getBoundingClientRect();
          return !!(note?.height && drawer && note.right > drawer.left + 1);
        });
        if (over) fails.push(`${where}: the note that the clock is stopped lies over the drawer`);
      }
      // Upright on the smallest phone, pressing the slot alone shows an answer.
      await page.setViewportSize({ width: 320, height: 568 });
      await wait(page, 700);
      const press = async (loc) => { await loc.evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(page, 300); await tap(loc); await wait(page, 500); };
      await press(page.locator('.hud-slot-category:visible').first());
      await press(page.locator('.hud-slot-who:visible').first());
      await shot('startbar-who-320');
      if (!await shown('.whotiles .hud-tile')) fails.push('320x568: pressing "For whom?" leaves the answers out of sight');
    } catch (e) { fails.push(`the smallest sideways phones: who it is for cannot be picked (${String(e.message).split('\n')[0]})`); await shot('startbar-568'); }
    return { fails };
  },

  // The smallest phones on their side, with a project nobody is on: the line that says so takes one row, and the
  // new product form still opens at its first choice.
  async shortform({ page, tap, shot }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('mock', 'floor');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      const s = window.__HITL.state;
      s.pendingDecision = null;
      s.asks = [];
      for (const p of s.staff) if (p.assignment.type === 'project') p.assignment = { type: 'idle', targetId: null };
      // Automation would carry the project by itself, and then nothing is owed.
      if (s.automation.engineering) s.automation.engineering.level = 0;
      if (!s.projects.some((j) => j.kind === 'new')) s.projects.push({ id: 'pj_nobody', kind: 'new', name: 'Mailwise', category: 'email', angle: 'summarizer', size: 'small', progress: 0, pointsNeeded: 100, stats: { features: 0, polish: 0, reliability: 0, novelty: 0 } });
    });
    await page.setViewportSize({ width: 568, height: 320 });
    await wait(page, 900);
    try {
      await tap(page.locator('.hud-menu .hud-item:visible', { hasText: 'Products' }).first());
      await wait(page, 700);
      await tap(page.locator('.yp-new:visible').first());
      await wait(page, 600);
    } catch { await shot('shortform'); return { fails: ['New Product cannot be opened'] }; }
    for (const [width, height] of [[568, 320], [600, 340]]) {
      const where = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      await wait(page, 700);
      const seen = await page.evaluate(() => {
        const box = (q) => [...document.querySelectorAll(q)].find((n) => n.getBoundingClientRect().height)?.getBoundingClientRect();
        const line = box('.hud-inmenu');
        const body = box('.panel-body');
        const slot = box('.hud-pictures .hud-slot');
        const note = document.querySelector('.hud-stopped:not([hidden])')?.getBoundingClientRect();
        const drawer = box('.panel-wrap > .panel');
        return { over: !!(note?.height && drawer && note.right > drawer.left + 1), line: line?.height ?? 0, first:!!(body && slot && slot.top >= body.top - 1 && slot.bottom <= body.bottom + 1) };
      });
      if (!seen.line) fails.push(`${where}: nothing says a project has nobody on it`);
      else if (seen.line > 48) fails.push(`${where}: the line about it is ${Math.round(seen.line)}px tall`);
      if (!seen.first) fails.push(`${where}: the form's first choice is not in view`);
      if (seen.over) fails.push(`${where}: the note that the clock is stopped lies over the drawer`);
      await shot(`shortform-${width}`);
    }
    return { fails };
  },

  // The screen's menu on a desktop: no button lies under anything, with a panel open or not.
  async nextmenu({ page, touchy, shot }) {
    const fails = [];
    if (touchy) return { fails };
    const url = new URL(page.url());
    url.searchParams.set('mock', 'floor');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      const H = window.__HITL;
      H.state.pendingDecision = null;
      H.state.asks = [];
      // All five menus are measured.
      H.state.unlocks.office ??= 1;
      H.state.unlocks.company ??= 1;
    });
    // The folded chat's tab is wider under a longer app name, so the early eras' apps are tried too.
    const eras = [null, 'preinternet', 'web2'];
    for (const [open, era] of [false, true].flatMap((o) => eras.map((e) => [o, e]))) {
      if (open && !(await page.locator('.hitl > .panel-wrap > .panel').count())) await page.evaluate(() => [...document.querySelectorAll('.hud-item')].find((b) => b.textContent.includes('People')).click());
      if (era) await page.evaluate((id) => { const s = window.__HITL.state; s.era = { ...s.era, id }; }, era);
      else await page.evaluate(() => { const s = window.__HITL.state; window.__era ??= s.era; s.era = window.__era; });
      // A new era brings its cards and tips, which hold the screen until answered.
      await wait(page, 700);
      await page.evaluate(() => document.querySelectorAll('.btn').forEach((b) => { if (/^(Got it|Onward|Skip tour)$/.test(b.textContent.trim())) b.click(); }));
      for (const width of [1100, 1200, 1300, 1399, 1400, 1500, 1600]) {
        await page.setViewportSize({ width, height: 800 });
        await wait(page, 300);
        const bad = await page.evaluate(() => {
          const items = [...document.querySelectorAll('.hud-menu .hud-item')].filter((b) => b.getBoundingClientRect().width);
          if (items.length !== 5) return `${items.length} menu buttons, expected 5`;
          return items.flatMap((b) => {
            const r = b.getBoundingClientRect();
            // Edge middles, not corners: an era may round a button's corners away.
            const over = [[4, r.height / 2], [r.width / 2, r.height / 2], [r.width - 4, r.height / 2], [r.width / 2, r.height - 4]]
              .map(([x, y]) => document.elementFromPoint(r.left + x, r.top + y)).find((e) => !b.contains(e));
            return over === undefined ? [] : [`"${b.textContent.replace(/\d+$/, '')}" is under .${String(over?.className).split(' ').join('.')}`];
          }).join(', ');
        });
        if (bad) { fails.push(`${width}px${open ? ' with a panel' : ''}${era ? ` in ${era}` : ''}: ${bad}`); await shot(`nextmenu-${width}-${open ? 'open' : 'bare'}-${era ?? 'now'}`); }
      }
    }
    return { fails };
  },

  async skip({ page, tap, shot }) {
    const fails = [];
    await clearDecisions(page);
    const empty = await awaitPeople(page, 'the spotlight');
    if (empty) return { fails: [empty] };
    await page.evaluate(() => { const H = window.__HITL; H.setSpeed(1); const p = H.state.staff.find((x) => x.mood !== 'away') ?? H.state.staff[0]; H.emit([{ type: 'incentive', staffId: p.id, reward: 'waffle_party' }]); });
    await wait(page, 1200);
    const onward = page.locator('.announce-back button:visible', { hasText: /^\s*Onward\s*$/ }).first();
    if (await onward.count()) {
      // A toast raised just after a tap counts as its answer and shows at once, so the warning below waits.
      try { await tap(onward); await wait(page, 1600); } catch { fails.push('Onward cannot be tapped'); }
    }
    await wait(page, 400);
    const spot = () => page.evaluate(() => window.__HITL.controls.renderer?.spotlight?.()?.kind ?? null);
    if (!(await spot())) { await page.evaluate(() => window.__HITL.setSpeed(0)); return { fails: ['the Waffle Party did not start a spotlight'] }; }
    const cap = await page.evaluate(() => document.querySelector('.moment-cap.spot.show .mcap-text')?.textContent ?? '');
    if (!cap) fails.push('a spotlight plays with no caption');
    await wait(page, 600);
    const underYak = await page.evaluate(() => {
      const c = document.querySelector('.moment-cap.show')?.getBoundingClientRect(), y = document.querySelector('.hitl .hud-yak')?.getBoundingClientRect();
      return !!c && !!y && y.width > 0 && Math.min(c.right, y.right) - Math.max(c.left, y.left) > 1 && Math.min(c.bottom, y.bottom) - Math.max(c.top, y.top) > 1;
    });
    if (underYak) fails.push('Yak covers the caption');
    await page.evaluate(() => {
      dispatchEvent(new CustomEvent('hitl:moment', { detail: { phase: 'start', id: 'overlap-check', key: 'printer_jam', caption: 'Wrong overlapping caption' } }));
      window.__HITL.emit([{ type: 'toast', tone: 'warn', text: 'Spotlight queue check' }]);
    });
    await wait(page, 900);
    if (await page.locator('.mcap-text').textContent() !== cap) fails.push('an overlapping moment replaced the spotlight caption');
    // A warning from the office shows as a toast or as a news line.
    const warned = () => page.locator('.toast .tt, .hud-line').filter({ hasText: 'Spotlight queue check' }).count();
    if (await page.locator('.toast .tt').filter({ hasText: 'Spotlight queue check' }).count()) fails.push('a queued warning interrupted the spotlight');
    await shot('skip');
    try { await tap(page.locator('.moment-cap .mcap-skip')); } catch { fails.push('Skip is not tappable'); }
    await wait(page, 500);
    if (await spot()) fails.push('tapping Skip did not end the moment');
    // The screen's line about the party holds the bottom place for a few seconds, and the warning follows it.
    let shown = false;
    for (let i = 0; i < 30 && !shown; i++) { await wait(page, 500); shown = !!await warned(); }
    if (!shown) fails.push('the warning did not show after Skip');
    await page.evaluate(() => { const H = window.__HITL; const p = H.state.staff.find((x) => x.mood !== 'away'); H.emit([{ type: 'incentive', staffId: p.id, reward: 'waffle_party' }]); });
    if (!await spot()) fails.push('no spotlight before menu cancellation');
    await page.evaluate(() => window.__HITL_UI.openStaff(window.__HITL.state.staff[0].id));
    await wait(page, 300);
    // A menu lets the moment go: it plays on, and it no longer holds the clock.
    if (!await spot()) fails.push('opening a menu cut the spotlight');
    if (await page.evaluate(() => !!window.__HITL.clock.spotlight)) fails.push('the spotlight still holds the clock with a menu open');
    // Cards the moment held wait for the menu to close too, instead of opening over it.
    await wait(page, 800);
    const card = () => page.evaluate(() => [...document.querySelectorAll('.announce-back, .modal-back:not(.settings-back)')].some((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0));
    if (await card()) fails.push('a held card opened over the menu while the scene played');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__HITL.setSpeed(0));
    if (fails.length) {
      const d = await page.evaluate(() => ({ spot: window.__HITL.controls.renderer?.spotlight?.()?.kind ?? null, cards: [...document.querySelectorAll('.announce-back, .modal-back')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.className), cap: document.querySelector('.moment-cap')?.className ?? null }));
      fails.push(`state at the end: ${JSON.stringify(d)}`);
    }
    return { fails };
  },

  async placement({ page, tap, touch, touchy, vp, shot }) {
    const fails = [];
    const empty = await awaitPeople(page, 'placement');
    if (empty) return { fails: [empty] };
    await clearDecisions(page); await wait(page, 300);
    // The screen shows the Office menu once the company has earned it.
    await page.evaluate(() => { const u = window.__HITL.state.unlocks; if (u) u.office ??= 0; });
    await wait(page, 600);
    try { await tap(page.locator('.hud-menu .hud-item', { hasText: 'Office' })); } catch { return { fails: ['Office menu not tappable'] }; }
    await wait(page, 600);
    try { await tap(page.locator('button:has-text("Place") >> visible=true').first()); } catch { return { fails: ['no Place button'] }; }
    await wait(page, 600);
    await shot('placement');
    const n0 = await page.evaluate(() => window.__HITL.state.office.placed.length);
    if (touchy) return { fails: await touchPlacement({ page, tap, touch, vp, shot, n0 }) };
    let placed = false;
    for (const [fx, fy] of [[0.5, 0.55], [0.4, 0.6], [0.6, 0.5], [0.45, 0.45], [0.55, 0.65], [0.35, 0.5]]) {
      const x = vp.width * fx, y = vp.height * fy;
      // Touch aims with the first tap and places with the second; a mouse places on the first click.
      if (touchy) { await page.touchscreen.tap(x, y); await wait(page, 250); await page.touchscreen.tap(x, y); } else await page.mouse.click(x, y);
      await wait(page, 250);
      if ((await page.evaluate(() => window.__HITL.state.office.placed.length)) > n0) { placed = true; break; }
    }
    if (!placed) fails.push('could not place furniture by tapping');
    await page.keyboard.press('Escape'); await wait(page, 300);
    return { fails };
  },

  async taps({ page, touch, vp, shot }) {
    const fails = [];
    const empty = await awaitPeople(page, 'the tap');
    if (empty) return { fails: [empty] };
    await page.evaluate(() => { window.__HITL.setSpeed(0); window.__clicks = 0; addEventListener('hitl:characterClick', () => window.__clicks++); });
    await wait(page, 400);
    // A person with nothing of the interface on or close to them, since a touch beside a button goes to it.
    const find = () => page.evaluate(({ w, h }) => { const r = window.__HITL.controls.renderer; const clear = (x, y) => [-20, 0, 20].every((a) => [-20, 0, 20].every((b) => document.elementFromPoint(x + a, y + b)?.tagName === 'CANVAS')); for (let y = h * 0.3; y < h * 0.85; y += 6) for (let x = w * 0.1; x < w * 0.9; x += 6) { const p = r.pick(x, y); if (p?.kind === 'staff' && clear(x, y)) return { x, y }; } return null; }, { w: vp.width, h: vp.height });
    const tipShown = () => page.evaluate(() => [...document.querySelectorAll('.gtip')].some((t) => t.style.display !== 'none' && t.getBoundingClientRect().width));
    let who = await find();
    if (!who) return { fails: ['no person on screen to tap'] };
    // Two fingers resting still, the second on the person, held past the long-press time.
    await touch('touchStart', [[who.x - 80, who.y, 0]]); await wait(page, 30);
    await touch('touchStart', [[who.x - 80, who.y, 0], [who.x, who.y, 1]]); await wait(page, 700);
    const tip = await tipShown();
    await touch('touchEnd', [[who.x - 80, who.y, 0]]); await wait(page, 30);
    await touch('touchEnd', []); await wait(page, 500);
    if (tip) fails.push('two fingers resting on a person popped a long-press tip');
    await page.keyboard.press('Escape'); await wait(page, 300);
    who = await find();
    if (!who) { await shot('tap-person'); return { fails: [...fails, 'no person on screen to tap after the two-finger rest'] }; }
    await page.touchscreen.tap(who.x, who.y); await wait(page, 700);
    const opened = await page.evaluate(() => window.__clicks > 0 && [...document.querySelectorAll('.hud-pp-head')].some((e) => e.getBoundingClientRect().width));
    await shot('tap-person');
    if (!opened) fails.push(`a tap on a person did not open them (under the finger: ${await under(page, who)}; clicks heard: ${await page.evaluate(() => window.__clicks)})`);
    else if (vp.width <= 480 && vp.height >= 800) {
      // Worn out, their page offers more, and is still no taller than a rested person's. A rested person's
      // buttons stay in sight under the warning about somebody else.
      const look = async (strain, others) => {
        await page.evaluate(([n, rest]) => {
          const s = window.__HITL.state, id = document.querySelector('.hud-pp-head').dataset.staff;
          for (const p of s.staff) p.strain = p.id === id ? n : 0;
          const other = s.staff.find((p) => p.id !== id);
          if (other) other.strain = rest;
          window.__HITL_UI.render?.();
        }, [strain, others]);
        await page.keyboard.press('Escape'); await wait(page, 300);
        await page.touchscreen.tap(who.x, who.y); await wait(page, 700);
        return page.evaluate(() => {
          const panel = document.querySelector('.hud-pp')?.closest('.panel');
          if (!panel) return null;
          const box = panel.getBoundingClientRect();
          const out = (el) => (el ? el.getBoundingClientRect().bottom > box.bottom + 1 : null);
          return { top: box.top, cut: out(panel.querySelector('.hud-pp-opt')), footCut: out(panel.querySelector('.hud-pp-foot')) };
        });
      };
      const rested = await look(0, 92);
      if (rested && rested.footCut !== false) fails.push('a rested person\'s buttons are cut off while somebody else is worn out');
      const worn = await look(92, 0);
      await shot('tap-worn');
      if (!rested || !worn) fails.push('their page did not reopen for the worn-out look');
      else if (worn.cut !== false) fails.push('a worn-out person\'s page does not open on what would help');
      else if (worn.top < rested.top - 10)fails.push(`a worn-out person's page stands ${Math.round(rested.top - worn.top)}px taller than a rested one's`);
    }
    await page.keyboard.press('Escape'); await wait(page, 300);
    return { fails };
  },

  // The chat opens from the game's own key or line; a phone gets it full screen, a wider screen docked with a
  // button for the big view. Its header controls stay inside it and closing leaves nothing over the game.
  async yak({ page, tap, vp, shot }) {
    const fails = [];
    await readyChat(page);
    try { await openYak(page, tap); } catch { return { fails: ['the chat cannot be opened'] }; }
    await shot('yak-open');
    const seen = await page.evaluate(() => {
      const chat = [...document.querySelectorAll('.hitl .chat')].find((e) => e.getBoundingClientRect().width);
      if (!chat || chat.classList.contains('collapsed')) return null;
      const box = chat.getBoundingClientRect();
      const clipped = [...chat.querySelectorAll('.chat-head > *, .chat-head .ysz')]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && (r.right > box.right + 1 || r.left < box.left - 1); })
        .map((e) => e.className || e.tagName.toLowerCase());
      return { clipped, l: box.left, r: box.right, t: box.top, b: box.bottom };
    });
    if (!seen) return { fails: ['the chat did not open'] };
    if (seen.clipped.length) fails.push(`Yak header controls cut off at its edge: ${seen.clipped.join(', ')}`);
    if (seen.l < -1 || seen.r > vp.width + 1 || seen.t < -1 || seen.b > vp.height + 1) fails.push('the open chat runs off screen');
    if (!(await yakMaxShown(page))) {
      try { await tap(page.locator('.chat .ysz.ymax:visible').first()); } catch { return { fails: [...fails, 'maximize button not tappable'] }; }
      await wait(page, 500);
      if (!(await yakMaxShown(page))) fails.push('maximize did not open the big Yak view');
    }
    const box = await page.evaluate(() => { const c = document.querySelector('.chat.max'); if (!c) return null; const r = c.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
    await shot('yak-max');
    if (box && (box.l < -1 || box.r > vp.width + 1 || box.t < -1 || box.b > vp.height + 1)) fails.push('the big Yak view runs off screen');
    try { await tap(page.locator('.chat.max .ysz.ymax').first()); } catch { fails.push('the big Yak view has no tappable close'); await page.keyboard.press('Escape'); }
    await wait(page, 500);
    if (await yakMaxShown(page)) fails.push('closing the big Yak view left its backdrop over the game');
    // A name pressed in the big view goes to that person, so the view gets out of their way.
    await page.evaluate(() => {
      const who = window.__HITL.state.staff[0];
      window.__HITL.emit([{ type: 'chat', id: 'phone-check-name', channel: 'general', from: who.name, fromId: who.id, text: 'Anyone seen my mug?' }]);
      for (let i = 0; i < 20; i++) window.__HITL.yakStep(1);
    });
    await wait(page, 500);
    try {
      // A wider screen keeps its docked chat open after the big view closes.
      if (!(await page.locator('.chat .ysz.ymax:visible').count())) await openYak(page, tap);
      if (!(await yakMaxShown(page))) await tap(page.locator('.chat .ysz.ymax:visible').first());
      await page.locator('.chat.max .ctab').first().click();
      await tap(page.locator('.chat.max .who.link').last());
      await wait(page, 600);
      await shot('yak-name');
      if (await yakMaxShown(page)) fails.push('a name pressed in the chat leaves the chat over the person');
      if (!(await page.locator('.hitl .panel:visible').count())) fails.push('a name pressed in the chat opens no panel');
      await tap(page.locator('.hitl .panel-head .btn.x:visible').first());
      await wait(page, 400);
      if (await yakMaxShown(page)) fails.push('closing the person\'s panel goes back to the chat');
    } catch { fails.push('no name to press in the big Yak view'); }
    return { fails };
  },

  // A small question on a phone leaves Yak shut and the clock running: its replies are in its own box,
  // beside the chat button.
  async smallask({ page, tap, shot }) {
    const fails = [];
    if (!(await page.evaluate(async () => (await import('/src/ui/media.js')).phoneLayout()))) return { fails };
    await longHud(page);
    await wait(page, 800);
    await clearCards(page);
    const ask = () => page.evaluate(async () => {
      const { openEventPrompt } = await import('/src/sim/prompts.js');
      const { EVENTS } = await import('/src/data/events.js');
      const H = window.__HITL, s = H.state, out = [];
      s.pendingDecision = null;
      H.controls.setSpeed(1);
      const ctx = { state: s, rng: { next: () => 0.3, int: (a) => a, pick: (a) => a[0], chance: () => false }, emit: (e) => out.push(e) };
      openEventPrompt(ctx, EVENTS.four_day_week, null, { size: 'small' });
      const id = s.chatPrompts.at(-1).id;
      H.emit([...out, { type: 'askPresented', kind: 'prompt', promptId: id }]);
      return id;
    });
    const asked = await ask();
    await wait(page, 1500);
    await shot('smallask');
    const now = await page.evaluate(() => ({ max: !!document.querySelector('.chat.max'), speed: window.__HITL.controls.getSpeed() }));
    if (now.max) fails.push('a small question opened Yak over the game');
    if (!now.speed) fails.push('a small question stopped the clock');
    if (!(await page.locator('.hud-yakkey .hud-badge:visible').count())) fails.push('no chat button with a count beside the question');
    try { await tap(page.locator('.hud-small .hud-reply button:not([disabled])').first()); } catch { return { fails: [...fails, 'no reply to tap'] }; }
    await wait(page, 500);
    if (!(await page.evaluate((id) => !!window.__HITL.state.chatPrompts.find((p) => p.id === id)?.resolved, asked))) fails.push('the reply did not answer the question');
    // The box never opens Yak, so for a second question the chat button is the way in.
    await ask();
    await wait(page, 1500);
    try {
      await tap(page.locator('.hud-yakkey:visible').first());
      await wait(page, 800);
      await tap(page.locator('.chat.max .yp-opt:not([disabled])').first());
    } catch { return { fails: [...fails, 'the chat button does not lead to an answer'] }; }
    await wait(page, 3500);
    if (await page.locator('.chat.max').count()) fails.push('Yak stayed open after the one answer it was opened for');
    await closeChat(page);
    return { fails };
  },

  // The user test's result line, up while notices arrive: none of them lies over any part of it.
  async testline({ page, shot }) {
    const fails = [];
    if (!(await page.evaluate(async () => (await import('/src/ui/media.js')).phoneLayout()))) return { fails };
    await clearCards(page);
    await page.evaluate(async () => {
      const { B } = await import('/src/sim/balance.js');
      B.pacing.firstTest = true;
      const H = window.__HITL;
      H.state.pendingDecision = null;
      H.emit([{ type: 'decisionResolved', eventId: 'first_user_test', choice: 0 }, { type: 'toast', text: 'The stranger clicks the logo eleven times, thinking it\'s the start button. Fixing it takes about a week.' }]);
      dispatchEvent(new CustomEvent('hitl:moment', { detail: { phase: 'beat', key: 'first_user_test', beat: 'result' } }));
      H.emit([{ type: 'toast', text: 'Incident on Ledgerster (SEV3)', tone: 'bad' }]);
    });
    await wait(page, 1200);
    await shot('testline');
    const over = await page.evaluate(() => {
      const line = document.querySelector('.moment-cap.show')?.getBoundingClientRect();
      if (!line) return null;
      // Toasts, and the chat box that takes the game's own notices.
      return [...document.querySelectorAll('.toasts .toast, .hud-yak')].map((t) => [t.textContent, t.getBoundingClientRect()])
        .filter(([, r]) => r.width && r.bottom > line.top && r.top < line.bottom && r.right > line.left && r.left < line.right).map(([t]) => t);
    });
    if (!over) fails.push('the result line is not on screen');
    else fails.push(...over.map((t) => `"${t}" lies over the result line`));
    return { fails };
  },

  // A scene's banner and a tip never share a place: the tip waits, whichever came first, and comes back whole.
  async captip({ page, tap, shot, vp }) {
    const fails = [];
    await longHud(page);
    await wait(page, 800);
    await clearCards(page);
    const tipDue = () => page.evaluate(() => {
      const s = window.__HITL.state;
      s.tipsSeen = { clock: 0, shipped: 0, broke: 0 };
      s.unlocks.office = Math.max(1, s.unlocks.office ?? 0);
    });
    const banner = (phase) => page.evaluate((p) => dispatchEvent(new CustomEvent('hitl:moment', {
      detail: { phase: p, id: 'captip', key: 'waffle_party', caption: 'The waffle cart has rolled in. The lights are down. Nobody is working.' },
    })), phase);
    const tipShown = () => page.evaluate(() => {
      const t = document.querySelector('.hud-tip');
      return !!t?.getBoundingClientRect().height && getComputedStyle(t).visibility !== 'hidden';
    });
    for (const [width, height] of [[vp.width, vp.height], [1400, 900]]) {
      await page.setViewportSize({ width, height });
      for (const first of ['tip', 'banner']) {
        const where = `${width}x${height}, ${first} first`;
        await page.evaluate(() => { window.__HITL.state.tipsSeen = undefined; });
        await wait(page, 700);
        if (first === 'tip') { await tipDue(); await wait(page, 700); if (!await tipShown()) { fails.push(`${where}: no tip came up`); continue; } await banner('start'); }
        else { await banner('start'); await wait(page, 300); await tipDue(); }
        await wait(page, 700);
        await shot(`captip-${width}-${first}`);
        if (!await page.locator('.moment-cap.show').count()) fails.push(`${where}: no banner`);
        if (await tipShown()) fails.push(`${where}: the tip shows under the banner`);
        await banner('end');
        await wait(page, 900);
        if (!await tipShown()) { fails.push(`${where}: the tip does not come back`); continue; }
        try { await tap(page.locator('.hud-tip .hud-btn')); } catch { fails.push(`${where}: "Got it" cannot be pressed`); }
        await wait(page, 500);
        if (await tipShown()) fails.push(`${where}: "Got it" did not close the tip`);
      }
    }
    return { fails };
  },

  async yakdecision({ page, tap, shot, touch }) {
    const fails = [];
    await readyChat(page);
    try {
      await openYak(page, tap);
      if (!(await yakMaxShown(page))) await tap(page.locator('.chat .ysz.ymax:visible').first());
    } catch { return { fails: ['the big Yak view cannot be opened'] }; }
    await wait(page, 500);
    if (!(await yakMaxShown(page))) return { fails: ['the big Yak view did not open'] };
    if (touch) {
      const size = await page.evaluate(() => { const r = document.querySelector('.chat.max .ysz.ymax')?.getBoundingClientRect(); return r ? { w: r.width, h: r.height } : null; });
      if (!size || size.w < 44 || size.h < 44) fails.push(`the minimize button is ${size ? `${Math.round(size.w)}x${Math.round(size.h)}` : 'missing'}, under 44 px`);
    }
    // A question that arrives now waits its turn: the game presents none while the chat is full screen.
    const queued = await page.evaluate(async () => {
      const H = window.__HITL;
      const { raiseDecision } = await import('/src/sim/events.js');
      const { makeCtx } = await import('/src/sim/registry.js');
      const ctx = makeCtx(H.state);
      const ok = ['four_day_week', 'mission_statement', 'big_customer_threat', 'unlimited_pto'].some((id) => raiseDecision(ctx, id, null));
      H.emit(ctx.events);
      H.setSpeed(1);
      return ok;
    });
    if (!queued) return { fails: ['no question could be queued'] };
    // Longer than the pause the pacing leaves after a menu closes.
    await wait(page, 7000);
    if (await page.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.getBoundingClientRect().width), CARD)) fails.push('a question card came up while the chat was full screen');
    try { await tap(page.locator('.chat.max .ysz.ymax').first()); } catch { return { fails: [...fails, 'the big Yak view cannot be closed'] }; }
    await wait(page, 400);
    let found = false;
    for (let i = 0; i < 200 && !found; i++) {
      found = await stepToDecision(page);
    }
    if (!found) return { fails: ['no decision came up in 200 weeks'] };
    await wait(page, 900);
    const top = await page.evaluate((sel) => { const c = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width); if (!c) return null; const r = c.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, Math.min(r.bottom - 4, r.top + 40)); return !!e?.closest(sel); }, CARD);
    await shot('yak-decision');
    if (top === null) return { fails: ['no decision card on screen'] };
    if (!top) fails.push('the decision card is covered');
    try { await answerLast(page, tap); } catch { fails.push('last choice not tappable'); }
    await wait(page, 500);
    if (await page.evaluate(() => !!window.__HITL.state.pendingDecision)) fails.push('tapping a choice did not resolve the decision');
    // Whatever is left open is closed by the player, then the clock must run.
    if (await yakMaxShown(page)) { try { await tap(page.locator('.chat.max .ysz.ymax').first()); } catch { await page.keyboard.press('Escape'); } await wait(page, 400); }
    const t0 = await page.evaluate(() => { const H = window.__HITL; H.setSpeed(1); return { week: H.state.week, acc: H.clock.acc }; });
    await wait(page, 2500);
    const after = await page.evaluate(() => { const H = window.__HITL; return { week: H.state.week, acc: H.clock.acc, busy: H.clock.busy, pending: !!H.state.pendingDecision }; });
    if (after.busy) fails.push('the clock is still held after the decision was answered');
    else if (after.week === t0.week && after.acc === t0.acc && !after.pending) fails.push('the clock did not advance after the decision was answered');
    return { fails };
  },

  // A notice says "more" only when words are cut off, and an incident notice leads to the incident: in
  // the corner stack and docked in an open panel.
  async notices({ page, shot, tap }) {
    const fails = [];
    const url = new URL(page.url());
    url.searchParams.set('mock', 'floor');
    await page.goto(url.href, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { timeout: 90000 });
    await wait(page, 800);
    await page.evaluate(() => {
      document.querySelectorAll('.btn').forEach((b) => { if (/Skip tour/.test(b.textContent)) b.click(); });
      window.__HITL.setSpeed(0);
    });
    await clearDecisions(page);
    await clearCards(page);
    await page.evaluate(() => window.__HITL_UI.freezeToasts(true));
    const note = (text) => page.locator('.toasts .toast:not(.out), .dtoast', { hasText: text }).first();
    const isCut = (el) => el.evaluate((e) => e.classList.contains('cut'));
    const SHORT = 'Incident on Shippal (SEV4)';
    const LONG = 'A very long message from the office that will not fit on one line of a panel or a phone, so it has to open in full when somebody taps it.';
    for (const where of ['stack', 'panel']) {
      if (where === 'panel') await page.evaluate(() => window.__HITL_UI.openStaff(window.__HITL.state.staff[0].id));
      await wait(page, 500);
      await page.evaluate((t) => window.__HITL_UI.toast(t, 'bad'), `${SHORT} ${where}`);
      await wait(page, 600);
      const short = note(`${SHORT} ${where}`);
      if (!await short.count()) { fails.push(`${where}: the short notice never showed`); continue; }
      await shot(`notice-short-${where}`);
      if (await isCut(short)) fails.push(`${where}: a complete line says "more"`);
      await page.evaluate((t) => window.__HITL_UI.toast(t, 'bad'), `${where}: ${LONG}`);
      await wait(page, 600);
      const long = note(`${where}: A very long`);
      if (!await long.count()) { fails.push(`${where}: the long notice never showed`); continue; }
      const fits = () => long.evaluate((e) => { const tt = e.querySelector('.tt'); return tt.scrollWidth <= tt.clientWidth + 1; });
      if (!await fits()) {
        if (!await isCut(long)) fails.push(`${where}: a cut notice has no "more"`);
        else {
          await tap(long);
          await wait(page, 400);
          if (!await fits()) fails.push(`${where}: "more" did not open the notice`);
        }
      } else if (await isCut(long)) fails.push(`${where}: a notice that wraps in full says "more"`);
    }
    await page.keyboard.press('Escape');
    await wait(page, 400);
    await page.evaluate(() => { const H = window.__HITL; H.emit([{ type: 'incident', kind: 'credential_stuffing', productId: H.state.products.at(-1).id, severity: 3, caught: false }]); });
    await wait(page, 800);
    const incident = note('(SEV3)');
    if (!await incident.count()) fails.push('the incident notice never showed');
    else {
      // A cut one opens before it acts. A notice that takes no taps fails the tap, which is the finding.
      try { if (await isCut(incident)) await tap(incident); await tap(incident); } catch { /* reported below */ }
      await wait(page, 800);
      await shot('notice-incident-tapped');
      if (!await page.locator('.hitl .panel:visible').count()) fails.push('tapping the incident notice led nowhere');
    }
    await page.evaluate(() => window.__HITL_UI.freezeToasts(false));
    return { fails };
  },

  // A card that opens under a finger takes nothing from that press: no choice is lit, picked or taken. Both
  // a finger still down when the card comes up and one lifted just before it.
  async cardpress({ page, tap, touch, shot }) {
    const fails = [];
    const raise = (id) => page.evaluate(async (eventId) => {
      const { raiseDecision } = await import('/src/sim/events.js');
      const s = window.__HITL.state;
      s.pendingDecision = null; s.asks = [];
      const ctx = { state: s, rng: { next: () => 0.3, int: (a) => a, pick: (a) => a[0], chance: () => false }, emit: () => {} };
      try { return !!raiseDecision(ctx, eventId, null, { asked: true, quiet: true }); } catch { return false; }
    }, id);
    const drop = () => page.evaluate(() => { const s = window.__HITL.state; s.pendingDecision = null; s.asks = []; });
    const CHOICE = '.hud-card .hud-choice, .modal.decision .choice';
    const seen = () => page.evaluate((sel) => {
      const s = window.__HITL.state;
      return {
        open: !!s.pendingDecision,
        lit: [...document.querySelectorAll('.hud-choice.hud-on, .hud-choice[aria-pressed="true"]')].length,
        cards: [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().width).length,
      };
    }, CHOICE);
    await clearCards(page);
    let tried = 0;
    for (const id of ['founding_funding', 'mission_statement', 'four_day_week', 'senior_grumble']) {
      if (!await raise(id)) continue;
      await wait(page, 1200);
      const at = await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.getBoundingClientRect().width)[1]; if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(r.height / 2, 24)]; }, CHOICE);
      await drop();
      await wait(page, 600);
      if (!at) continue;
      tried++;
      // Down before the card, up after it.
      await touch('touchStart', [at]);
      await raise(id);
      await wait(page, 900);
      await touch('touchEnd', []);
      await wait(page, 500);
      let got = await seen();
      if (!got.open) fails.push(`${id}: a press that began before the card took a choice`);
      else if (got.lit) fails.push(`${id}: a press that began before the card lit a choice`);
      await shot(`cardpress-${id}`);
      await drop();
      await wait(page, 600);
      // Lifted just before the card.
      await page.touchscreen.tap(...at);
      await raise(id);
      await wait(page, 900);
      got = await seen();
      if (!got.open) fails.push(`${id}: a tap made before the card took a choice`);
      else if (got.lit) fails.push(`${id}: a tap made before the card left a choice lit`);
      // A press that begins on the open card still works.
      if (got.open) {
        await clearCards(page);
        await raise(id);
        await wait(page, 1200);
        await page.locator(CHOICE).nth(0).evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await tap(page.locator(CHOICE).nth(0));
        await wait(page, 500);
        const agree = page.locator('.hud-card .hud-agree:visible');
        if (await agree.count() && !await agree.isDisabled()) { await tap(agree); await wait(page, 500); }
        if ((await seen()).open) fails.push(`${id}: a tap on the open card did not answer it`);
      }
      await drop();
      await wait(page, 600);
    }
    if (!tried) fails.push('no card could be raised');
    return { fails };
  },

  async audio({ page, vp }) {
    await page.evaluate(() => { window.__strictAudio = true; });
    await page.touchscreen.tap(vp.width / 2, vp.height * 0.6); await wait(page, 600);
    const states = await page.evaluate(() => (window.__ctxs ?? []).map((c) => c.state));
    return { fails: states.includes('running') ? [] : [`audio still ${states.join(',') || 'not created'} after the first tap`] };
  },
};

// One fresh context per pair. Jobs take pairs in order; each pair's lines are printed once every
// pair before it has printed, so the output reads as a one-job run.
async function runPair(browser, { d, c }, log) {
  let g;
  try { g = await openGame(browser, d, log); } catch (e) {
    const r = { fails: [e.gameDidNotLoad ? `game didn't load, twice: ${e.message}` : `could not open the game: ${String(e.message ?? e).split('\n')[0]}`] };
    log(`FAIL  ${d.padEnd(15)} ${c.padEnd(10)} ${r.fails[0]}`);
    return { d, c, ...r };
  }
  const shot = (name) => g.page.screenshot({ path: `${outDir}/${d}-${name}.png` }).catch(() => {});
  let r;
  try { r = await CHECKS[c]({ ...g, shot }); } catch (e) { r = { fails: [`crashed: ${String(e.message ?? e).split('\n')[0]}`] }; }
  if (KNOWN[c]?.is(r.fails, g.missed)) r = { fails: [], known: KNOWN[c].issue };
  if (r.fails.length && g.missed.length) r.fails.push(`taps that failed: ${g.missed.join(', ')}`);
  for (const e of g.errors) r.fails.push(`console: ${e.slice(0, 160)}`);
  const verdict = r.fails.length ? 'FAIL' : r.known ? 'KNOWN' : 'pass';
  log(`${verdict.padEnd(5)} ${d.padEnd(15)} ${c.padEnd(10)} ${r.fails.join('; ') || (r.known ? `#${r.known}, not counted` : r.note) || ''}`);
  await g.ctx.close();
  return { d, c, ...r };
}

const work = [];
for (const d of deviceNames) for (const c of checks) {
  if (d === 'desktop' && TOUCH_ONLY.has(c)) continue;
  if ((c === 'fit' || c === 'needsyak') && d !== 'desktop') continue;
  if (pairs && !pairs.some((p) => p.d === d && p.c === c)) continue;
  work.push({ d, c });
}
// fit is a desktop check, so a run that names no devices adds the desktop one for it.
for (const c of ['needsyak', 'fit', 'nextskip', 'compare', 'costing', 'nextmenu', 'stillcards', 'notices']) if (checks.includes(c) && !deviceNames.includes('desktop') && !args.devices && !pairs) work.push({ d: 'desktop', c });
// The title's screens are tightest on the smallest sideways phone, so a default run adds it.
for (const c of ['founding', 'saves', 'score']) if (checks.includes(c) && !deviceNames.includes('iphone-se-land') && !args.devices && !pairs) work.push({ d: 'iphone-se-land', c });
const done = new Array(work.length), lines = work.map(() => []);
let next = 0, printed = 0;
const flush = () => { while (printed < work.length && done[printed]) { for (const l of lines[printed]) console.log(l); printed++; } };
try {
  await Promise.all(Array.from({ length: Math.min(jobs, work.length) }, async (_, w) => {
    const browser = await launch(w);
    while (next < work.length) {
      const i = next++;
      done[i] = await runPair(browser, work[i], (l) => lines[i].push(l));
      flush();
    }
  }));
} finally {
  await Promise.all(browsers.map((b) => b.close().catch(() => {})));
  await server.close();
}
results.push(...done.filter(Boolean));
const failed = results.filter((r) => r.fails.length);
const ran = (p) => results.some((r) => r.d === p.d && r.c === p.c);
writeFileSync(recordPath, JSON.stringify({ failed: [...previouslyFailed.filter((p) => !ran(p)), ...failed.map((r) => ({ d: r.d, c: r.c }))] }));
console.log(`phone-check: ${results.length - failed.length}/${results.length} passed; screenshots in ${outDir}`);
if (cacheKey && !failed.length && !results.some((r) => r.known) && results.length === work.length) recordGraphPass('phone-check', cacheKey, requestedFiles(requested));
process.exit(failed.length ? 1 : 0);
