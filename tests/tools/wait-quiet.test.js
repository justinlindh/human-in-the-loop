import { afterAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';

const SCRIPT = resolve(__dirname, '../../scripts/tools/wait-quiet.sh');
const tmp = mkdtempSync(join(toolTmp(), 'wait-quiet-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// A fake /proc/stat of 4 cores whose counters move on each time it is read: a feeder rewrites it, adding
// `busy` ticks of work and `idle` of idle and iowait, so the share holds whenever the script looks.
function machine(name, busy, idle) {
  const file = join(tmp, name);
  const text = (n) => `cpu  ${busy * n} 0 0 ${idle * n / 2} ${idle * n / 2} 0 0 0 0 0\n${[0, 1, 2, 3].map((i) => `cpu${i} 0 0 0 0`).join('\n')}\n`;
  writeFileSync(file, text(1));
  const feeder = spawn('bash', ['-c', `n=1; while [ -d '${tmp}' ]; do n=$((n+1)); printf 'cpu  %d 0 0 %d %d 0 0 0 0 0\\ncpu0 0\\ncpu1 0\\ncpu2 0\\ncpu3 0\\n' $((${busy}*n)) $((${idle / 2}*n)) $((${idle / 2}*n)) > '${file}.new' && mv '${file}.new' '${file}'; sleep 0.02; done`], { stdio: 'ignore' });
  return { file, stop: () => feeder.kill() };
}
const run = (stat, args, env = {}) => spawnSync('bash', [SCRIPT, ...args], {
  encoding: 'utf8', timeout: 30000,
  env: { ...process.env, HITL_WAIT_STAT: stat, HITL_WAIT_SAMPLE: '0.5', HITL_WAIT_POLL: '0.2', HITL_WAIT_BUSY: '', ...env },
});

describe('wait-quiet.sh', () => {
  it('runs at once with cores to spare, counting iowait as idle, and passes the exit status on', () => {
    const m = machine('calm', 100, 300);
    const r = run(m.file, ['--', 'bash', '-c', 'echo ran; exit 7']);
    m.stop();
    expect([r.status, r.stdout, r.stderr]).toEqual([7, 'ran\n', '']);
  });

  it('gives up waiting at the cap on a busy machine and runs anyway', () => {
    const m = machine('busy', 400, 0);
    const r = run(m.file, ['--max', '5', '--', 'echo', 'ran']);
    m.stop();
    expect([r.status, r.stdout]).toEqual([0, 'ran\n']);
    expect(r.stderr).toMatch(/4 of 4 cores busy, waiting for under 3\nwait-quiet: still 4 of 4 cores busy after \ds; going ahead\nwait-quiet: waited \ds/);
  });

  it('runs nothing under --timing when the machine stays busy to the cap', () => {
    const m = machine('timing', 400, 0);
    const r = run(m.file, ['--timing', '--max', '5', '--', 'echo', 'ran'], { HITL_WAIT_SAY: '1' });
    m.stop();
    expect([r.status, r.stdout]).toEqual([75, '']);
    expect(r.stderr).toMatch(/still waiting after \ds \(4 of 4 cores busy\)[\s\S]*so the timing run did not start/);
  });

  it('holds the timing lock only while a --timing command runs', () => {
    const m = machine('locked', 100, 300);
    const locks = join(tmp, 'locks');
    const probe = ['--', 'bash', '-c', 'flock -n "$1" true && echo free || echo held', '-', join(locks, 'timing.lock')];
    const timed = run(m.file, ['--timing', ...probe], { HITL_LOCK_DIR: locks });
    const after = spawnSync('flock', ['-n', join(locks, 'timing.lock'), 'true']);
    m.stop();
    expect([timed.stdout, after.status]).toEqual(['held\n', 0]);
  });

  it('runs when the machine cannot be measured, and refuses bad usage', () => {
    expect(run(join(tmp, 'none'), ['--', 'echo', 'ran']).stdout).toBe('ran\n');
    expect(run('/proc/stat', ['--nope']).status).toBe(2);
    expect(run('/proc/stat', ['--max', 'soon']).status).toBe(2);
    expect(run('/proc/stat', ['--max']).status).toBe(2);
  });
});
