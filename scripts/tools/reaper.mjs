// Cleans up after a process that can be ended by a signal at any moment, including in the middle of a long
// synchronous stretch where its own handlers cannot run. The owner starts this as a child, writes one JSON
// line per thing to clean up, and leaves signals at their default action:
//
//   { "group": <pgid> }               a process group to end (SIGTERM, SIGKILL after a short grace)
//   { "tree": { "repo": p, "tmp": p } }   a worktree's temp directory (worktree.mjs's layout) to remove
//
// When the owner's end of the pipe closes (it exited or was killed, however) everything listed is cleaned
// up, along with any process working in a listed temp directory or naming it, and this process exits. Start
// it detached, so a signal to the owner's process group cannot end it while it is still starting. Usage:
// reaper.mjs (no arguments; reads stdin).
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { readlinkSync, realpathSync } from 'node:fs';
import { removeTree } from './worktree.mjs';

const groups = new Set(), trees = [];
createInterface({ input: process.stdin }).on('line', (line) => {
  try {
    const m = JSON.parse(line);
    if (m.group) groups.add(m.group);
    if (m.tree) trees.push(m.tree);
  } catch { /* not ours */ }
});
// A signal meant for the owner's group must not end the reaper before it has cleaned up.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => {});

// A process id, or a process group's id negated.
const alive = (id) => { try { process.kill(id, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Whether a process works inside a listed temp directory. A child of the owner's `git worktree add` names it
// nowhere on its command line, and once its parent is gone only its working directory ties it to the tree;
// left running it writes the tree back after the removal. Linux only: elsewhere the command line decides.
const inside = (pid, dirs) => {
  try {
    const cwd = readlinkSync(`/proc/${pid}/cwd`);
    return dirs.some((d) => cwd === d || cwd.startsWith(`${d}/`));
  } catch { return false; }
};
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
process.stdin.on('close', async () => {
  // What else works in a listed tree is found by its command line or working directory. A process that leads a
  // group (a control sweep's screen step) is ended with the group. Any other shares a group with processes that
  // are not ours to end (the owner's `git worktree add`, in the group of whatever ran the owner), so it and its
  // descendants are ended one by one.
  const pids = new Set();
  const dirs = trees.map((t) => real(t.tmp));
  const findStrays = () => {
    if (!trees.length) return;
    let all = [];
    try {
      all = execFileSync('ps', ['-eo', 'pid=,ppid=,pgid=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n')
        .map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map((m) => ({ pid: +m[1], ppid: +m[2], pgid: +m[3], args: m[4] }));
    } catch { return; }
    // Walked afresh each time: a process found before may have started another since.
    const walked = new Set();
    const own = (p) => {
      if (p.pid <= 1 || p.pid === process.pid || walked.has(p.pid)) return;
      walked.add(p.pid);
      pids.add(p.pid);
      for (const c of all) if (c.ppid === p.pid) own(c);
    };
    for (const p of all.filter((x) => trees.some((t) => x.args.includes(t.tmp)) || inside(x.pid, dirs) || pids.has(x.pid))) {
      if (p.pid === p.pgid && p.pid > 1 && p.pid !== process.pid) groups.add(p.pgid); else own(p);
    }
  };
  const live = () => [...[...groups].map((g) => -g), ...pids].filter(alive);
  const signal = (id, sig) => { try { process.kill(id, sig); } catch { /* gone */ } };
  for (let i = 0; i < 3; i++) { findStrays(); await sleep(20); }
  // Looked for again after each signal, until nothing is left (or about two seconds of trying).
  for (let round = 0; round < 8; round++) {
    const now = live();
    if (!now.length) break;
    for (const id of now) signal(id, round < 2 ? 'SIGTERM' : 'SIGKILL');
    for (let i = 0; i < 5 && now.some(alive); i++) await sleep(50);
    findStrays();
  }
  for (const t of trees) removeTree(t.repo, t.tmp);
  process.exit(0);
});
