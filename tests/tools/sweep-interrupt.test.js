import { describe, expect, it } from 'vitest';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';

const ROOT = resolve(__dirname, '../..');
const TEST = 'scripts/tools/interrupt-test.mjs';
// A cached clean pass would make the plain sweep skip itself and exit 0 before the interrupt.
const run = (args, timeout) => spawnSync(process.execPath, args, { encoding: 'utf8', cwd: ROOT, timeout, env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });

// The engine builds scenes and samples in long synchronous stretches where a JavaScript signal handler cannot run,
// so it takes SIGTERM at its default action and a reaper process ends the screen step and a control checkout and
// removes the control's temp tree. Interrupted at any point, the run ends at once and leaves nothing behind.
describe('an interrupted sweep', () => {
  // Early (still starting up) and later (sampling), plain and with a control checkout, and while a seed plays in
  // its own process.
  for (const [name, extra, after] of [['plain run', [], 2], ['--against run, starting up', ['--against', 'HEAD'], 0.3], ['--against run, sampling', ['--against', 'HEAD'], 2], ['a seed playing in its own process', ['--mocks', 'none', '--seeds', '1'], 4]]) {
    it(`ends on SIGTERM and leaves nothing behind (${name})`, () => {
      const r = run([TEST, '--after', String(after), '--grace', '10', '--', process.execPath, 'blender/checks/sweep.mjs', ...extra], 120000);
      expect(r.stdout, r.stderr).toMatch(/exit: (143|signal SIGTERM)\n/);
      expect(r.stdout).toContain('survivors: none');
      expect(r.stdout).toContain('leftover temp dirs: none');
      expect(r.status).toBe(0);
    }, 130000);
  }
});

// A SIGTERM timed into the making of the control checkout, where the sweep is busy in synchronous git and file
// work: during `git worktree add`, and during the file copies after it.
describe('a sweep --against interrupted while its control checkout is made', () => {
  const SWEEP = ['blender/checks/sweep.mjs', '--against', 'HEAD', '--mocks', 'garage', '--seeds', 'none', '--no-screen'];
  const processes = () => execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((l) => /^\s*(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map((m) => ({ pid: +m[1], args: m[2] }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Runs the sweep with a scratch directory of its own and checks that, once it has ended, nothing is left of
  // the control checkout: no temp directory, no worktree entry, no process working in it.
  async function inScratch(fn) {
    const dir = mkdtempSync(join(toolTmp(), 'sweep-setup-'));
    const scratch = join(dir, 'tmp'), out = join(dir, 'out');
    mkdirSync(scratch);
    const env = { ...process.env, HITL_TMP: scratch, HITL_NO_CHECK_CACHE: '1' };
    try {
      await fn({ dir, scratch, out, env, args: [...SWEEP, '--out', out] });
      await expect.poll(() => readdirSync(scratch), { timeout: 30000 }).toEqual([]);
      await expect.poll(() => processes().filter((p) => p.args.includes(scratch)), { timeout: 10000 }).toEqual([]);
      expect(execFileSync('git', ['-C', ROOT, 'worktree', 'list'], { encoding: 'utf8' })).not.toContain(scratch);
      expect(existsSync(join(out, 'report.json')), 'the sweep ran on to its report').toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  it('ends by a signal to the sweep alone during git worktree add, leaving the group that ran it alone', () => inScratch(async ({ scratch, env, args }) => {
    // A shell leads the group, as a script or a CI step running the sweep would.
    const shell = spawn('bash', ['-c', '"$@" >/dev/null 2>&1 & echo "pid $!"; wait $!; echo "exit $?"; sleep 5; echo survived', 'bash', process.execPath, ...args], { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let text = '';
    shell.stdout.on('data', (d) => { text += d; });
    const closed = new Promise((res) => shell.on('close', res));
    try {
      await expect.poll(() => /pid (\d+)/.test(text)).toBe(true);
      const pid = Number(/pid (\d+)/.exec(text)[1]);
      let seen = false;
      while (!seen && !text.includes('exit ')) {
        seen = processes().some((p) => p.args.includes('worktree add') && p.args.includes(scratch));
        if (!seen) await sleep(2);
      }
      expect(seen, `no git worktree add seen: ${text}`).toBe(true);
      process.kill(pid, 'SIGTERM');
      await closed;
      expect(text).toContain('exit 143');
      expect(text).toContain('survived');
    } finally { try { process.kill(-shell.pid, 'SIGKILL'); } catch { /* gone */ } }
  }), 90000);

  it('ends by a signal to its group during the copies that follow', () => inScratch(async ({ dir, env, args }) => {
    // Sends the signal from inside the first copy into the checkout, which is after git has finished.
    const preload = join(dir, 'signal-at-copy.mjs');
    writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const real = fs.copyFileSync; let sent = false;
fs.copyFileSync = (from, to, ...rest) => {
  if (!sent && process.argv.includes('--against') && String(to).includes('hitl-wt-sweep-against')) { sent = true; console.log('signalling'); process.kill(-process.pid, 'SIGTERM'); }
  return real(from, to, ...rest);
};
syncBuiltinESMExports();
`);
    const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...env, NODE_OPTIONS: `--import ${preload}` }, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    const [code, signal] = await new Promise((res) => child.on('close', (...a) => res(a)));
    expect(text).toContain('signalling');
    expect([code, signal]).toEqual([null, 'SIGTERM']);
  }), 90000);
});

// A control checkout older than what the sweep's borrowed files import is refused before anything starts. A scratch
// repository with one commit stands in for it (a shallow clone may not hold an old real ref).
describe('--against a checkout that is too old', () => {
  it('exits 2 naming what it lacks and the commit to use', () => {
    const dir = mkdtempSync(join(toolTmp(), 'sweep-old-'));
    try {
      const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' });
      git('init', '-q'); writeFileSync(join(dir, 'a.txt'), 'x');
      git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'old', '--date=2020-01-01T00:00:00Z');
      const r = run(['blender/checks/sweep.mjs', '--against', dir, '--mocks', 'garage', '--seeds', 'none', '--no-screen'], 60000);
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toMatch(/too old.*no scripts\/lib\/timing\.js.*contains 0dd14127/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
