import { describe, it, expect, afterEach } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const POOL = resolve('scripts/tools/game-pool.mjs');
const dirs = [], children = [];
const temp = () => { const d = makeTemp('game-pool-test-'); dirs.push(d); return d; };
// The pool stands aside under vitest unless told otherwise, and these tests may themselves hold a place.
const envFor = (dir, extra = {}) => {
  const env = { ...process.env, HITL_GAME_DIR: dir, HITL_GAME_POOL: 'on', HITL_GAME_POLL: '50', HITL_GAME_NO_GITHUB: '1', ...extra };
  if (!('HITL_GAME_HELD' in extra)) delete env.HITL_GAME_HELD;
  return env;
};

// A wrapped command that says how many places it got, then lasts until its `done` file appears.
function play(dir, work, name, games, extra) {
  const out = join(work, `${name}.got`), done = join(work, `${name}.done`);
  const child = spawn(process.execPath, [POOL, 'run', '--games', String(games), '--label', name, '--', 'sh', '-c', `echo {games} > ${out}; while [ ! -e ${done} ]; do sleep 0.05; done`], { env: envFor(dir, extra), stdio: ['ignore', 'ignore', 'pipe'] });
  children.push(child);
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const exited = new Promise((r) => child.on('exit', (code, signal) => r(code ?? signal)));
  return { child, exited, out, err: () => err, finish: () => writeFileSync(done, ''), got: () => (existsSync(out) ? Number(readFileSync(out, 'utf8')) : 0) };
}
async function until(what) {
  for (let i = 0; i < 400; i++) { if (what()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`never happened: ${what}`);
}
const status = (dir) => spawnSync(process.execPath, [POOL, 'status'], { env: envFor(dir), encoding: 'utf8' }).stdout;

afterEach(() => {
  for (const d of dirs) for (const n of ['a', 'b', 'c', 'd']) if (existsSync(d)) writeFileSync(join(d, `${n}.done`), '');
  for (const c of children.splice(0)) c.kill('SIGTERM');
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('game-pool.mjs', { timeout: 120000 }, () => {
  it('never lets more than the places play, and serves the line in order', async () => {
    const dir = temp(), work = temp();
    const a = play(dir, work, 'a', 4, { HITL_GAME_SLOTS: '6' });
    await until(() => a.got() === 4);
    // Two places are free: b asks for three or more, so it waits, and c behind it does not pass.
    const b = play(dir, work, 'b', 5, { HITL_GAME_SLOTS: '6' });
    await until(() => b.err().includes('number 1 in line'));
    const c = play(dir, work, 'c', 1, { HITL_GAME_SLOTS: '6' });
    await until(() => c.err().includes('number 2 in line'));
    expect([b.got(), c.got()]).toEqual([0, 0]);
    expect(status(dir)).toMatch(/4 of 12 places taken, 2 waiting[\s\S]*waiting 1: .* wants 5[\s\S]*waiting 2: .* wants 1/);
    a.finish();
    await until(() => b.got() && c.got());
    // With c still waiting behind it, b had a share of the free places, not every one of them.
    expect([b.got(), c.got()]).toEqual([3, 1]);
  });

  it('starts a run on the places that are free once there are three', async () => {
    const dir = temp(), work = temp();
    const a = play(dir, work, 'a', 7);
    await until(() => a.got() === 7);
    const b = play(dir, work, 'b', 12);
    await until(() => b.got() === 5);
    expect(status(dir)).toContain('12 of 12 places taken, 0 waiting');
  });

  it('passes the command\'s exit code through and gives the places back', () => {
    const dir = temp();
    const r = spawnSync(process.execPath, [POOL, 'run', '--games', '2', '--', 'sh', '-c', 'exit 7'], { env: envFor(dir) });
    expect(r.status).toBe(7);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('gives the places back when the run is stopped, and keeps them while a command outlives its wrapper', async () => {
    const dir = temp(), work = temp();
    const a = play(dir, work, 'a', 4);
    await until(() => a.got() === 4);
    a.child.kill('SIGTERM');
    expect(await a.exited).toBe(128 + 15);
    expect(status(dir)).toContain('0 of 12 places taken');
    const b = play(dir, work, 'b', 4);
    await until(() => b.got() === 4);
    b.child.kill('SIGKILL');
    await b.exited;
    expect(status(dir)).toContain('4 of 12 places taken');
    b.finish();
    await until(() => status(dir).includes('0 of 12 places taken'));
  });

  it('names a command in the ticket before the command runs', () => {
    const dir = temp();
    // The command's first act is to look for its own pid among the ticket's processes.
    const look = 'grep -cF "[$$,\\"" "$HITL_GAME_DIR"/*';
    for (let i = 0; i < 20; i++) {
      const r = spawnSync(process.execPath, [POOL, 'run', '--games', '2', '--', 'sh', '-c', look], { env: envFor(dir), encoding: 'utf8' });
      expect([r.status, r.stdout.trim()]).toEqual([0, '1']);
    }
  });

  it('says so and exits 127 for a command that is not there', () => {
    const dir = temp();
    const r = spawnSync(process.execPath, [POOL, 'run', '--', 'no-such-command-here'], { env: envFor(dir), encoding: 'utf8' });
    expect([r.status, r.stderr]).toEqual([127, expect.stringContaining('no-such-command-here')]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('keeps a killed tool\'s places while any of the processes it adopted lives', async () => {
    const dir = temp(), work = temp();
    // A tool with two sides, as pair.js has: it takes places, starts both and tells us their pids.
    const tool = `const { takeGames } = await import(${JSON.stringify(POOL)});
      const lease = await takeGames(4);
      const pids = [0, 1].map(() => { const c = lease.spawn('sleep', ['60'], { detached: true, stdio: 'ignore' }); c.unref(); return c.pid; });
      process.stdout.write(pids.join(' ') + '\\n');
      setInterval(() => {}, 1000);`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', tool], { env: envFor(dir), cwd: work, stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    await until(() => out.includes('\n'));
    const [one, two] = out.trim().split(' ').map(Number);
    try {
      child.kill('SIGKILL');
      process.kill(one, 'SIGKILL');
      await until(() => !existsSync(`/proc/${child.pid}`));
      expect(status(dir)).toContain('4 of 12 places taken');
      process.kill(two, 'SIGKILL');
      await until(() => status(dir).includes('0 of 12 places taken'));
    } finally {
      for (const pid of [one, two]) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
    }
  });

  it('takes no second place under one already held, and none under vitest or on GitHub', () => {
    const dir = temp();
    const run = (extra) => spawnSync(process.execPath, [POOL, 'run', '--games', '30', '--', 'sh', '-c', 'echo {games}; ls "$HITL_GAME_DIR" 2>/dev/null | wc -l'], { env: envFor(dir, extra), encoding: 'utf8' }).stdout.trim().split(/\s+/);
    expect(run({ HITL_GAME_HELD: '3' })).toEqual(['3', '0']);
    expect(run({ HITL_GAME_POOL: '', VITEST: 'true' })).toEqual(['30', '0']);
    expect(run({ HITL_GAME_POOL: '', VITEST: '', GITHUB_ACTIONS: 'true' })).toEqual(['30', '0']);
    expect(run({})).toEqual(['12', '1']);
  });

  it('gives up its place in line after the longest wait', async () => {
    const dir = temp(), work = temp();
    const a = play(dir, work, 'a', 12);
    await until(() => a.got() === 12);
    const b = play(dir, work, 'b', 1, { HITL_GAME_WAIT_MAX: '0' });
    expect(await b.exited).toBe(75);
    expect(status(dir)).toContain('0 waiting');
  });

  it.each([
    [[], 'run or status'],
    [['run'], 'wants -- and then the command'],
    [['run', '--games', '0', '--', 'true'], 'positive whole number'],
    [['run', '--game', '2', '--', 'true'], 'unrecognised argument --game'],
    [['status', '--all'], 'unrecognised argument --all'],
  ])('refuses %j', (args, says) => {
    const r = spawnSync(process.execPath, [POOL, ...args], { env: envFor(temp()), encoding: 'utf8' });
    expect([r.status, r.stderr]).toEqual([2, expect.stringContaining(says)]);
  });
});
