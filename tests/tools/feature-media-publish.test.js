import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { MEDIA_SLUG } from '../../scripts/tools/media-repo.mjs';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';

// What publish.sh adds to media-repo.sh, whose own cases are in media-repo.test.js.
const SCRIPT = resolve(__dirname, '../../scripts/feature-media/publish.sh');
const tmp = makeTemp('fm-publish-');
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...who } }).trim();

function fixture(name) {
  const root = join(tmp, name);
  const remote = join(root, 'remote.git');
  const seed = join(root, 'seed');
  mkdirSync(root, { recursive: true });
  git(root, 'init', '-q', '--bare', '-b', 'feature-media', remote);
  git(root, 'init', '-q', '-b', 'feature-media', seed);
  writeFileSync(join(seed, 'README'), 'media\n');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'media');
  git(seed, 'push', '-q', remote, 'feature-media');
  const media = join(root, 'still.webp');
  writeFileSync(media, 'not really a webp');
  return { root, remote, media, env: { ...process.env, ...who, HITL_MEDIA_REMOTE: remote, HITL_MEDIA_DIR: join(root, 'media.git') } };
}
const run = (f, file = f.media) => spawnAsync('bash', [SCRIPT, file], { env: f.env, timeout: 120000 });

describe('feature-media publish.sh', () => {
  it('publishes under the stable name and prints its link in the media repository', async () => {
    const f = fixture('plain');
    const r = await run(f);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(`still.webp  https://github.com/${MEDIA_SLUG}/blob/feature-media/still.webp?raw=true`);
    expect(git(f.remote, 'ls-tree', '--name-only', 'feature-media').split('\n')).toEqual(['README', 'still.webp']);
  });

  it('fails and prints no link when the media repository cannot be reached', async () => {
    const f = fixture('gone');
    const r = await run({ ...f, env: { ...f.env, HITL_MEDIA_REMOTE: join(tmp, 'no-such.git') } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('nothing was published');
    expect(r.stdout).not.toContain('still.webp');
  });

  it('refuses a type it does not publish', async () => {
    const f = fixture('type');
    const notes = join(f.root, 'notes.txt');
    writeFileSync(notes, 'x');
    const r = await run(f, notes);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('unsupported file type');
  });
});
