// Scene dump: exact positions, poses and screen boxes of every character, item and staged prop,
// frame by frame, with annotated screenshots. Read positions from here instead of estimating them
// from images.
//
//   node blender/checks/dump.mjs --out <dir> [--mock floor | --seed N [--week W] [--bot balanced|none]]
//        [--snapshot <path> | --moment '<find query>'] [--patch-js '<js>'] [--event '<json>'] [--warm 60]
//        [--frames 0,30,60 | --clip <seconds> [--every 15]] [--size 1280x800 (1600x1000 with --sweep-row)] [--quality medium] [--trace]
//        [--views 0,1,2,3] [--trace-js '<expr>'] [--images | --browser] [--page-errors-ok] [--accept-last-week]
//
//   --accept-last-week  a seeded game that ends before --week is dumped at the week it ended, with a warning; without
//                it such a run exits 2, naming both weeks, and writes no dump.json (it removes an old one in --out)
//   --images     also write the PNGs (the frame, and the annotated one); this needs a browser and a GPU.
//                Without it, dump.json is made on the studio engine (Node, nothing drawn): same fields
//   --browser    make dump.json in the browser without PNGs (to compare with the engine)
//   --page-errors-ok  a browser run whose page logged errors still writes dump.json (default: exit 1, none written)
//   --bot        who plays a seeded game to --week (default balanced; none only ticks the weeks)
//   --patch-js   statements run with S (state) and R (renderer) after the warm-up, before frame 0
//   --sweep-row  <report.json> <state or violation key> [<person id>]: the scene a sweep window sampled (seed:3:w556,
//                mock:floor, moment:resignation_letter; --mock hq for a moment of that mock), as the
//                window starts, on the engine (or with --browser, in a page as a browser sweep plays it; --images
//                does the same and also writes the PNGs, in the sweep's low-quality look).
//                Prints the report's rows in that window, and whether the person is there.
//   --snapshot   start from an indexed moment's snapshot (scripts/events/find.js prints paths)
//   --moment     start from the first indexed moment matching a find query, e.g. 'printer_jam --choice 0'
//   --event      an event or list of events handed to the renderer with the patch
//   --frames     frames (at 30 fps, counted from the patch) to dump; default 0
//   --views      camera turns to measure each person's and prop's visibility from (0 is the view as
//                it is, n is n presses of E); without it, only the current view
//   --trace-js   an expression (with S, R, d, the frame's dump, and frame, its number) evaluated at every dumped frame; its value goes in
//                that frame's entry as traceJs (JSON; { error } if it throws). The engine forwards no console output
//   --trace      the moment ownership trace from the start of the warm-up: each frame gets the
//                entries since the one before (who set a person's temp, and every start, end,
//                interrupt, replacement, refusal and decision freeze), and each person's temp names
//                the function that set it
//   --clip       dump every --every frames (default 15) for this many seconds
//
// Writes <dir>/dump.json ({ scene, frames: [{ frame, t, people, items, props, camera }] }), and with
// --images for each frame <dir>/NNNN.png (the frame as the player sees it, labels included) and
// <dir>/NNNN-annotated.png (ids, boxes, facing arrows, gaze rays, hands). Query it with
// dump-query.mjs. Units and fields are described in dump.js. The browser runs render on the GPU
// (--software for SwiftShader), under the render lock the harness takes.
import { spotReasons } from '../../src/render/spots.js';
import { resolveTarget, openAt } from '../../scripts/events/load.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { MOCK_PLAY, mockPlay, packsQuery, SEED_PLAY } from './sweep-plan.js';
import { parseWeek, reportShort, weekGate } from './week-gate.mjs';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const out = opt('out');
if (!out) { console.error('dump: --out is required'); process.exit(2); }
// A sweep window is sampled at the sweep's 1600x1000, which the browser page of --sweep-row also is.
const [w, h] = opt('size', argv.includes('--sweep-row') ? '1600x1000' : '1280x800').split('x').map(Number);
const warm = Number(opt('warm', 60));
const every = Number(opt('every', 15));
const framesArg = opt('frames', '0');
if (!opt('clip') && !/^\d+(,\d+)*$/.test(framesArg)) { console.error(`dump: --frames wants a comma list of whole frame numbers (like 0,30,60), got "${framesArg}"; use --clip <seconds> --every <n> for a range`); process.exit(2); }
const frames = opt('clip') ? Array.from({ length: Math.floor((Number(opt('clip')) * 30) / every) + 1 }, (_, i) => i * every) : framesArg.split(',').map(Number).sort((a, b) => a - b);
const q = new URLSearchParams({ quality: opt('quality', 'medium') });
// A seeded game is played to --week by a bot (as the sweep does), so the office is furnished and
// staffed; --bot none only ticks the weeks, choosing the first option of every decision.
const bot = opt('bot', 'balanced');
let asked;
try { asked = parseWeek('dump', argv.includes('--week') ? opt('week') : null); } catch (e) { console.error(e.message); process.exit(2); }
const week = asked ?? 0;
const acceptLastWeek = argv.includes('--accept-last-week');
if (opt('seed')) { q.set('seed', opt('seed')); if (bot === 'none' && week) q.set('weeks', String(week)); } else q.set('mock', opt('mock', 'floor'));
const timeout = Number(opt('timeout', 600));

const images = argv.includes('--images');
const useBrowser = images || argv.includes('--browser');
// The harness pulls in playwright, which handles SIGINT, SIGTERM and SIGHUP in JavaScript; only browser runs load it.
const { startHarness, wantGpu } = useBrowser ? await import('./harness.mjs') : {};

// A browser page that logged an error may have stopped part way, and its dump would read as a real difference:
// such a run writes no dump.json (and drops an old one in --out) and exits 1, unless --page-errors-ok.
const pageErrorsOk = argv.includes('--page-errors-ok');
function pageFailed(errors) {
  if (!errors.length) return false;
  const list = `${errors.length} page error(s): ${errors.slice(0, 3).join('; ')}${errors.length > 3 ? '; ...' : ''}`;
  if (pageErrorsOk) { console.error(`dump: warning: ${list} (kept going: --page-errors-ok)`); return false; }
  rmSync(join(resolve(out), 'dump.json'), { force: true });
  console.error(`dump: ${list}; no dump.json written (--page-errors-ok keeps going)`);
  return true;
}
// A seeded game that ended before --week (week-gate.mjs). A refused run leaves no dump.json behind either.
function refuseShort(gate, short) {
  const { refused } = reportShort('dump', gate, short);
  if (refused) rmSync(join(resolve(out), 'dump.json'), { force: true });
  return refused;
}

if (opt('trace-js')) { try { new Function('S', 'R', 'd', 'frame', `return (${opt('trace-js')});`); } catch (e) { console.error(`dump: --trace-js is not a JS expression: ${e.message}`); process.exit(2); } }
const sweepRow = opt('sweep-row');
// The render lock comes before the time limit, so --timeout bounds the run and not the wait in the queue. Taking it
// may run this command again under it, so it also comes before anything is printed.
if (useBrowser) { const { holdRenderLock } = await import('../../scripts/lib/gl.js'); holdRenderLock(wantGpu() ? 'gpu' : 'software'); }
const kill = setTimeout(() => { console.error(`dump: timed out after ${timeout} s`); process.exit(124); }, timeout * 1000);
// The timer above cannot fire inside the engine's long synchronous stretches; a watchdog process ends those.
const watchdog = spawn(process.execPath, [fileURLToPath(new URL('../../scripts/tools/watchdog.mjs', import.meta.url)), String(process.pid), String(timeout + 2), `dump: timed out after ${timeout} s`], { stdio: ['pipe', 'ignore', 'inherit'] });
watchdog.unref(); watchdog.stdin.unref(); watchdog.stdin.on('error', () => {});
const dir = resolve(out);
mkdirSync(dir, { recursive: true });
if (sweepRow) {
  // The exact scene a sweep window sampled: the report's seed replayed as the sweep plays it (its mode's steps), stopped as
  // the window starts, then dumped like any scene. On the engine by default, or with --browser in a harness page as a
  // browser sweep plays its seeds, to compare the two engines on one window.
  const at = argv.indexOf('--sweep-row');
  const [reportFile, key] = [sweepRow, argv[at + 2]];
  const thing = argv[at + 3]?.startsWith('--') ? undefined : argv[at + 3];
  if (!key || key.startsWith('--')) { console.error('dump: --sweep-row wants <report.json> <state or violation key> [<person id>]'); process.exit(2); }
  let report;
  try { report = JSON.parse(readFileSync(resolve(reportFile), 'utf8')); } catch (e) { console.error(`dump: cannot read the report "${reportFile}" (${e.message.split('\n')[0]})`); process.exit(2); }
  // A report from other code can show people elsewhere than this checkout plays them: say so first.
  const { checkoutOf, checkoutMismatch } = await import('./checkout.mjs');
  const mismatch = checkoutMismatch(report, checkoutOf(resolve(import.meta.dirname, '../..')));
  if (mismatch) console.error(`dump: warning: ${mismatch}`);
  const rows = (report.violations ?? []).filter((v) => v.key === key || v.state === key || (v.states ?? []).includes(key));
  const inState = (st) => (report.violations ?? []).filter((v) => v.state === st || (v.states ?? []).includes(st));
  // A state named on the command line is the one loaded: a seeded window, a mock's office window or one of the
  // moments the sweep plays in a mock. A violation key takes a seeded state of its row, else a mock or moment one.
  const SEEDED = /^seed:\d+:w\d+$/, MOCKED = /^(mock|moment):./;
  const state = SEEDED.test(key) || MOCKED.test(key) ? key : (() => {
    const list = (rows[0]?.states ?? [rows[0]?.state]).filter(Boolean);
    return list.find((s) => SEEDED.test(s)) ?? list.find((s) => MOCKED.test(s));
  })();
  const m = /^seed:(\d+):w(\d+)$/.exec(state ?? '');
  if (!state) { console.error(`dump: --sweep-row: "${key}" names no state this dump can load in ${reportFile} (a seeded window like seed:3:w556, a mock's office window like mock:floor, a moment like moment:resignation_letter, or a violation key whose states include one)`); process.exit(2); }
  const mode = report.mode ?? 'fast';
  const play = SEED_PLAY[mode];
  if (!play) { console.error(`dump: --sweep-row: the report's mode "${report.mode}" is not one this dump knows`); process.exit(2); }
  const here = inState(state);
  // A report from a `--packs` run played its states with those packs.
  const packs = report.packs ? { packs: report.packs } : {};
  const seedOpts = m ? { seed: Number(m[1]), ...play, only: [Number(m[2])], stopAt: Number(m[2]), known: [], worst: {}, ...packs } : null;
  // A mock's window or moment: the mock replayed as the sweep plays it in this mode, stopped as that window starts.
  // A moment is in the floor mock unless --mock names another that plays moments in the mode.
  const mockName = m ? null : state.startsWith('mock:') ? state.slice(5) : opt('mock', 'floor');
  const [mockScene, mockEra] = mockName?.split('@') ?? [];
  const mockOpts = m ? null : { name: mockName, ...mockPlay(mode, mockName), stopAt: state, known: [], worst: {}, ...packs };
  if (mockOpts && state.startsWith('moment:') && !mockOpts.moments) { console.error(`dump: --sweep-row: ${mockName} plays no moments in a ${mode} sweep; name one that does with --mock (${MOCK_PLAY[mode].momentMocks.join(', ')})`); process.exit(2); }
  // A sweep's report lists the windows it played. A mock, moment or seed it never played would replay as a clean
  // window with no rows, so it is refused first, naming what the report did play. A report without windows is taken as is.
  const windows = Array.isArray(report.windows) ? report.windows : [];
  if (windows.length) {
    const list = (items) => (items.length ? items.join(', ') : 'none');
    const refuse = (what, had) => { console.error(`dump: --sweep-row: ${reportFile} never played ${what} (it played ${had})`); process.exit(2); };
    if (m) {
      const seeds = [...new Set(windows.map((x) => /^seed:(\d+):/.exec(x.state)?.[1]).filter(Boolean))];
      if (!seeds.includes(m[1])) refuse(`seed ${m[1]}`, `seeds ${list(seeds)}`);
    } else {
      const mocks = [...new Set(windows.filter((x) => x.why === 'mock').map((x) => x.state.slice(5)))];
      if (!mocks.includes(mockName)) refuse(`the ${mockName} mock`, `mocks ${list(mocks)}`);
      const moment = state.startsWith('moment:') ? state.slice(7).replace(/:choice\d+$/, '') : null;
      const played = windows.find((x) => x.why === 'moments' && x.state === `mock:${mockName}`)?.played ?? [];
      if (moment && !played.includes(moment)) refuse(`the moment ${moment} in the ${mockName} mock`, `${played.length} moments there${played.length ? `, among them ${list(played.slice(0, 8))}` : ''}`);
    }
  }
  const dumpOpts = { warm: 0, placeCamera: true, images, patchJs: opt('patch-js'), traceJs: opt('trace-js'), trace: argv.includes('--trace'), frames, views: opt('views') ? opt('views').split(',').map(Number) : null };
  const notReached = (r) => {
    if (m) console.error(`dump: --sweep-row: seed ${m[1]} played to week ${r.end.week}${r.end.over ? ` (${r.end.over})` : ''} without a window at week ${m[2]}`);
    else console.error(`dump: --sweep-row: the ${mockName} mock played through without reaching ${state} (this checkout's sweep has no such window${state.startsWith('moment:') ? `; a moment's name is its event id, with :choiceN in a full sweep` : ''})`);
    process.exit(1);
  };
  let r, dumped, engineName;
  if (!useBrowser) {
    const host = await import('../../scripts/studio/sweep-host.mjs');
    const { dumpPage } = await import('./dump-page.js');
    // Replay and dump run in this process in long synchronous stretches, where a JavaScript signal handler never
    // runs: leave the signals at their default action so a SIGTERM ends the run at once.
    const defaultSignals = () => { for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.removeAllListeners(sig); };
    defaultSignals();
    r = m ? await host.hostSeed(seedOpts) : await host.hostMock({ ...mockOpts, mock: mockScene, era: mockEra, ...(mockEra ? { quality: 'medium' } : {}) });
    if (!r.stopped) notReached(r);
    // The visibility probes cast thousands of rays a frame: through per-mesh trees, as on every harness page.
    // The tree module makes three.js objects on load, so it loads on the tool stream.
    const { fastRaycast } = await import('../../scripts/studio/page-host.mjs');
    const gameRandom = Math.random;
    Math.random = globalThis.__tool(() => Math.random);
    try { await import('./bvh.js'); } finally { Math.random = gameRandom; }
    globalThis.__fastRaycast = fastRaycast(globalThis.__hitlRender);
    defaultSignals();
    dumped = await dumpPage({ ...dumpOpts, width: w, height: h });
    engineName = 'studio engine';
  } else {
    // As sweep.mjs's browser seeds: a low-quality seeded page at the sweep's size, the index's pacing pinned,
    // the sweep's own sampler played to the window; then the frames are dumped in that page.
    const { pinIndexPacing } = await import('../../scripts/events/play.js');
    const HS = await startHarness({ gpu: wantGpu() });
    try {
      const scene = m ? `quality=low&seed=${m[1]}` : `quality=${mockEra ? 'medium' : 'low'}&mock=${mockScene}${mockEra ? `&eras&eraArt=${mockEra}` : ''}`;
      const { page, errors } = await HS.openScene(`${scene}${packsQuery(report.packs)}`, { width: 1600, height: 1000 });
      if (m) await pinIndexPacing(page);
      if (images) {
        // The page asks for each frame's PNGs once it has stepped to the frame.
        const canvas = await page.$('canvas');
        await page.exposeFunction('__shot', async (f, annotated) => {
          const name = String(f).padStart(4, '0');
          await canvas.screenshot({ path: `${dir}/${name}.png` });
          writeFileSync(`${dir}/${name}-annotated.png`, Buffer.from(annotated.split(',')[1], 'base64'));
        });
      }
      r = await page.evaluate(async ([fn, o]) => (await import('/blender/checks/sample.js'))[fn](o), m ? ['sampleSeed', { ...seedOpts, crops: 0 }] : ['sampleMock', { ...mockOpts, crops: 0 }]);
      if (pageFailed(errors)) { await HS.close(); process.exit(1); }
      if (!r.stopped) { await HS.close(); notReached(r); }
      dumped = await page.evaluate(async (o) => (await import('/blender/checks/dump-page.js')).dumpPage(o), dumpOpts);
      if (pageFailed(errors)) { await HS.close(); process.exit(1); }
      engineName = `browser, ${HS.renderer}`;
    } finally { await HS.close(); }
  }
  clearTimeout(kill);
  const why = m ? r.stopped.why : state.startsWith('mock:') ? 'office window' : 'moment';
  writeFileSync(`${dir}/dump.json`, JSON.stringify({ scene: { sweepRow: state, report: reportFile, why, mode: report.mode ?? 'fast', engine: useBrowser ? 'browser' : 'studio' }, warm: 0, frames: dumped }, null, 1));
  console.log(`dump: ${state} (${why}), the scene as the window starts; the report's rows in it: ${here.length ? `${here.slice(0, 6).map((v) => v.detail).join('; ')}${here.length > 6 ? `; and ${here.length - 6} more` : ''}` : 'none'}`);
  const people = dumped[0].people;
  if (thing) console.log(people.some((p) => p.id === thing) ? `dump: ${thing} is in the scene${(() => { const p = people.find((q) => q.id === thing); return ` at (${p.pos[0].toFixed(2)}, ${p.pos[2].toFixed(2)})`; })()}` : `dump: ${thing} is not in the scene (${people.length} people)`);
  console.log(`dump: ${dumped.length} frame(s), ${people.length} people -> ${out}/dump.json (${engineName})`);
  process.exit(thing && !people.some((p) => p.id === thing) ? 1 : 0);
}
if (!useBrowser) {
  // The studio engine: the game's own scene in Node, stepped by the same page function, nothing drawn.
  const { runCases } = await import('../../scripts/studio/page-host.mjs');
  const { fileURLToPath } = await import('node:url');
  const target = opt('snapshot') || opt('moment') ? resolveTarget({ snapshot: opt('snapshot'), event: opt('moment') }) : null;
  const seeded = opt('seed') ? { seed: Number(opt('seed')), ...(bot === 'none' && week ? { weeks: week } : {}) } : { mock: opt('mock', 'floor') };
  const page = { ...(target ? { snapshot: target.file } : seeded), quality: opt('quality', 'medium'), width: w, height: h };
  if (target) console.log(`dump: ${target.row ? `${target.row.id} seed ${target.row.seed} bot ${target.row.bot} week ${target.row.week}` : 'snapshot'} from ${target.file}`);
  const gate = weekGate({ seed: opt('seed'), week: asked, loaded: !!target, accept: acceptLastWeek });
  const [r] = await runCases([{ page, module: fileURLToPath(new URL('./dump-page.js', import.meta.url)), fn: 'dumpPage', arg: { warm, patchJs: opt('patch-js'), traceJs: opt('trace-js'), events: opt('event') ? JSON.parse(opt('event')) : null, loaded: !!target, bot: opt('seed') && bot !== 'none' ? bot : null, week, gate, trace: argv.includes('--trace'), frames, width: w, height: h, views: opt('views') ? opt('views').split(',').map(Number) : null } }], { jobs: 1 });
  clearTimeout(kill);
  if (r.error) { console.error(`dump: engine: ${r.error}`); process.exit(1); }
  // The frames alone, or { short, frames? } for a game that ended before --week.
  const { short, frames: dumped } = Array.isArray(r.value) ? { frames: r.value } : r.value;
  if (short && refuseShort(gate, short)) process.exit(2);
  writeFileSync(`${dir}/dump.json`, JSON.stringify({ scene: target ? { snapshot: target.file, row: target.row } : { ...Object.fromEntries(q), ...(short ? { stagedWeek: short.week } : {}) }, warm, frames: dumped }, null, 1));
  const last = dumped[dumped.length - 1];
  for (const line of spotReasons(last.spotSearches)) console.log(`spots: ${line}`);
  console.log(`dump: ${dumped.length} frame(s), ${last.people.length} people, ${last.items.length} items, ${last.props.length} props -> ${out}/dump.json (studio engine)`);
  process.exit(0);
}
const H = await startHarness({ gpu: wantGpu() });
try {
  // An indexed moment (scripts/events): the page loads its snapshot, the state just before it.
  const target = opt('snapshot') || opt('moment') ? resolveTarget({ snapshot: opt('snapshot'), event: opt('moment') }) : null;
  const { page, errors, row } = target ? await openAt(H, target, { width: w, height: h, quality: opt('quality', 'medium') }) : { ...(await H.openScene(q.toString(), { width: w, height: h })), row: null };
  if (target) console.log(`dump: ${row ? `${row.id} seed ${row.seed} bot ${row.bot} week ${row.week}` : 'snapshot'} from ${target.file}`);
  const gate = weekGate({ seed: opt('seed'), week: asked, loaded: !!target, accept: acceptLastWeek });
  const short = await page.evaluate(async (o) => {
    const R = window.__hitlRender, S = window.__HITL.state;
    if (o.trace && R.trace) R.trace.on = true;
    R.spotTrace = true;
    window.__dump = await import('/blender/checks/dump.js');
    await window.__dump.prepare();
    if (o.bot && !o.loaded) {
      const { botDecide, botTurn } = await import('/src/sim/bots.js');
      const H = window.__HITL, route = (e) => { if (e?.length) H.emit(e); };
      while (H.state.week < o.week && !H.state.gameOver) {
        botDecide(o.bot, H.state, { onEvents: route });
        botTurn(o.bot, H.state, { onEvents: route });
        H.tickN(1);
        R.sync(H.state);
      }
    }
    // As dump-page.js: nothing is dumped from a game that ended before the asked week, unless its last week is accepted.
    const state = window.__HITL.state;
    const short = o.gate && state.week < o.gate.week ? { week: state.week, over: state.gameOver?.reason ?? null } : null;
    if (short && !o.gate.accept) return short;
    window.__step(o.warm);
    if (o.patchJs) await (await import('/blender/checks/patch-js.js')).runJs(o.patchJs, { S, R });
    if (o.events) R.handleEvents([].concat(o.events), S);
    return short;
  }, { warm, patchJs: opt('patch-js'), events: opt('event') ? JSON.parse(opt('event')) : null, bot: opt('seed') && bot !== 'none' ? bot : null, week, gate, loaded: !!target, trace: argv.includes('--trace') });
  if (short && refuseShort(gate, short)) { await H.close(); process.exit(2); }
  const canvas = await page.$('canvas');
  const dumped = [];
  let at = 0;
  for (const f of frames) {
    const shot = await page.evaluate(async ({ n, views, img, traceJs, frame }) => {
      const o = { views, images: img };
      window.__step(n);
      const R = window.__hitlRender, S = window.__HITL.state;
      const d = window.__dump.dumpFrame(R, S, { views: o.views });
      // The trace entries since the last dumped frame.
      if (R.trace?.on) { d.trace = R.trace.lines(600).filter((l) => l.seq > (window.__traceSeen ?? -1)); if (d.trace.length) window.__traceSeen = d.trace[d.trace.length - 1].seq; }
      if (traceJs) d.traceJs = await (await import('/blender/checks/patch-js.js')).evalJs(traceJs, { S, R, d, frame });
      return { d, annotated: o.images ? window.__dump.annotate(R, d) : null };
    }, { traceJs: opt('trace-js'), frame: f, n: f - at, img: images, views: opt('views') ? opt('views').split(',').map(Number) : null });
    at = f;
    const name = String(f).padStart(4, '0');
    if (images) {
      await canvas.screenshot({ path: `${dir}/${name}.png` });
      writeFileSync(`${dir}/${name}-annotated.png`, Buffer.from(shot.annotated.split(',')[1], 'base64'));
    }
    dumped.push({ frame: f, t: +(f / 30).toFixed(3), ...shot.d });
  }
  if (pageFailed(errors)) process.exitCode = 1;
  else {
    writeFileSync(`${dir}/dump.json`, JSON.stringify({ scene: target ? { snapshot: target.file, row } : { ...Object.fromEntries(q), ...(short ? { stagedWeek: short.week } : {}) }, warm, frames: dumped }, null, 1));
    const last = dumped[dumped.length - 1];
    for (const line of spotReasons(last.spotSearches)) console.log(`spots: ${line}`);
    console.log(`dump: ${dumped.length} frame(s), ${last.people.length} people, ${last.items.length} items, ${last.props.length} props -> ${out}/dump.json (${H.renderer})`);
  }
} finally {
  await H.close();
  clearTimeout(kill);
}
