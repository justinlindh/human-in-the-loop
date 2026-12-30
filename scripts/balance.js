// Headless balance harness: node scripts/balance.js --seeds 100 [--bots balanced,sensible] [--jobs 4] [--set path=value]
// crises = unrecoverable outages plus bridge loans taken. Prints an era-by-era table after the main one.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as bot from '../src/sim/bots.js';
import { B } from '../src/sim/balance.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERA_STARTS } from '../src/data/era-modes.js';
import { EARLY_ORDER } from '../src/data/early-eras.js';
import { ERA_IDS } from '../src/data/eras.js';
import { guardCrash } from './studio/crash-retry.mjs';

// On GitHub this file also plays older trees, whose bots can't be told how to play a part of the game.
const { runBot, BOTS, PLAY = {} } = bot;

// Bots run in parallel worker threads by default, a few at a time so a run stays polite on a shared machine.
const DEFAULT_JOBS = 3;

// --set eraStarts.plateau.exitMrrMult=0.6 overrides one number in B for this run (repeatable); a switch
// takes true or false (--set mail.enabled=true).
function applySets(sets) {
  for (const [path, value] of sets) {
    const keys = path.split('.');
    let obj = B;
    for (const k of keys.slice(0, -1)) obj = obj?.[k];
    const last = keys.at(-1);
    const kind = typeof value === 'boolean' ? 'boolean' : 'number';
    if (!obj || typeof obj[last] !== kind) throw new Error(`--set ${path}: not a ${kind === 'boolean' ? 'switch' : 'number'} in B`);
    obj[last] = value;
  }
}

// One bot over the seeds; only what the tables and the JSON need, so it can cross a thread.
function runSeeds(name, seeds, startEra, startMode, play) {
  const out = [];
  for (const seed of seeds) {
    const r = runBot(name, seed, undefined, { founding: { startEra, startMode }, options: play });
    const mult = r.state.founding?.eraScoreMult ?? 1;
    out.push({
      exited: r.exited, won: r.won, reason: r.reason, weeks: r.weeks, score: r.score, raw: r.score / (mult || 1),
      elapsedWeeks: r.weeks - (r.state.founding?.takeoverWeek ?? 0),
      peakMrr: r.peakMrr, maxStage: r.maxStage, firstLaunch: r.firstLaunch, stageWeeks: r.stageWeeks, eras: r.eras,
      resignations: r.resignations, incidents: r.incidents, crises: r.crises,
      caught: r.state.stats.caught, breaches: r.state.stats.breaches,
      // The run's identity, as pair.js has it: a new state field changes no ending, weeks, score or rng.
      hash: [r.reason, r.weeks, r.score, r.state.rng?.s].join('|'),
    });
  }
  return out;
}

if (!isMainThread) {
  applySets(workerData.sets);
  parentPort.postMessage(runSeeds(workerData.name, workerData.seeds, workerData.startEra, workerData.startMode, workerData.play));
} else {
  await guardCrash('balance');
  await main();
}

// --baseline main: origin/main's own balance.js played on the same bots, seeds, era and mode (never with
// --set), in a temporary worktree. The result is cached under ~/.cache/hitl-ci/balance
// (HITL_BALANCE_CACHE_DIR moves it, HITL_NO_CHECK_CACHE=1 turns it off), keyed by the content of main's
// src/sim and src/data, main's balance.js, the arguments and Node, so it is played once per main.
async function mainBaseline({ seeds, bots, startEra, startMode, jobs }) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
  try { git(['fetch', '-q', 'origin', 'main']); } catch { /* offline: use the origin/main we have */ }
  const files = git(['ls-tree', '-r', 'origin/main', '--', 'src/sim', 'src/data', 'scripts/balance.js']).split('\n')
    .filter((l) => l && !l.endsWith('.test.js')).map((l) => l.split('\t').reverse().join(' '));
  const key = createHash('sha256').update(JSON.stringify({ files, seeds, bots, startEra, startMode, node: process.version })).digest('hex').slice(0, 24);
  const dir = process.env.HITL_BALANCE_CACHE_DIR || join(homedir(), '.cache', 'hitl-ci', 'balance');
  const file = join(dir, `${key}.json`);
  const useCache = process.env.HITL_NO_CHECK_CACHE !== '1';
  if (useCache && existsSync(file)) {
    try {
      const cached = JSON.parse(readFileSync(file, 'utf8'));
      console.log(`baseline: origin/main read from the cache (${key.slice(0, 8)}), not played`);
      return cached;
    } catch { /* damaged entry: play it again */ }
  }
  const { createWorktree } = await import('./tools/worktree.mjs');
  const wt = await createWorktree({ repo: root, rev: 'origin/main', label: 'balance' });
  try {
    const out = join(wt.tmp, 'base.json');
    const { done } = wt.spawn(process.execPath, ['scripts/balance.js', '--seeds', String(seeds), '--bots', bots.join(','),
      '--start-era', startEra, '--start-mode', startMode, '--jobs', String(jobs), '--json', out], { stdio: ['ignore', 'ignore', 'inherit'] });
    const code = await done;
    if (code !== 0) throw Object.assign(new Error(`origin/main's balance.js exited ${code}`), { code: code === 75 ? 'GAME_WAIT' : undefined });
    const result = JSON.parse(readFileSync(out, 'utf8'));
    if (useCache) {
      mkdirSync(dir, { recursive: true });
      const tmpFile = `${file}.${process.pid}.tmp`;
      writeFileSync(tmpFile, JSON.stringify(result));
      renameSync(tmpFile, file);
      for (const n of readdirSync(dir)) {
        const f = join(dir, n);
        if (Date.now() - statSync(f).mtimeMs > 14 * 864e5) rmSync(f, { force: true });
      }
    }
    console.log(`baseline: played origin/main (${key.slice(0, 8)})`);
    return result;
  } finally {
    wt.disposeSync();
  }
}

// Places in the machine's game pool for up to `want` games at once, waiting in line for them. Not loaded on
// GitHub (unless HITL_GAME_POOL=on), whose shards run this file in older trees that lack the pool.
async function takePlaces(want) {
  if (process.env.GITHUB_ACTIONS && process.env.HITL_GAME_POOL !== 'on') return { games: want, release() {} };
  const { takeGames } = await import('./tools/game-pool.mjs');
  try { return await takeGames(want); } catch (e) {
    console.error(`balance: ${e.message}`);
    process.exit(e.code === 'GAME_WAIT' ? 75 : 1);
  }
}

async function main() {
  const { trackRun } = await import('./lib/timing.js');
  const { compare, markdown } = await import('./events/pair-report.js');
  const args = process.argv.slice(2);
  const arg = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
  const fail = (message) => { console.error(`balance: ${message}`); process.exit(2); };
  const seeds = Number(arg('seeds', 100));
  const bots = arg('bots', Object.keys(BOTS).join(',')).split(',');
  const startEra = arg('start-era', 'classic');
  const startMode = arg('start-mode', 'garage');
  // What every bot is told about a part of its play; --training is short for --play training=.
  const training = arg('training', null);
  const told = [...(training === null ? [] : [['training', training]]), ...args.flatMap((a, i) => (a === '--play' ? [(args[i + 1] ?? '').split('=')] : []))];
  const json = arg('json', null);
  const baseline = arg('baseline', null);
  const jobs = Number(arg('jobs', DEFAULT_JOBS));
  const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1] ?? ''] : [])).map((s) => {
    const [path, value] = s.split('=');
    if (path && (value === 'true' || value === 'false')) return [path, value === 'true'];
    if (!path || value === undefined || value === '' || !Number.isFinite(Number(value))) fail(`--set wants path=number or path=true|false, got ${s}`);
    return [path, Number(value)];
  });
  if (!Number.isSafeInteger(seeds) || seeds < 1) fail('--seeds must be a positive whole number');
  if (!Number.isSafeInteger(jobs) || jobs < 1) fail('--jobs must be a positive whole number');
  if (!Object.hasOwn(ERA_STARTS, startEra)) fail(`unknown starting era: ${startEra}`);
  if (!['garage', 'takeover'].includes(startMode)) fail('unknown starting mode');
  if (startMode === 'takeover' && !Object.hasOwn(B.takeover.scoreMult, startEra)) fail('takeover requires ChatGBT or Agents');
  if (bots.some((bot) => !Object.hasOwn(BOTS, bot))) fail('unknown bot');
  for (const [part, choice] of told) {
    if (!Object.hasOwn(PLAY, part)) fail(`--play knows ${Object.keys(PLAY).join(', ')}, got ${part}`);
    if (!PLAY[part].includes(choice)) fail(`--play ${part}= wants ${PLAY[part].join(', ')}`);
  }
  const play = Object.fromEntries(told);
  try { applySets(sets); } catch (e) { fail(e.message); }
  let base;
  if (baseline === 'main') {
    try { base = await mainBaseline({ seeds, bots, startEra, startMode, jobs }); } catch (e) {
      // Main's own run has already said that it got no place in the game pool.
      if (e.code === 'GAME_WAIT') process.exit(75);
      fail(`baseline main: ${e.message}`);
    }
  } else if (baseline) {
    try { base = JSON.parse(readFileSync(baseline, 'utf8')); } catch { fail('cannot read baseline JSON'); }
    if (!base?.runs || typeof base.runs !== 'object') fail('baseline must contain runs');
  }
  // --shard i/n plays every n-th run of the whole set and writes it to --part-out; --parts <dir>
  // reports from those files and plays nothing.
  const shardArg = arg('shard', null), partsDir = arg('parts', null);
  const [shard, of] = shardArg ? shardArg.split('/').map(Number) : [0, 1];
  if (shardArg && !(Number.isSafeInteger(shard) && Number.isSafeInteger(of) && shard >= 0 && shard < of && arg('part-out', null))) fail('--shard wants i/n with 0 <= i < n, and --part-out');
  const seedsOf = (name) => Array.from({ length: seeds }, (_, i) => i + 1).filter((seed) => (bots.indexOf(name) * seeds + seed - 1) % of === shard);
  // games: the bot games this process played (a --baseline main run logs its own record).
  trackRun('balance', { seeds, bots: bots.join(','), startEra, startMode, games: partsDir ? 0 : bots.reduce((n, name) => n + seedsOf(name).length, 0) });

  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  const all = {};
  if (partsDir) {
    const parts = readdirSync(partsDir).map((f) => JSON.parse(readFileSync(join(partsDir, f), 'utf8')));
    for (const name of bots) {
      const got = Object.assign({}, ...parts.map((p) => p[name]));
      all[name] = seedsOf(name).map((seed) => got[seed] ?? fail(`--parts has no run for ${name} seed ${seed}`));
    }
  } else {
    // After mainBaseline(), whose own run takes its places while this one holds none.
    const places = await takePlaces(Math.min(jobs, bots.length));
    if (jobs === 1) {
      for (const name of bots) all[name] = runSeeds(name, seedsOf(name), startEra, startMode, play);
    } else {
      const queue = [...bots];
      const worker = async () => {
        while (queue.length) {
          const name = queue.shift();
          all[name] = await new Promise((resolve, reject) => {
            const w = new Worker(new URL(import.meta.url), { workerData: { name, seeds: seedsOf(name), startEra, startMode, play, sets } });
            w.once('message', resolve);
            w.once('error', reject);
            w.once('exit', (code) => { if (code) reject(new Error(`worker ${name} exited with ${code}`)); });
          });
        }
      };
      await Promise.all(Array.from({ length: places.games }, worker));
    }
    places.release();
  }
  if (shardArg) {
    writeFileSync(arg('part-out', null), JSON.stringify(Object.fromEntries(bots.map((name) => [name, Object.fromEntries(seedsOf(name).map((seed, i) => [seed, all[name][i]]))]))));
    return;
  }

  const rows = [];
  const runs = {};
  for (const name of bots) {
    const results = all[name];
    results.forEach((r, i) => {
      runs[`${name}:${i + 1}`] = {
        reason: r.reason, exited: r.exited, won: r.won, weeks: r.weeks, score: r.score,
        incidents: r.incidents, caught: r.caught, breaches: r.breaches, elapsedWeeks: r.elapsedWeeks, hash: r.hash,
      };
    });
    const reasons = {};
    for (const r of results) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
    rows.push({
      bot: name,
      exit: `${Math.round((100 * results.filter((r) => r.exited).length) / seeds)}%`,
      floor: median(results.map((r) => r.stageWeeks[1] ?? 9999)),
      hqWeek: median(results.map((r) => r.stageWeeks[2] ?? 9999)),
      reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '),
      weeks: median(results.map((r) => r.weeks)),
      playedWeeks: median(results.map((r) => r.elapsedWeeks)),
      firstLaunch: median(results.map((r) => r.firstLaunch ?? 999)),
      pastOpening: `${Math.round(100 * results.filter((r) => r.weeks > B.preinternet.weeks).length / seeds)}%`,
      peakMrr: fmt(median(results.map((r) => r.peakMrr))),
      score: fmt(median(results.map((r) => r.score))),
      hq: `${Math.round((100 * results.filter((r) => r.maxStage === 2).length) / seeds)}%`,
      resign: median(results.map((r) => r.resignations)),
      incidents: median(results.map((r) => r.incidents)),
      crises: median(results.map((r) => r.crises)),
    });
  }
  console.log(`seeds per bot: ${seeds}, start: ${startEra}/${startMode}, through the career checkpoint${Object.entries(play).map(([part, choice]) => (choice === PLAY[part][0] ? '' : `, ${part} ${choice}`)).join('')}${sets.length ? `, set ${sets.map(([p, v]) => `${p}=${v}`).join(' ')}` : ''}`);
  console.table(rows);
  const pooled = bots.flatMap((name) => all[name]);
  const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
  console.log(`mean score ${fmt(mean(pooled.map((r) => r.score)))} over every bot and seed, before the era factor ${fmt(mean(pooled.map((r) => r.raw)))}`);

  // Era by era after the starting one: how many runs reached each era, and median cash, staff, and MRR on arrival.
  // From an early start, reaching the next chapter means surviving the one before it (the dot-com bust, say).
  const timeline = [...EARLY_ORDER, ...ERA_IDS];
  const eraRows = [];
  for (const name of bots) {
    for (const era of timeline.slice(timeline.indexOf(startEra) + 1)) {
      const at = all[name].map((r) => r.eras[era]).filter(Boolean);
      eraRows.push({
        bot: name, era, reached: `${Math.round((100 * at.length) / seeds)}%`,
        cash: fmt(median(at.map((e) => e.cash))), staff: median(at.map((e) => e.staff)), mrr: fmt(median(at.map((e) => e.mrr))),
      });
    }
  }
  console.table(eraRows);
  if (json) writeFileSync(json, JSON.stringify({ startEra, startMode, play, seeds, bots, runs }, null, 2));
  if (base) {
    const paired = compare(base.runs, runs);
    if (paired.onlyA.length || paired.onlyB.length) fail('baseline and run seed sets differ');
    console.log(markdown(paired, { a: `${base.startEra}/${base.startMode ?? 'garage'}`, b: `${startEra}/${startMode}` }));
  }
}
