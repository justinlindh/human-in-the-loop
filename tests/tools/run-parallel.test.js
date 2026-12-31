// scripts/lib/run-parallel.sh: the parts' output and status, whole or cut off by a time limit.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/lib/run-parallel.sh', import.meta.url));
const run = (args, pre = []) => {
  const [cmd, ...rest] = [...pre, 'bash', SCRIPT, ...args];
  return spawnSync(cmd, rest, { encoding: 'utf8', timeout: 30000 });
};

describe('run-parallel', () => {
  it('prints each part in the order given and exits with a failing part\'s status', () => {
    const r = run(['slow=sleep 1; echo from-slow', 'bad=echo from-bad; exit 3']);
    expect(r.status).toBe(3);
    expect(r.stdout).toMatch(/^==== slow \(exit 0, \d+s\)\nfrom-slow\n==== bad \(exit 3, \d+s\)\nfrom-bad\n$/);
  });

  it('ends a part\'s unfinished line before the next header', () => {
    const r = run(['bare=printf progress-so-far', 'next=echo done']);
    expect(r.stdout).toMatch(/\nprogress-so-far\n==== next \(exit 0, \d+s\)\ndone\n$/);
  });

  it('cut off by a time limit, prints what finished, what was still running and its output so far', () => {
    const r = run(['stuck=echo stuck-started; sleep 60; echo never', 'quick=echo quick-done'], ['timeout', '3']);
    expect(r.status).toBe(124);
    expect(r.stdout).toMatch(/==== quick \(exit 0, \d+s\)\nquick-done\n==== stuck \(still running after \d+s\)\nstuck-started\n/);
    expect(r.stdout).toMatch(/run-parallel: stopped by TERM after \d+s; still running: stuck; finished: quick\n$/);
    expect(r.stdout).not.toContain('never\n');
  });

  it('on a short card, runs the parts one after another and keeps a failing part\'s status', () => {
    const dir = makeTemp('run-parallel-');
    const held = join(dir, 'held');
    const r = run([`first=touch ${held}; sleep 1; rm ${held}; exit 3`, `second=test ! -e ${held} && echo alone`], ['env', 'HITL_GPU_SHORT=1']);
    rmSync(dir, { recursive: true, force: true });
    expect(r.status).toBe(3);
    expect(r.stdout).toMatch(/^==== first \(exit 3, \d+s\)\n==== second \(exit 0, \d+s\)\nalone\n$/);
  });

  it('on a short card, cut off, names the parts it never started', () => {
    const r = run(['stuck=sleep 60', 'later=echo never'], ['env', 'HITL_GPU_SHORT=1', 'timeout', '3']);
    expect(r.status).toBe(124);
    expect(r.stdout).toMatch(/still running: stuck; finished: none; not started: later\n$/);
    expect(r.stdout).not.toContain('never\n');
  });
});
