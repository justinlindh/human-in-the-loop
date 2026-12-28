#!/usr/bin/env node
// Says which steps of a release run took much longer than usual.
// Usage: node scripts/tools/release-times.mjs --run <run id> [--state <dir>] [--remote <dir>]
//   Reads the step ledgers (<sha>.tsv) and time records (<sha>.times) under --state (default
//   HITL_RELEASE_STATE or ~/.cache/hitl-ci/release). --remote is the running release's GitHub output
//   directory: with it, --sha <sha> is needed and the run's own times are added to <sha>.times.
// A step is compared with the median of the last five earlier runs that played it in the same place
// (here or on GitHub), and needs three of them. It is named when it took over twice that and at least two
// minutes more. Exit 0 whatever it finds, 2 on bad usage.
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const usage = 'usage: node scripts/tools/release-times.mjs --run <run id> [--state <dir>] [--remote <dir> --sha <sha>]';
const bad = (why) => { console.error(`release-times: ${why}\n${usage}`); process.exit(2); };
const got = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i].replace(/^--/, '');
  if (!['run', 'state', 'remote', 'sha'].includes(key) || !process.argv[i + 1]) bad(`bad argument ${process.argv[i]}`);
  got[key] = process.argv[i + 1];
}
if (!got.run) bad('--run is needed');
if (got.remote && !got.sha) bad('--remote needs --sha');
const state = got.state ?? process.env.HITL_RELEASE_STATE ?? join(homedir(), '.cache/hitl-ci/release');
if (!existsSync(state)) bad(`no such directory: ${state}`);

const TIMES = 2, MORE = 120, LAST = 5, ENOUGH = 3;
// These play on GitHub or here, and a ledger does not say which: only a time record does.
const SPLIT = ['test:full', 'test:balance'];
const PARTS = ['exits', 'balance', 'full'];

const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const rows = (file) => read(file).split('\n').map((l) => l.split('\t')).filter((f) => f.length === 5);
// One entry per step a run passed: { run, at, where, name, secs }.
function ledger(file) {
  const open = new Map(), out = [];
  for (const [at, run, , step, result] of rows(file)) {
    const key = `${run} ${step}`;
    if (result === 'start') open.set(key, Number(at));
    else if (result === 'pass' && open.has(key)) {
      if (step !== 'prewarm') out.push({ run, at: open.get(key), where: 'here', name: step, secs: Number(at) - open.get(key) });
      open.delete(key);
    }
  }
  return out;
}

const files = readdirSync(state);
const steps = files.filter((f) => f.endsWith('.tsv')).flatMap((f) => ledger(join(state, f)));
const records = files.filter((f) => f.endsWith('.times')).flatMap((f) => rows(join(state, f))
  .map(([at, run, where, name, secs]) => ({ run, at: Number(at), where, name, secs: Number(secs) })));

if (got.remote) {
  const now = Math.floor(Date.now() / 1000);
  const own = [];
  // Without a GitHub run of its own, every step of this run played here.
  if (got.remote === 'none') own.push(...steps.filter((s) => s.run === got.run && SPLIT.includes(s.name)));
  else {
    const notes = read(join(got.remote, 'notes'));
    for (const part of PARTS) {
      if (read(join(got.remote, `${part}.rc`)).trim() !== '0' || notes.includes(`release-remote: ${part} `)) continue;
      const out = read(join(got.remote, `${part}.out`));
      const shards = out.match(/^remote-balance: run \d+, (\d+) shard/m)?.[1];
      const secs = out.match(/^remote-balance: slowest shard (\d+)s$/m)?.[1];
      if (shards && secs) own.push({ run: got.run, at: now, where: 'github', name: `${part}/${shards}`, secs: Number(secs) });
    }
  }
  const fresh = own.filter((o) => !records.some((r) => r.run === o.run && r.where === o.where && r.name === o.name));
  if (fresh.length) {
    try { appendFileSync(join(state, `${got.sha}.times`), fresh.map((r) => `${r.at}\t${r.run}\t${r.where}\t${r.name}\t${r.secs}\n`).join('')); }
    catch (e) { console.log(`release: this run's times are not kept (${e.code ?? e.message})`); }
    records.push(...fresh);
  }
}

const all = [...steps.filter((s) => !SPLIT.includes(s.name)), ...records];
const mine = all.filter((s) => s.run === got.run);
let compared = 0, slow = 0;
for (const s of mine) {
  const before = all.filter((o) => o.run !== got.run && o.where === s.where && o.name === s.name && o.at < s.at)
    .sort((a, b) => a.at - b.at).slice(-LAST).map((o) => o.secs).sort((a, b) => a - b);
  if (before.length < ENOUGH) continue;
  compared++;
  const mid = Math.floor(before.length / 2);
  const usual = before.length % 2 ? before[mid] : Math.round((before[mid - 1] + before[mid]) / 2);
  if (s.secs <= usual * TIMES || s.secs - usual < MORE) continue;
  slow++;
  const [part, shards] = s.name.split('/');
  console.log(s.where === 'github'
    ? `release: slower than usual: ${part} on GitHub, slowest of ${shards} shard(s) ${s.secs}s (usually ${usual}s)`
    : `release: slower than usual: ${s.name} ${s.secs}s (usually ${usual}s)`);
}
if (!compared) console.log('release: not enough earlier runs to say whether a step was slower than usual');
else if (!slow) console.log(`release: none of ${compared} steps took much longer than usual`);
