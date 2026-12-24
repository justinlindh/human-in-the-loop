// The snapshot player: plays a saved state forward through the game's real loop and writes a clip
// and a per-frame log, so a candidate moment can be judged (or rejected) without hand-writing a loop.
//
//   node blender/checks/play.mjs --snapshot <path> | --moment '<find query>'
//        [--focus rack|hub|s3|staff:s3|item:<placed id or item id>|pos:x,z|js:<expr>] [--zoom 2]
//        [--weeks 12] [--max-seconds 120] [--until '<js over S>'] [--tail 3]
//        [--choose 'event_id=1,other=0'] [--default-choice 0] [--decision-hold 2]
//        [--out clip.mp4] [--log log.json] [--log-js '<js over S, R>'] [--every 1]
//        [--focus-yield] [--panels] [--ease-rate 4] [--keep-frames] [--size 1280x720] [--software] [--timeout 600]
//        [--query 'ui=next']   page parameters, as the game's address takes them
//
// The snapshot loads through the title screen's Continue path and the game's own loop runs on
// virtual time (loop-page.mjs), so decision freezes, spotlights and the UI behave as for a player.
// Each frame: decisions are answered (--choose per event id, else --default-choice, after
// --decision-hold seconds so the card shows), any other card that holds the game (a launch result, a
// letter, an announcement, the tutorial) is dismissed after the same hold (a letter by --default-choice's
// option, else its dismiss button, then Escape; one that stays ends the run, exit 2), and the camera follows
// --focus (re-aimed every frame, eased; a staff id follows that person, at --zoom; `hub` is the outage rack, else the first responder).
// It stops when --until (a predicate over the state S) has held and --tail seconds have passed, or
// after --weeks weeks or --max-seconds of game time. A game that ends stops the run too, except that
// once --until has held its --tail runs out, to film what plays after the end.
//
// Output: --out is an mp4 (every --every-th frame is recorded, 30 fps; the frames in <out>-frames/ are
// removed unless --keep-frames).
// --log is JSON, one row per frame: week, clock, decision, outage, camera, the focus's screen box,
// the people on screen with their boxes, with --panels the visible UI panels (element, first line of
// text, rect) as onscreen.mjs lists them, `dismissed` ({ card, clicked } or { card, key }) on a frame
// that dismissed a card, and anything --log-js returns (an object merged in). Boxes
// are pixels [left, top, width, height] on the canvas, as onscreen.mjs reports them.
// Exit codes: 0 done (and --until held, if given); 1 --until never held; 2 could not run, or a card held the game.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { glMode, holdRenderLock, launchChromium } from '../../scripts/lib/gl.js';
import { resolveTarget } from '../../scripts/events/load.js';
import { openLoopPage } from './loop-page.mjs';
import { PANELS_INSTALL } from './panels.js';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';

// Page JS: dismisses the topmost card holding the game. A letter takes --default-choice's option;
// another card its dismiss button (by its text), else its last button. A card that has had its click
// gets Escape on the next try. Returns the card's title and id, and what was clicked.
const DISMISS = ({ defaultChoice }) => {
  const vis = (el) => el.getClientRects().length > 0;
  const text = (el) => el.textContent.trim().replace(/\s+/g, ' ');
  const card = [...document.querySelectorAll('.modal, .announce, .coach')].filter(vis).at(-1) ?? null;
  const out = { id: null, card: null };
  if (card) {
    if (!card.dataset.playCard) card.dataset.playCard = String((window.__playCards = (window.__playCards ?? 0) + 1));
    out.id = card.dataset.playCard;
    out.card = text(card.querySelector('h2, h3') ?? card).slice(0, 80);
    const clicked = card.dataset.playClicked === '1';
    card.dataset.playClicked = '1';
    const btns = [...card.querySelectorAll('button')].filter((b) => vis(b) && !b.disabled);
    const opts = btns.filter((b) => b.classList.contains('mailopt'));
    const pick = clicked ? null : opts.length ? opts[Math.min(defaultChoice, opts.length - 1)]
      : btns.find((b) => /^(nice!|got it|onward|later|ok|okay|close|done|next|continue|see the decision)$/i.test(text(b))) ?? btns.at(-1);
    if (pick) { out.clicked = text(pick); pick.click(); return out; }
  }
  dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  return out;
};

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const fail = (msg) => { console.error(`play: ${msg}`); process.exit(2); };
const [W, H_PX] = String(opt('size', '1280x720')).split('x').map(Number);
const maxFrames = Math.round(Number(opt('max-seconds', 120)) * 30);
const maxWeeks = Number(opt('weeks', 12));
const tail = Math.round(Number(opt('tail', 3)) * 30);
const hold = Math.round(Number(opt('decision-hold', 2)) * 30);
const every = Math.max(1, Number(opt('every', 1)));
const choices = Object.fromEntries(String(opt('choose', '')).split(',').filter(Boolean).map((p) => p.split('=')));
// A bare `--default-choice` (the next token is another flag, or nothing) means option 0; anything
// else must be a whole number, so a stray word is refused rather than becoming NaN.
const dcRaw = opt('default-choice');
const defaultChoice = dcRaw === undefined || String(dcRaw).startsWith('--') ? 0 : Number(dcRaw);
if (!Number.isInteger(defaultChoice) || defaultChoice < 0) fail(`--default-choice takes an option number (0, 1, ...), got "${dcRaw}"`);
const until = opt('until');
const out = opt('out') ? resolve(opt('out')) : null;
for (const [k, args] of [['until', ['S']], ['log-js', ['S', 'R']]]) if (opt(k)) { try { new Function(...args, `return (${opt(k)});`); } catch (e) { fail(`--${k} is not a JS expression: ${e.message}`); } }

let file = opt('snapshot');
if (!file) {
  if (!opt('moment')) fail('give --snapshot <path> or --moment <find query>');
  try { file = resolveTarget({ event: `${opt('moment')} --pre` }).file; } catch (e) { fail(e.message); }
}
if (!existsSync(file)) fail(`no snapshot at ${file}`);

holdRenderLock(glMode({ argv }));
const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const { browser } = await launchChromium(chromium, { mode: glMode({ argv }), label: 'play' });
let code = 0;
try {
  const { page, errors } = await openLoopPage(browser, server.resolvedUrls.local[0], file, { width: W, height: H_PX, query: opt('query') });
  const started = await page.evaluate(({ focus, zoom }) => {
    const H = window.__HITL, R = window.__hitlRender;
    const r = H.controls.continueGame();
    if (!r.ok) return { error: `continueGame: ${JSON.stringify(r)}` };
    H.setSpeed?.(1);
    window.__play = { focus, zoom };
    return { week: H.state.week };
  }, { focus: opt('focus') ?? null, zoom: Number(opt('zoom', 2)) });
  if (started.error) fail(started.error);
  await page.evaluate(PANELS_INSTALL);
  if (out) { rmSync(`${out}-frames`, { recursive: true, force: true }); mkdirSync(`${out}-frames`, { recursive: true }); }

  const log = [];
  let recorded = 0, untilAt = null, frame = 0, decisionFor = 0, reason = 'max-seconds';
  const navigatedTo = [];
  const dismissed = [];
  let busyFor = 0, tries = 0, lastCard = null;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navigatedTo.push(f.url().replace(/^https?:\/\/[^/]+/, '') || '/'); });
  const startWeek = started.week;
  for (; frame < maxFrames; frame++) {
    const row = await page.evaluate(({ frame, choices, defaultChoice, hold, decisionFor, until, logJs, recording, yieldFocus, rate, wantPanels }) => {
      const H = window.__HITL, R = window.__hitlRender, S = H.state, THREE = R.THREE;
      window.__frame(1);
      // The camera: a staff id follows that person; other targets are a point eased onto now and then.
      const spec = window.__play.focus, zoom = window.__play.zoom;
      const staffPos = (id) => { let p = null; R.scene.traverse((o) => { if (o.userData.staffId === id) p = o.parent.getWorldPosition(new THREE.Vector3()); }); return p; };
      const point = () => {
        const responders = S.outage?.responderIds ?? [];
        if (!spec) return null;
        if (/^(staff:)?s\d+$/.test(spec)) { const id = spec.replace('staff:', ''); const p = staffPos(id); return { staff: id, p }; }
        if (spec === 'rack') { const q = R.office.current?.dyn.racks[0]?.position; return q ? { p: q } : null; }
        if (spec === 'hub') {
          const q = R.office.current?.dyn.racks[0]?.position;
          if (q && S.outage) return { p: q };
          return responders[0] ? { staff: responders[0], p: staffPos(responders[0]) } : null;
        }
        if (spec.startsWith('item:')) { const id = spec.slice(5); const e = R.office.placed.get(id) ?? [...R.office.placed.values()].find((x) => x.itemId === id); return e?.target ? { p: e.target } : null; }
        if (spec.startsWith('pos:')) { const [x, z] = spec.slice(4).split(',').map(Number); return { p: { x, z } }; }
        if (spec.startsWith('js:')) { const v = new Function('S', 'R', `return (${spec.slice(3)});`)(S, R); return typeof v === 'string' ? { staff: v, p: staffPos(v) } : v ? { p: { x: v[0], z: v[1] } } : null; }
        return null;
      };
      const target = point();
      // The first frame cuts onto the target; after that the camera is re-aimed every frame with
      // R.easeTo, so the game's own per-frame camera never gets a stretch to itself. While a spotlight
      // moment plays --focus-yield leaves the moment's own camera alone, and the aim resumes the frame it
      // ends; without it the aim holds through spotlights too.
      if (target?.p && (frame === 0 || !(yieldFocus && R.spotlight?.()))) {
        if (frame === 0) R.focusAt(target.p.x, target.p.z, zoom); else R.easeTo(target.p.x, target.p.z, zoom, rate);
      }
      // Decisions: the card shows for `hold` frames, then the chosen option is taken.
      let answered = null, held = decisionFor;
      if (S.pendingDecision) {
        held++;
        if (held >= hold) { const id = S.pendingDecision.eventId; const c = Number(choices[id] ?? defaultChoice); H.dispatch({ type: 'resolveDecision', choice: c }); answered = { id, choice: c }; held = 0; }
      } else held = 0;
      const canvas = document.querySelector('canvas'), cr = canvas.getBoundingClientRect();
      const box = (v3) => { const p = v3.clone().project(R.camera); return [Math.round(((p.x + 1) / 2) * cr.width), Math.round(((1 - p.y) / 2) * cr.height)]; };
      const boxOf = (obj) => {
        const b = new THREE.Box3().setFromObject(obj);
        if (b.isEmpty()) return null;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < 8; i++) { const [x, y] = box(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        return x1 > 0 && y1 > 0 && x0 < cr.width && y0 < cr.height ? [x0, y0, x1 - x0, y1 - y0] : null;
      };
      let people = null;
      if (recording) {
        people = [];
        R.scene.traverse((c) => { if (c.name === 'character' && c.visible) { let id = null; c.traverse((x) => { if (x.userData.staffId !== undefined) id = x.userData.staffId; }); const b = boxOf(c); if (b) people.push({ id: id ?? 'extra', rect: b.map(Math.round) }); } });
      }
      // The visible UI panels, as onscreen.mjs lists them (blender/checks/panels.js), read as they are.
      const panels = wantPanels ? window.__listPanels(false) : null;
      const at = target?.p ? (() => { const v = new THREE.Vector3(target.p.x, target.p.y ?? 0.4, target.p.z); const [x, y] = box(v); return [x, y]; })() : null;
      const clock = H.clock;
      const o = S.outage;
      let extra = {};
      if (logJs) { try { extra = new Function('S', 'R', `return (${logJs});`)(S, R) ?? {}; } catch (e) { extra = { logJsError: e.message }; } }
      let stop = false;
      if (until) { try { stop = !!new Function('S', `return (${until});`)(S); } catch { stop = false; } }
      return {
        row: {
          f: frame, week: S.week, decision: S.pendingDecision?.eventId ?? null, answered,
          outage: o ? { kind: o.kind, weeks: o.weeks, eta: o.etaWeeks ?? null, responders: o.responderIds ?? [] } : null,
          clock: { frozen: clock.frozen ?? null, spotlight: clock.spotlight ? `${clock.spotlight.kind ?? ''} ${clock.spotlight.key ?? ''}`.trim() : null, busy: clock.busy ?? null },
          camera: { zoom: +R.view().zoom.toFixed(2) }, focus: at, people, ...(panels ? { panels } : {}), ...extra,
        },
        // The end screen holds the clock and stays: nothing on it is dismissed.
        held, stop, busy: !!clock.busy && !S.pendingDecision && !S.gameOver, gameOver: !!S.gameOver,
      };
    }, { frame, choices, defaultChoice, hold, decisionFor, until, logJs: opt('log-js') ?? null, recording: !!opt('log'), yieldFocus: argv.includes('--focus-yield'), rate: Number(opt('ease-rate', 4)), wantPanels: argv.includes('--panels') })
      // The page navigating mid-frame (a reload, the title screen) destroys the context the frame ran in:
      // stop there, keep the log so far and say where it went.
      .catch((e) => { if (!/Execution context was destroyed|navigation|Target (page, context or browser )?has been closed/i.test(e.message)) throw e; return { navigated: true }; });
    if (row.navigated) {
      const prev = log[log.length - 1];
      await page.waitForLoadState('commit', { timeout: 2000 }).catch(() => {});
      const now = (navigatedTo.at(-1) ?? page.url().replace(/^https?:\/\/[^/]+/, '')) || '/';
      reason = `page navigated at frame ${frame} to ${now}${prev ? ` (the frame before: week ${prev.week}${prev.decision ? `, decision ${prev.decision}` : ''})` : ''}`;
      code = 2; break;
    }
    decisionFor = row.held;
    log.push(row.row);
    // A card the UI holds the game on shows for --decision-hold, then is dismissed as a player would.
    if (!row.busy) { busyFor = 0; tries = 0; } else if (++busyFor >= hold) {
      // A failed evaluate is the page navigating, which the next frame reports.
      const d = await page.evaluate(DISMISS, { defaultChoice }).catch(() => null);
      if (d) {
        if (d.id !== lastCard) { lastCard = d.id; tries = 0; }
        if (++tries > 2) {
          reason = `held at frame ${frame} (week ${row.row.week}) by ${d.card ? `"${d.card}"` : 'something that is not a card'}: neither a button nor Escape dismissed it`;
          code = 2; break;
        }
        const what = d.clicked !== undefined ? { card: d.card, clicked: d.clicked } : { card: d.card, key: 'Escape' };
        row.row.dismissed = what;
        dismissed.push(`${d.card ?? 'hold'} -> ${what.clicked ?? 'Escape'}`);
        busyFor = 0;
      }
    }
    if (out && frame % every === 0) { await page.screenshot({ path: `${out}-frames/${String(recorded++).padStart(5, '0')}.png` }); }
    if (row.stop && untilAt === null) untilAt = frame;
    if (untilAt !== null && frame - untilAt >= tail) { reason = 'until'; break; }
    // The end of the game stops the run, unless --until has held: its tail runs out first.
    if (row.gameOver && untilAt === null) { reason = 'game over'; break; }
    if (row.row.week - startWeek >= maxWeeks && untilAt === null) { reason = 'weeks'; break; }
  }
  if (out && recorded) {
    mkdirSync(dirname(out), { recursive: true });
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(30 / every), '-i', `${out}-frames/%05d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', out], { encoding: 'utf8' });
    if (r.status !== 0) { console.error(`play: ffmpeg failed: ${r.stderr}`); code = 2; }
    else if (!argv.includes('--keep-frames')) rmSync(`${out}-frames`, { recursive: true, force: true });
  }
  if (opt('log')) writeFileSync(opt('log'), JSON.stringify(log, null, 1));
  const last = log[log.length - 1];
  const answered = log.filter((r) => r.answered).map((r) => `${r.answered.id}=${r.answered.choice}`);
  console.log(`PLAY ${reason}: ${frame + 1} frames (${((frame + 1) / 30).toFixed(1)} s), week ${startWeek} to ${last?.week ?? startWeek}${answered.length ? `, decisions ${answered.join(', ')}` : ''}${dismissed.length ? `, dismissed ${dismissed.join('; ')}` : ''}${until ? `, --until ${untilAt === null ? 'never held' : `held at frame ${untilAt}`}` : ''}${out ? `, ${recorded} frames -> ${out}` : ''}`);
  if (until && untilAt === null && code === 0) code = 1;
  if (errors.length) { console.error(`play: page errors: ${errors.slice(0, 3).join('; ')}`); code = code || 2; }
} finally {
  await browser.close().catch(() => {});
  await server.close();
}
process.exit(code);
