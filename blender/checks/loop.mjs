// Decision moments through the real game loop: a check that main.js's own frame loop, UI and decision
// handling (not the harness's direct stepping) let a staged moment play while its decision is open.
//
//   node blender/checks/loop.mjs [--moments 'first_user_test; open_plan_office --seed 3; hearing_summons --seed 1']
//                                [--seconds 30] [--jobs 4] [--gpu | --software]
//
// Each moment is an indexed decision (scripts/events). The page loads the state just before the tick
// that raised it (its preTick snapshot) through the title screen's Continue path
// (controls.continueGame), in a normal page: no ?snap, the full UI. The game's own loop then ticks
// into the decision, raising it and its card as in play. The page runs on virtual time: requestAnimationFrame, timers, performance.now and Date.now
// are driven from here one frame (1/30 s) at a time, and Math.random is seeded, so main.js's frame()
// runs as it does for a player, decision freeze included. Medium quality: at Low, moments are an
// emote by design. The check fails a moment when, over
// --seconds with its decision still open, nobody takes the moment or its actors do not move. The
// window is long enough for someone called from across the office (the letter's reader walking in
// from the door) and ends 2 s after an actor has moved, so a moment that starts at once costs no more. Pick
// decisions whose moment plays while the decision is open (the visitor, the hammer fetch, the
// letter); some moments play only once the choice is made.
//
// A query 'party:<decision>' picks the first indexed <decision> raised in the same week as a launch
// or award, whose company party poses everyone the moment could take just as the game freezes.
// Which week that is depends on the sim, so it is looked up in the index this run uses; with none,
// the case is skipped and says so.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { glMode, holdRenderLock, launchChromium } from '../../scripts/lib/gl.js';
import { resolveTarget, ensureIndex, snapshotEntries } from '../../scripts/events/load.js';
import * as indexPlay from '../../scripts/events/play.js';
// An older checkout's index has no pin to match.
const pinIndexPacing = (page) => indexPlay.pinIndexPacing?.(page);
import { simHash, indexDir, readIndex } from '../../scripts/events/lib.js';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmtTrace, fmtActor, ACTOR_JS } from './diag.mjs';
import { runCases } from './loop-run.mjs';
import { graphBase, graphPassedAt, recordGraphPass, requestedFiles } from './cache.mjs';

const argv = process.argv.slice(2);
// --k value or --k=value.
const opt = (k, d) => {
  const joined = argv.find((a) => a.startsWith(`--${k}=`));
  if (joined !== undefined) return joined.slice(k.length + 3);
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const queries = opt('moments', 'first_user_test; open_plan_office --seed 3; hearing_summons --seed 1; party:coffee_machine_broke').split(';').map((q) => q.trim()).filter(Boolean);
const seconds = Number(opt('seconds', 30));
const MOVE_M = 0.3;
// The state before the tick of the first moment in seed 1's balanced run that matches a find.js
// --where predicate: the index keeps no snapshot of a moment with no decision, such as a launch.
// It runs beside the other checks' page loads, so it must not block this process's dev server.
async function scannedTarget(where) {
  const args = [fileURLToPath(new URL('../../scripts/events/find.js', import.meta.url)), '--where', where, '--bot', 'balanced', '--seed', '1', '--limit', '1', '--json'];
  // A check does not wait in line for the machine's game pool.
  const r = await new Promise((done) => execFile(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 25, env: { ...process.env, HITL_GAME_POOL: 'off' } },(error, stdout, stderr) => done({ status: error ? error.code : 0, stdout, stderr, error })));
  if (r.status !== 0 && r.status !== 1) throw new Error(`find.js: ${(r.stderr || r.stdout || r.error?.message || '').trim().slice(0, 200)}`);
  const [row] = JSON.parse(r.stdout || '[]');
  return row ? { file: row.snapshotFile, row } : null;
}
// The render lock sets HITL_GPU_SHORT=1 when the card only has room for one browser.
const jobs = Number(opt('jobs', process.env.HITL_GPU_SHORT === '1' ? 1 : 4));
if (!Number.isInteger(jobs) || jobs < 1) { console.error(`loop: --jobs wants a whole number of at least 1, not ${opt('jobs')}`); process.exit(2); }

import { SHIM, waitForBoot } from './loop-page.mjs';

// A clean pass is recorded with every file its pages requested and its own import graph; a rerun with
// the same flags and sim (the indexed snapshots come from it) skips while all of those are unchanged.
// --jobs only spreads the work, so it is left out of the key.
const keyArgs = argv.filter((a, i) => a !== '--jobs' && !a.startsWith('--jobs=') && argv[i - 1] !== '--jobs').join(' ');
const cacheKey = graphBase('loop', `${keyArgs}\nsim ${simHash()}`);
const passedAt = graphPassedAt('loop', cacheKey);
if (passedAt) {
  console.log(`loop: inputs unchanged since ${passedAt}, skipped`);
  process.exit(0);
}
const requested = new Set();

const mode = glMode({ argv });
holdRenderLock(mode);
// Before the server: building blocks this process, and a page load it serves would time out.
ensureIndex();
const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
// Each check plays in its own page (its own browser context, so its own localStorage and seeded
// clock), --jobs at a time, each job in a Chromium of its own: pages in one browser share its GPU
// process, so their frames would queue behind each other. A check's lines print in the checks'
// order once it is done.
const browsers = [];
const checks = [];
let failed = 0;
try {
  for (let query of queries) checks.push(async (log, browser) => {
    let failed = 0;
    if (query.startsWith('party:')) {
      const id = query.slice(6), rows = readIndex(simHash())?.rows ?? [];
      const key = (r) => `${r.seed}|${r.bot}|${r.week}`;
      const party = new Set(rows.filter((r) => r.type === 'party').map(key));
      const hit = rows.find((r) => r.type === 'decision' && r.id === id && r.preTick && party.has(key(r)));
      if (!hit) { log(`LOOP skip ${query}: no ${id} in a week with a company party in this index`); return 0; }
      query = `${id} --seed ${hit.seed} --bot ${hit.bot} --weeks ${hit.week}-${hit.week}`;
    }
    // The state just before the tick that raises the decision, so the game's own tick raises it.
    let target;
    try { target = resolveTarget({ event: `${query} --pre` }); } catch (e) { log(`LOOP FAIL ${query}: ${e.message}`); return 1; }
    const row = target.row;
    if (!row?.preTick) { log(`LOOP FAIL ${query}: no indexed moment with a pre-tick snapshot`); return 1; }
    target.file = join(indexDir(simHash()), 'snapshots', row.preTick);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(SHIM);
    await page.addInitScript((list) => { for (const [k, v] of list) localStorage.setItem(k, v); }, await snapshotEntries(target.file));
    await page.goto(`${base}?quality=medium`, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page);
    await pinIndexPacing(page);
    const res = await page.evaluate(({ seconds, moveM }) => {
      const H = window.__HITL, R = window.__hitlRender;
      if (R.trace) R.trace.on = true;
      const loaded = H.controls.continueGame();
      if (!loaded.ok) return { error: `continueGame: ${JSON.stringify(loaded)}` };
      H.setSpeed?.(1);
      const S = () => H.state;
      const where = () => { const out = new Map(); R.scene.traverse((o) => { if (o.userData.staffId !== undefined) out.set(o.userData.staffId, o.parent.getWorldPosition(new o.parent.position.constructor())); }); return out; };
      // Play on until the game ticks into the decision (a week is a few seconds at speed 1).
      let waited = 0;
      for (; waited < 120 * 30 && !S().pendingDecision; waited++) window.__frame(1);
      const eventId = S().pendingDecision?.eventId ?? null;
      const actors = new Map();
      let frozen = 0, frames = 0;
      let movedAt = null;
      for (let f = 0; f < seconds * 30 && S().pendingDecision; f++) {
        if (movedAt !== null && f - movedAt >= 60) break;
        window.__frame(1);
        frames++;
        if (H.clock.frozen) frozen++;
        const at = where();
        for (const [id, what] of R.moments?.active ?? []) {
          const p = at.get(id);
          if (!p) continue;
          const a = actors.get(id) ?? { what, first: p.clone(), far: 0 };
          a.far = Math.max(a.far, a.first.distanceTo(p));
          actors.set(id, a);
          if (a.far >= moveM && movedAt === null) movedAt = f;
        }
      }
      return { eventId, subject: S().pendingDecision?.subjectId ?? S().pendingDecision?.stage?.staffId ?? null, trace: R.trace?.lines(20) ?? [], waited: +(waited / 30).toFixed(1), open: !!S().pendingDecision, frames, frozen, actors: [...actors].map(([id, a]) => ({ id, moment: a.what, moved: +a.far.toFixed(2) })) };
    }, { seconds, moveM: MOVE_M });
    const label = `${row?.id ?? query} (seed ${row?.seed} ${row?.bot} week ${row?.week})`;
    if (res.error) { failed++; log(`LOOP FAIL ${label}: ${res.error}`); }
    else {
      const moved = res.actors.filter((a) => a.moved >= MOVE_M);
      const pass = res.eventId && res.actors.length > 0 && moved.length > 0;
      if (!pass) failed++;
      if (!pass) {
        // Who should have taken it, and the last of the ownership trace.
        const ids = [...new Set([res.subject, ...res.actors.map((a) => a.id)].filter((x) => x != null))];
        const detail = ids.length ? await page.evaluate(`(${ACTOR_JS})(${JSON.stringify(ids)})`) : [];
        res.detail = [...detail.map((a) => `  actor ${fmtActor(a)}`), ...res.trace.map((l) => `  trace ${fmtTrace(l)}`)];
      }
      log(`LOOP ${pass ? 'ok  ' : 'FAIL'} ${label}: decision ${res.eventId ?? 'none'} raised after ${res.waited} s, open ${res.frames} frames (${res.frozen} with the game frozen); ${res.actors.length ? res.actors.map((a) => `${a.id} ${a.moment} moved ${a.moved} m`).join(', ') : 'nobody took the moment'}`);
      for (const l of res.detail ?? []) log(l);
    }
    if (errors.length) { failed++; log(`page errors: ${errors.slice(0, 3).join('; ')}`); }
    await page.close();
    return failed;
  });
  // Spotlight hold (main.js): while the renderer reports a spotlight moment, no week passes but the
  // office keeps rendering; once it ends the weeks resume. A moment holds the clock for
  // B.attention.momentCap seconds at most (less when its
  // expectedSeconds is short), one moment per B.attention.momentWindow holds it, and music night
  // never does. The renderer's spotlight() is stood in for here, so the hold is checked on its own.
  if (!argv.includes('--no-spotlight')) checks.push(async (log, browser) => {
    let failed = 0;
    const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
    const errors = [];
    const warnings = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
    await page.addInitScript(SHIM);
    await page.goto(`${base}?seed=1&quality=low`, { waitUntil: 'load', timeout: 90000 });
    await waitForBoot(page, { playing: true });
    const r = await page.evaluate(async () => {
      const H = window.__HITL, R = window.__hitlRender, S = () => H.state;
      const { B } = await import('/src/sim/balance.js');
      const cap = B.attention.momentCap, momentWindow = B.attention.momentWindow;
      const attention = H.controls.attention;
      if (!attention) return { error: 'askQueue is off, and these cases expect it' };
      H.setSpeed?.(1);
      const clear = () => { for (let i = 0; i < 40 && S().pendingDecision; i++) { H.dispatch({ type: 'resolveDecision', choice: 0 }); window.__frame(1); } };
      // Frames per week at speed 1, measured on this page.
      clear();
      const w0 = S().week;
      let f = 0;
      while (S().week === w0 && f < 30 * 60) { window.__frame(1); clear(); f++; }
      const perWeek = f;
      // Long enough for the weeks to be seen to move.
      const resume = 3 * perWeek / 30;
      // `answer` resolves any card as it comes up, so a card can't be what keeps the weeks still.
      const run = (seconds, { answer = false } = {}) => {
        const asked = Math.round(seconds * 30), w = S().week, fr = H.clock.frames;
        let spot = 0, frozen = 0;
        for (let i = 0; i < asked; i++) { window.__frame(1); if (answer) clear(); if (H.clock.spotlight) spot++; if (H.clock.frozen) frozen++; }
        return { weeks: S().week - w, frames: H.clock.frames - fr, asked, spot, frozen };
      };
      const had = Object.getOwnPropertyDescriptor(R, 'spotlight');
      const none = () => { R.spotlight = () => null; clear(); };
      const show = (key, more = {}) => { R.spotlight = () => ({ kind: 'check', key, since: 0, ...more }); };
      // The next moment may hold the clock: a whole moment window of play has passed.
      const openWindow = () => attention.tick(momentWindow);
      const fresh = (key, more) => { none(); openWindow(); show(key, more); };

      fresh('hold-1');
      const held = run(cap - 2);
      none();
      const after = run(resume);
      // A spotlight under an open card for longer than the cap: the time the card holds the clock
      // doesn't count, so once the card resolves the spotlight still holds it.
      let seek = 0;
      while (!S().pendingDecision && seek < 60 * perWeek) { window.__frame(1); seek++; }
      const card = { found: !!S().pendingDecision, event: S().pendingDecision?.eventId ?? null };
      if (card.found) {
        openWindow();
        show('card-1');
        for (let i = 0; i < (cap + 5) * 30 && S().pendingDecision; i++) window.__frame(1);
        card.stillOpen = !!S().pendingDecision;
        H.dispatch({ type: 'resolveDecision', choice: 0 });
        card.afterCard = run(cap - 2);
      }
      // A spotlight that holds up to `limit` seconds and is let go past it.
      const capped = (key, limit, more) => { fresh(key, more); return { limit, before: run(limit - 1), past: run(1 + resume, { answer: true }) }; };
      // One that never ends, one that says it is short, and one whose expectedSeconds is wrong
      // (milliseconds by mistake).
      const stuck = capped('stuck-1', cap);
      const brief = capped('short-1', Math.min(4 * 1.25 + 10, cap), { expectedSeconds: 4 });
      const ms = capped('ms-1', cap, { expectedSeconds: 90000 });
      // A second moment inside the window plays without holding the clock, and so does music night.
      fresh('first-1');
      const first = run(2);
      none();
      show('second-1');
      const second = run(resume, { answer: true });
      fresh('night-1', { kind: 'music_night' });
      const night = run(resume, { answer: true });
      if (had) Object.defineProperty(R, 'spotlight', had); else delete R.spotlight;
      return { cap, momentWindow, perWeek, held, after, card, stuck, brief, ms, first, second, night };
    });
    const warnedAt = (key, limit) => warnings.some((w) => w.includes(`${key} held the clock over ${limit}s`));
    const warnedAbout = (key) => warnings.some((w) => w.includes(`${key} held the clock`));
    const msClamp = warnings.some((w) => /spotlight .*ms-1 expects 90000s; holding the clock 180s at most/.test(w));
    const letGo = (name, key, x) => [x.before.weeks === 0 && x.before.spot === x.before.asked && x.past.weeks >= 1 && warnedAt(key, x.limit),
      `${name} held ${x.limit - 1} s (${x.before.weeks} weeks, spotlight on ${x.before.spot} of ${x.before.asked} frames) and was let go at ${x.limit} s (${warnedAt(key, x.limit) ? 'logged' : 'no such warning'}; ${x.past.weeks} weeks after)`];
    const c = r.card;
    const checks = r.error ? [[false, r.error]] : [
      [r.held.weeks === 0, `no week passed in ${r.held.frames} frames of a spotlight (${(r.held.asked / r.perWeek).toFixed(1)} weeks' worth)`],
      [r.held.frames === r.held.asked && r.held.frozen === 0, `the office kept rendering, unfrozen (${r.held.frozen} frozen frames)`],
      [r.held.spot === r.held.asked, `clock.spotlight reported it on every frame (${r.held.spot} of ${r.held.asked})`],
      [r.after.weeks >= 2, `the weeks resumed after it ended (${r.after.weeks} in 3 weeks' time)`],
      [c.found && c.stillOpen && !warnedAbout('card-1') && c.afterCard?.weeks === 0 && c.afterCard?.spot === c.afterCard?.asked,
        c.found ? `a spotlight under the ${c.event} card for ${r.cap + 5} s still held the clock after the card resolved (${c.afterCard?.weeks} weeks, spotlight on ${c.afterCard?.spot} of ${c.afterCard?.asked} frames${warnedAbout('card-1') ? ', but it was let go' : ''})` : 'no decision card came up to hold a spotlight under'],
      letGo('one that never ends', 'stuck-1', r.stuck),
      letGo('one expecting 4 s', 'short-1', r.brief),
      letGo('one expecting 90000 s', 'ms-1', r.ms),
      [msClamp, `its expectedSeconds was clamped, with a warning (${msClamp ? 'logged' : 'missing'})`],
      [r.first.spot === r.first.asked && r.second.spot === 0 && r.second.weeks >= 1,
        `a second moment inside the ${r.momentWindow} s window did not hold the clock (spotlight on ${r.second.spot} frames, ${r.second.weeks} weeks)`],
      [r.night.spot === 0 && r.night.weeks >= 1, `music night did not hold the clock (spotlight on ${r.night.spot} frames, ${r.night.weeks} weeks)`],
    ];
    const pass = checks.every(([ok]) => ok) && !errors.length;
    if (!pass) failed++;
    log(`LOOP ${pass ? 'ok  ' : 'FAIL'} spotlight hold: ${checks.map(([ok, text]) => `${ok ? '' : 'NOT: '}${text}`).join('; ')}`);
    if (errors.length) log(`page errors: ${errors.slice(0, 3).join('; ')}`);
    await page.close();
    return failed;
  });
  // Real spotlights, through the real game loop: the week before the event is loaded and the game
  // ticks into its card. A card holding the clock hides the spotlight's own hold, so each case that
  // checks the hold has the card answered and the moment holding the clock alone:
  // - the printer (answered with the choice that stages the smash) holds to its end, or is let go
  //   only at B.attention.momentCap seconds. While a camera swoop films it (spotlight().holds) the
  //   clock stays held past that cap, and must be let go as the swoop ends;
  // - a moment too short to reach that cap runs under a cap lowered in the page (`capAt`) and must
  //   be let go at it;
  // - a scene filmed all through (`filmed` names the B.pacing switch that makes it one) must hold to its
  //   end whatever the cap, for no longer than the scene lasts; with the switch off it is let go at the cap;
  // - the company's first launch (`noCard`: nothing to answer) holds to its end with no card open over
  //   it, and the cards it leads to come after.
  // No week passes while a moment holds the clock, and the weeks resume after. The Skip and 4x cases
  // leave the card open: they check that skipping lets go of the hold and stages the visitor once. A scene
  // filmed all through is filmed once more after the answer, to show what it did, and never before it.
  if (!argv.includes('--no-spotlight')) for (const scene of [
    { query: 'printer_jam --stage floor --choice 0', event: 'printer_jam', kind: 'printer_jam', resolve: true },
    { where: "e.type === 'launch' && s.officeStage === 0", event: 'launch', kind: 'launch', noCard: true },
    { query: 'hearing_summons --seed 1', event: 'hearing_summons', kind: 'letter', capAt: 3 },
    { query: 'coffee_machine_broke', event: 'coffee_machine_broke', kind: 'fumes', capAt: 3 },
    { query: 'first_user_test', event: 'first_user_test', kind: 'first_user_test', capAt: 3, filmed: 'firstTest' },
    { query: 'efficiency_consultants', event: 'efficiency_consultants', kind: 'efficiency_consultants', capAt: 3 },
    { query: 'first_user_test', event: 'first_user_test', kind: 'first_user_test', skip: true, filmed: 'firstTest' },
    { query: 'efficiency_consultants', event: 'efficiency_consultants', kind: 'efficiency_consultants', fast: true },
  ]) checks.push(async (log, browser) => {
    let failed = 0;
    let target = null, why = '';
    const skipping = !!(scene.skip || scene.fast);
    const name = `real spotlight${scene.skip ? ' skipped' : scene.fast ? ' at 4x' : ''}`;
    try {
      target = scene.where ? await scannedTarget(scene.where) :resolveTarget({ event: `${scene.query} --pre` });
      if (scene.where) { if (!target) why = `no run matches ${scene.where}`; }
      else if (!target.row?.preTick) { why = 'no pre-tick snapshot'; target = null; }
      else target.file = join(indexDir(simHash()), 'snapshots', target.row.preTick);
    } catch (e) { why = e.message; }
    if (!target) { failed++; log(`LOOP FAIL ${name} (${scene.kind}): ${why}`); }
    else {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      const errors = [], warnings = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
      await page.addInitScript(SHIM);
      await page.addInitScript((list) => { for (const [k, v] of list) localStorage.setItem(k, v); }, await snapshotEntries(target.file));
      await page.goto(`${base}?quality=medium`, { waitUntil: 'load', timeout: 90000 });
      await waitForBoot(page);
      await pinIndexPacing(page);
      const r = await page.evaluate(async (scene) => {
        const H = window.__HITL, R = window.__hitlRender, S = () => H.state;
        const { B } = await import('/src/sim/balance.js');
        const cap = scene.capAt ?? B.attention.momentCap;
        const whole = !!(scene.filmed && B.pacing[scene.filmed]);
        let starts = 0;
        addEventListener('hitl:moment', (e) => { if (e.detail.phase === 'start' && e.detail.key === scene.event) starts++; });
        const loaded = H.controls.continueGame();
        if (!loaded.ok) return { error: `continueGame: ${JSON.stringify(loaded)}` };
        H.setSpeed?.(1);
        if (scene.capAt) {
          // The game's attention clock is handed out only while the ask queue is on, which the index
          // pin has off.
          const queue = B.pacing.askQueue;
          B.pacing.askQueue = true;
          const attention = H.controls.attention;
          B.pacing.askQueue = queue;
          if (!attention?.config) return { error: 'no attention clock to lower the cap on (controls.attention)' };
          attention.config.momentCap = scene.capAt;
        }
        let f = 0;
        const up = () => (scene.noCard ? R.spotlight?.()?.kind === scene.kind : S().pendingDecision?.eventId === scene.event);
        for (; f < 120 * 30 && !up(); f++) window.__frame(1);
        if (!up()) return { error: `${scene.event} never came up` };
        if (scene.resolve) H.dispatch({ type: 'resolveDecision', choice: 0 });
        // Frame by frame: is a spotlight up, and what week is it.
        // `held` is how long the clock has been held for it alone, null while nothing holds it.
        // `filmed` is whether a camera swoop holds the clock whatever the cap says.
        const on = [], weeks = [], held = [], filmed = [];
        const skipping = !!(scene.skip || scene.fast);
        let skippedAt = -1, answeredAt = -1, upFor = 0, covered = 0;
        const keys = new Map();   // each spotlight's key -> the frame it came up
        // Once the spotlight is over and a week has passed, a few more frames settle it and the watch ends.
        let ended = -1, resumedAt = -1;
        for (let i = 0; i < 90 * 30; i++) {
          // The Skip and 4x cases count staged visitors, so they watch 30 s past the resume for a late duplicate.
          if (resumedAt >= 0 && i - resumedAt >= (skipping ? 900 : 15)) break;
          window.__frame(1);
          const sp = R.spotlight?.();
          const hold = H.clock.spotlight;
          on.push(sp ? sp.kind : null); weeks.push(S().week); held.push(hold?.kind === scene.kind ? hold.heldFor : null); filmed.push(!!sp?.holds);
          if (ended < 0 && !sp && on.includes(scene.kind)) ended = i;
          if (ended >= 0 && resumedAt < 0 && S().week > weeks[ended - 1]) resumedAt = i;
          if (sp?.kind === scene.kind) {
            if (!keys.has(sp.key)) keys.set(sp.key, i);
            upFor++;
            if (H.clock.busy) covered++;
            if (skippedAt < 0 && (scene.skip || scene.fast)) {
              skippedAt = i;
              if (scene.fast) H.setSpeed(4);
              else document.querySelector('.mcap-skip').click();
            }
          }
          // Answered: at once for the printer (its choice stages the moment), a second into the
          // spotlight under a lowered cap, and for a skipped one 3 s after the skip.
          const answer = scene.resolve || (scene.capAt ? upFor >= 30 : skippedAt >= 0 && !sp && i > skippedAt + 90);
          if (S().pendingDecision && answer) {
            if (answeredAt < 0 && S().pendingDecision.eventId === scene.event) answeredAt = i;
            H.dispatch({ type: 'resolveDecision', choice: 0 });
          }
          // The cards that follow it, closed one by one. Escape closes both the results card and an unlock.
          if (scene.noCard && ended >= 0 && (i - ended) % 30 === 29) {
            if (S().pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 });
            else if (H.clock.busy) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
        }
        const start = on.findIndex((k) => k === scene.kind);
        const end = start < 0 ? -1 : on.indexOf(null, start);
        // The hold starts the step after the renderer first reports the spotlight.
        let heldFrames = 0, aloneFrames = 0, weeksHeld = 0, droppedAt = -1;
        for (let i = 0; i < held.length; i++) {
          if (held[i] === null) continue;
          heldFrames++;
          if (i > 0 && held[i - 1] !== null) {
            if (held[i] > held[i - 1]) aloneFrames++;
            weeksHeld += weeks[i] - weeks[i - 1];
          }
        }
        for (let i = start + 1; start >= 0 && i < (end < 0 ? on.length : end); i++) if (held[i] === null) { droppedAt = i; break; }
        const heldFor = Math.max(0, ...held.filter((x) => x !== null));
        // Frames filmed by a swoop, the longest one (or the scene filmed all through) may last, and frames
        // held past the cap with none.
        const longest = whole ? (await import('/src/render/user-test.js')).TEST_S : (await import('/src/render/swoop.js')).SMASH.seconds;
        const filmedFor = filmed.filter(Boolean).length / 30;
        const unfilmed = held.filter((x, i) => x > cap + 0.1 && !filmed[i]).length;
        const released = skippedAt < 0 ? -1 : held.indexOf(null, skippedAt);
        const releasedAfter = released < 0 ? -1 : released - skippedAt;
        return { cap, start, end, heldFrames, aloneFrames, heldFor, filmedFor, longest, unfilmed, covered, weeksHeld, droppedAt, whole, starts, keys: keys.size, early: [...keys.values()].slice(1).filter((i) => answeredAt < 0 || i < answeredAt).length, skippedAt, releasedAfter, weekAtEnd: end > 0 ? weeks[end - 1] : null, weekLast: weeks[weeks.length - 1], kinds: [...new Set(on.filter(Boolean))] };
      }, scene);
      const cut = warnings.filter((w) => /spotlight .* held the clock/.test(w));
      const s = (x) => x?.toFixed(1);
      // Let go before its end: only at the cap (a frame's slack for the clock's own steps).
      const atCap = r.droppedAt >= 0 && r.heldFor >= r.cap - 0.1 && r.heldFor <= r.cap + 0.1 && cut.length === 1 && cut[0].includes(`over ${r.cap}s`);
      // A hold counts only once the moment has kept the clock alone for a second.
      const toEnd = r.droppedAt < 0 && cut.length === 0 && r.heldFor >= 1 && r.heldFor <= r.cap + 0.1;
      // Past the cap because a swoop was filming: every frame over it but the last one or two (the clock
      // reads the swoop's end a step later) belongs to a swoop no longer than its own shot.
      const byCamera = r.heldFor > r.cap + 0.1 && r.filmedFor > 0 && r.filmedFor <= r.longest + 0.2 && r.unfilmed <= 2
        && (r.droppedAt < 0 ? cut.length === 0 : cut.length === 1 && cut[0].includes(`over ${r.cap}s`));
      const holdOk = r.whole ? byCamera && r.droppedAt < 0 : atCap || (!scene.capAt && (toEnd || byCamera));
      const logged = cut.length ? `: ${cut[0]}` : '';
      const holdText = !r.heldFrames ? 'it never held the clock'
        : atCap ? `it held the clock ${s(r.heldFor)} s alone and was let go at the ${r.cap} s cap`
          : byCamera && r.whole ? `filmed all through (${s(r.filmedFor)} s), it held the clock past the ${r.cap} s cap to its ${r.droppedAt < 0 ? 'end' : 'cut'}, ${s(r.heldFor)} s alone`
          : byCamera ? `a ${s(r.filmedFor)} s camera swoop held the clock past the ${r.cap} s cap, ${s(r.heldFor)} s alone, and it was let go as the swoop ended`
          : r.droppedAt >= 0 ? `the hold was dropped after ${s(r.heldFor)} s alone, not at the ${r.cap} s cap${logged}`
            : r.heldFor > r.cap + 0.1 ? `it held the clock ${s(r.heldFor)} s alone, past the ${r.cap} s cap${logged}`
              : r.heldFor < 1 ? `it held the clock alone for only ${s(r.heldFor)} s${logged}`
                : `it held the clock to its end, ${s(r.heldFor)} s of it alone${scene.capAt ? `, never reaching the ${r.cap} s cap` : ''}${logged}`;
      // The hold's own checks, or for a skipped moment, that skipping let go of the clock.
      const held = skipping ? [
        [r.heldFrames > 0 && r.releasedAfter >= 0 && r.releasedAfter <= 2, r.heldFrames ? `the skip let go of the clock (${r.releasedAfter < 0 ? 'still held' : `frames later: ${r.releasedAfter}`})` : 'it never held the clock'],
        [r.skippedAt >= 0 && r.starts === 1, `the staged visitor started only once (${r.starts} starts)`],
        r.whole ? [r.keys === 2 && r.early === 0, `it was filmed once more, only after the answer (${r.keys} spotlights, ${r.early} of them early)`]
          : [r.keys === 1, `it had one spotlight (${r.keys})`],
      ] : [
        [holdOk, holdText],
        [r.aloneFrames > 0 && r.weeksHeld === 0, `no week passed while it held the clock (${r.weeksHeld})`],
        ...(scene.noCard ? [[r.covered === 0 && r.filmedFor > 1, `the camera filmed ${s(r.filmedFor)} s of it with no card open over it (${r.covered} frames with one)`]] : []),
      ];
      const checks = r.error ? [[false, r.error]] : [
        [r.start >= 0, r.start >= 0 ? `the ${scene.kind} spotlight started ${scene.noCard ? 'by itself' : `${s(r.start / 30)} s after ${scene.resolve ? 'the choice' : 'its card came up'}`}` : `no ${scene.kind} spotlight came up (seen: ${r.kinds.join(', ') || 'none'})`],
        [r.start >= 0 && r.end > r.start, r.end > r.start ? `it ended by itself after ${s((r.end - r.start) / 30)} s` : 'it never ended in 90 s'],
        ...held,
        [r.end > r.start && r.weekLast > r.weekAtEnd, `the weeks resumed after it (week ${r.weekLast} once they did)`],
      ];
      const pass = checks.every(([ok]) => ok) && !errors.length;
      if (!pass) failed++;
      log(`LOOP ${pass ? 'ok  ' : 'FAIL'} ${name} (${scene.kind}, seed ${target.row.seed} week ${target.row.week}${scene.capAt ? `, cap lowered to ${scene.capAt} s` : ''}): ${checks.map(([ok, text]) => `${ok ? '' : 'NOT: '}${text}`).join('; ')}`);
      if (errors.length) log(`page errors: ${errors.slice(0, 3).join('; ')}`);
      await page.close();
    }
    return failed;
  });
  for (const c of checks.slice(queries.length)) c.heavy = true; // the spotlight checks
  // The slow checks start first so the last one to finish is a short one; the output keeps the checks' order.
  const order = checks.map((_, i) => i).sort((a, b) => (checks[b].heavy ? 1 : 0) - (checks[a].heavy ? 1 : 0) || a - b);
  failed = await runCases(checks, {
    jobs,
    order,
    start: async (w) => {
      const { browser } = await launchChromium(chromium, { mode, label: w ? `loop ${w + 1}` : 'loop' });
      browsers.push(browser);
      // Every page this browser opens reports what it requests, for the cache record.
      const newPage = browser.newPage.bind(browser);
      browser.newPage = async (...a) => { const p = await newPage(...a); p.on('request', (r) => requested.add(r.url())); return p; };
      return browser;
    },
  });
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  await server.close();
}
console.log(`loop: ${checks.length - failed} of ${checks.length} checks passed through the game loop`);
if (!failed) recordGraphPass('loop', cacheKey, requestedFiles(requested));
process.exit(failed ? 1 : 0);
