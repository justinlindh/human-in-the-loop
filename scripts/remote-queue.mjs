// The line for GitHub's runners (scripts/remote-balance.mjs takes a turn before it starts a run). Runs
// play side by side while their shards add up to SLOTS at most, which leaves runners free for ci and
// release.yml. Places are served first come, first served, and a front place goes ahead of the rest. A
// run that does not fit is passed by smaller ones only until it has waited PASS, then nothing behind it
// starts. A place in line is a file naming its process; a process that has gone has none.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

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

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

// Waits until `need` shards are free and it is this place's turn, and returns the function that gives
// the place up: call it once the new run shows on GitHub. `used` counts the shards of the unfinished
// runs there. With `min` under `need`, the place takes what is free once that is at least `min`; the
// returned function's `shards` says how many it got. `front` takes the place ahead of everyone waiting; past `deadline` (epoch ms) the place
// is given up and null returned.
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
      let held = false;
      for (const p of places.slice(0, mine)) {
        if (p.going) continue;
        if (p.need <= free) free -= p.need;
        else if (p.front || Date.now() - p.since >= PASS) { held = true; break; }
      }
      if (!held && least <= free) {
        hold = Math.min(want, free);
        write(true);
        leave.shards = hold;
        if (hold < want) log(`remote-balance: ${free} of ${SLOTS} shards free, so this run takes ${hold} instead of ${want}`);
        return leave;
      }
      state += `, wants ${want} of ${SLOTS} shards, ${held ? 'held for a run ahead' : `${Math.max(0, free)} free`}`;
    }
    if (state !== said) log(`remote-balance: not started yet, waiting for a turn: ${state}`);
    said = state;
    if (now() >= deadline) { leave(); return null; }
    await new Promise((r) => setTimeout(r, POLL));
  }
}
