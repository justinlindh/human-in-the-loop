import { describe, it, expect } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { spawnAsync } from './spawn-async.js';
import { termWhileStopped, until } from './until.js';

const CLIP = resolve(__dirname, '../../scripts/studio/clip.mjs');
const run = (...args) => spawnAsync(process.execPath, [CLIP, ...args], { timeout: 240000 });

// Each case runs its own processes, so the cases overlap.
describe.concurrent('studio clip', () => {
  it('leaves the rig to the quality setting, as a page with no rig parameter does', async () => {
    const script = `const { createRuntime } = await import(${JSON.stringify(resolve(__dirname, '../../scripts/studio/runtime.mjs'))});
      const rt = await createRuntime({ quality: 'low', initialSync: false });
      const { rigEnabled } = await import(${JSON.stringify(resolve(__dirname, '../../src/render/rig.js'))});
      const low = rigEnabled(); rt.R.setQuality('medium');
      console.log(JSON.stringify({ low, medium: rigEnabled() })); process.exit(0);`;
    const r = await spawnAsync(process.execPath, ['--input-type=module', '-e', script], { timeout: 120000 });
    expect(r.stdout.trim().split('\n').pop(), r.stderr).toBe('{"low":false,"medium":true}');
  }, 130000);

  it('stops its group processes when interrupted', async () => {
    // The driver's own group processes, by parent pid and their --one argument: a short-lived helper it
    // waits on synchronously must not be stopped, or the driver could not act on the signal.
    const child = spawn(process.execPath, [CLIP, '--jobs', '2', '--group', 'seats,perks'], { stdio: 'ignore' });
    const kids = () => spawnSync('pgrep', ['-P', String(child.pid), '-f', '--', '--one'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
    const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const closed = new Promise((res) => child.on('close', (code, signal) => res({ code, signal })));
    let running = [];
    await until(() => (running = kids()).length >= 2);
    const { stopped, missed } = await termWhileStopped(child, running);
    expect(stopped.length).toBeGreaterThan(0);
    expect(missed).toEqual([]);
    const { code, signal } = await closed;
    expect(code === 143 || signal === 'SIGTERM').toBe(true);
    await until(() => !running.some(alive));
    expect(running.filter(alive)).toEqual([]);
  }, 120000);

  it('refuses a group it does not run', async () => {
    const r = await run('--group', 'sky');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('unknown group sky');
    expect(r.stderr).toContain('sky runs in the browser');
  });

  it('plays the groups that open their own scene, the garage on the garage mock', async () => {
    const r = await run('--group', 'control,garage', '--jobs', '2');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/CLIP ok {3}control:head-through-slab \{"vertexShare":0,"exactShare":0\.\d+\}/);
    expect(r.stdout).toMatch(/CLIP ok {3}pairs:garage \{"staff":2,/);
  }, 260000);

  it('runs every group but sky through blender/checks/clip.mjs with no browser when --only skips sky', async () => {
    const r = await spawnAsync(process.execPath, [resolve(__dirname, '../../blender/checks/clip.mjs'), '--plain', '--only=control'], { timeout: 240000, env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout + r.stderr).not.toMatch(/with-render-lock|harness: GL/);
    expect(r.stdout).toContain('clip: 1 of 1 passed (--only=control)');
  }, 260000);

  it('blender/checks/clip.mjs stops its engine groups when interrupted', async () => {
    const child = spawn(process.execPath, [resolve(__dirname, '../../blender/checks/clip.mjs'), '--plain', '--only=desk:,couch', '--jobs=2'], { stdio: 'ignore', env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });
    const kids = () => spawnSync('pgrep', ['-P', String(child.pid), '-f', '--', '--one'],{ encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
    const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const closed = new Promise((res) => child.on('close', (code, signal) => res({ code, signal })));
    let running = [];
    await until(() => (running = kids()).length >= 2);
    const { stopped, missed } = await termWhileStopped(child, running);
    expect(stopped.length).toBeGreaterThan(0);
    expect(missed).toEqual([]);
    const { code, signal } = await closed;
    expect(code === 143 || signal === 'SIGTERM').toBe(true);
    await until(() => !running.some(alive));
    expect(running.filter(alive)).toEqual([]);
  }, 120000);

  it('blender/checks/clip.mjs with no variant flag runs plain and then the rig, and names both', async () => {
    const clip = resolve(__dirname, '../../blender/checks/clip.mjs');
    const env = { ...process.env, HITL_NO_CHECK_CACHE: '1' };
    const r = await spawnAsync(process.execPath, [clip, '--only=control'], { timeout: 240000, env });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('CLIP ok   [plain] control:head-through-slab');
    expect(r.stdout).toContain('CLIP ok   [rig] control:head-through-slab');
    expect(r.stdout.trim().split('\n').pop()).toBe('clip: plain 1 of 1 passed; rig 1 of 1 passed');
    const none = await spawnAsync(process.execPath, [clip, '--only=nothing-by-this-name'], { timeout: 240000, env });
    expect(none.status).toBe(1);
    expect(none.stdout.match(/no case matches/g)).toHaveLength(1);
    const both = await spawnAsync(process.execPath, [clip, '--plain', '--rig'], { timeout: 60000, env });
    expect(both.status).toBe(2);
    const joined = await spawnAsync(process.execPath, [clip, '--plainclip-rig=node', 'blender/checks/clip.mjs', '--rig'], { timeout: 60000, env });
    expect(joined.status).toBe(2);
    expect(joined.stderr).toContain('unknown argument --plainclip-rig=node');
  }, 260000);

  it('the release run has one render check per variant', async () => {
    const line = readFileSync(resolve(__dirname, '../../scripts/tools/render-parts.sh'), 'utf8').split('\n').find((l) => l.startsWith('render_parts="'));
    const parts = [...line.matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(line.slice(14, -1)).toBe(parts.map((p) => `'${p}'`).join(' '));
    expect(parts.filter((p) => p.startsWith('clip'))).toEqual(['clip=node blender/checks/clip.mjs --plain --split', 'clip-rig=node blender/checks/clip.mjs --rig --split']);
  });

  it('blender/checks/clip.mjs running both variants stops the one under way when interrupted', async () => {
    const child = spawn(process.execPath, [resolve(__dirname, '../../blender/checks/clip.mjs'), '--only=desk:,couch', '--jobs=2'], { stdio: 'ignore', env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });
    const kids = (pid) => spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
    const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const closed = new Promise((res) => child.on('close', (code, signal) => res({ code, signal })));
    let run = [], engine = [];
    const workers = (pid) => spawnSync('pgrep', ['-P', String(pid), '-f', '--', '--one'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
    await until(() => (engine = (run = kids(child.pid)).flatMap(workers)).length);
    // Only the engines are stopped: the variant run between them and the tool must be free to pass the signal on.
    const { stopped, missed } = await termWhileStopped(child, engine);
    expect(stopped.length).toBeGreaterThan(0);
    expect(missed).toEqual([]);
    const { code, signal } = await closed;
    expect(code === 143 || signal === 'SIGTERM').toBe(true);
    await until(() => ![...run, ...engine].some(alive));
    expect([...run, ...engine].filter(alive)).toEqual([]);
  }, 120000);

  // Stand-ins for group processes: a real crash would leave a core dump on every run.
  it('runs a crashed group once more, and no other failure', async () => {
    const { EventEmitter } = await import('node:events');
    const { runGroups } = await import('../../scripts/studio/clip.mjs');
    const play = async (ends) => {
      let started = 0;
      const warned = [];
      const start = () => {
        const end = ends[started++];
        const p = new EventEmitter();
        p.stderr = new EventEmitter();
        p.kill = () => {};
        queueMicrotask(() => { if (end.reply) p.emit('message', end.reply); p.emit('close', end.signal ? null : 0, end.signal ?? null); });
        return p;
      };
      const got = await runGroups({ groups: ['seats'], jobs: 1, start, warn: (l) => warned.push(l) });
      return { ...got, started, warned };
    };
    const retried = await play([{ signal: 'SIGABRT' }, { reply: { cases: [1] } }]);
    expect(retried).toEqual({ results: { seats: [1] }, errors: [], started: 2, warned: ['clip: group seats crashed, running it once more: exited SIGABRT'] });
    const failed = await play([{ reply: { error: 'boom' } }]);
    expect(failed).toEqual({ results: {}, errors: ['seats: boom'], started: 1, warned: [] });
    const stopped = await play([{ signal: 'SIGTERM' }]);
    expect(stopped.errors).toEqual(['seats: exited SIGTERM']);
    expect(stopped.started).toBe(1);
  });

  it('a long report reaches a pipe whole before the run exits', async () => {
    const helper = resolve(__dirname, '../../blender/checks/clip-both.mjs');
    const r = await spawnAsync(process.execPath, ['--input-type=module', '-e', `const { exitFlushed } = await import(${JSON.stringify(helper)}); for (let i = 0; i < 20000; i++) console.log('line ' + i + ' '.repeat(100)); await exitFlushed(1); console.log('after');`], { timeout: 60000 });
    expect(r.status).toBe(1);
    const lines = r.stdout.trim().split('\n');
    expect(lines).toHaveLength(20000);
    expect(lines.at(-1)).toMatch(/^line 19999/);
  }, 90000);

  it('a failing variant is named beside its case', async () => {
    const { summary, tagLine } = await import('../../blender/checks/clip-both.mjs');
    expect(tagLine('rig', 'CLIP FAIL moment:letter {"insidePct":9.91}')).toBe('CLIP FAIL [rig] moment:letter {"insidePct":9.91}');
    expect(summary([{ variant: 'plain', code: 0, count: '908 of 908 passed', failed: [] }, { variant: 'rig', code: 1, count: '907 of 908 passed', failed: ['moment:letter'] }]))
      .toBe('clip: plain 908 of 908 passed; rig 907 of 908 passed; FAILED: moment:letter [rig]');
    expect(summary([{ variant: 'plain', code: 0, count: null, skipped: true, failed: [] }, { variant: 'rig', code: 139, count: null, failed: [] }]))
      .toBe('clip: plain unchanged, skipped; rig exited 139; FAILED: the run itself (exit 139) [rig]');
  });

  it('every registered group runs on exactly one side', async () => {
    const { GROUPS } = await import('../../blender/checks/clip-groups.mjs');
    const { ENGINE_GROUPS, BROWSER_ONLY } = await import('../../scripts/studio/clip.mjs');
    expect([...ENGINE_GROUPS, ...BROWSER_ONLY].sort()).toEqual(Object.keys(GROUPS).sort());
    expect(ENGINE_GROUPS.filter((g) => BROWSER_ONLY.includes(g))).toEqual([]);
  });
});
