import { describe, it, expect } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';
import { termWhileStopped, until } from './until.js';
import { EventEmitter } from 'node:events';
import { runCases } from '../../scripts/studio/page-host.mjs';
import { join, resolve } from 'node:path';

const HOST = resolve(__dirname, '../../scripts/studio/page-host.mjs');
const PLATFORM = resolve(__dirname, '../../scripts/studio/platform.mjs');
// Runs an ES module body in a fresh Node process and returns its last stdout line as JSON.
const node = async (body) => {
  const r = await spawnAsync(process.execPath, ['--input-type=module', '-e', body], { timeout: 200000 });
  return { status: r.status, out: JSON.parse(r.stdout.trim().split('\n').pop() || 'null'), err: r.stderr };
};

// Each case starts its own processes, so the cases overlap.
describe.concurrent('studio page host', () => {
  it('keeps a small working DOM: classes, text, connection and selector queries', async () => {
    const { out } = await node(`const { installPlatform, Element } = await import(${JSON.stringify(PLATFORM)});
      installPlatform(process.cwd());
      const layer = document.body.appendChild(new Element());
      const el = document.createElement('div'); el.className = 'hitl-lbl hitl-say';
      const inner = el.appendChild(document.createElement('span')); inner.className = 'in'; inner.textContent = 'hello';
      const loose = document.createElement('div'); loose.classList.add('hitl-say');
      const before = document.querySelector('.hitl-say');
      layer.appendChild(el);
      const seen = { before, found: document.querySelector('.hitl-say') === el, desc: document.querySelectorAll('.hitl-say .in').length,
        text: el.textContent, connected: el.isConnected, looseConnected: loose.isConnected, contains: el.classList.contains('hitl-lbl') };
      const moved = document.createElement('div'); moved.appendChild(inner);
      console.log(JSON.stringify({ ...seen, afterMove: el.textContent, closest: inner.closest('div') === moved, removed: (el.remove(), document.querySelector('.hitl-say')) }));`);
    expect(out).toEqual({ before: null, found: true, desc: 1, text: 'hello', connected: true, looseConnected: false, contains: true, afterMove: '', closest: true, removed: null });
  });

  it('finds a speech bubble the game makes, under the label layer', async () => {
    const { out, err } = await node(`const { openPage } = await import(${JSON.stringify(HOST)});
      const rt = await openPage({ mock: 'floor', quality: 'low' });
      const { R, S } = rt;
      window.__step(5);
      R.handleEvents([{ type: 'say', staffId: S.staff[0].id, text: 'hello there' }], S);
      window.__step(10);
      const b = document.querySelector('.hitl-say');
      console.log(JSON.stringify({ text: b?.textContent ?? null, connected: !!b?.isConnected })); process.exit(0);`);
    expect(out, err).toEqual({ text: 'hello there', connected: true });
  }, 210000);

  // What the game draws once at no size to compile its shader hides itself in its after-draw callback.
  it('leaves nothing drawn at no size once stepped, as a page that has drawn does', async () => {
    const { out, err } = await node(`const { openPage } = await import(${JSON.stringify(HOST)});
      const { R } = await openPage({ mock: 'floor', quality: 'low' });
      window.__step(2);
      const empty = [];
      R.scene.traverseVisible((o) => {
        if (!o.isInstancedMesh || !o.count) return;
        if (o.instanceMatrix.array.subarray(0, o.count * 16).every((v, i) => i % 16 === 15 || v === 0)) empty.push((o.parent?.name || 'unnamed') + ' x' + o.count);
      });
      console.log(JSON.stringify(empty)); process.exit(0);`);
    expect(out, err).toEqual([]);
  }, 210000);

  it('runs each case in its own process with imports by site path, and reports an error per case', async () => {
    const dir = mkdtempSync(join(toolTmp(), 'page-host-test-'));
    try {
      const mod = join(dir, 'pages.mjs');
      writeFileSync(mod, `export const staff = async (n) => { const L = await import('/src/render/layout.js'); window.__tick(1000 / 30 * n); return { staff: window.__HITL.state.staff.length, hasLayout: typeof L.footprint === 'function' }; };
        export const boom = async () => { throw new Error('planted failure'); };`);
      const { runCases } = await import(HOST);
      const [a, b, c] = await runCases([
        { page: { mock: 'floor' }, module: mod, fn: 'staff', arg: 3 },
        { page: { mock: 'garage' }, module: mod, fn: 'staff', arg: 1 },
        { page: { mock: 'floor' }, module: mod, fn: 'boom' },
      ], { jobs: 2 });
      expect(a.value.hasLayout).toBe(true);
      expect(a.value.staff).toBeGreaterThan(b.value.staff);
      expect(c.error).toContain('planted failure');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 240000);

  it('blender/checks/standup.mjs stops its case processes when interrupted', async () => {
    const child = spawn(process.execPath, [resolve(__dirname, '../../blender/checks/standup.mjs'), '--no-live', '--jobs=2'], { stdio: 'ignore', env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });
    const kids = () => spawnSync('pgrep', ['-P', String(child.pid)], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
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

  // Stand-ins for case processes: a real crash would leave a core dump on every run.
  const fakeCases = async (ends) => {
    let started = 0;
    const warned = [];
    const start = () => {
      const end = ends[started++];
      const p = new EventEmitter();
      p.stderr = new EventEmitter();
      p.kill = () => {};
      p.send = () => queueMicrotask(() => {
        if (end.reply) p.emit('message', end.reply);
        p.emit('close', end.signal ? null : end.code ?? 0, end.signal ?? null);
      });
      return p;
    };
    const [result] = await runCases([{ fn: 'measure' }], { jobs: 1, start, warn: (line) => warned.push(line) });
    return { result, started, warned };
  };

  it('runs a crashed case once more and says so', async () => {
    const { result, started, warned } = await fakeCases([{ signal: 'SIGABRT' }, { reply: { value: 7 } }]);
    expect(result).toEqual({ value: 7 });
    expect(started).toBe(2);
    expect(warned).toEqual(['page-host: case 0 (measure) crashed, running it once more: case process exited SIGABRT']);
  });

  it('reports a case that crashes twice, and retries no other failure', async () => {
    const twice = await fakeCases([{ signal: 'SIGSEGV' }, { signal: 'SIGABRT' }, { reply: { value: 7 } }]);
    expect(twice.started).toBe(2);
    expect(twice.result.error).toBe('case process exited SIGABRT');
    for (const end of [{ reply: { error: 'wrong' } }, { code: 1 }, { signal: 'SIGKILL' }, { signal: 'SIGTERM' }]) {
      const once = await fakeCases([end, { reply: { value: 7 } }]);
      expect(once.started, JSON.stringify(end)).toBe(1);
      expect(once.warned).toEqual([]);
      expect(once.result.error).toBeDefined();
    }
  });
});
