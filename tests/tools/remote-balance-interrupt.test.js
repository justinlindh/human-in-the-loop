import { afterAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { until } from './until.js';

// A copy of the harness in a repository with its own origin, and a stand-in gh that logs what it is asked.
const root = makeTemp('remote-interrupt-test-');
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = join(root, 'repo');
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { stdio: 'ignore' });
execFileSync('git', ['init', '-q', '-b', 'main', repo]);
cpSync(resolve(__dirname, '../../scripts'), join(repo, 'scripts'), { recursive: true });
git('add', '-A');
git('commit', '-qm', 'main');
execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')]);
git('remote', 'add', 'origin', join(root, 'origin.git'));
git('push', '-q', 'origin', 'main');

// The run list is empty until the file `listed` exists, as GitHub's is for a while after a dispatch.
// HELD_DISPATCH keeps `workflow run` from returning until `listed` exists.
mkdirSync(join(root, 'bin'));
writeFileSync(join(root, 'bin/gh'), `#!/usr/bin/env bash
echo "$*" >>"$DIR/calls"
case "$1 $2" in
  "workflow run") for a in "$@"; do case "$a" in tag=*) echo "\${a#tag=}" >"$DIR/tag";; esac; done
    while [ -n "\${HELD_DISPATCH:-}" ] && [ ! -e "$DIR/listed" ]; do sleep 0.1; done ;;
  "run list") if [ -e "$DIR/listed" ] && [ -e "$DIR/tag" ]; then
      printf '[{"databaseId":7,"displayTitle":"balance %s","status":"queued"}]' "$(cat "$DIR/tag")"
    else echo '[]'; fi ;;
  "run view") echo '{"status":"in_progress","url":"u","jobs":[{"name":"play (0)","status":"in_progress","startedAt":"2020-01-01T00:00:00Z","steps":[{"name":"Run actions/checkout@v7","status":"in_progress"}]}]}' ;;
esac
`);
chmodSync(join(root, 'bin/gh'), 0o755);

let n = 0;
async function interrupted(signal, ready, env = {}) {
  const dir = join(root, `case${++n}`);
  mkdirSync(join(dir, 'queue'), { recursive: true });
  const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8') : '');
  const child = spawn(process.execPath, [join(repo, 'scripts/remote-balance.mjs'), 'exec', '--ref', 'main', '--', 'true'], {
    stdio: 'ignore', env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, DIR: dir, HITL_REMOTE_QUEUE: join(dir, 'queue'), ...env },
  });
  const closed = new Promise((res) => child.on('close', res));
  await until(() => ready(calls()));
  child.kill(signal);
  writeFileSync(join(dir, 'listed'), '');
  return { status: await closed, calls: calls() };
}

describe('scripts/remote-balance.mjs, a hung shard', () => {
  it('cancels the run and names the shard when a job never reaches its play step', () => {
    const dir = join(root, `case${++n}`);
    mkdirSync(join(dir, 'queue'), { recursive: true });
    const r = spawnSync(process.execPath, [join(repo, 'scripts/remote-balance.mjs'), 'exec', '--ref', 'main', '--fetch', '7', '--', 'true'], {
      encoding: 'utf8', timeout: 60000, env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, DIR: dir, HITL_REMOTE_QUEUE: join(dir, 'queue') },
    });
    expect(r.status, r.stderr).toBe(1);
    expect(r.stdout).toContain('play (0) hung before its play step');
    expect(readFileSync(join(dir, 'calls'), 'utf8')).toContain('run cancel 7');
  }, 60000);
});

describe('scripts/remote-balance.mjs, interrupted', () => {
  it('cancels a run whose id it is still looking up', async () => {
    const r = await interrupted('SIGINT', (calls) => calls.includes('workflow run'));
    expect(r.status, r.calls).toBe(130);
    expect(r.calls).toContain('run cancel 7');
  }, 120000);

  it('cancels a run interrupted while GitHub is still answering the dispatch', async () => {
    const r = await interrupted('SIGTERM', (calls) => calls.includes('workflow run'), { HELD_DISPATCH: '1' });
    expect(r.status, r.calls).toBe(143);
    expect(r.calls).toContain('run cancel 7');
  }, 120000);

  it('exits on a second interrupt without waiting for the id', async () => {
    const dir = join(root, `case${++n}`);
    mkdirSync(join(dir, 'queue'), { recursive: true });
    const child = spawn(process.execPath, [join(repo, 'scripts/remote-balance.mjs'), 'exec', '--ref', 'main', '--', 'true'], {
      stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, DIR: dir, HITL_REMOTE_QUEUE: join(dir, 'queue') },
    });
    let said = '';
    child.stderr.on('data', (d) => { said += d; });
    const closed = new Promise((res) => child.on('close', res));
    // A list call means the dispatch is over and the id is being looked up.
    await until(() => existsSync(join(dir, 'calls')) && readFileSync(join(dir, 'calls'), 'utf8').includes('run list --workflow balance.yml --limit 30'));
    child.kill('SIGINT');
    // Signals sent together can arrive as one.
    await new Promise((res) => setTimeout(res, 500));
    child.kill('SIGINT');
    expect(await closed, said).toBe(130);
    expect(said).toMatch(/cancel "balance n\d+-/);
  }, 60000);
});
