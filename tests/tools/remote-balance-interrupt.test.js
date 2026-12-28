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
  "run cancel") touch "$DIR/cancelled" ;;
  "run rerun") rm -f "$DIR/cancelled"; echo x >>"$DIR/reruns" ;;
  "run view") reruns=$(cat "$DIR/reruns" 2>/dev/null | wc -l); attempt=$((reruns + 1))
    job=\${JOB:-play (0)}
    if [ -e "$DIR/cancelled" ]; then state='"status":"completed","conclusion":"cancelled"'
    elif [ "$reruns" -ge "\${HEALS:-99}" ]; then state='"status":"completed","conclusion":"success"'
    else state='"status":"in_progress"'; fi
    step='"status":"in_progress","startedAt":"2020-01-01T00:00:00Z"'
    echo "{$state,\\"url\\":\\"u\\",\\"attempt\\":$attempt,\\"jobs\\":[{\\"name\\":\\"$job\\",\\"startedAt\\":\\"2020-01-01T00:00:00Z\\",\\"status\\":\\"in_progress\\",\\"steps\\":[{\\"name\\":\\"Run actions/checkout@v7\\",$step}]}]}" ;;
  "run download") while [ $# -gt 0 ]; do [ "$1" = --dir ] && { echo table >"$2/table.txt"; echo 0 >"$2/exit.txt"; }; shift; done ;;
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

describe('scripts/remote-balance.mjs, a hung job', () => {
  const fetched = (env = {}) => {
    const dir = join(root, `case${++n}`);
    mkdirSync(join(dir, 'queue'), { recursive: true });
    const r = spawnSync(process.execPath, [join(repo, 'scripts/remote-balance.mjs'), 'exec', '--ref', 'main', '--fetch', '7', '--', 'true'], {
      encoding: 'utf8', timeout: 60000, env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, DIR: dir, HOME: dir, HITL_REMOTE_QUEUE: join(dir, 'queue'), HITL_REMOTE_POLL_MS: '10', ...env },
    });
    const calls = readFileSync(join(dir, 'calls'), 'utf8');
    return { ...r, calls, restarts: calls.match(/^run rerun 7 --failed$/gm)?.length ?? 0 };
  };

  it('restarts a hung join and brings the run back', () => {
    const r = fetched({ JOB: 'join', HEALS: '1' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('join stuck in a setup step');
    expect(r.stdout).toContain('table');
    expect(r.stderr).not.toContain('ended cancelled');
    expect(r.restarts, r.calls).toBe(1);
  }, 60000);

  it('cancels the run when the join hangs again after two restarts', () => {
    const r = fetched({ JOB: 'join' });
    expect(r.status, r.stdout).toBe(1);
    expect(r.restarts, r.calls).toBe(2);
    expect(r.stderr).toContain('had a hung job and was cancelled');
  }, 60000);

  it('restarts a shard that never reaches its play step, then gives the run up', () => {
    const r = fetched();
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('play (0) hung before its play step');
    expect(r.restarts, r.calls).toBe(2);
    expect(r.calls).toContain('run cancel 7');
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
