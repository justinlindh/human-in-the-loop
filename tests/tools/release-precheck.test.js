import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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
  dir = mkdtempSync(join(tmpdir(), 'precheck-'));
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
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('scripts/release-precheck.sh', () => {
  it('prints a line per part of the named commit and leaves no checkout behind', () => {
    const sha = commit("'clip=echo clipped' 'standup=true'");
    const r = precheck(sha);
    expect(r.status, r.out).toBe(0);
    for (const name of ['smoke', 'feature-media', 'toolkit', 'watched-media', 'clip', 'standup']) {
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

  it('exits 2 for a commit that is not there or a bad argument', () => {
    expect(precheck('no-such-rev').status).toBe(2);
    expect(precheck('--sha').status).toBe(2);
    expect(precheck('a', 'b').status).toBe(2);
  });

  it('interrupted, stops the parts and removes its checkout', async () => {
    const mark = join(dir, 'started');
    const sha = commit(`'clip=echo $$ >${mark}; sleep 300'`);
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
