// The checks that play in child processes of their own run a crashed one once more, and nothing else.
// Stand-ins for the processes: a real crash would leave a core dump on every run.
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { seedInChild } from '../../blender/checks/sweep-seed.mjs';
import { sliceCells } from '../../blender/checks/pose-slices.mjs';
import { runOne } from '../../blender/checks/pose-matrix-sweep.js';

// Starts processes that end as `ends` says, in turn: { reply?, signal?, code?, out? }.
function starts(ends) {
  const state = { started: 0, warned: [] };
  state.start = () => {
    const end = ends[state.started++];
    const p = new EventEmitter();
    p.pid = state.started;
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    p.send = p.kill = () => {};
    queueMicrotask(() => {
      if (end.reply) p.emit('message', end.reply);
      if (end.out) p.stdout.emit('data', end.out);
      const code = end.signal ? null : end.code ?? 0;
      p.emit('exit', code, end.signal ?? null);
      p.emit('close', code, end.signal ?? null);
    });
    return p;
  };
  state.warn = (line) => state.warned.push(line);
  return state;
}

describe('a sweep seed', () => {
  it('runs once more after a crash, and its group is handed to the reaper each time', async () => {
    const s = starts([{ signal: 'SIGABRT' }, { reply: { r: { rows: [] } } }]);
    const groups = [];
    const r = await seedInChild({ seed: 3 }, { start: s.start, warn: s.warn, reap: (g) => groups.push(g) });
    expect(r).toEqual({ rows: [], loaded: [], pid: 2 });
    expect(groups).toEqual([1, 2]);
    expect(s.warned).toEqual(['sweep: seed 3 crashed, running it once more: signal SIGABRT']);
  });

  it('fails at once on an error or a stop signal, and on a second crash', async () => {
    for (const [ends, message, started] of [
      [[{ reply: { error: 'boom' } }], 'sweep: seed 3: boom', 1],
      [[{ code: 1 }], 'sweep: seed 3 ended without a result (exit 1)', 1],
      [[{ signal: 'SIGTERM' }], 'sweep: seed 3 ended without a result (signal SIGTERM)', 1],
      [[{ signal: 'SIGSEGV' }, { signal: 'SIGSEGV' }], 'sweep: seed 3 ended without a result (signal SIGSEGV)', 2],
    ]) {
      const s = starts(ends);
      await expect(seedInChild({ seed: 3 }, { start: s.start, warn: s.warn })).rejects.toThrow(message);
      expect(s.started).toBe(started);
    }
  });
});

describe('a pose matrix slice', () => {
  it('runs once more after a crash only', async () => {
    const s = starts([{ signal: 'SIGABRT' }, { reply: { cells: [1, 2] } }]);
    expect(await sliceCells(s.start, '0/2', { warn: s.warn })).toEqual([1, 2]);
    expect(s.warned).toHaveLength(1);
    const failed = starts([{ code: 2 }]);
    await expect(sliceCells(failed.start, '1/2', { warn: failed.warn })).rejects.toThrow('pose: matrix slice 1/2 exited 2');
    expect(failed.started).toBe(1);
  });
});

describe('a pose matrix sweep value', () => {
  it('runs once more after a crash, and keeps a failing exit as it is', async () => {
    const s = starts([{ signal: 'SIGABRT' }, { out: 'done' }]);
    expect(await runOne('x', [], { start: s.start, warn: s.warn })).toEqual({ status: 0, out: 'done' });
    expect(s.started).toBe(2);
    const failed = starts([{ code: 1, out: 'FAIL' }]);
    expect(await runOne('x', [], { start: failed.start, warn: failed.warn })).toEqual({ status: 1, out: 'FAIL' });
    expect(failed.started).toBe(1);
  });
});
