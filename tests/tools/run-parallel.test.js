// scripts/lib/run-parallel.sh: the parts' output and status, whole or cut off by a time limit.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
});
