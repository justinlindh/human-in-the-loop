// One more try for a Node process that crashed: Node's own worker threads can abort inside glibc with
// none of the program's code at fault. A process that ran out of memory also ends with SIGABRT, and is
// reported as that, never run again; neither is one that replied, exited with a code or was stopped.
//   retryCrash(attempt, name)   for a child process that replies to its parent
//   guardCrash(name)            at the start of a tool: runs the tool in a child, watched the same way
//   node scripts/studio/crash-retry.mjs [--name <name>] -- <node arguments>
//                               the same for any script, such as a probe of your own
// A run that is tried again does its work from the start, so it must be safe to repeat.
import { spawn, spawnSync } from 'node:child_process';
import { constants } from 'node:os';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

// The signals of a process that crashed, as opposed to one that was stopped.
const CRASHED = new Set(['SIGABRT', 'SIGSEGV', 'SIGBUS', 'SIGILL']);
const STOPS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];
const OUT_OF_MEMORY = /FATAL ERROR:.*(?:out of memory|Allocation failed)|Fatal (?:JavaScript|process) out of memory/i;
const GUARDED = 'HITL_CRASH_GUARD';
const say = (line) => console.error(line);

// The environment for a child tool whose parent retries it: the child adds no guard of its own, so it
// stays one process, which a signal from the parent reaches.
export const retriedHere = (tool, env = process.env) => ({ ...env, [GUARDED]: tool });

export const ranOutOfMemory = (text) => OUT_OF_MEMORY.test(text ?? '');

// `attempt()` runs the child and resolves with { replied, signal, result, error, stderr }, `error` being
// what to print about a child that did not reply and `stderr` what it wrote there. Resolves with the
// result of the last run.
export async function retryCrash(attempt, name, warn = say) {
  let run = await attempt();
  for (let first = true; !run.replied && CRASHED.has(run.signal); first = false) {
    if (ranOutOfMemory(run.stderr ?? run.error)) { warn(`${name} ran out of memory, not running it again`); break; }
    if (!first) { warn(`${name} crashed twice, not running it again: ${run.error}`); break; }
    warn(`${name} crashed, running it once more: ${run.error}`);
    run = await attempt();
  }
  return run.result;
}

// The line a run that was killed or crashed ends with, so nobody looks for the fault in what it ran.
function verdict(name, signal, stderr) {
  if (signal === 'SIGKILL') return `${name}: killed from outside (SIGKILL), often the machine running out of memory; there is no result`;
  if (!CRASHED.has(signal)) return null;
  if (ranOutOfMemory(stderr)) return `${name}: Node ran out of memory (${signal}); there is no result`;
  return `${name}: Node crashed (${signal}), not a failed check or a fault found in the game; there is no result`;
}

// The child dies with this process, even one killed outright, so the pair stops as one process would.
function tied(args, options) {
  const ties = spawnSync('setpriv', ['--pdeathsig', 'KILL', 'true'], { stdio: 'ignore' }).status === 0;
  return ties ? spawn('setpriv', ['--pdeathsig', 'KILL', process.execPath, ...args], options) : spawn(process.execPath, args, options);
}

// Runs `node ...args` with this process's input and output, once more if it crashes. A stop signal sent
// here is passed on. Resolves with { code, signal } of the last run.
export async function runNode(args, name, { env = process.env, warn = say, start = tied } = {}) {
  let last = '';
  const attempt = () => new Promise((done, fail) => {
    const p = start(args, { stdio: ['inherit', 'inherit', 'pipe'], env: { ...env, [GUARDED]: name } });
    const pass = STOPS.map((s) => [s, () => p.kill(s)]);
    for (const [s, h] of pass) process.on(s, h);
    const off = () => { for (const [s, h] of pass) process.off(s, h); };
    let stderr = '';
    p.stderr.on('data', (d) => { process.stderr.write(d); stderr = (stderr + d).slice(-65536); });
    const drained = new Promise((r) => p.stderr.on('close', r));
    p.on('error', (e) => { off(); fail(e); });
    p.on('exit', async (code, signal) => {
      // A browser left running by a crashed tool can hold the pipe open.
      let late;
      await Promise.race([drained, new Promise((r) => { late = setTimeout(r, 1000); })]);
      clearTimeout(late);
      p.stderr.destroy();
      off();
      last = stderr;
      done({ replied: false, signal, stderr, error: `signal ${signal}`, result: { code, signal } });
    });
  });
  const end = await retryCrash(attempt, name, warn);
  const line = verdict(name, end.signal, last);
  if (line) warn(line);
  return end;
}

const status = ({ code, signal }) => code ?? 128 + (constants.signals[signal] ?? 0);

// Ends this process as the run ended: a stop signal is raised again, so a caller sees the same thing.
function finish(end) {
  if (STOPS.includes(end.signal)) process.kill(process.pid, end.signal);
  process.exit(status(end));
}

// Call before the tool does its work, and after it holds the render lock. In the process first started it
// runs the tool again as a child and exits as that ends; in the child it returns at once. A process whose
// parent talks to it over IPC is left alone: that parent has a retry of its own.
export async function guardCrash(name, { env = process.env } = {}) {
  // The mark is for this process only: a run of the same tool that it starts guards itself.
  if (env[GUARDED] === name) { delete env[GUARDED]; return; }
  if (process.send) return;
  finish(await runNode([...process.execArgv, ...process.argv.slice(1)], name, { env }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--');
  const own = args.slice(0, Math.max(at, 0));
  if (at < 0 || at === args.length - 1 || !(own.length === 0 || (own.length === 2 && own[0] === '--name'))) {
    console.error('usage: node scripts/studio/crash-retry.mjs [--name <name>] -- <node arguments>');
    process.exit(2);
  }
  const rest = args.slice(at + 1);
  const name = own[1] ?? basename(rest.find((a) => !a.startsWith('-')) ?? 'node');
  finish(await runNode(rest, name));
}
