import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const ROOT = join(import.meta.dirname, '../..');

describe('balance.js run record', () => {
  it('logs the games it played and its CPU to the timings log', () => {
    const dir = makeTemp('balance-timings-');
    const file = join(dir, 'timings.jsonl');
    try {
      const r = spawnSync(process.execPath, ['scripts/balance.js', '--bots', 'automateAll', '--seeds', '2', '--jobs', '1'],
        { cwd: ROOT, encoding: 'utf8', timeout: 120000, env: { ...process.env, HITL_TIMINGS: file } });
      expect(r.status).toBe(0);
      const rec = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.kind === 'run' && x.tool === 'balance');
      expect(rec.games).toBe(2);
      expect(rec.cpu_s).toBeGreaterThan(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);
});

describe('balance.js --set', () => {
  const run = (...set) => spawnSync(process.execPath, ['scripts/balance.js', '--bots', 'automateAll', '--seeds', '1', '--jobs', '1', ...set.flatMap((s) => ['--set', s])],
    { cwd: ROOT, encoding: 'utf8', timeout: 120000 });

  it('turns a switch on or off with true or false, and refuses a switch value for a number or a number for a switch', () => {
    expect(run('aiInterviews.enabled=true').status).toBe(0);
    const wrong = run('aiInterviews.feeMult=true');
    expect(wrong.status).toBe(2);
    expect(wrong.stderr).toContain('not a switch in B');
    const number = run('aiInterviews.enabled=1');
    expect(number.status).toBe(2);
    expect(number.stderr).toContain('not a number in B');
  }, 120000);
});

describe('balance.js --play', () => {
  const run = (...args) => spawnSync(process.execPath, ['scripts/balance.js', '--bots', 'automateAll', '--seeds', '1', '--jobs', '1', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });

  it('tells every bot how to play several parts, and refuses a part or a choice it does not know', () => {
    const both = run('--play', 'updates=never', '--training', 'little');
    expect([both.status, both.stdout.split('\n')[0]]).toEqual([0, expect.stringMatching(/training little, updates never$/)]);
    expect(run('--play', 'updates=wrong')).toMatchObject({ status: 2, stderr: expect.stringContaining('wants usual, well, badly, never, always') });
    expect(run('--play', 'colour=blue')).toMatchObject({ status: 2, stderr: expect.stringContaining('knows training, updates, leads, questions, got colour') });
    expect(run('--training', 'wrong')).toMatchObject({ status: 2, stderr: expect.stringContaining('wants none, little, lot') });
  }, 120000);
});

describe('balance.js in the game pool', () => {
  // The pool stands aside under vitest unless told otherwise, and these tests may themselves hold a place.
  const run = (dir, extra, ...args) => {
    const env = { ...process.env, HITL_GAME_DIR: dir, HITL_GAME_SLOTS: '1', HITL_GAME_POLL: '50', HITL_GAME_WAIT_MAX: '1', HITL_TIMINGS: 'off', ...extra };
    delete env.HITL_GAME_HELD;
    return spawnSync(process.execPath, ['scripts/balance.js', '--seeds', '1', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120000, env });
  };
  // The pool's only place, held by this test's own process.
  const fill = (dir) => {
    const stat = readFileSync('/proc/self/stat', 'utf8');
    const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    writeFileSync(join(dir, `000000000000001-${process.pid}`), JSON.stringify({ owner: [process.pid, start], games: 1, want: 1, at: 0, since: 0, lane: 'test', label: 'test' }));
  };

  it('waits for a place, one game at a time too, and exits 75 without a table when none comes', () => {
    const dir = makeTemp('balance-pool-');
    try {
      fill(dir);
      for (const jobs of ['1', '3']) {
        const r = run(dir, { HITL_GAME_POOL: 'on' }, '--bots', 'automateAll,sensible', '--jobs', jobs);
        expect(r.status).toBe(75);
        expect(r.stderr).toContain('number 1 in line');
        expect(r.stderr).toContain('balance: no place in 1s');
        expect(r.stdout).toBe('');
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);

  it("exits 75 with one line of reason when it is --baseline main's own run that gets no place", () => {
    const dir = makeTemp('balance-pool-');
    try {
      fill(dir);
      const r = run(dir, { HITL_GAME_POOL: 'on', HITL_NO_CHECK_CACHE: '1' }, '--bots', 'automateAll', '--baseline', 'main');
      expect(r.status).toBe(75);
      expect(r.stderr.split('\n').filter((l) => l.startsWith('balance:'))).toEqual(['balance: no place in 1s']);
      expect(r.stdout).toBe('');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);

  it('plays the same games on fewer places than it asked for, and gives them back', () => {
    const dir = makeTemp('balance-pool-');
    try {
      const out = ['a', 'b'].map((n) => join(dir, `${n}.json`));
      const pooled = run(dir, { HITL_GAME_POOL: 'on' }, '--bots', 'automateAll,sensible', '--jobs', '2', '--json', out[0]);
      expect(pooled.status).toBe(0);
      expect(pooled.stderr).toContain('playing 1 at once, not 2');
      expect(readdirSync(dir)).toEqual(['a.json']);
      // Without the switch a run started by a test waits for nothing, however full the pool is.
      fill(dir);
      const free = run(dir, {}, '--bots', 'automateAll,sensible', '--jobs', '2', '--json', out[1]);
      expect(free.status).toBe(0);
      expect(free.stderr).not.toContain('in line');
      expect(JSON.parse(readFileSync(out[0], 'utf8')).runs).toEqual(JSON.parse(readFileSync(out[1], 'utf8')).runs);
      expect(pooled.stdout).toBe(free.stdout);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);
});

describe('balance.js run hash', () => {
  it('rests on how the run ended, its weeks, score and final rng, as pair.js does, so a new state field does not read as a change', async () => {
    const dir = makeTemp('balance-hash-');
    const out = join(dir, 'runs.json');
    try {
      const r = spawnSync(process.execPath, ['scripts/balance.js', '--bots', 'automateAll', '--seeds', '1', '--jobs', '1', '--json', out],
        { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
      expect(r.status).toBe(0);
      const run = JSON.parse(readFileSync(out, 'utf8')).runs['automateAll:1'];
      const { runBot } = await import('../../src/sim/bots.js');
      const s = runBot('automateAll', 1).state;
      expect(run.hash).toBe([run.reason, run.weeks, run.score, s.rng.s].join('|'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);
});
