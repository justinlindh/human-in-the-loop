import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { until } from './until.js';

const root = resolve(__dirname, '../..');
let dir, repo, env;

const sh = (cwd, ...cmd) => {
  const r = spawnSync(cmd[0], cmd.slice(1), { cwd, env, encoding: 'utf8', timeout: 60000 });
  return { status: r.status, out: r.stdout + r.stderr };
};
const put = (path, text) => { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text); };
const commit = (parts, extra = {}) => {
  put('scripts/tools/render-parts.sh', `render_parts="${parts}"\n`);
  for (const [path, text] of Object.entries(extra)) put(path, text);
  sh(repo, 'git', 'add', '-A');
  sh(repo, 'git', 'commit', '-qm', 'case', '--allow-empty');
  return sh(repo, 'git', 'rev-parse', 'HEAD').out.trim();
};
const precheck = (...args) => sh(repo, 'bash', join(repo, 'scripts/release-precheck.sh'), ...args);

// A repository whose checks are stand-ins, with the real pre-check, lock-free runner and part runner.
beforeAll(() => {
  dir = makeTemp('precheck-');
  repo = join(dir, 'repo');
  env = { ...process.env, HITL_PRECHECK_DIR: join(dir, 'logs'), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  mkdirSync(join(repo, 'scripts/lib'), { recursive: true });
  sh(repo, 'git', 'init', '-q');
  for (const f of ['scripts/release-precheck.sh', 'scripts/lib/run-parallel.sh']) copyFileSync(join(root, f), join(repo, f));
  put('scripts/node-modules.sh', 'exit 0\n');
  put('scripts/with-render-lock.sh', 'shift 3; exec "$@"\n');
  put('scripts/toolkit.mjs', 'console.log("toolkit ok")\n');
  put('scripts/watched-media.test.sh', 'echo watched ok\n');
  put('package.json', JSON.stringify({ scripts: { smoke: 'echo smoke ok', 'feature-media': 'echo media ok' } }));
  put('scripts/ci-local.sh', 'perf_budget() {\n  echo counted "$SELF" "$HITL_GL"\n}\n');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('scripts/release-precheck.sh', () => {
  it('prints a line per part of the named commit and leaves no checkout behind', () => {
    const sha = commit("'clip=echo clipped' 'standup=true'");
    const r = precheck(sha);
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(join(dir, 'logs', sha, 'perf-budget.log'), 'utf8')).toMatch(/counted .*\/tree\/scripts gpu/);
    for (const name of ['smoke', 'feature-media', 'toolkit', 'watched-media', 'beats', 'perf-budget', 'clip', 'standup']) {
      expect(r.out).toMatch(new RegExp(`^${name} +pass +\\d+s$`, 'm'));
    }
    expect(readFileSync(join(dir, 'logs', sha, 'clip.log'), 'utf8')).toContain('clipped');
    expect(sh(repo, 'git', 'worktree', 'list').out.trim().split('\n')).toHaveLength(1);
  }, 90000);

  it('exits 1 and names the log of each part that failed, running the others', () => {
    const r = precheck(commit("'clip=false' 'standup=true'", { 'scripts/toolkit.mjs': 'process.exit(3)\n' }));
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(/^toolkit +FAIL +\d+s, exit 3 \(.*toolkit\.log\)$/m);
    expect(r.out).toMatch(/^clip +FAIL +\d+s, exit 1 \(.*clip\.log\)$/m);
    expect(r.out).toMatch(/^standup +pass/m);
  }, 90000);

  it('fails perf-budget over budget, and judges nothing when no GPU slot came free', () => {
    const over = precheck(commit("'clip=true'", { 'scripts/ci-local.sh': 'perf_budget() {\n  echo "FAIL hq/low programs 23 > budget 19"\n  return 1\n}\n', 'scripts/toolkit.mjs': '' }));
    expect(over.status, over.out).toBe(1);
    expect(over.out).toMatch(/^  FAIL hq\/low programs 23 > budget 19$/m);
    expect(over.out).toMatch(/^perf-budget +FAIL +\d+s, exit 1 /m);
    const busy = precheck(commit("'clip=true'", { 'scripts/ci-local.sh': 'perf_budget() {\n  return 75\n}\n' }));
    expect(busy.status, busy.out).toBe(2);
    // The parts that finished are still reported, and a failure among them outweighs the missing slot.
    expect(busy.out).toMatch(/^smoke +pass/m);
    expect(busy.out).not.toMatch(/^perf-budget /m);
    const both = precheck(commit("'clip=true'", { 'scripts/ci-local.sh': 'perf_budget() {\n  echo "waits $RENDER_LOCK_WAIT" >"$LOGS/wait"\n  return 75\n}\n', 'scripts/toolkit.mjs': 'process.exit(1);\n' }));
    expect(both.status, both.out).toBe(1);
    expect(both.out).toMatch(/^toolkit +FAIL/m);
  }, 180000);

  it('fails beats on a setup that throws, and names it', () => {
    const replay = (beats) => ({ 'tests/sim/trailer-beats/replay.mjs': `console.log(JSON.stringify(${JSON.stringify(beats)}))\n`, 'scripts/toolkit.mjs': '', 'scripts/ci-local.sh': 'perf_budget() {\n  return 0\n}\n' });
    const ok = precheck(commit("'clip=true'", replay({ a: { week: 1 } })));
    expect(ok.status, ok.out).toBe(0);
    expect(ok.out).toMatch(/^beats +pass/m);
    const broken = precheck(commit("'clip=true'", replay({ a: { week: 1 }, b: { error: 'nobody is at work' } })));
    expect(broken.status, broken.out).toBe(1);
    expect(broken.out).toMatch(/^beats +FAIL/m);
    expect(broken.out).toMatch(/^  beat b: nobody is at work$/m);
  }, 90000);

  it('reads a perf_budget function from the real ci-local.sh', () => {
    expect(readFileSync(join(root, 'scripts/ci-local.sh'), 'utf8')).toMatch(/^perf_budget\(\) \{$[\s\S]*?^\}$/m);
  });

  it('exits 2 for a commit that is not there or a bad argument', () => {
    expect(precheck('no-such-rev').status).toBe(2);
    expect(precheck('--sha').status).toBe(2);
    expect(precheck('a', 'b').status).toBe(2);
  });

  it('interrupted, stops the parts and removes its checkout', async () => {
    const mark = join(dir, 'started');
    const sha = commit(`'clip=echo $$ >${mark}; sleep 300'`, { 'scripts/ci-local.sh': 'perf_budget() {\n  return 0\n}\n' });
    const child = spawn('bash', [join(repo, 'scripts/release-precheck.sh'), sha], { cwd: repo, env, stdio: 'ignore' });
    const closed = new Promise((res) => child.on('close', res));
    await until(() => existsSync(mark) && readFileSync(mark, 'utf8').trim());
    const part = Number(readFileSync(mark, 'utf8'));
    child.kill('SIGTERM');
    expect(await closed).toBe(143);
    await until(() => { try { process.kill(part, 0); return false; } catch { return true; } });
    expect(sh(repo, 'git', 'worktree', 'list').out.trim().split('\n')).toHaveLength(1);
  }, 90000);
});
