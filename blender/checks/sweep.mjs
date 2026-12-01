// Scene integrity sweep (issue #352): walks real states and checks that the world is physically
// sane, with accurate mesh tests (intersect.js) on states from the sampler (sample.js).
//
//   node blender/checks/sweep.mjs            fast mode: the mocks and one seeded game, briefly,
//                                            every staged prop on a few desks of two mocks, and
//                                            every moment played on purpose in the floor mock,
//                                            and every item against its sim footprint
//   node blender/checks/sweep.mjs --full     every mock for longer, several seeds, sampled often
//   options: --seeds 1,2,3|none  --mocks floor,hq|none  --out <dir>  --timeout <s>  --gpu
//            --packs a,b|none  found every state the run plays with these theme packs, in place of its own
//                     (report.json carries them, so a replay plays them too)
//            --browser  run the samplers in a browser instead of on the studio engine (the default;
//                     the engine run adds a small browser step for the screen and tooltip checks,
//                     --no-screen skips it)
//            --seed-limit <s> (browser runs, per seed: 300 fast, 1200 full; a seed past it is skipped and fails)
//            --update-baseline [--prune]  --strict (fail on new seed-only violations in fast mode)
//            --moments 'printer_jam --choice 0; open_plan_office --stage hq'  indexed moments
//                     (scripts/events/find.js queries), each loaded from its snapshot and played
//   scoped and repeated runs, for iterating on one item:
//            --item <id>     only violations that involve this item; its footprint in the floor mock,
//                            and seeded windows only in weeks it stands (mocks default to floor)
//            --replay <report.json>  only the states a previous report's violations came from
//            --against <root|ref>    the same run on another checkout (a worktree path or a git ref),
//                            in parallel; a violation is new when that run does not have it too;
//                            its report goes to <out>/control/ and its rows this run lacks print as gone
//
// Checks:
//   overlap  two things interpenetrate by more than 1 cm (furniture, desk and floor props, wall
//            prints, walls, columns); value is the depth in metres
//   float    a desk prop, floor prop or piece of furniture hangs more than 1.5 cm above what is
//            under it; value is the gap
//   hand     a prop held in the hand is more than 6 cm from the wrist; value is the gap
//   bounds   something reaches past the room's walls or under the floor; value is how far
//   grid     an item's model reaches more than 3 cm past its sim footprint tiles on a side (the sim
//            gives that room to a neighbour), or a desk's seat is off the sim's chair tile; every
//            item, level and rotation, alone in the floor mock
//   screen   a speech bubble or stat label covers another label, a face or an emote, by more than
//            15% of the smaller, for 8 drawn frames in a row; value is that share
//   tooltip  a tooltip (each [data-tip] element's, opened with ui's showTip) is partly off screen,
//            or covers more than 15% of the element it explains; value is that share
//   self     something a person holds or carries is more than 1 cm into their own head or torso
//   person   a person's head or torso (and legs, walking) is more than 2 cm inside furniture, a
//            prop, a wall or another person, other than what they are using (their desk, the
//            item they sit on or leave, a moment's desk); checked every 0.2 s along real walks
//
// Each violation prints with its state (mock:<name> or seed:<n>:w<week>), time into the window,
// the two things, and the value. New ones (not in sweep-baseline.json, or clearly worse than its
// entry) fail the run, except that in fast mode those seen only in seeded games are advisory. An
// accepted entry may name the issue tracking it ("issue": n); fix it, then drop the entry. --out
// (default shots/sweep/) gets report.json, report.md (a table for a PR) and a crop of each
// (--crop-all: of accepted ones too); with --against, the control run's files go to <out>/control/.
// --update-baseline rewrites the baseline to
// exactly what this run found. The run is deterministic: it depends only on the code.
import { resolveTarget, openAt } from '../../scripts/events/load.js';
import * as indexPlay from '../../scripts/events/play.js';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, cpSync, rmSync } from 'node:fs';
import { dirname, resolve, join, basename } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { planReplay, mentions, isWorse, unknownMocks, packsQuery, SEED_PLAY } from './sweep-plan.js';
import { createWorktree } from '../../scripts/tools/worktree.mjs';
import { graphBase, graphOutput, graphPassedAt, recordGraphPass, requestedFiles } from './cache.mjs';
import { checkoutOf } from './checkout.mjs';
import { seedInChild } from './sweep-seed.mjs';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE = resolve(HERE, 'sweep-baseline.json');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const full = argv.includes('--full');
// The samplers run on the studio engine (scripts/studio/sweep-host.mjs) unless --browser asks for a
// browser. --screen-only is the small browser step the engine run hands the page checks to.
const screenOnly = argv.includes('--screen-only');
const engine = !argv.includes('--browser') && !screenOnly;
// Importing the browser harness makes playwright handle SIGINT, SIGTERM and SIGHUP in JavaScript, which only
// runs between turns of the event loop; the engine builds scenes and samples in long synchronous stretches,
// and starts no browser here, so those signals take their default action and end it at once. The reaper (a
// child that watches this process's pipe) then ends the screen step and a control checkout and removes the
// control's temp directory, which also covers a SIGKILL.
const defaultSignals = () => { for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.removeAllListeners(sig); };
let reaper = null;
if (engine) {
  defaultSignals();
  // In a group of its own, so a signal to this run's group cannot end it before it has cleaned up.
  reaper = spawn(process.execPath, [fileURLToPath(new URL('../../scripts/tools/reaper.mjs', import.meta.url))], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
  reaper.unref(); reaper.stdin.unref(); reaper.stdin.on('error', () => {});
}
const reap = (m) => { try { reaper?.stdin.write(`${JSON.stringify(m)}\n`); } catch { /* the reaper is gone */ } };
// Milliseconds on the process's own clock: the engine replaces Date.now with a game clock.
const wall = () => Number(process.hrtime.bigint() / 1000000n);
// A mock played with an era's art on, named `<mock>@<era>` (the page's `?mock=<mock>&eras&eraArt=<era>`):
// the pre-internet, dot-com and Web 2.0 offices, and a modern era with its street and data centre.
const ERA_MOCKS = ['garage@preinternet', 'floor@dotcom', 'floor@web2', 'floor@agents'];
const MODES = {
  fast: { mocks: ['garage', 'floor', 'hq', 'night', ...ERA_MOCKS], propMocks: ['floor', 'hq'], propDesks: 3, gridMocks: ['floor'], momentMocks: ['floor'], moments: { open: 10, after: 5, choices: 1 }, mockSeconds: 6, seeds: [1], seedLimit: 300, ...SEED_PLAY.fast },
  full: { mocks: ['garage', 'floor', 'hq', 'incident', 'night', 'ending', ...ERA_MOCKS], propMocks: ['garage', 'floor', 'hq'], propDesks: 8, gridMocks: ['floor'], momentMocks: ['floor', 'hq'], moments: { open: 20, after: 10, choices: 2 }, mockSeconds: 30, seeds: [1, 2, 3, 4], seedLimit: 1200, ...SEED_PLAY.full },
};
const replayFile = opt('replay');
const replayed = replayFile ? (() => {
  try { return JSON.parse(readFileSync(resolve(replayFile), 'utf8')); } catch (e) { console.error(`sweep: cannot read the report "${replayFile}" (${e.message.split('\n')[0]})`); process.exit(2); }
})() : null;
const M = { ...MODES[full ? 'full' : (replayed?.mode ?? 'fast')] };
const item = opt('item') ?? null;
// With --item, only that item's violations are re-checked.
if (replayed && item) replayed.violations = replayed.violations.filter((v) => mentions(item, v.a, v.b, v.detail));
const list = (v) => (v === 'none' ? [] : v.split(',').filter(Boolean));
const whole = (flag, v) => {
  if (!/^\d+$/.test(v)) { console.error(`sweep: --${flag} takes whole numbers, got "${v}"`); process.exit(2); }
  return Number(v);
};
if (opt('seeds')) M.seeds = list(opt('seeds')).map((s) => whole('seeds', s));
// A name the game lacks would play as some other office, or dress nothing, and read as clean. The names
// come from the checkout's game code, read in a process of its own: the engine hooks the game's modules as
// it loads them, so none may be loaded here first. A checkout that exports no such list is taken as asked.
const gameNames = (flag) => {
  const at = (file) => JSON.stringify(new URL(`../../src/${file}`, import.meta.url).href);
  const code = `const read = (url) => import(url).catch(() => ({}));
    const { MOCK_SCENARIOS: mocks } = await read(${at('dev/mockSim.js')});
    const { ERA_IDS = [] } = await read(${at('data/eras.js')});
    const { EARLY_ORDER = [] } = await read(${at('data/early-eras.js')});
    const { BASE_PACKS, EARNED_PACKS = [] } = await read(${at('render/packs.js')});
    console.log(JSON.stringify({ mocks, eras: [...EARLY_ORDER, ...ERA_IDS], packs: BASE_PACKS && [...BASE_PACKS, ...EARNED_PACKS] }));`;
  try { return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })); } catch { console.error(`sweep: cannot read the ${flag} names from src/`); process.exit(2); }
};
const quoted = (names) => names.map((b) => `"${b}"`).join(', ');
const checkMocks = (names) => {
  const known = gameNames('--mocks');
  if (!known.mocks) return;
  const bad = unknownMocks(names, known.mocks, known.eras);
  if (!bad.length) return;
  console.error(`sweep: --mocks has no ${quoted(bad)}. A mock is <scenario> or <scenario>@<era>, or --mocks none.\n  scenarios: ${known.mocks.join(', ')}\n  eras: ${known.eras.join(', ')}`);
  process.exit(2);
};
if (opt('mocks')) checkMocks(M.mocks = list(opt('mocks')));
const checkPacks = (names) => {
  // The control of an --against run plays the run's list: a pack its code lacks dresses nothing there.
  if (process.env.HITL_SWEEP_CONTROL) return;
  const { packs } = gameNames('--packs');
  if (!packs) { console.log('sweep: this checkout names no theme packs (src/render/packs.js), so --packs only sets state.founding.packs'); return; }
  const bad = names.filter((name) => !packs.includes(name));
  if (!bad.length) return;
  console.error(`sweep: --packs has no ${quoted(bad)}. It takes a comma list of theme packs, or none.\n  packs: ${packs.join(', ')}`);
  process.exit(2);
};
// `--packs a,b` founds every state the run plays with those theme packs, in place of its own; a replayed
// report brings the packs it was made with.
if (argv.includes('--packs')) {
  const value = opt('packs');
  if (!value || value.startsWith('--')) { console.error('sweep: --packs wants a comma list of theme packs, or none'); process.exit(2); }
  checkPacks(M.packs = list(value));
} else if (replayed?.packs) M.packs = replayed.packs;
const pagePacks = packsQuery(M.packs);
if (opt('seed-limit')) M.seedLimit = whole('seed-limit', opt('seed-limit'));
// A replay checks the states the report names and nothing else; a scoped run keeps to the mock that
// holds the footprint pass.
const plan = replayed ? planReplay(replayed, opt('states') ? list(opt('states')) : null) : null;
if (plan) {
  M.seeds = Object.keys(plan.seeds).map(Number);
  M.mocks = plan.mocks;
  M.propMocks = M.propMocks.filter((m) => plan.mocks.includes(m));
  for (const st of plan.skipped) console.log(`sweep: replay cannot re-check state ${st}`);
  if (!M.seeds.length && !M.mocks.length && !plan.events.length) {
    console.error(`sweep: the replay has no state to check${opt('states') ? ' (none of --states appears in the report)' : ''}`);
    process.exit(2);
  }
} else if (item && !opt('mocks')) M.mocks = M.gridMocks;
const outDir = resolve(opt('out', 'shots/sweep'));
const timeout = Number(opt('timeout', full ? 3600 : 600));

const baseline = (() => { try { return JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { return { accepted: [] }; } })();
const known = baseline.accepted.map((b) => b.key);
const acceptedWorst = Object.fromEntries(baseline.accepted.map((b) => [b.key, b.worst]));
// --crop-all: the samplers crop accepted rows too, with what new rows leave of each budget (sample.js).
const cropAll = argv.includes('--crop-all');
if (cropAll && engine) console.log('sweep: --crop-all: the engine takes no crops, so only the screen step\'s rows get them; use --browser for collision rows');
// The issue tracking each accepted violation, printed beside it, so it comes out when that is fixed.
const issueOf = new Map(baseline.accepted.filter((b) => b.issue).map((b) => [b.key, b.issue]));

// --against: the same run on another checkout, started now so both run at once. It uses this
// checkout's sweep files on that checkout's game code, so a checkout that predates --item or
// --replay still answers the same question.
const against = opt('against') ?? null;
const repoRoot = resolve(HERE, '../..');
// The code this run plays, as the run starts: report.json carries it so a reader can tell it from their own.
const checkout = checkoutOf(repoRoot);
async function startControl(spec) {
  const asRoot = existsSync(spec) && existsSync(join(spec, '.git'));
  let rev;
  try {
    rev = execFileSync('git', asRoot ? ['-C', spec, 'rev-parse', 'HEAD'] : ['-C', repoRoot, 'rev-parse', '--verify', '--quiet', `${spec}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    console.error(`sweep: --against ${spec} is neither a checkout nor a git ref`);
    process.exit(2);
  }
  // A checkout given by path counts with its uncommitted edits to tracked files (a control patch).
  const patch = asRoot ? execFileSync('git', ['-C', spec, 'diff', 'HEAD', '--binary'], { maxBuffer: 1 << 28 }) : null;
  const overlay = Object.fromEntries(['sweep.mjs', 'sweep-seed.mjs', 'sample.js', 'sweep-plan.js', 'cache.mjs', 'checkout.mjs'].map((f) => [`blender/checks/${f}`, join(HERE, f)]));
  for (const f of ['worktree.mjs', 'tmp.mjs']) overlay[`scripts/tools/${f}`] = join(repoRoot, 'scripts/tools', f);
  // An engine run on the other checkout is this checkout's engine on that checkout's game code.
  if (engine) {
    overlay['blender/checks/intersect.js'] = join(HERE, 'intersect.js');
    for (const f of readdirSync(join(repoRoot, 'scripts/studio')).filter((x) => x.endsWith('.mjs'))) overlay[`scripts/studio/${f}`] = join(repoRoot, 'scripts/studio', f);
  }
  // The sweep's borrowed files import things an older checkout lacks: refuse such a ref up front.
  const git = (...a) => execFileSync('git', ['-C', repoRoot, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const has = (path) => { try { git('cat-file', '-e', `${rev}:${path}`); return true; } catch { return false; } };
  const needs = [
    ['scripts/lib/timing.js', () => has('scripts/lib/timing.js'), '0dd14127'],
    ['src/yak-pacing.js', () => has('src/yak-pacing.js'), 'ae51a538'],
    ['B.pacing in src/sim/balance.js', () => has('src/sim/balance.js') && /^  pacing: \{/m.test(git('show', `${rev}:src/sim/balance.js`)), '18039e42'],
  ];
  const lacks = needs.find(([, ok]) => !ok());
  if (lacks) { console.error(`sweep: --against ${spec} is too old to run this sweep's files (it has no ${lacks[0]}); use a ref that contains ${lacks[2]}`); process.exit(2); }
  // The worktree and the control's process group go away however this process ends.
  // The engine takes signals at their default action (above), so the worktree installs no handler and the
  // reaper hears of the temp directory before the checkout starts.
  const wt = await createWorktree({ repo: repoRoot, rev, label: 'sweep-against', patch, overlay, signals: !engine, onTmp: (tmp) => reap({ tree: { repo: repoRoot, tmp } }) });
  const drop = new Set(['--update-baseline', '--prune']);
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--against' || argv[i] === '--out') { i++; continue; }
    if (!drop.has(argv[i])) args.push(argv[i]);
  }
  const out = join(wt.tmp, 'out');
  const { child, done } = wt.spawn(process.execPath, [join(wt.path, 'blender/checks/sweep.mjs'), ...args, '--out', out], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, HITL_SWEEP_CONTROL: '1' } });
  reap({ group: child.pid });
  return { label: asRoot ? spec.split('/').pop() : spec, rev: rev.slice(0, 8), out, wt, done };
}
async function endControl(c) {
  await c.done;
  let report = null;
  try { report = JSON.parse(readFileSync(join(c.out, 'report.json'), 'utf8')); } catch { /* the control run failed */ }
  // The control's files outlive its worktree, so a reader can see both sides.
  const keep = join(outDir, 'control');
  rmSync(keep, { recursive: true, force: true });
  if (report) cpSync(c.out, keep, { recursive: true });
  c.wt.disposeSync();
  return report;
}

// A plain engine run is skipped while every file its last clean pass loaded is unchanged (cache.mjs):
// the engine's module loads and asset reads, the screen step's page requests, and the baseline.
// Runs that read other inputs or answer another question (--against, --replay, --item, --moments,
// --snapshots, a baseline update) always run, and so do --strict and --full, the main guard's net,
// which must not depend on the cache being right. The flags are part of the key.
const cacheable = engine && !full && !['against', 'replay', 'item', 'moments', 'snapshots', 'states'].some((k) => opt(k) !== undefined)
  && !['--update-baseline', '--prune', '--strict', '--crop-all'].some((f) => argv.includes(f));
const cacheKey = cacheable ? graphBase('sweep', argv.filter((a, i) => a !== '--out' && argv[i - 1] !== '--out').join(' ')) : null;
const passedAt = graphPassedAt('sweep', cacheKey);
// A skipped run hands back the pass's report.json and report.md in --out, so a reader gets the same
// files a real run writes; a pass recorded without them runs.
const REPORTS = ['report.json', 'report.md'];
if (passedAt && REPORTS.every((f) => existsSync(graphOutput('sweep', cacheKey, f)))) {
  mkdirSync(outDir, { recursive: true });
  for (const f of REPORTS) copyFileSync(graphOutput('sweep', cacheKey, f), join(outDir, f));
  // Every file the pass loaded is unchanged, so its rows hold for this checkout: the copy names this one.
  try {
    const r = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'));
    writeFileSync(join(outDir, 'report.json'), JSON.stringify({ ...r, checkout }, null, 1));
  } catch { /* a report that can't be read is handed back as it is */ }
  console.log(`sweep: inputs unchanged since ${passedAt}, skipped (its report is in ${outDir})`);
  process.exit(0);
}
// The screen step reports the files its pages requested when the run will record them.
const screenLoads = screenOnly && process.env.HITL_SWEEP_LOADS === '1';
const requested = [];
if (cacheKey) { process.env.HITL_LOAD_TRACK = '1'; await import('../../scripts/studio/load-log.mjs'); }

const kill = setTimeout(() => { console.error(`sweep: timed out after ${timeout} s`); process.exit(124); }, timeout * 1000);
const t0 = wall();
// Geometry, not pixels: the GPU by default, SwiftShader with --software or HITL_GL=software.
// The browser harness is loaded only by a run that uses a browser: importing it makes playwright catch signals.
const harness = () => import('./harness.mjs');
const startHarness = async () => { const m = await harness(); return m.startHarness({ gpu: m.wantGpu() }); };
const H = engine ? null : await startHarness();
const host = engine ? await import('../../scripts/studio/sweep-host.mjs') : null;
if (engine) defaultSignals();
// Started only once this process holds its render lock: the harness re-runs the whole command under
// the lock and exits the first copy, which must not have started a control of its own.
// A signal to the whole group also reaches the git commands it runs; that run ends by the signal too, not by an error.
const control = against ? await startControl(against).catch((e) => { if (e?.signal) { defaultSignals(); process.kill(process.pid, e.signal); } throw e; }) : null;
// The page checks (screen, tooltip) need a browser and do not depend on the engine's sampling, so that
// step starts now and runs alongside it (its rows are added below): the same run's states (mocks and
// their moments, indexed moments, snapshots, seeds) are played there with the page checks alone.
const screen = (() => {
  if (!engine || argv.includes('--no-screen')) return null;
  const sub = join(outDir, 'screen');
  const skip = new Set(['--update-baseline', '--prune', '--engine', '--no-screen', '--strict']);
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--against' || argv[i] === '--out') { i++; continue; }
    if (!skip.has(argv[i])) rest.push(argv[i]);
  }
  // Its own process group, so ending it ends what it started (the render-lock wrapper, the browser).
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest, '--screen-only', '--out', sub], { stdio: ['ignore', 'ignore', 'inherit'], detached: true, env: { ...process.env, HITL_SWEEP_PARENT: String(process.pid), HITL_SWEEP_LOADS: cacheKey ? '1' : '' } });
  reap({ group: child.pid });
  // The step ends with this process however it ends: SIGTERM to the group (the browser closes on it),
  // SIGKILL if anything is still there after a grace period. A parent that is busy or SIGKILLed cannot
  // do this, so the step also watches for its parent (below).
  const stop = () => {
    const alive = () => { try { process.kill(-child.pid, 0); return true; } catch { return false; } };
    if (!alive()) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ }
    for (let i = 0; i < 20 && alive(); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    if (alive()) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }
  };
  process.on('exit', stop);
  // No signal handler on purpose: the engine samples in long synchronous stretches, so a handler would
  // wait for the next turn of the event loop while the default action ends the process at once.
  const done = new Promise((res) => { child.on('exit', (status) => res({ status })); child.on('error', () => res({ status: 'spawn failed' })); });
  return { sub, s0: wall(), done };
})();
// The screen step ends itself when the run that started it is gone (SIGKILLed, or too busy to signal).
if (screenOnly && process.env.HITL_SWEEP_PARENT) {
  const parent = Number(process.env.HITL_SWEEP_PARENT);
  setInterval(() => { try { process.kill(parent, 0); } catch { process.kill(process.pid, 'SIGTERM'); } }, 1000).unref();
}
const found = [];
const errors = [];
// The files the screen step's pages loaded, once it has passed.
let screenLoaded = null;
const windows = [];
// A moment query or snapshot that does not resolve ends the run with its own message, not a stack trace.
const target_ = (spec) => {
  try { return resolveTarget(spec); } catch (e) { console.error(`sweep: ${e.message}`); process.exit(2); }
};
// In a browser run the seeds play alongside the mocks, moments and snapshots, each seed in a browser
// of its own, with a time limit, so a slow or stuck seed can neither slow the ones after it nor use
// up the whole run; the page reports the week it has reached. Their rows join after the others', in
// the order a serial run gives.
const seedRun = { stop: false, harness: null };
async function browserSeeds() {
  const out = { found: [], windows: [], errors: [], requested: [] };
  for (const seed of M.seeds) {
    if (seedRun.stop) break;
    const HS = seedRun.harness = await startHarness();
    if (seedRun.stop) { await HS.close(); break; }
    const { page, errors: e } = await HS.openScene(`quality=low&seed=${seed}${pagePacks}`, { width: 1600, height: 1000 });
    // The seed plays with the index's pacing switches, so its decisions open on the tick that raises them.
    await indexPlay.pinIndexPacing?.(page);
    let week = 0;
    page.on('console', (m) => { const w = /^sweep-progress w(\d+)$/.exec(m.text()); if (w) week = Number(w[1]); });
    const s0 = wall();
    let limit;
    const r = await Promise.race([
      page.evaluate(async (o) => (await import('/blender/checks/sample.js')).sampleSeed(o),
        { seed, weeks: M.weeks, every: M.every, seconds: M.seconds, stagedSeconds: M.stagedSeconds, maxStaged: M.maxStaged, step: M.step, known, worst: acceptedWorst, cropAll, item, only: plan?.seeds[seed] ?? null, screenOnly, packs: M.packs }),
      new Promise((res) => { limit = setTimeout(() => res(null), M.seedLimit * 1000); }),
    ]);
    clearTimeout(limit);
    if (!r) {
      out.errors.push(`seed:${seed}: not done after ${M.seedLimit} s (at week ${week})`);
      console.log(`sweep: seed:${seed} not done after ${M.seedLimit} s, at week ${week}; skipped`);
      // The page is still busy, and closing would wait for it: end its browser outright.
      HS.browser.process?.()?.kill('SIGKILL');
      await HS.close().catch(() => {});
      seedRun.harness = null;
      continue;
    }
    out.found.push(...r.violations);
    out.windows.push(...r.windows);
    console.log(`sweep: seed:${seed} played to week ${r.end.week}${r.end.over ? ` (${r.end.over})` : ''}; windows: ${r.windows.map((w) => `w${w.state.split(':w')[1]} ${w.why}`).join(', ')}`);
    out.errors.push(...e.map((x) => `seed:${seed}: ${x}`));
    console.log(`sweep: seed:${seed} ${r.violations.length} violation(s) in ${Math.round((wall() - s0) / 1000)} s (${Math.round((wall() - t0) / 1000)} s)`);
    if (screenLoads) out.requested.push(...HS.requested());
    await HS.close();
    seedRun.harness = null;
  }
  return out;
}
// Settled into a value, so a failing seed run is reported where its rows join, not as an unhandled
// rejection while the mocks are still playing.
const seedsDone = engine ? null : browserSeeds().then((out) => ({ out }), (err) => ({ err }));
try {
  for (const name of M.mocks) {
    const [mock, era] = name.split('@');
    const o = { name, seconds: M.mockSeconds, every: M.step, known, worst: acceptedWorst, cropAll, item, propDesks: M.propMocks.includes(name) ? M.propDesks : 0, moments: M.momentMocks.includes(name) ? M.moments : null, grid: M.gridMocks.includes(name), screenOnly, packs: M.packs };
    const { page, errors: e } = engine ? { page: null, errors: [] } : await H.openScene(`quality=${era ? 'medium' : 'low'}&mock=${mock}${era ? `&eras&eraArt=${era}` : ''}${pagePacks}`, { width: 1600, height: 1000 });
    // An era scene runs at Medium, where the street's cars and bikes are built (Low leaves them out).
    const r = engine ? await host.hostMock({ ...o, mock, era, ...(era ? { quality: 'medium' } : {}) }) : await page.evaluate(async (o2) => (await import('/blender/checks/sample.js')).sampleMock(o2), o);
    const vs = r.violations;
    found.push(...vs);
    windows.push(...r.windows);
    errors.push(...e.map((x) => `mock:${name}: ${x}`));
    const played = r.windows.find((w) => w.why === 'moments')?.played;
    if (played) console.log(`sweep: mock:${name} played ${played.length} moments: ${played.join(', ')}`);
    console.log(`sweep: mock:${name} ${vs.length} violation(s) (${Math.round((wall() - t0) / 1000)} s)`);
    await page?.close();
  }
  // Indexed moments (scripts/events), each loaded from its snapshot and played through its choice.
  for (const query of [...(plan?.events ?? []), ...(opt('moments') ?? '').split(';').map((x) => x.trim()).filter(Boolean)]) {
    const target = target_({ event: query });
    const row = target.row;
    const label = `event:${row.id}:s${row.seed}${row.bot}w${row.week}`;
    const o = { label, open: M.stagedSeconds, after: 8, every: M.step, choice: row.choice, known, worst: acceptedWorst, cropAll, item, screenOnly, packs: M.packs };
    const { page, errors: e } = engine ? { page: null, errors: [] } : await openAt(H, target, { width: 1600, height: 1000, quality: 'low', query: pagePacks });
    const r = engine ? await host.hostLoaded({ file: target.file, ...o }) : await page.evaluate(async (o2) => (await import('/blender/checks/sample.js')).sampleLoaded(o2), o);
    found.push(...r.violations);
    windows.push(...r.windows.map((w) => ({ ...w, query })));
    errors.push(...e.map((x) => `${label}: ${x}`));
    console.log(`sweep: ${label} ${r.violations.length} violation(s) (${Math.round((wall() - t0) / 1000)} s)`);
    await page?.close();
  }
  // Saved states from find.js scans (--snapshots a.json.gz,b.json.gz), each loaded and played as a
  // moment is, with no decision to answer.
  for (const file of (opt('snapshots') ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const target = target_({ snapshot: file });
    const label = `snap:${basename(file).replace(/\.json(\.gz)?$/, '')}`;
    const o = { label, open: M.stagedSeconds, after: 8, every: M.step, choice: null, known, cropAll, item, screenOnly, packs: M.packs };
    const { page, errors: e } = engine ? { page: null, errors: [] } : await openAt(H, target, { width: 1600, height: 1000, quality: 'low', query: pagePacks });
    const r = engine ? await host.hostLoaded({ file: target.file, ...o }) : await page.evaluate(async (o2) => (await import('/blender/checks/sample.js')).sampleLoaded(o2), o);
    found.push(...r.violations);
    windows.push(...r.windows.map((w) => ({ ...w, snapshot: basename(file) })));
    errors.push(...e.map((x) => `${label}: ${x}`));
    console.log(`sweep: ${label} ${r.violations.length} violation(s) (${Math.round((wall() - t0) / 1000)} s)`);
    await page?.close();
  }
  if (engine) {
    // Each seed in a fresh process (sweep-seed.mjs), so what the mocks and earlier seeds left in the game's
    // modules can't change how it plays, and a fresh dump or replay of any window sees what this run saw. No
    // time limit cuts a seed short; the seed limit applies to browser runs.
    for (const seed of M.seeds) {
      const s0 = wall();
      const r = await seedInChild({ seed, weeks: M.weeks, every: M.every, seconds: M.seconds, stagedSeconds: M.stagedSeconds, maxStaged: M.maxStaged, step: M.step, known, worst: acceptedWorst, cropAll, item, only: plan?.seeds[seed] ?? null, packs: M.packs }, { reap: (group) => reap({ group }) });
      for (const f of r.loaded) globalThis.__hitlLoaded?.add(f);
      found.push(...r.violations);
      windows.push(...r.windows);
      console.log(`sweep: seed:${seed} played to week ${r.end.week}${r.end.over ? ` (${r.end.over})` : ''}; windows: ${r.windows.map((w) => `w${w.state.split(':w')[1]} ${w.why}`).join(', ')}`);
      console.log(`sweep: seed:${seed} ${r.violations.length} violation(s) in ${Math.round((wall() - s0) / 1000)} s (${Math.round((wall() - t0) / 1000)} s)`);
    }
  } else {
    const { out, err } = await seedsDone;
    if (err) throw err;
    found.push(...out.found);
    windows.push(...out.windows);
    errors.push(...out.errors);
    requested.push(...out.requested);
  }
  // The page checks (screen, tooltip) need a browser: the same run's states (mocks and their moments,
  // indexed moments, snapshots, seeds) are played again there with the page checks alone, and its rows
  // join this run's.
  if (screen) {
    const child = await screen.done;
    const { sub, s0 } = screen;
    let sr = null;
    try { sr = JSON.parse(readFileSync(join(sub, 'report.json'), 'utf8')); } catch { /* reported below */ }
    if (!sr) { errors.push(`screen and tooltip step failed (exit ${child.status})`); console.log('sweep: the screen and tooltip step produced no report'); } else {
      found.push(...sr.violations.filter((v) => v.check === 'screen' || v.check === 'tooltip').map(({ status, owner, states, count, ...v }) => ({ ...v, seen: count ?? 1, crop: null })));
      console.log(`sweep: screen and tooltip (browser) ${sr.violations.length} violation(s) (${Math.round((wall() - s0) / 1000)} s)`);
      if (child.status === 0) screenLoaded = sr.loaded ?? null;
    }
  }
} finally {
  // A run that failed before its seeds' rows joined ends the seed still playing.
  if (seedsDone) {
    seedRun.stop = true;
    seedRun.harness?.browser.process?.()?.kill('SIGKILL');
    await seedsDone;
  }
  if (screenLoads && H) requested.push(...H.requested());
  await H?.close();
  clearTimeout(kill);
}

const controlReport = control ? await endControl(control) : null;
if (control && !controlReport) { console.error(`sweep: the run on ${control.label} produced no report`); process.exit(1); }
// What counts as already known: the baseline, or, with --against, what that checkout's run found.
const ref = controlReport ? controlReport.violations.map((v) => ({ key: v.key, worst: v.value })) : baseline.accepted;
const refKeys = ref.map((b) => b.key);
if (controlReport) console.log(`sweep: ${control.label} (${control.rev}) has ${controlReport.violations.length} violation(s) in the same states`);

// One line per distinct violation (worst occurrence), then the new ones' crops.
const byKey = new Map();
for (const v of found) {
  const p = byKey.get(v.key);
  if (!p) byKey.set(v.key, { ...v, states: [v.state], count: v.seen });
  else {
    p.count += v.seen;
    if (!p.states.includes(v.state)) p.states.push(v.state);
    if (v.value > p.value) Object.assign(p, { ...v, states: p.states, count: p.count, crop: v.crop ?? p.crop });
  }
}
const all = [...byKey.values()].sort((a, b) => a.check.localeCompare(b.check) || b.value - a.value);
mkdirSync(outDir, { recursive: true });
// Screen findings are a share of a shape; everything else is metres.
const unit = (v) => (v.check === 'screen' || v.check === 'tooltip' ? ' of the smaller' : ' m');
// A baselined violation that got clearly worse counts as new.
const worst = new Map(ref.map((b) => [b.key, b.worst]));
const worse = (v) => isWorse(v.value, worst.get(v.key));
// A seeded game replays the sim, so any sim change reshuffles who walks where and which moments
// play. In fast mode a new violation seen only in seeded states is advisory (printed, not failed);
// --full or --strict fails on it too. Mocks and the props pass always count.
const strict = full || argv.includes('--strict');
// Indexed moments come from seeded games too, so they count as seed findings.
const seedOnly = (v) => v.states.every((s) => s.startsWith('seed:') || s.startsWith('event:'));
const fresh = [], advisory = [];
for (const v of all) {
  const isNew = !refKeys.includes(v.key) || worse(v);
  if (isNew) (strict || !seedOnly(v) ? fresh : advisory).push(v);
  let shot = '';
  if (v.crop) {
    const file = `${outDir}/${v.key.replace(/[^a-z0-9_-]+/gi, '_')}.png`;
    writeFileSync(file, Buffer.from(v.crop.split(',')[1], 'base64'));
    shot = ` crop ${file}`;
  }
  console.log(`SWEEP ${isNew ? `${worse(v) ? 'WORSE' : 'NEW '}${advisory.includes(v) ? ' (seed, advisory)' : ''}` : 'base'} ${v.check} ${v.detail ?? `${v.a} ~ ${v.b}`} ${v.value}${unit(v)} at ${v.state} t=${v.t}s ${JSON.stringify(v.at)} x${v.count} in ${v.states.length} state(s)${issueOf.has(v.key) ? ` (#${issueOf.get(v.key)})` : ''}${shot}`);
}
// status: baseline, new (fails), or advisory (new, seen only in seeded games, fast mode). Every
// check measures render output, so art owns what it finds.
const status = (v) => (fresh.includes(v) ? 'new' : advisory.includes(v) ? 'advisory' : 'baseline');
writeFileSync(`${outDir}/report.json`, JSON.stringify({ mode: full ? 'full' : (replayed?.mode ?? 'fast'), ...(M.packs ? { packs: M.packs } : {}), checkout, windows, violations: all.map(({ crop, ...v }) => ({ ...v, status: status(v), owner: 'art' })), ...(screenLoads ? { loaded: requestedFiles(requested) } : {}) }, null, 1));
// The same as a markdown table, for a PR comment (crops are named by file, not path).
const md = ['| check | what | value (m, or share on screen) | state | t (s) | status | crop |', '|---|---|---|---|---|---|---|'];
for (const v of all) md.push(`| ${v.check} | ${v.detail ?? `${v.a} ~ ${v.b}`} | ${v.value} | ${v.state} | ${v.t} | ${refKeys.includes(v.key) && !worse(v) ? (controlReport ? 'control' : 'baseline') : 'NEW'} | ${v.crop ? `${v.key.replace(/[^a-z0-9_-]+/gi, '_')}.png` : ''} |`);
writeFileSync(`${outDir}/report.md`, md.join('\n') + '\n');
const gone = refKeys.filter((k) => !byKey.has(k));
// A narrowed run (--mocks, --seeds, --moments) sees only part of the baseline, so only a full run
// lists what it did not see.
if (!opt('mocks') && !opt('seeds') && !opt('moments') && !item && !replayed && !controlReport) for (const k of gone) console.log(`sweep: baseline entry not seen this run: ${k}`);
// The control ran the same states, so what it found and this run did not is gone on this checkout.
if (controlReport) {
  for (const k of new Set(gone)) console.log(`sweep: gone vs ${control.label}: ${k}`);
  console.log(`sweep: ${control.label}'s report is in ${join(outDir, 'control')}`);
}

// Updating keeps accepted entries this run did not see (a seeded moment may not come up every
// time) unless --prune is given; an entry seen again takes the larger worst value.
if (argv.includes('--update-baseline')) {
  const seen = new Map(all.map((v) => [v.key, { key: v.key, worst: v.value, state: v.state }]));
  const kept = argv.includes('--prune') ? [] : baseline.accepted.filter((b) => !seen.has(b.key));
  // An entry seen again keeps its larger worst value and anything else it carries (its issue).
  for (const b of baseline.accepted) if (seen.has(b.key)) { const e = seen.get(b.key); Object.assign(e, { ...b, ...e, worst: Math.max(e.worst, b.worst) }); }
  const accepted = [...kept, ...seen.values()].sort((a, b) => a.key.localeCompare(b.key));
  writeFileSync(BASELINE, JSON.stringify({ accepted }, null, 1) + '\n');
  console.log(`sweep: baseline written with ${accepted.length} entries (${kept.length} kept from before)`);
  console.log(`sweep: a changed baseline needs its media on the PR: commit it, then scripts/baseline-media.sh <pr> --sweep-dir ${outDir}${engine ? ' (its crops come from a --browser run)' : ''}`);
}
if (replayed) {
  const before = new Set(replayed.violations.map((v) => v.key));
  const again = [...before].filter((k) => byKey.has(k)), fixed = [...before].filter((k) => !byKey.has(k));
  console.log(`sweep: replay: ${again.length} of ${before.size} reported violation(s) still present, ${fixed.length} gone${fixed.length ? `: ${fixed.slice(0, 12).join('; ')}${fixed.length > 12 ? '; ...' : ''}` : ''}`);
}
if (errors.length) console.log(`sweep: page errors: ${errors.slice(0, 5).join('; ')}`);
console.log(`sweep: ${all.length} distinct violation(s), ${fresh.length} new, ${advisory.length} new in seeds only (advisory), ${gone.length} not seen; ${Math.round((wall() - t0) / 1000)} s (${full ? 'full' : 'fast'}${strict ? ', strict' : ''})`);
const code = fresh.length && !argv.includes('--update-baseline') || errors.length ? 1 : 0;
// A clean pass is recorded only with the screen step's files too, unless the run had no screen step.
if (!code && cacheKey && (screenLoaded || !screen)) {
  // The reports go first: a record is only trusted with its reports beside it.
  try { mkdirSync(dirname(graphOutput('sweep', cacheKey, 'x')), { recursive: true }); for (const f of REPORTS) copyFileSync(join(outDir, f), graphOutput('sweep', cacheKey, f)); recordGraphPass('sweep', cacheKey, [...(globalThis.__hitlLoaded ?? []), ...(screenLoaded ?? []), BASELINE]); }
  catch (e) { console.error(`sweep: cache: skipped (could not keep the report: ${e.message})`); }
}
process.exit(code);
