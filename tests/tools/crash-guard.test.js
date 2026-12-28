// A tool or script run through crash-retry.mjs is run once more when Node crashes under it, and only then.
// Stand-ins for the processes, except where the real exit status and signals are what is tested.
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ranOutOfMemory, runNode } from '../../scripts/studio/crash-retry.mjs';

const CLI = resolve(__dirname, '../../scripts/studio/crash-retry.mjs');
// What Node writes before it aborts for want of memory.
const HEAP = 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n----- Native stack trace -----\n';

// Processes that end as `ends` says, in turn: { signal?, code?, err? }.
function starts(ends) {
  const state = { started: 0, warned: [] };
  state.start = () => {
    const end = ends[state.started++];
    const p = new EventEmitter();
    p.stderr = new EventEmitter();
    p.stderr.destroy = p.kill = () => {};
    setImmediate(() => {
      if (end.err) p.stderr.emit('data', end.err);
      p.stderr.emit('close');
      p.emit('exit', end.signal ? null : end.code ?? 0, end.signal ?? null);
    });
    return p;
  };
  state.warn = (line) => state.warned.push(line);
  return state;
}
const run = async (ends) => {
  const s = starts(ends);
  const end = await runNode(['x.mjs'], 'x', { start: s.start, warn: s.warn });
  return { ...end, started: s.started, warned: s.warned };
};

describe('a guarded run', () => {
  it('runs once more after a crash and ends as that run did', async () => {
    const r = await run([{ signal: 'SIGABRT' }, { code: 3 }]);
    expect([r.code, r.started, r.warned]).toEqual([3, 2, ['x crashed, running it once more: signal SIGABRT']]);
  });

  it('runs once after an exit code or a stop', async () => {
    for (const end of [{ code: 1 }, { signal: 'SIGTERM' }, { signal: 'SIGINT' }]) {
      const r = await run([end]);
      expect([r.started, r.warned]).toEqual([1, []]);
    }
  });

  it('gives up on a second crash and says it last', async () => {
    const r = await run([{ signal: 'SIGSEGV' }, { signal: 'SIGSEGV' }]);
    expect(r.started).toBe(2);
    expect(r.warned.slice(1)).toEqual([
      'x crashed twice, not running it again: signal SIGSEGV',
      'x: Node crashed (SIGSEGV), not a failed check or a fault found in the game; there is no result',
    ]);
  });

  it('never runs again what ran out of memory', async () => {
    const r = await run([{ signal: 'SIGABRT', err: HEAP }]);
    expect([r.started, r.warned]).toEqual([1, ['x ran out of memory, not running it again', 'x: Node ran out of memory (SIGABRT); there is no result']]);
    expect(ranOutOfMemory('Fatal JavaScript out of memory: Ineffective mark-compacts near heap limit')).toBe(true);
    expect(ranOutOfMemory('the printer ran out of memory, said the Yak')).toBe(false);
  });

  it('says a kill from outside is likely memory', async () => {
    const r = await run([{ signal: 'SIGKILL' }]);
    expect([r.started, r.warned]).toEqual([1, ['x: killed from outside (SIGKILL), often the machine running out of memory; there is no result']]);
  });
});

describe('crash-retry.mjs as a command', () => {
  const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', input: 'hello' });

  it('passes input, output and the exit status through', () => {
    const r = cli('--', '-e', 'process.stdin.on("data", (d) => console.log(`got ${d}`)).on("end", () => { console.error("done"); process.exit(5); })');
    expect([r.status, r.stdout, r.stderr]).toEqual([5, 'got hello\n', 'done\n']);
  });

  it('refuses bad usage', () => {
    for (const args of [[], ['--'], ['x.mjs'], ['--nope', '--', 'x.mjs']]) expect(cli(...args).status).toBe(2);
  });

  it('guards a tool once, and again in a run of itself that it starts', () => {
    const script = [
      `import { guardCrash } from ${JSON.stringify(CLI)};`,
      "await guardCrash('t');",
      "console.log(`mark ${process.env.HITL_CRASH_GUARD ?? 'none'}`);",
    ].join('\n');
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, HITL_CRASH_GUARD: '' } });
    expect([r.status, r.stdout]).toEqual([0, 'mark none\n']);
  });

  it('passes a stop signal on and ends by it', async () => {
    const p = spawn(process.execPath, [CLI, '--', '-e', 'console.log("up"); setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((r) => p.stdout.once('data', r));
    p.kill('SIGTERM');
    expect(await new Promise((r) => p.on('exit', (code, signal) => r(signal)))).toBe('SIGTERM');
  });
});
