import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const MOD = resolve(__dirname, '../../scripts/tools/worktree.mjs');
const REAPER = resolve(__dirname, '../../scripts/tools/reaper.mjs');
let repo;
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
const worktrees = () => git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;
// The spawned scripts get a scratch directory (HITL_TMP) of their own and sleep durations of their
// own, so other test runs on the machine cannot add to what is counted. Their TMPDIR is a second
// empty directory standing in for the system's, which must stay empty.
let tmp, sys;
const leftovers = (dir = tmp) => readdirSync(dir).filter((n) => n.startsWith('hitl-wt-'));
const sleepFor = (k) => 100000 + (process.pid % 50000) * 10 + k;
// Counts the processes whose command line is `sleep <n>`, read straight from /proc.
const sleeping = (n) => readdirSync('/proc').filter((p) => /^\d+$/.test(p)).filter((p) => {
  try { return readFileSync(`/proc/${p}/cmdline`, 'utf8') === `sleep\0${n}\0`; } catch { return false; }
}).length;

// Runs a script that imports the helper, in its own process.
const script = (body) => `import { createWorktree, withWorktree } from ${JSON.stringify(MOD)};\nconst repo = ${JSON.stringify('REPO')};\n${body}`;
const run = (body, { kill, scratch = tmp } = {}) => new Promise((res) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', script(body).replace('"REPO"', JSON.stringify(repo))], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, HITL_TMP: scratch, TMPDIR: sys } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; if (kill && out.includes('ready')) child.kill(kill); });
  child.on('close', (code, sig) => res({ code, sig, out }));
});

beforeAll(() => {
  tmp = makeTemp('wtest-tmp-');
  sys = makeTemp('wtest-sys-');
  repo = makeTemp('wtrepo-');
  git('init', '-q');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  git('add', 'a.txt');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
});
afterAll(() => { for (const d of [repo, tmp, sys]) rmSync(d, { recursive: true, force: true }); });

describe('worktree.mjs', () => {
  it('creates a tree with the commit, applies a patch and an overlay, and removes it', async () => {
    const r = await run(`
      import { writeFileSync, readFileSync, existsSync } from 'node:fs';
      writeFileSync(process.env.HITL_TMP + '/overlay.txt', 'over\\n');
      let seen;
      await withWorktree({ repo, rev: 'HEAD', label: 'wtest', patch: 'diff --git a/a.txt b/a.txt\\n--- a/a.txt\\n+++ b/a.txt\\n@@ -1 +1 @@\\n-one\\n+two\\n', overlay: { 'x/o.txt': process.env.HITL_TMP + '/overlay.txt' } }, (wt) => {
        seen = [readFileSync(wt.path + '/a.txt', 'utf8'), readFileSync(wt.path + '/x/o.txt', 'utf8'), wt.path];
      });
      console.log(JSON.stringify([seen[0], seen[1], existsSync(seen[2])]));
    `);
    expect(JSON.parse(r.out.trim())).toEqual(['two\n', 'over\n', false]);
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  it('cleans up when the function throws', async () => {
    const r = await run(`try { await withWorktree({ repo, label: 'wtest' }, () => { throw new Error('boom'); }); } catch (e) { console.log('caught ' + e.message); }`);
    expect(r.out).toContain('caught boom');
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  it('ends its children when disposed', async () => {
    const r = await run(`
      await withWorktree({ repo, label: 'wtest' }, (wt) => { wt.spawn('sleep', ['${sleepFor(1)}']); });
      console.log('done');
    `);
    expect(r.out).toContain('done');
    expect(sleeping(sleepFor(1))).toBe(0);
    expect(worktrees()).toBe(1);
  });

  it('cleans up on process.exit and an uncaught error, children included', async () => {
    let r = await run(`const wt = await createWorktree({ repo, label: 'wtest' }); wt.spawn('sleep', ['${sleepFor(2)}']); process.exit(124);`);
    expect(r.code).toBe(124);
    r = await run(`const wt = await createWorktree({ repo, label: 'wtest' }); wt.spawn('sleep', ['${sleepFor(2)}']); throw new Error('crash');`);
    expect(r.code).not.toBe(0);
    expect(sleeping(sleepFor(2))).toBe(0);
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  it('cleans up on SIGTERM, children included', async () => {
    const r = await run(`const wt = await createWorktree({ repo, label: 'wtest' }); wt.spawn('sleep', ['${sleepFor(3)}']); console.log('ready'); setInterval(() => {}, 1000);`, { kill: 'SIGTERM' });
    expect(r.code).toBe(143);
    expect(sleeping(sleepFor(3))).toBe(0);
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  it('removes a tree whose owner was killed outright, on the next create', async () => {
    await run(`await createWorktree({ repo, label: 'wtest' }); console.log('ready'); setInterval(() => {}, 1000);`, { kill: 'SIGKILL' });
    expect(worktrees()).toBe(2);
    const r = await run(`await withWorktree({ repo, label: 'wtest' }, () => {}); console.log('ok');`);
    expect(r.out).toContain('ok');
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  // For an owner that must die by a signal even in a long synchronous stretch: a handler installed and then
  // removed would drop a signal that arrived in between.
  it('installs no signal handler with signals: false, and names the temp directory before filling it', async () => {
    const r = await run(`
      import { existsSync } from 'node:fs';
      let early;
      const wt = await createWorktree({ repo, label: 'wtest', signals: false, onTmp: (t) => { early = [t, existsSync(t + '/tree')]; } });
      console.log(JSON.stringify([['SIGINT', 'SIGTERM', 'SIGHUP'].map((s) => process.listenerCount(s)), early[0] === wt.tmp, early[1]]));
      process.exit(0);
    `);
    expect(JSON.parse(r.out.trim())).toEqual([[0, 0, 0], true, false]);
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  it('removes a locked tree, as a killed git worktree add leaves it', async () => {
    await run(`const wt = await createWorktree({ repo, label: 'wtest' }); console.log('ready'); setInterval(() => {}, 1000);`, { kill: 'SIGKILL' });
    const dir = join(tmp, leftovers()[0]);
    git('worktree', 'lock', '--reason', 'initializing', join(dir, 'tree'));
    rmSync(join(dir, 'tree', '.git'));
    const r = await run(`import { removeTree } from ${JSON.stringify(MOD)}; removeTree(repo, ${JSON.stringify(dir)}); console.log('ok');`);
    expect(r.out).toContain('ok');
    expect(worktrees()).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  // The owner's own processes share a group with whatever ran the owner, which the reaper must leave alone.
  it('the reaper ends a process naming a listed tree, and its children, without ending its group', async () => {
    const dir = join(tmp, 'hitl-wt-reap-me');
    const [inside, outside] = [sleepFor(4), sleepFor(5)];
    // A group of a shell, a bystander, and a process naming the tree that has a child of its own. The shell
    // takes the tree's path from its environment, so its own command line does not name it.
    const owner = spawn('bash', ['-c', `sleep ${outside} & bash -c 'sleep ${inside}; true' "$TREE" & wait`], { detached: true, stdio: 'ignore', env: { ...process.env, TREE: join(dir, 'tree') } });
    try {
      await expect.poll(() => [sleeping(inside), sleeping(outside)], { timeout: 30000 }).toEqual([1, 1]);
      const reaper = spawn(process.execPath, [REAPER], { stdio: ['pipe', 'ignore', 'inherit'], detached: true });
      reaper.stdin.end(`${JSON.stringify({ tree: { repo, tmp: dir } })}\n`);
      await new Promise((res) => reaper.on('close', res));
      expect([sleeping(inside), sleeping(outside)]).toEqual([0, 1]);
      expect(owner.exitCode ?? owner.signalCode).toBe(null);
    } finally { try { process.kill(-owner.pid, 'SIGKILL'); } catch { /* gone */ } }
  }, 90000);

  // What a signalled `git worktree add` leaves: its checkout child, orphaned, writing into the tree, with the
  // tree as its working directory and nowhere on its command line.
  it.skipIf(!existsSync('/proc/self/cwd'))('the reaper ends an orphan that only works inside a listed tree', async () => {
    const dir = join(tmp, 'hitl-wt-reap-orphan');
    mkdirSync(join(dir, 'tree'), { recursive: true });
    const n = sleepFor(6);
    spawnSync('bash', ['-c', `cd "$TREE" && { setsid -f bash -c 'while :; do mkdir -p sub; touch sub/f; sleep 0.01; done; sleep ${n}' >/dev/null 2>&1; }`], { env: { ...process.env, TREE: join(dir, 'tree') } });
    const writers = () => spawnSync('ps', ['-eo', 'args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout.split('\n').filter((l) => l.includes(`sleep ${n}`)).length;
    await expect.poll(writers, { timeout: 30000 }).toBe(1);
    const reaper = spawn(process.execPath, [REAPER], { stdio: ['pipe', 'ignore', 'inherit'], detached: true });
    reaper.stdin.end(`${JSON.stringify({ tree: { repo, tmp: dir } })}\n`);
    await new Promise((res) => reaper.on('close', res));
    await expect.poll(writers, { timeout: 30000 }).toBe(0);
    expect(existsSync(dir)).toBe(false);
  }, 90000);

  it('writes nothing to the system temp directory', () => {
    expect(readdirSync(sys)).toEqual([]);
  });

  it('removes a dead tree left in the system temp directory by an older checkout', async () => {
    await run(`await createWorktree({ repo, label: 'wtest' }); console.log('ready'); setInterval(() => {}, 1000);`, { kill: 'SIGKILL', scratch: sys });
    expect(leftovers(sys).length).toBe(1);
    const r = await run(`await withWorktree({ repo, label: 'wtest' }, () => {}); console.log('ok');`);
    expect(r.out).toContain('ok');
    expect(leftovers(sys)).toEqual([]);
    expect(worktrees()).toBe(1);
  });
});
