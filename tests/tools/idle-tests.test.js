import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { until } from './until.js';

const root = resolve(__dirname, '../..');
const tool = join(root, 'scripts/tools/idle-tests.mjs');
const sha = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
let dir, env, n = 0;

// Stands in for remote-balance.mjs: says what each shard of the asked part would, red when told to.
const fake = `
const { appendFileSync, existsSync } = require('node:fs');
const args = process.argv.slice(2), at = (f) => args[args.indexOf(f) + 1];
const shards = Number(at('--shards')), script = args[args.length - 1];
const first = Number(/shard\\}\\+(\\d+)/.exec(script)[1]);
// The handler is in place before the call is on record, so a test that has read the record may interrupt.
process.on('SIGINT', () => { appendFileSync(process.env.FAKE_CALLS, 'cancelled\\n'); process.exit(130); });
appendFileSync(process.env.FAKE_CALLS, shards + '\\n');
if (process.env.FAKE_HANG) setInterval(() => {}, 1000);
else {
  console.log('remote-balance: queued (https://github.com/o/r/actions/runs/7)');
  for (let i = first; i < first + shards; i++) {
    const red = String(i) === process.env.FAKE_RED;
    console.log('release-remote: shard ' + i + ' at ' + at('--ref'));
    if (red) console.log(' FAIL  tests/sim/a.full.test.js > exits\\nAssertionError: expected 0.4 to be less than 0.3');
    // An exit shard (0 to 6) also prints its counts, which are judged together.
    if (i < 7 && !process.env.FAKE_NO_COUNTS) {
      for (const s of ['classic', 'preinternet', 'dotcom', 'web2', 'chatgbt', 'agents', 'consolidation', 'plateau']) {
        for (const b of ['balanced', 'sensible']) {
          const exits = process.env.FAKE_BAND && s + b === 'preinternetbalanced' ? 0 : 28;
          console.log('era-exits: part ' + (i + 1) + '/7 ' + s + ':' + b + ' ' + exits + ' exits in ' + (i ? 57 : 58) + ' games');
        }
      }
    }
    console.log('release-remote: shard ' + i + ' exit ' + (red ? 1 : 0));
  }
}
`;

beforeAll(() => {
  dir = makeTemp('idle-test-');
  writeFileSync(join(dir, 'fake.cjs'), fake);
  // A stand-in gh: as many unfinished workflow runs as FAKE_BUSY says.
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "${FAKE_BUSY:-0}"\n', { mode: 0o755 });
});
beforeEach(() => {
  const home = join(dir, `case${++n}`);
  const team = join(home, 'teams/t');
  mkdirSync(team, { recursive: true });
  mkdirSync(join(home, 'queue'));
  writeFileSync(join(team, 'config.json'), JSON.stringify({ members: [{ name: 'team-lead' }, { name: 'reviewer' }] }));
  env = {
    ...process.env, PATH: `${dir}:${process.env.PATH}`, HOME: home,HITL_IDLE_DIR: join(home, 'state'), HITL_REMOTE_QUEUE: join(home, 'queue'), HITL_IDLE_POLL: '0.2',
    HITL_TEAMS_DIR: join(home, 'teams'), HITL_PR_WATCH_TEAM: 't', HITL_PR_WATCH_LOG: join(home, 'log'), HITL_REMOTE_BALANCE: `node ${join(dir, 'fake.cjs')}`, FAKE_CALLS: join(home, 'calls'),
  };
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const idle = (extra = {}, ...args) => spawnSync('node', [tool, '--sha', sha, ...args], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000 });
const calls = () => (existsSync(env.FAKE_CALLS) ? readFileSync(env.FAKE_CALLS, 'utf8').split('\n').filter(Boolean) : []);
const inbox = () => { try { return JSON.parse(readFileSync(join(env.HOME, 'teams/t/inboxes/team-lead.json'), 'utf8')); } catch { return []; } };
// A place in the line, held by a process that is here: this one.
const place = () => {
  const stat = readFileSync(`/proc/${process.pid}/stat`, 'utf8');
  writeFileSync(join(env.HITL_REMOTE_QUEUE, `000000000000001-${process.pid}-${stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]}`), '{}');
};

describe('scripts/tools/idle-tests.mjs', () => {
  it('plays the three parts once, and keeps a balance pass where a release looks', () => {
    const r = idle();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(calls()).toEqual(['1', '7', '6']);
    expect(readdirSync(join(env.HOME, '.cache/hitl-ci/balance'))).toHaveLength(1);
    expect(readdirSync(join(env.HITL_IDLE_DIR, 'passed')).sort()).toEqual(['balance', 'exits', 'full'].map((p) => `${sha}.${p}.out`));
    expect(idle().status).toBe(0);
    expect(calls()).toHaveLength(3);
    expect(inbox()).toEqual([]);
  }, 120000);

  it('judges the exit games together: a rate outside its band is red, and games not all there are not a pass', () => {
    expect(idle({ FAKE_BAND: '1' }).status).toBe(0);
    expect(inbox()).toHaveLength(1);
    expect(inbox()[0].text).toContain('preinternet balanced');
    expect(readdirSync(join(env.HITL_IDLE_DIR, 'passed')).join()).not.toContain('exits');
    rmSync(env.HITL_IDLE_DIR, { recursive: true, force: true });
    const r = idle({ FAKE_NO_COUNTS: '1' });
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('NOT JUDGED');
  }, 120000);

  it('tells team-lead of a red part once for the same failing tests, with the test and its numbers', () => {
    expect(idle({ FAKE_RED: '3' }).status).toBe(0);
    expect(inbox()).toHaveLength(1);
    expect(inbox()[0].text).toContain('tests/sim/a.full.test.js > exits');
    expect(inbox()[0].text).toContain('expected 0.4 to be less than 0.3');
    expect(inbox()[0].text).toContain('actions/runs/7');
    const state = join(env.HITL_IDLE_DIR, 'state.json');
    const kept = JSON.parse(readFileSync(state, 'utf8'));
    writeFileSync(state, JSON.stringify({ ...kept, done: {} }));
    expect(idle({ FAKE_RED: '3' }).status).toBe(0);
    expect(inbox()).toHaveLength(1);
  }, 120000);

  it('does not start while another run is in line, and cancels its own when one arrives', async () => {
    expect(idle({ FAKE_BUSY: '1' }).stdout).toContain('not starting');
    expect(calls()).toEqual([]);
    place();
    expect(idle().stdout).toContain('not starting');
    expect(calls()).toEqual([]);
    rmSync(env.HITL_REMOTE_QUEUE, { recursive: true });
    mkdirSync(env.HITL_REMOTE_QUEUE);
    const child = spawn('node', [tool, '--sha', sha], { cwd: root, env: { ...env, FAKE_HANG: '1' }, stdio: 'ignore' });
    const closed = new Promise((res) => child.on('close', res));
    await until(() => calls().length === 1);
    place();
    expect(await closed).toBe(0);
    expect(calls()).toEqual(['1', 'cancelled']);
  }, 120000);

  it('cancels its run when interrupted', async () => {
    const child = spawn('node', [tool, '--sha', sha], { cwd: root, env: { ...env, FAKE_HANG: '1' }, stdio: 'ignore' });
    const closed = new Promise((res) => child.on('close', res));
    await until(() => calls().length === 1);
    child.kill('SIGTERM');
    expect(await closed).toBe(143);
    expect(calls()).toEqual(['1', 'cancelled']);
  }, 120000);

  it('starts nothing on a dry run, and exits 2 for a commit that is not there or a bad argument', () => {
    expect(idle({}, '--dry-run').stdout).toContain('would play exits');
    expect(calls()).toEqual([]);
    expect(idle({}, '--sha', 'no-such-rev').status).toBe(2);
    expect(idle({}, '--nope').status).toBe(2);
  }, 120000);
});

describe('scripts/tools/idle-tests-step.sh', () => {
  it('starts the tool of origin/main in a worktree of its own, unless off or one is under way', async () => {
    const repo = join(env.HOME, 'repo');
    mkdirSync(join(repo, 'scripts/tools'), { recursive: true });
    const git = (...args) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { env });
    git('init', '-q');
    writeFileSync(join(repo, 'scripts/tools/idle-tests-step.sh'), readFileSync(join(root, 'scripts/tools/idle-tests-step.sh')));
    writeFileSync(join(repo, 'scripts/tools/idle-tests.mjs'), 'console.log("ran in " + process.cwd()); setTimeout(() => {}, 3000);\n');
    git('add', '-A');
    git('commit', '-qm', 'c');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const step = () => spawnSync('bash', [join(repo, 'scripts/tools/idle-tests-step.sh')], { env, encoding: 'utf8', timeout: 60000 });
    const log = join(env.HITL_IDLE_DIR, 'log');
    const ran = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []);

    mkdirSync(env.HITL_IDLE_DIR);
    writeFileSync(join(env.HITL_IDLE_DIR, 'off'), '');
    expect(step().status).toBe(0);
    expect(existsSync(join(env.HITL_IDLE_DIR, 'worktree'))).toBe(false);
    rmSync(join(env.HITL_IDLE_DIR, 'off'));
    expect(step().status).toBe(0);
    await until(() => ran().length === 1);
    expect(ran()[0]).toBe(`ran in ${join(env.HITL_IDLE_DIR, 'worktree')}`);
    expect(step().status).toBe(0);
    expect(ran()).toHaveLength(1);
  }, 90000);
});
