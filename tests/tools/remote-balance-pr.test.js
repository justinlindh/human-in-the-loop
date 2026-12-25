import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

// A copy of the harness in a repository with its own origin, and a stand-in gh that logs what it is asked.
const root = makeTemp('remote-pr-test-');
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = join(root, 'repo');
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

execFileSync('git', ['init', '-q', '-b', 'main', repo]);
cpSync(resolve(__dirname, '../../scripts'), join(repo, 'scripts'), { recursive: true });
writeFileSync(join(repo, 'scripts/ci-trusted'), '# who\nowner\n');
git('add', '-A');
git('commit', '-qm', 'main');
execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')]);
git('remote', 'add', 'origin', join(root, 'origin.git'));
git('push', '-q', 'origin', 'main');
const commit = (name) => git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', name);
const head = commit('a branch of this repository');
git('push', '-q', 'origin', `${head}:refs/heads/topic`);
const fork = commit('a head on no branch');
const merge = (side) => git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-p', side, '-m', 'merge');
git('fetch', '-q', 'origin');

mkdirSync(join(root, 'bin'));
writeFileSync(join(root, 'bin/gh'), '#!/usr/bin/env bash\necho "$*" >>"$CALLS"\ncat "$VIEW"\n');
chmodSync(join(root, 'bin/gh'), 0o755);

const run = (args, env = {}) => spawnSync(process.execPath, [join(repo, 'scripts/remote-balance.mjs'), ...args], {
  encoding: 'utf8', timeout: 60000,
  env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, CALLS: join(root, 'calls'), VIEW: join(root, 'view'), ...env },
});
const tests = (view) => {
  rmSync(join(root, 'calls'), { force: true });
  writeFileSync(join(root, 'view'), JSON.stringify({ isCrossRepository: false, author: { login: 'owner' }, state: 'OPEN', headRefOid: head, ...view }));
  return run(['tests', '--pr', '5']);
};
const plan = (spec) => run(['ci', 'plan'], { SPEC: JSON.stringify({ kind: 'exec', shards: 2, options: {}, ...spec }), GITHUB_OUTPUT: join(root, 'output'), RUNNER_TEMP: root });

describe('the long tests of a pull request', () => {
  it('starts nothing for a fork, a stranger or a closed one', () => {
    for (const [view, says] of [[{ isCrossRepository: true }, 'from a fork'], [{ author: { login: 'stranger' } }, 'not in scripts/ci-trusted'], [{ state: 'MERGED' }, 'is merged']]) {
      const r = tests(view);
      expect([r.status, r.stderr], says).toEqual([2, expect.stringContaining(says)]);
      expect(execFileSync('cat', [join(root, 'calls')], { encoding: 'utf8' }).trim().split('\n'), says).toHaveLength(1);
    }
    expect(run(['tests']).status).toBe(2);
  });

  it('is played on the runner only as a merge of two branches of this repository', () => {
    const good = plan({ pr: 5, b: merge(head) });
    expect(good.status, good.stderr).toBe(0);
    expect(existsSync(join(root, 'output'))).toBe(true);
    for (const [spec, why] of [[{ pr: 5, b: merge(fork) }, 'a head on no branch'], [{ b: merge(head) }, 'a merge with no pull request named'], [{ pr: 5, b: fork }, 'not a merge']]) {
      expect(plan(spec).status, why).toBe(2);
    }
  });

  it('plays a commit that merged, and lost its branch, after the runner checked out main', () => {
    const merged = commit('merged while the games played');
    git('push', '-q', 'origin', `${merged}:refs/heads/main`);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const r = plan({ b: merged });
    expect(r.status, r.stderr).toBe(0);
    expect(plan({ b: fork }).status).toBe(2);
  });
});
