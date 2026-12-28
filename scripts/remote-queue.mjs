// The line for GitHub's runners (scripts/remote-balance.mjs takes a turn before it starts a run). Runs
// play side by side while their shards still to finish add up to SLOTS at most, which leaves runners
// free for ci and release.yml. Places are served first come, first served. A run that does not fit is passed by smaller
// ones only until it has waited PASS, then nothing behind it starts. A front place is a release: it
// starts at once, its jobs taking GitHub's runners as they come free, and while it is held (until its
// run ends) no other run starts. A place in line is a file naming its process; a process that has gone
// has none.
//
//   node scripts/remote-queue.mjs    the runs playing now and when each expects to end
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SLOTS = 14;
const POLL = Number(process.env.HITL_REMOTE_QUEUE_POLL ?? 30000);
const PASS = Number(process.env.HITL_REMOTE_QUEUE_PASS ?? 15 * 60000);
const queueDir = () => process.env.HITL_REMOTE_QUEUE ?? join(homedir(), '.cache', 'hitl-ci', 'remote-balance-queue');

// GitHub's API limit belongs to the account, so other work can spend it. Time spent waiting for its
// reset counts against no time limit: deadlines are read on this clock, which stands still meanwhile.
let waited = 0;
export const now = () => Date.now() - waited;

// Runs `call`, and when it fails on the API limit, waits until `reset()` (epoch ms) and runs it again.
export async function throughLimit(call, reset, log = console.log) {
  for (;;) {
    try { return call(); } catch (e) {
      if (!/rate limit/i.test(`${e.stderr ?? ''} ${e.message}`)) throw e;
      const ms = Math.max(0, reset() - Date.now());
      log(`remote-balance: GitHub's API limit is spent; waiting ${Math.ceil(ms / 60000)} min for it to reset`);
      await new Promise((r) => setTimeout(r, ms));
      waited += ms;
    }
  }
}

// When a process started, which tells it from a later one given the same pid; null when it has gone.
function started(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch { return null; }
}

// The places in line, earliest first, clearing those whose process has gone. A place that does not say
// how many shards it wants is taken to want them all.
function line(dir) {
  return readdirSync(dir).filter((name) => /^\d+-\d+-\d+$/.test(name)).sort().flatMap((name) => {
    const [at, pid, start] = name.split('-');
    if (started(pid) !== start) { rmSync(join(dir, name), { force: true }); return []; }
    let said = {};
    try { said = JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { /* wants them all */ }
    return [{ name, front: Number(at) === 0, since: said.since ?? Number(at), need: said.need ?? SLOTS, going: said.going === true }];
  });
}

// The shards a run still holds: those of its `said` whose `play` job has not finished. A job GitHub
// does not list yet counts as held.
export function held(said, jobs) {
  const play = jobs.filter((j) => j.name.startsWith('play'));
  const left = play.filter((j) => j.status !== 'completed').length;
  return Math.min(said, left + Math.max(0, said - play.length));
}

// The shards held by the balance runs GitHub has not finished, whoever started them. `gh(args)`
// resolves to what gh printed. A run whose name does not say how many it wants counts as wanting them
// all, and one whose jobs cannot be read as holding all it wants.
export async function shardsHeld(gh) {
  const runs = JSON.parse(await gh(['run', 'list', '--workflow', 'balance.yml', '--limit', '100', '--json', 'databaseId,status,displayTitle']));
  let sum = 0;
  for (const run of runs.filter((r) => r.status !== 'completed')) {
    const said = Number(/^balance n(\d+)-/.exec(run.displayTitle)?.[1] ?? SLOTS);
    let jobs = [];
    try { jobs = JSON.parse(await gh(['run', 'view', String(run.databaseId), '--json', 'jobs'])).jobs; } catch { /* holds all it wants */ }
    sum += held(said, jobs);
  }
  return sum;
}

// When a playing run expects to end (epoch ms), from its `play` jobs as `gh run view --json jobs` lists
// them, played `width` at a time: the finished ones' mean length for each still to play. Null before any
// has finished.
export function expectedEnd(jobs, at = Date.now(), width = SLOTS) {
  const play = jobs.filter((j) => j.name.startsWith('play'));
  const done = play.filter((j) => j.status === 'completed');
  if (!done.length) return null;
  const mean = done.reduce((sum, j) => sum + (Date.parse(j.completedAt) - Date.parse(j.startedAt)), 0) / done.length;
  const running = play.filter((j) => j.status === 'in_progress').map((j) => Math.max(at, Date.parse(j.startedAt) + mean));
  const queued = play.length - done.length - running.length;
  return Math.round(Math.max(at, ...running) + Math.ceil(queued / width) * mean);
}

// The playing jobs that have been going `after` ms and have not reached their play step (the step the
// workflow names `play`; unnamed, GitHub names it after its command). Such a runner is hung in setup.
export function hungShards(jobs, at = Date.now(), after = 6 * 60000) {
  return jobs.filter((j) => j.name.startsWith('play') && j.status === 'in_progress' && at - Date.parse(j.startedAt) >= after
    && j.steps?.length && !j.steps.some((s) => /^play$|remote-balance\.mjs ci shard/.test(s.name) && ['in_progress', 'completed'].includes(s.status)));
}

// The plan and join jobs that have sat `after` ms in one step other than their own command: these do
// seconds of work around it, so such a step is hung.
export function stuckJobs(jobs, at = Date.now(), after = 3 * 60000) {
  return jobs.filter((j) => (j.name === 'plan' || j.name === 'join') && j.status === 'in_progress'
    && j.steps?.some((s) => s.status === 'in_progress' && !/remote-balance\.mjs ci (plan|join)/.test(s.name) && at - Date.parse(s.startedAt) >= after));
}

// The playing jobs far past the longest of the finished ones, as { name, mins, longest } in minutes.
export function slowShards(jobs, at = Date.now()) {
  const play = jobs.filter((j) => j.name.startsWith('play'));
  const done = play.filter((j) => j.status === 'completed' && j.conclusion === 'success').map((j) => Date.parse(j.completedAt) - Date.parse(j.startedAt));
  if (!done.length) return [];
  const longest = Math.max(...done);
  return play.filter((j) => j.status === 'in_progress' && at - Date.parse(j.startedAt) > longest * 1.5 + 5 * 60000)
    .map((j) => ({ name: j.name, mins: Math.round((at - Date.parse(j.startedAt)) / 60000), longest: Math.round(longest / 60000) }));
}

// Notes a run this process is playing, for whoever wants to know how long the runners are taken.
export function playing(run, shards, ends) {
  const dir = queueDir();
  mkdirSync(dir, { recursive: true });
  const name = `playing-${process.pid}-${started(process.pid)}`;
  writeFileSync(join(dir, `.${name}`), JSON.stringify({ run, shards, ends }));
  renameSync(join(dir, `.${name}`), join(dir, name));
  process.once('exit', () => rmSync(join(dir, name), { force: true }));
}

// The runs noted by processes still here.
export function nowPlaying() {
  let names = [];
  try { names = readdirSync(queueDir()); } catch { return []; }
  return names.filter((name) => /^playing-\d+-\d+$/.test(name)).flatMap((name) => {
    const [, pid, start] = name.split('-');
    if (started(pid) !== start) { rmSync(join(queueDir(), name), { force: true }); return []; }
    try { return [JSON.parse(readFileSync(join(queueDir(), name), 'utf8'))]; } catch { return []; }
  });
}

export const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

const ordinal =(n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

// Waits until `need` shards are free and it is this place's turn, and returns the function that gives
// the place up: call it once the new run shows on GitHub. `used` counts the shards of the unfinished
// runs there. With `min` under `need`, the place takes what is free once that is at least `min`; the
// returned function's `shards` says how many it got. Past `deadline` (epoch ms) the place is given up
// and null returned. A `front` place is given at once: call its function only when the run has ended.
export async function takeTurn(used, need, { front = false, deadline = Infinity, min = Infinity, log = console.log } = {}) {
  const dir = queueDir();
  mkdirSync(dir, { recursive: true });
  const since = Date.now();
  const name = `${String(front ? 0 : since).padStart(15, '0')}-${process.pid}-${started(process.pid)}`;
  const want = Math.min(need, SLOTS);
  const least = Math.min(min, want);
  let hold = want;
  const write = (going) => {
    writeFileSync(join(dir, `.${name}`), JSON.stringify({ need: hold, since, going }));
    renameSync(join(dir, `.${name}`), join(dir, name));
  };
  write(false);
  const leave = () => rmSync(join(dir, name), { force: true });
  process.once('exit', leave);
  if (front) {
    write(true);
    leave.shards = want;
    return leave;
  }
  let said = '';
  let errors = 0;
  for (;;) {
    // The line is read before GitHub: a place that has gone by then has its run listed there.
    const places = line(dir);
    const mine = places.findIndex((p) => p.name === name);
    let state = `${ordinal(mine + 1)} in line`;
    let busy = null;
    try { busy = await used(); errors = 0; } catch (e) {
      if (++errors >= 10) throw e;
      state += ', GitHub does not answer';
    }
    if (busy !== null) {
      // A place already starting holds its shards wherever it stands.
      let free = places.reduce((left, p) => left - (p.going ? p.need : 0), SLOTS - busy);
      const release = places.some((p) => p.front);
      let held = false;
      for (const p of places.slice(0, mine)) {
        if (p.going) continue;
        if (p.need <= free) free -= p.need;
        else if (Date.now() - p.since >= PASS) { held = true; break; }
      }
      if (!release && !held && least <= free) {
        hold = Math.min(want, free);
        write(true);
        leave.shards = hold;
        if (hold < want) log(`remote-balance: ${free} of ${SLOTS} shards free, so this run takes ${hold} instead of ${want}`);
        return leave;
      }
      state += `, wants ${want} of ${SLOTS} shards, ${release ? 'held while a release plays' : held ? 'held for a run ahead' : `${Math.max(0, free)} free`}`;
    }
    if (state !== said) log(`remote-balance: not started yet, waiting for a turn: ${state}`);
    said = state;
    if (now() >= deadline) { leave(); return null; }
    await new Promise((r) => setTimeout(r, POLL));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const r of nowPlaying()) console.log(`run ${r.run}, ${r.shards} shard(s), ${r.ends ? `expects to end about ${clock(r.ends)}` : 'no end expected until a shard finishes'}`);
}
