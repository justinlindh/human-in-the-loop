// The golden reference images. The repository keeps each scene's picture as a hash, in
// golden/<scene>.sha256; the picture itself is <sha256>.png on the media repository's golden branch. golden/<scene>.png
// is a local, untracked copy of it, and this fills it in. Pictures are only ever added to the branch, so
// any commit can still get its own.
//   node blender/checks/golden-refs.mjs sync [scene...]     the local copies of those scenes, or of all
//   node blender/checks/golden-refs.mjs get <sha256> <out>  one picture by its hash
// Env: HITL_GOLDEN_REF (another golden/ folder), HITL_GOLDEN_CACHE (default ~/.cache/hitl-ci/golden, a
// copy of each picture by hash), and media-repo.sh's HITL_MEDIA_REMOTE and HITL_MEDIA_DIR.
// Exit 0, 1 when a picture cannot be had, 2 on bad arguments.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MEDIA = join(HERE, '..', '..', 'scripts', 'tools', 'media-repo.sh');
const BRANCH = 'golden';
export const REF_DIR = resolve(process.env.HITL_GOLDEN_REF || join(HERE, 'golden'));
const cacheDir = () => resolve(process.env.HITL_GOLDEN_CACHE || join(homedir(), '.cache', 'hitl-ci', 'golden'));
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const has = (file, sha) => existsSync(file) && sha256(file) === sha;
const media = (...args) => execFileSync('bash', [MEDIA, ...args], { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: 600000 });
const why = (e) => (e.stderr || e.message).trim().split('\n').pop();

// Runs <fn> with a scratch directory and removes it, on an interrupt too: a handled signal leaves this
// process running, the child it is waiting for takes the signal and fails, and the failure unwinds here.
function scratch(fn) {
  const held = () => {};
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const s of signals) process.on(s, held);
  const tmp = makeTemp('golden-refs-');
  try {
    return fn(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    for (const s of signals) process.off(s, held);
  }
}

// Copies into place without ever leaving half a file under the final name.
function place(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, `${to}.part`);
  renameSync(`${to}.part`, to);
}

// The hash the repository holds for a scene, or null for a scene that has none yet.
export function wanted(scene, dir = REF_DIR) {
  const file = join(dir, `${scene}.sha256`);
  if (!existsSync(file)) return null;
  const sha = readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error(`golden-refs: ${file} does not hold a sha256`);
  return sha;
}

// Makes sure the cache holds these pictures, fetching the missing ones in one go. Throws when one cannot be had.
function cached(shas) {
  const dir = cacheDir();
  const missing = [...new Set(shas)].filter((s) => !has(join(dir, `${s}.png`), s));
  if (!missing.length) return dir;
  scratch((tmp) => {
    let failure, signal;
    for (let attempt = 1; attempt <= 3 && !signal; attempt++) {
      try { media('get', BRANCH, tmp, ...missing.map((s) => `${s}.png`)); failure = undefined; break; } catch (e) {
        failure = why(e);
        signal = e.signal;
      }
    }
    if (failure) throw Object.assign(new Error(`golden-refs: could not fetch ${missing.length} reference(s): ${failure}`), { signal });
    for (const s of missing) {
      if (!has(join(tmp, `${s}.png`), s)) throw new Error(`golden-refs: could not fetch ${s}: the picture does not match its hash`);
      place(join(tmp, `${s}.png`), join(dir, `${s}.png`));
    }
  });
  return dir;
}

export function get(sha, out) {
  place(join(cached([sha]), `${sha}.png`), out);
}

// Leaves golden/<scene>.png as the repository has it: the hashed picture, or no file for a scene with no hash.
export function sync(scenes, dir = REF_DIR) {
  const stale = [];
  for (const scene of scenes) {
    const sha = wanted(scene, dir);
    const png = join(dir, `${scene}.png`);
    if (!sha) rmSync(png, { force: true });
    else if (!has(png, sha)) stale.push({ sha, png });
  }
  if (!stale.length) return;
  const from = cached(stale.map((s) => s.sha));
  for (const { sha, png } of stale) place(join(from, `${sha}.png`), png);
}

// Publishes the local pictures of these scenes, then records their hashes. Nothing is recorded unless every
// picture reached the media repository.
export function publish(scenes, dir = REF_DIR) {
  scratch((tmp) => {
    const shas = scenes.map((scene) => {
      const png = join(dir, `${scene}.png`);
      const sha = sha256(png);
      copyFileSync(png, join(tmp, `${sha}.png`));
      place(png, join(cacheDir(), `${sha}.png`));
      return sha;
    });
    try { media('publish', BRANCH, `golden: ${scenes.join(', ')}`, tmp); } catch (e) { throw new Error(`golden-refs: could not publish: ${why(e)}`); }
    scenes.forEach((scene, i) => writeFileSync(join(dir, `${scene}.sha256`), `${shas[i]}\n`));
  });
}

const recorded = () => (existsSync(REF_DIR) ? readdirSync(REF_DIR).filter((f) => f.endsWith('.sha256')).map((f) => f.slice(0, -7)) : []);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  const usage = () => { console.error('usage: golden-refs.mjs sync [scene...] | get <sha256> <out>'); process.exit(2); };
  if (!(cmd === 'sync' || (cmd === 'get' && args.length === 2 && /^[0-9a-f]{64}$/.test(args[0])))) usage();
  try {
    if (cmd === 'get') get(args[0], resolve(args[1]));
    else {
      const unknown = args.filter((s) => !recorded().includes(s));
      if (unknown.length) { console.error(`golden-refs: no reference hash for ${unknown.join(', ')}`); process.exit(2); }
      sync(args.length ? args : recorded());
    }
  } catch (e) {
    // An interrupted run ends by the signal that stopped its fetch.
    if (e.signal) process.kill(process.pid, e.signal);
    console.error(e.message);
    process.exit(1);
  }
}
