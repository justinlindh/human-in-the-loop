import { afterAll, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { MEDIA_SLUG } from '../../scripts/tools/media-repo.mjs';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';

const SCRIPT = resolve(__dirname, '../../scripts/tools/media-repo.sh');
const tmp = makeTemp('media-repo-');
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...who } }).trim();
const put = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };

// A bare remote holding a media branch with one file, and a stage directory with one more.
function fixture(name) {
  const root = join(tmp, name);
  const remote = join(root, 'remote.git');
  const seed = join(root, 'seed');
  mkdirSync(root, { recursive: true });
  git(root, 'init', '-q', '--bare', '-b', 'pr-media', remote);
  git(remote, 'config', 'uploadpack.allowFilter', 'true');
  git(root, 'init', '-q', '-b', 'pr-media', seed);
  put(seed, 'pr-1/old.png', 'old');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'media');
  git(seed, 'push', '-q', remote, 'pr-media');
  const stage = join(root, 'stage');
  put(stage, 'pr-2/new shot.png', 'new');
  const env = { ...process.env, ...who, HITL_MEDIA_REMOTE: `file://${remote}`, HITL_MEDIA_DIR: join(root, 'media.git') };
  return { root, remote, stage, env };
}
const media = (f, ...args) => spawnAsync('bash', [SCRIPT, ...args], { env: f.env, timeout: 120000 });
const publish = (f, stage = f.stage, branch = 'pr-media') => media(f, 'publish', branch, 'Media', stage);
const files = (f, branch = 'pr-media') => git(f.remote, 'ls-tree', '-r', '--name-only', branch).split('\n');
// Makes the remote's pre-receive hook run `body`, so a push can be turned away.
function onPush(f, body) {
  const hook = join(f.remote, 'hooks/pre-receive');
  writeFileSync(hook, `#!/bin/sh\n${body}\n`);
  chmodSync(hook, 0o755);
}

describe('media-repo', () => {
  it('adds files beside those on the branch without downloading them', async () => {
    const f = fixture('add');
    const r = await publish(f);
    expect(r.status, r.stderr).toBe(0);
    expect(files(f)).toEqual(['pr-1/old.png', 'pr-2/new shot.png']);
    const old = git(f.remote, 'rev-parse', 'pr-media:pr-1/old.png');
    // Listing what the local store holds, without asking the remote for what it lacks.
    const held = git(f.env.HITL_MEDIA_DIR, 'cat-file', '--batch-all-objects', '--batch-check=%(objectname)').split('\n');
    expect(held).not.toContain(old);
  });

  it('replaces a file, and publishes nothing new when the branch already holds it', async () => {
    const f = fixture('same');
    await publish(f);
    const tip = git(f.remote, 'rev-parse', 'pr-media');
    expect((await publish(f)).status).toBe(0);
    expect(git(f.remote, 'rev-parse', 'pr-media')).toBe(tip);
    put(f.stage, 'pr-2/new shot.png', 'newer');
    expect((await publish(f)).status).toBe(0);
    expect(git(f.remote, 'show', 'pr-media:pr-2/new shot.png')).toBe('newer');
  });

  it('keeps both of two publishes made at once', async () => {
    const f = fixture('two');
    const other = join(f.root, 'other');
    put(other, 'pr-3/more.png', 'more');
    // A second machine: its own store, so only the retry orders them.
    const g = { ...f, env: { ...f.env, HITL_MEDIA_DIR: join(f.root, 'second.git') } };
    const [a, b] = await Promise.all([publish(f), publish(g, other)]);
    expect([a.status, b.status], a.stderr + b.stderr).toEqual([0, 0]);
    expect(files(f)).toEqual(['pr-1/old.png', 'pr-2/new shot.png', 'pr-3/more.png']);
  });

  it('redoes a rejected push, and fails when every push is rejected', async () => {
    const f = fixture('reject');
    const marker = join(f.remote, 'rejected-once');
    onPush(f, `[ -e "${marker}" ] && exit 0\ntouch "${marker}"\nexit 1`);
    const r = await publish(f);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('push failed (attempt 1 of');
    onPush(f, 'exit 1');
    put(f.stage, 'pr-2/new shot.png', 'again');
    const no = await publish({ ...f, env: { ...f.env, HITL_MEDIA_PUSH_TRIES: '1' } });
    expect(no.status).toBe(1);
    expect(no.stderr).toContain('nothing was published');
  });

  it('starts no branch unless asked, and says when the remote is unreachable', async () => {
    const f = fixture('missing');
    const r = await publish(f, f.stage, 'other');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('has no branch other');
    expect((await publish({ ...f, env: { ...f.env, HITL_MEDIA_CREATE: '1' } }, f.stage, 'other')).status).toBe(0);
    expect(files(f, 'other')).toEqual(['pr-2/new shot.png']);
    const gone = await publish({ ...f, env: { ...f.env, HITL_MEDIA_REMOTE: join(tmp, 'no-such.git') } });
    expect(gone.status).toBe(1);
    expect(gone.stderr).toContain('cannot reach');
  });

  it('names the repository, links a file, lists a branch and refuses bad arguments', async () => {
    const f = fixture('words');
    expect((await media(f, 'slug')).stdout.trim()).toBe(MEDIA_SLUG);
    expect((await media(f, 'url', 'pr-media', 'pr-1/old.png')).stdout.trim()).toBe(`https://github.com/${MEDIA_SLUG}/blob/pr-media/pr-1/old.png?raw=true`);
    expect((await media(f, 'list', 'pr-media')).stdout.trim()).toBe('pr-1');
    for (const bad of [[], ['publish', 'pr-media'], ['publish', 'pr-media', 'm', join(f.root, 'no-dir')], ['list']]) {
      expect((await media(f, ...bad)).status).toBe(2);
    }
  });
});
