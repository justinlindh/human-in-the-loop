import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';

const SCRIPT = resolve(__dirname, '../../scripts/tools/wait-quiet.sh');
const tmp = mkdtempSync(join(toolTmp(), 'wait-quiet-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// The script sleeps between the two reads of each look, so this stand-in for `sleep` moves the fake
// counters on: every look sees the same share, however slow the machine running the test is.
const bin = join(tmp, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'sleep'), `#!/usr/bin/env bash
if [ -n "\${FAKE_STAT:-}" ]; then
  n=1; [ -f "$FAKE_STAT.n" ] && read -r n < "$FAKE_STAT.n"
  n=$((n + 1)); echo "$n" > "$FAKE_STAT.n"
  printf 'cpu  %d 0 0 %d %d 0 0 0 0 0\\ncpu0 0\\ncpu1 0\\ncpu2 0\\ncpu3 0\\n' $((FAKE_BUSY * n)) $((FAKE_IDLE / 2 * n)) $((FAKE_IDLE / 2 * n)) > "$FAKE_STAT"
fi
exec /bin/sleep "$@"
`, { mode: 0o755 });

const stat = (busy, idle) => `cpu  ${busy} 0 0 ${idle / 2} ${idle / 2} 0 0 0 0 0\ncpu0 0\ncpu1 0\ncpu2 0\ncpu3 0\n`;
// A fake /proc/stat of 4 cores that gains `busy` ticks of work and `idle` of idle and iowait at each sleep.
// `first` is what it holds before the first sleep.
function machine(name, busy, idle, first = stat(busy, idle)) {
  const file = join(tmp, name);
  writeFileSync(file, first);
  return { file, env: { FAKE_STAT: file, FAKE_BUSY: String(busy), FAKE_IDLE: String(idle) } };
}
// A stat file that stays as written.
function frozen(name, text) {
  const file = join(tmp, name);
  writeFileSync(file, text);
  return { file, env: {} };
}
const run = (m, args, env = {}) => spawnSync('bash', [SCRIPT, ...args], {
  encoding: 'utf8', timeout: 30000,
  env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HITL_WAIT_STAT: m.file, HITL_WAIT_SAMPLE: '0.05', HITL_WAIT_POLL: '0.2', HITL_WAIT_BUSY: '', HITL_WAIT_MAX: '', ...m.env, ...env },
});

describe('wait-quiet.sh', () => {
  it('runs at once with cores to spare, counting iowait as idle, and passes the exit status on', () => {
    const m = machine('calm', 100, 300);
    const r = run(m, ['--', 'bash', '-c', 'echo ran; exit 7']);
    expect([r.status, r.stdout, r.stderr]).toEqual([7, 'ran\n', '']);
  });

  it('gives up waiting at the cap on a busy machine and runs anyway', () => {
    const r = run(machine('busy', 400, 0), ['--max', '5', '--', 'echo', 'ran']);
    expect([r.status, r.stdout]).toEqual([0, 'ran\n']);
    expect(r.stderr).toMatch(/4 of 4 cores busy, waiting for under 3\nwait-quiet: still 4 of 4 cores busy after \ds; going ahead\nwait-quiet: waited \ds/);
  });

  it('runs nothing under --timing when the machine stays busy to the cap', () => {
    const r = run(machine('timing', 400, 0), ['--timing', '--max', '5', '--', 'echo', 'ran'], { HITL_WAIT_SAY: '0' });
    expect([r.status, r.stdout]).toEqual([75, '']);
    expect(r.stderr).toMatch(/still waiting after \ds \(4 of 4 cores busy\)[\s\S]*so the timing run did not start/);
  });

  it.each([
    ['empty', ''],
    ['not moving', stat(100, 300)],
  ])('never takes a reading that is %s for a quiet machine', (name, text) => {
    const m = frozen(name, text);
    const timed = run(m, ['--timing', '--max', '1', '--', 'echo', 'ran']);
    expect([timed.status, timed.stdout]).toEqual([75, '']);
    expect(timed.stderr).toMatch(/no reading of the busy cores[\s\S]*so the timing run did not start/);
    const plain = run(m, ['--max', '1', '--', 'echo', 'ran']);
    expect([plain.status, plain.stdout]).toEqual([0, 'ran\n']);
    expect(plain.stderr).toMatch(/no reading of the busy cores after \ds; going ahead/);
  });

  it('looks again after an empty reading and runs once it sees cores to spare', () => {
    const r = run(machine('late', 100, 300, ''), ['--timing', '--', 'echo', 'ran'], { HITL_LOCK_DIR: join(tmp, 'late-locks') });
    expect([r.status, r.stdout]).toEqual([0, 'ran\n']);
    expect(r.stderr).toMatch(/no reading of the busy cores, looking again/);
  });

  it('holds the timing lock only while a --timing command runs', () => {
    const m = machine('locked', 100, 300);
    const locks = join(tmp, 'locks');
    const probe = ['--', 'bash', '-c', 'flock -n "$1" true && echo free || echo held', '-', join(locks, 'timing.lock')];
    const timed = run(m, ['--timing', ...probe], { HITL_LOCK_DIR: locks });
    const after = spawnSync('flock', ['-n', join(locks, 'timing.lock'), 'true']);
    expect([timed.stdout, after.status]).toEqual(['held\n', 0]);
  });

  it('counts only the cores it may run on', () => {
    // The sleep stand-in is left out: this file is moved on by hand. Cores 2 and 3 work, 0 and 1 idle.
    const at = (n) => `cpu  ${200 * n} 0 0 ${200 * n} 0 0 0 0 0 0\n` + [0, 1, 2, 3].map((c) => `cpu${c} ${c > 1 ? 100 * n : 0} 0 0 ${c > 1 ? 0 : 100 * n} 0 0 0 0 0 0\n`).join('');
    const file = join(tmp, 'half');
    const status = join(tmp, 'status');
    writeFileSync(file, at(1));
    writeFileSync(join(tmp, 'half.next'), at(2));
    const moving = join(tmp, 'moving');
    mkdirSync(moving);
    writeFileSync(join(moving, 'sleep'), `#!/bin/sh\ncp "${join(tmp, 'half.next')}" "${file}"\n`, { mode: 0o755 });
    const limited = (allowed) => {
      writeFileSync(file, at(1));
      writeFileSync(status, `Name:\tbash\nCpus_allowed_list:\t${allowed}\n`);
      return run({ file, env: {} }, ['--timing', '--max', '0', '--', 'echo', 'ran'], { PATH: `${moving}:${process.env.PATH}`, HITL_WAIT_STATUS: status, HITL_LOCK_DIR: join(tmp, 'half-locks') });
    };
    expect(limited('2-3').stderr).toMatch(/2 of 2 cores busy/);
    expect(limited('0,1').stdout).toBe('ran\n');
    expect(limited('0-3').stdout).toBe('ran\n');
  });

  it('runs when the machine cannot be measured, and refuses bad usage', () => {
    const none = { file: join(tmp, 'none'), env: {} };
    expect(run(none, ['--', 'echo', 'ran']).stdout).toBe('ran\n');
    expect(run(none, ['--nope']).status).toBe(2);
    expect(run(none, ['--max', 'soon']).status).toBe(2);
    expect(run(none, ['--max']).status).toBe(2);
  });
});
