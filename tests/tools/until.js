import { readdirSync, readFileSync } from 'node:fs';

// Waits for a condition a child process brings about. The ceiling is far above what an idle machine needs,
// so a busy one does not fail a test; a passing wait ends as soon as the condition holds.
export async function until(cond, ms = 30000) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
}

// A process's status file, or '' once it is gone.
const status = (pid) => { try { return readFileSync(`/proc/${pid}/status`, 'utf8'); } catch { return ''; } };
const ended = (s) => !s || /^State:\s+[ZX]/m.test(s);
const termPending = (s) => ['SigPnd', 'ShdPnd'].some((k) => BigInt(`0x${new RegExp(`^${k}:\\s+([0-9a-f]+)`, 'm').exec(s)?.[1] ?? 0}`) & (1n << 14n));

// Whether every thread of a process has stopped, or the process has ended.
const halted = (pid) => {
  try { return readdirSync(`/proc/${pid}/task`).every((t) => /^State:\s+[TtZX]/m.test(status(`${pid}/task/${t}`) || 'State: X')); } catch { return true; }
};

// Sends a tool SIGTERM while its worker processes are stopped, so none of them can end by finishing its
// work. `stopped` lists the ones it caught alive, `missed` those of them the tool did not send SIGTERM.
export async function termWhileStopped(tool, pids) {
  for (const p of pids) try { process.kill(p, 'SIGSTOP'); } catch { /* gone */ }
  // A stop takes effect when each thread is next scheduled, and a signal sent before then can be lost.
  await until(() => pids.every(halted));
  const stopped = pids.filter((p) => !ended(status(p)));
  tool.kill('SIGTERM');
  const signalled = (p) => { const s = status(p); return ended(s) || termPending(s); };
  await until(() => stopped.every(signalled));
  const missed = stopped.filter((p) => !signalled(p));
  for (const p of stopped) try { process.kill(p, missed.includes(p) ? 'SIGKILL' : 'SIGCONT'); } catch { /* gone */ }
  return { stopped, missed };
}
