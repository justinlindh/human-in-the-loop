// Build the seeded event index and save-state snapshots for find.js and --moment consumers.
//   node scripts/events/build.js [--seeds 1-20] [--bots balanced,sensible,allHumans]
//     [--weeks 1040] [--jobs N] [--force] [--profile <file.json>]
// Completed indexes live at <cache>/<sim hash>/{events.jsonl.gz,meta.json,snapshots/}.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync, statSync, mkdtempSync, renameSync, linkSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { availableParallelism } from 'node:os';
import { CACHE, simHash, indexDir } from './lib.js';
import { guardCrash } from '../studio/crash-retry.mjs';
import { takeGames } from '../tools/game-pool.mjs';

// Set by a SIGINT or SIGTERM: the process then leaves by finishing, never by process.exit, because
// exiting the process while worker threads are still shutting down can abort it.
let stopCode = 0;

if (!isMainThread) {
  const { play } = await import('./play.js');
  const flag = new Int32Array(workerData.stop);
  parentPort.on('message', (run) => parentPort.postMessage(play(run, () => Atomics.load(flag, 0) === 1)));
} else {
  await guardCrash('event-build');
  try { await build(); }
  catch (err) {
    // An interrupt makes the workers exit under build(), so the failure it reports is the interrupt's own.
    if (!stopCode) console.error(`events: ${err.message}`);
    process.exitCode = 2;
  }
  if (stopCode) process.exitCode = stopCode;
}

function options(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (name === '--force') { values.force = true; continue; }
    if (!['--seeds', '--bots', '--weeks', '--jobs', '--profile'].includes(name)) throw new Error(`unknown option: ${name}`);
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${name} needs a value`);
    values[name.slice(2)] = argv[++i];
  }
  const positive = (value, name) => {
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 1) throw new Error(`${name} must be a positive integer`);
    return n;
  };
  const seeds = (values.seeds ?? '1-20').split(',').flatMap((part) => {
    if (!/^\d+(?:-\d+)?$/.test(part)) throw new Error(`invalid seed range: ${part}`);
    const [a, b = a] = part.split('-').map(Number);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b < a || b - a > 100000) throw new Error(`invalid seed range: ${part}`);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
  if (new Set(seeds).size !== seeds.length) throw new Error('seeds must not overlap');
  const bots = (values.bots ?? 'balanced,sensible,allHumans').split(',');
  if (new Set(bots).size !== bots.length || bots.some((b) => !/^[A-Za-z][A-Za-z0-9]*$/.test(b))) throw new Error('bots must be distinct bot names');
  return { ...values, seeds, bots, weeks: positive(values.weeks ?? 1040, '--weeks'), jobs: positive(values.jobs ?? Math.min(8, availableParallelism()), '--jobs') };
}

function reapStaleBuilds() {
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const entry of readdirSync(CACHE, { withFileTypes: true })) {
    const match = /^\.build-[a-f0-9]{16}-([1-9]\d*)-[A-Za-z0-9]{6}(?:-previous)?$/.exec(entry.name);
    if (!entry.isDirectory() || !match) continue;
    const pid = Number(match[1]), path = join(CACHE, entry.name);
    if (!Number.isSafeInteger(pid)) continue;
    try {
      if (statSync(path).mtimeMs >= cutoff) continue;
      try { process.kill(pid, 0); }
      catch (err) {
        // Only ESRCH proves the owner is gone; permission errors must keep its files.
        if (err.code === 'ESRCH') rmSync(path, { recursive: true, force: true });
      }
    } catch { /* Another builder may have removed this directory. */ }
  }
}

async function build() {
  const { seeds, bots, weeks, jobs, force, profile } = options(process.argv.slice(2));
  const { BOTS } = await import('../../src/sim/bots.js');
  for (const bot of bots) if (!Object.hasOwn(BOTS, bot)) throw new Error(`unknown bot: ${bot}`);
  const started = performance.now();
  const hash = simHash(), dir = indexDir(hash);
  mkdirSync(CACHE, { recursive: true });
  reapStaleBuilds();
  // One build per index at a time: a second build for the same code waits, then finds the index the
  // first published and keeps it (so a reader never sees it swapped out), unless --force.
  const release = await lockIndex(hash);
  try { await publish(); } finally { release(); }

  async function publish() {
  if (existsSync(join(dir, 'events.jsonl.gz')) && !force) {
    console.log(`events: an index for this code (${hash}) already exists at ${dir}; --force rebuilds it`);
    return;
  }
  // Taken before the interrupt handlers below, so a signal during the wait in line ends the build at once.
  const lease = await takeGames(Math.min(jobs, seeds.length * bots.length));
  const staging = mkdtempSync(join(CACHE, `.build-${hash}-${process.pid}-`));
  const backup = `${staging}-previous`;
  const workers = new Set();
  let interrupted = false;
  const cleanup = () => rmSync(staging, { recursive: true, force: true });
  // An interrupt raises the shared stop flag: each worker's game returns at its next week, the pool
  // stops handing out runs, and build() terminates only idle workers before removing the staging
  // directory. Terminating a worker mid-write can abort the whole process.
  const stop = new SharedArrayBuffer(4);
  const interrupt = (signal) => {
    if (interrupted) return;
    interrupted = true;
    stopCode = signal === 'SIGINT' ? 130 : 143;
    Atomics.store(new Int32Array(stop), 0, 1);
  };
  const onInt = () => interrupt('SIGINT'), onTerm = () => interrupt('SIGTERM');
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);
  try {
    mkdirSync(join(staging, 'snapshots'));
    const runs = bots.flatMap((bot) => seeds.map((seed) => ({ bot, seed, weeks, dir: staging, profile: !!profile })));
    const results = new Array(runs.length);
    let next = 0, done = 0;
    await Promise.all(Array.from({ length: lease.games }, async () => {
      const w = new Worker(new URL(import.meta.url), { workerData: { stop } });
      workers.add(w);
      try {
        while (next < runs.length && !interrupted) {
          const i = next++;
          results[i] = await new Promise((res, rej) => {
            const clear = () => { w.off('message', message); w.off('error', error); w.off('exit', exit); };
            const message = (result) => { clear(); res(result); };
            const error = (err) => { clear(); rej(err); };
            const exit = (code) => error(new Error(`worker exited before returning a run (${code})`));
            w.once('message', message); w.once('error', error); w.once('exit', exit);
            w.postMessage(runs[i]);
          });
          done++;
          if (done % 10 === 0 || done === runs.length) console.log(`events: ${done}/${runs.length} runs (${Math.round((performance.now() - started) / 1000)} s)`);
        }
      } finally { await w.terminate(); workers.delete(w); }
    }));
    // The games are over; writing the index holds nobody else up.
    lease.release();
    if (interrupted) throw new Error('interrupted');
    const finish = performance.now();
    const all = results.flatMap((r) => r.rows);
    all.sort((a, b) => a.bot.localeCompare(b.bot) || a.seed - b.seed || a.week - b.week);
    const sorted = performance.now();
    const json = all.map((r) => JSON.stringify(r)).join('\n') + '\n';
    const serialized = performance.now();
    const gz = gzipSync(json);
    const compressed = performance.now();
    writeFileSync(join(staging, 'events.jsonl.gz'), gz);
    const snaps = readdirSync(join(staging, 'snapshots'));
    const bytes = snaps.reduce((n, f) => n + statSync(join(staging, 'snapshots', f)).size, 0);
    writeFileSync(join(staging, 'meta.json'), JSON.stringify({ hash, seeds, bots, weeks, rows: all.length, snapshots: snaps.length, builtAt: new Date().toISOString() }, null, 1));
    // Publish only a complete directory. A forced rebuild keeps the old index readable until here.
    if (existsSync(dir)) renameSync(dir, backup);
    try { renameSync(staging, dir); }
    catch (err) {
      if (existsSync(backup) && !existsSync(dir)) renameSync(backup, dir);
      throw err;
    }
    rmSync(backup, { recursive: true, force: true });
    const io = performance.now() - compressed;
    // Ignore unpublished builds when retaining the three most recent completed indexes.
    const old = readdirSync(CACHE).filter((d) => /^[a-f0-9]{16}$/.test(d) && d !== hash && existsSync(join(CACHE, d, 'meta.json'))).sort((a, b) => statSync(join(CACHE, b)).mtimeMs - statSync(join(CACHE, a)).mtimeMs);
    for (const d of old.slice(2)) rmSync(join(CACHE, d), { recursive: true, force: true });
    if (profile) writeFileSync(resolve(profile), JSON.stringify({ jobs: Math.min(lease.games, runs.length), wall: performance.now() - started, runs: results.map((r) => r.profile), final: { sort: sorted - finish, serialization: serialized - sorted, compression: compressed - serialized, io } }, null, 2));
    console.log(`events: ${all.length} rows, ${snaps.length} snapshots (${(bytes / 1e6).toFixed(1)} MB) from ${runs.length} runs in ${Math.round((performance.now() - started) / 1000)} s -> ${dir}`);
  } finally {
    await Promise.all([...workers].map((w) => w.terminate()));
    cleanup();
    if (!interrupted) {
      process.off('SIGINT', onInt);
      process.off('SIGTERM', onTerm);
    }
  }
  }
}

// Takes <cache>/.lock-<hash> and returns its release. The lock is linked into place already holding
// this pid, so no reader ever sees it empty. A lock whose pid is gone (or that is past LOCK_MAX_MS)
// is stale: one waiter takes it over by renaming it aside, which only one rename can win; a live
// holder is waited on.
async function lockIndex(hash) {
  // A lock older than LOCK_MAX_MS is stale whatever its pid says (a recycled pid must not hold builds
  // forever); an unreadable one younger than LOCK_FRESH_MS may still be a builder's own and is waited on.
  const LOCK_MAX_MS = 60 * 60 * 1000, LOCK_FRESH_MS = 10 * 1000;
  const lock = join(CACHE, `.lock-${hash}`), mine = String(process.pid);
  const temp = `${lock}.${mine}.tmp`;
  let said = false;
  for (;;) {
    writeFileSync(temp, mine);
    try { linkSync(temp, lock); return () => { try { if (readFileSync(lock, 'utf8') === mine) rmSync(lock, { force: true }); } catch { /* already gone */ } }; }
    catch (err) { if (err.code !== 'EEXIST') throw err; }
    finally { rmSync(temp, { force: true }); }
    let text, age;
    try { text = readFileSync(lock, 'utf8'); age = Date.now() - statSync(lock).mtimeMs; } catch { continue; }
    const holder = Number(text);
    let stale = age > LOCK_MAX_MS;
    if (!stale && Number.isSafeInteger(holder) && holder > 0) { try { process.kill(holder, 0); } catch (err) { stale = err.code === 'ESRCH'; } }
    else if (!stale) stale = age > LOCK_FRESH_MS;
    if (stale) {
      const aside = `${lock}.stale-${mine}`;
      try { renameSync(lock, aside); } catch { continue; }
      // Another waiter may have replaced the stale lock first: put a live one back.
      if (readFileSync(aside, 'utf8') !== text) { try { linkSync(aside, lock); } catch { /* a newer lock is in place */ } }
      rmSync(aside, { force: true });
      continue;
    }
    if (!said) { console.log(`events: another build of this index is running (pid ${holder || 'unknown'}); waiting for it`); said = true; }
    await new Promise((r) => setTimeout(r, 250));
  }
}
