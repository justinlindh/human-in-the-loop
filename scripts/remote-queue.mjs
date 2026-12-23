// The line for GitHub's runners: one balance run at a time from this machine, first come first served,
// so the runs leave runners free for ci and release.yml (scripts/remote-balance.mjs takes a turn before
// it starts one). A place in line is a file naming its process; a process that has gone has none.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const POLL = Number(process.env.HITL_REMOTE_QUEUE_POLL ?? 20000);
const queueDir = () => process.env.HITL_REMOTE_QUEUE ?? join(homedir(), '.cache', 'hitl-ci', 'remote-balance-queue');

// When a process started, which tells it from a later one given the same pid; null when it has gone.
function started(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch { return null; }
}

// The places in line, earliest first, clearing those whose process has gone.
function line(dir) {
  return readdirSync(dir).filter((name) => /^\d+-\d+-\d+$/.test(name)).sort().filter((name) => {
    const [, pid, start] = name.split('-');
    if (started(pid) === start) return true;
    rmSync(join(dir, name), { force: true });
    return false;
  });
}

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

// Waits to be first in line with no run on GitHub (`running` counts the unfinished ones), and returns
// the function that gives the place up: call it once the new run shows on GitHub. `front` takes the
// place ahead of everyone waiting; past `deadline` (epoch ms) the place is given up and null returned.
export async function takeTurn(running, { front = false, deadline = Infinity, log = console.log } = {}) {
  const dir = queueDir();
  mkdirSync(dir, { recursive: true });
  const mine = `${String(front ? 0 : Date.now()).padStart(15, '0')}-${process.pid}-${started(process.pid)}`;
  writeFileSync(join(dir, mine), '');
  const leave = () => rmSync(join(dir, mine), { force: true });
  process.once('exit', leave);
  let said = '';
  let errors = 0;
  for (;;) {
    const ahead = line(dir).indexOf(mine);
    let state = `${ordinal(ahead + 1)} in line`;
    if (ahead === 0) {
      let n;
      try { n = running(); errors = 0; } catch (e) {
        if (++errors >= 10) throw e;
        n = null;
      }
      if (n === 0) return leave;
      state = n === null ? 'next, but GitHub does not answer' : `next, after ${n} run(s) still going on GitHub`;
    }
    if (state !== said) log(`remote-balance: waiting for a turn: ${state}`);
    said = state;
    if (Date.now() >= deadline) { leave(); return null; }
    await new Promise((r) => setTimeout(r, POLL));
  }
}
