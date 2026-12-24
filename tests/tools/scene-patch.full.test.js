import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { queuedMs, spawnAsync } from './spawn-async.js';

const ROOT = resolve(__dirname, '../..');
const tmp = mkdtempSync(join(toolTmp(), 'scene-patch-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
// Each run queues for a render lock before its own --timeout starts, so its limit here covers both: the queue
// gives up by itself (exit 75), and so does the run (exit 124).
const RUN_S = 240;
const MS = queuedMs(RUN_S);
const run = (tool, args) => spawnAsync(process.execPath, [`blender/checks/${tool}.mjs`, ...args, '--software', '--timeout', String(RUN_S)], { cwd: ROOT, timeout: MS });

// --patch-js is an async body: an import it awaits has finished before the still and --report run.
describe('scene.mjs --patch-js', () => {
  it('waits for a patch that imports a module, and the page has __advance for the setup helpers', async () => {
    const out = join(tmp, 'still.png');
    const patch = "const m = await import('/src/render/checks.js'); window.__patched = [typeof m.setupDeal, typeof window.__advance];";
    const r = await run('scene', ['--mock', 'floor', '--size', '320x200', '--out', out, '--patch-js', patch, '--report', 'JSON.stringify(window.__patched)']);
    expect(r.status, r.stderr.slice(-400)).toBe(0);
    expect(r.stdout).toContain('scene: report "[\\"function\\",\\"function\\"]"');
    expect(existsSync(out)).toBe(true);
  }, MS + 20000);

  it('builds an era office however late a model asked for after boot would load',async () => {
    const r = await spawnAsync(process.execPath, ['tests/tools/scene-slow-models.mjs'], { cwd: ROOT, timeout: MS });
    expect(r.status, r.stderr.slice(-400)).toBe(0);
    const { height, errors } = JSON.parse(r.stdout.trim().split('\n').at(-1));
    expect(errors).toEqual([]);
    expect(height).toBeGreaterThan(0);
  }, MS + 20000);

  it('dump.mjs --browser shows the office of the era a patch moves a mock to, as the engine does', async () => {
    const patch = "S.founding = { ...S.founding, startEra: 'agents' }; S.era = { ...S.era, id: 'agents' };";
    const triangles = "(() => { let n = 0; R.scene.traverseVisible((c) => { const g = c.isMesh && c.geometry; if (g) n += ((g.index ?? g.attributes.position).count / 3) * (c.isInstancedMesh ? c.count : 1); }); return n; })()";
    const count = async (name, args) => {
      const out = join(tmp, name);
      const r = await run('dump', ['--mock', 'floor', '--out', out, '--frames', '30', '--trace-js', triangles, ...args]);
      expect(r.status, r.stderr.slice(-400) + r.stdout.slice(-400)).toBe(0);
      return JSON.parse(readFileSync(join(out, 'dump.json'), 'utf8')).frames[0].traceJs;
    };
    const engine = await count('era-engine', ['--patch-js', patch]);
    expect(engine).not.toBe(await count('era-before', []));
    expect(await count('era-browser', ['--browser', '--patch-js', patch])).toBe(engine);
  }, 3 * MS + 20000);

  it('dump.mjs --browser writes --trace-js values per frame', async () => {
    const r = await run('dump', ['--browser', '--mock', 'floor', '--out', join(tmp, 'dump-trace'), '--frames', '0,30', '--trace-js', 'frame + ":" + S.staff.length']);
    expect(r.status, r.stderr.slice(-400) + r.stdout.slice(-400)).toBe(0);
    const frames = JSON.parse(readFileSync(join(tmp, 'dump-trace/dump.json'), 'utf8')).frames;
    expect(frames.map((f) => f.traceJs)).toEqual([expect.stringMatching(/^0:\d+$/), expect.stringMatching(/^30:\d+$/)]);
  }, MS + 20000);

  it('dump.mjs --browser runs the same patch', async () => {
    const r = await run('dump', ['--browser', '--mock', 'floor', '--out', join(tmp, 'dump'), '--frames', '0', '--patch-js', "const m = await import('/src/render/checks.js'); if (typeof m.setupDeal !== 'function') throw new Error('no setupDeal');"]);
    expect(r.status, r.stderr.slice(-400) + r.stdout.slice(-400)).toBe(0);
  }, MS + 20000);
});
