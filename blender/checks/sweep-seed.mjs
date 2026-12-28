// One seeded game of an engine sweep (scripts/studio/sweep-host.mjs hostSeed), played in a process of its own.
// The game's modules keep state for the life of a process (caches, shared geometry), so a seed played after other
// scenes in one process could play differently from the same seed played alone; a fresh process per seed plays it
// as a fresh `dump.mjs --sweep-row` or `sweep.mjs --replay` does, so every row a sweep reports reproduces there.
//
// seedInChild(options, { reap }) starts this file as a child in its own process group, hands it the options and
// resolves with hostSeed's result and the child's `pid`. `reap(group)` is called with the child's group, for the caller's reaper to end
// it if the caller dies. With HITL_LOAD_TRACK set, the result also lists the files the child loaded (`loaded`).
// A child that crashes before replying runs once more from the start, and says so (crash-retry.mjs).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { retryCrash } from '../../scripts/studio/crash-retry.mjs';

const SELF = fileURLToPath(import.meta.url);
const startChild = () => spawn(process.execPath, [SELF], { stdio: ['ignore', 'inherit', 'pipe', 'ipc'], detached: true });

export async function seedInChild(options, { reap = () => {}, start = startChild, warn } = {}) {
  const got = await retryCrash(() => new Promise((resolve, reject) => {
    const child = start();
    reap(child.pid);
    let reply = null, err = '';
    // Kept as well as shown: what a child wrote says whether it ran out of memory.
    child.stderr?.on('data', (d) => { process.stderr.write(d); err = (err + d).slice(-65536); });
    child.on('message', (m) => { reply = m; });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      const error = signal ? `signal ${signal}` : `exit ${code}`;
      resolve({ replied: !!reply, signal, error, stderr: err, result: { reply, error, pid: child.pid } });
    });
    child.send(options);
  }), `sweep: seed ${options.seed}`, warn);
  const { reply, error, pid } = got;
  if (reply?.error) throw new Error(`sweep: seed ${options.seed}: ${reply.error}`);
  if (!reply?.r) throw new Error(`sweep: seed ${options.seed} ended without a result (${error})`);
  return { ...reply.r, loaded: reply.loaded ?? [], pid };
}

if (process.argv[1] === SELF) {
  // Signals take their default action, as in the parent, and the parent's reaper ends this group; a parent that
  // goes away between weeks ends it too.
  process.on('disconnect', () => process.exit(1));
  process.once('message', async (options) => {
    try {
      if (process.env.HITL_LOAD_TRACK) await import('../../scripts/studio/load-log.mjs');
      const host = await import('../../scripts/studio/sweep-host.mjs');
      const r = await host.hostSeed(options);
      const loaded = [...(globalThis.__hitlLoaded ?? [])];
      process.send({ r, loaded }, () => process.exit(0));
    } catch (e) {
      process.send({ error: e?.stack ?? String(e) }, () => process.exit(1));
    }
  });
}
