import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';

const SCRIPT = resolve(__dirname, '../../blender/checks/golden-refs.mjs');
const tmp = makeTemp('golden-refs-test-');
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...who } }).trim();
const sha = (text) => createHash('sha256').update(text).digest('hex');

// A bare media repository holding `pictures` on its golden branch, and an empty golden/ folder.
function fixture(name, pictures = []) {
  const root = join(tmp, name);
  const remote = join(root, 'remote.git');
  const seed = join(root, 'seed');
  const ref = join(root, 'golden');
  mkdirSync(ref, { recursive: true });
  git(root, 'init', '-q', '--bare', '-b', 'golden', remote);
  git(remote, 'config', 'uploadpack.allowFilter', 'true');
  git(root, 'init', '-q', '-b', 'golden', seed);
  writeFileSync(join(seed, 'README'), 'pictures');
  for (const p of pictures) writeFileSync(join(seed, `${sha(p)}.png`), p);
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'pictures');
  git(seed, 'push', '-q', remote, 'golden');
  const env = {
    ...process.env, ...who, HITL_GOLDEN_REF: ref, HITL_GOLDEN_CACHE: join(root, 'cache'),
    HITL_MEDIA_REMOTE: `file://${remote}`, HITL_MEDIA_DIR: join(root, 'media.git'),
  };
  const png = (scene) => join(ref, `${scene}.png`);
  const hash = (scene, text) => writeFileSync(join(ref, `${scene}.sha256`), `${text}\n`);
  return { root, remote, ref, env, png, hash };
}
const run = (f, ...args) => spawnAsync('node', [SCRIPT, ...args], { env: f.env, timeout: 120000 });
const publish = (f, ...scenes) => spawnAsync('node', ['-e', `import(${JSON.stringify(SCRIPT)}).then((m) => m.publish(${JSON.stringify(scenes)})).catch((e) => { console.error(e.message); process.exit(1); })`], { env: f.env, timeout: 120000 });

describe('golden-refs', () => {
  it('fills in missing and stale pictures, and serves them from the cache afterwards', async () => {
    const f = fixture('sync', ['one', 'two']);
    f.hash('a', sha('one'));
    f.hash('b', sha('two'));
    writeFileSync(f.png('b'), 'out of date');
    const r = await run(f, 'sync');
    expect(r.status, r.stderr).toBe(0);
    expect([readFileSync(f.png('a'), 'utf8'), readFileSync(f.png('b'), 'utf8')]).toEqual(['one', 'two']);
    rmSync(f.png('a'));
    rmSync(f.remote, { recursive: true });
    expect((await run(f, 'sync', 'a')).status).toBe(0);
    expect(readFileSync(f.png('a'), 'utf8')).toBe('one');
  });

  it('fails, writing nothing, when a picture cannot be had or does not match its hash', async () => {
    const f = fixture('lost', ['one']);
    f.hash('a', sha('never published'));
    const r = await run(f, 'sync');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('could not fetch');
    expect(existsSync(f.png('a'))).toBe(false);

    const wrong = fixture('wrong');
    const seed = join(wrong.root, 'seed');
    writeFileSync(join(seed, `${sha('one')}.png`), 'something else');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-q', '-m', 'bad');
    git(seed, 'push', '-q', wrong.remote, 'golden');
    wrong.hash('a', sha('one'));
    const bad = await run(wrong, 'sync');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('does not match its hash');
    expect(existsSync(wrong.png('a'))).toBe(false);
  });

  it('refuses a hash file that holds no hash', async () => {
    const f = fixture('corrupt');
    f.hash('a', '<<<<<<< ours');
    const r = await run(f, 'sync');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('does not hold a sha256');
  });

  it('publishes pictures under their hashes and then records them', async () => {
    const f = fixture('publish', ['one']);
    writeFileSync(f.png('a'), 'new');
    const r = await publish(f, 'a');
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(f.ref, 'a.sha256'), 'utf8')).toBe(`${sha('new')}\n`);
    expect(git(f.remote, 'ls-tree', '--name-only', 'golden').split('\n')).toEqual(expect.arrayContaining([`${sha('new')}.png`, `${sha('one')}.png`]));
  });

  it('records nothing when the pictures do not reach the media repository', async () => {
    const f = fixture('refused');
    f.hash('a', sha('old'));
    writeFileSync(f.png('a'), 'new');
    f.env.HITL_MEDIA_REMOTE = `file://${join(f.root, 'none.git')}`;
    const r = await publish(f, 'a');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('could not publish');
    expect(readFileSync(join(f.ref, 'a.sha256'), 'utf8')).toBe(`${sha('old')}\n`);
  });

  it('rejects bad arguments', async () => {
    const f = fixture('args');
    for (const args of [[], ['get', 'short', 'out'], ['sync', 'no-such-scene']]) expect((await run(f, ...args)).status, args.join(' ')).toBe(2);
  });
});
