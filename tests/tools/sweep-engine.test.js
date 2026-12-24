import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';
import { join, resolve } from 'node:path';
import { pairDepths, touching, useInterior } from '../../blender/checks/intersect.js';
import { meshContact, depthAtTol } from '../../scripts/studio/geometry.mjs';

const script = (name) => resolve(__dirname, '../..', name);
const box = (x, y, z, m) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(x, y, z)); mesh.applyMatrix4(m); mesh.updateMatrixWorld(true); mesh.geometry.computeBoundingBox(); return mesh; };

describe('the engine reads a mesh pair as the sweep does', () => {
  // The crossing reach of a pair whose vertices sit under the tolerance is measured along the other mesh's
  // axes, so it changes with how the pair is turned; the engine has to give the sweep's number on turned
  // meshes too. A seeded scatter of turned, touching boxes: every pair agrees, and enough of them read the
  // crossing reach for the case to count.
  it('agrees with pairDepths on turned meshes, crossing reach included', () => {
    let seed = 12345;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
    const turn = () => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rand() * 6, rand() * 6, rand() * 6));
    let touched = 0, crossing = 0;
    for (let i = 0; i < 300; i++) {
      const a = box(0.4, 0.6, 0.3, turn());
      const b = box(0.3, 0.3, 0.3, new THREE.Matrix4().makeTranslation(rand() * 0.5, rand() * 0.5, rand() * 0.5).multiply(turn()));
      if (!touching(a, b)) continue;
      touched++;
      const sweep = Math.max(...pairDepths(a, b, 0.02).map((r) => r.depth));
      const c = meshContact(a, b);
      expect(c.intersects).toBe(true);
      expect(Math.abs(depthAtTol(c, 0.02) - sweep), `pair ${i}`).toBeLessThan(1e-5);
      if (!useInterior(c.interiorM, 0.02)) crossing++;
    }
    expect(touched).toBeGreaterThan(100);
    expect(crossing).toBeGreaterThan(5);
  });

  it('one rule chooses between the interior and the crossing reach', () => {
    expect(useInterior(0.03, 0.02)).toBe(true);
    expect(useInterior(0.02, 0.02)).toBe(false);
    expect(depthAtTol({ intersects: true, interiorM: 0.015, crossM: 0.2 }, 0.02)).toBe(0.2);
    expect(depthAtTol({ intersects: true, interiorM: 0.015, crossM: 0.2 }, 0.01)).toBe(0.015);
  });
});

describe('sweep-parity', () => {
  const dir = mkdtempSync(join(toolTmp(), 'sweep-parity-'));
  const report = (name, rows) => { const f = join(dir, name); writeFileSync(f, JSON.stringify({ violations: rows })); return f; };
  const row = (key, value, states = ['mock:floor'], check = 'person') => ({ check, key, value, state: states[0], states });
  const run = (a, b) => spawnSync(process.execPath, [script('scripts/studio/sweep-parity.mjs'), a, b], { encoding: 'utf8' });

  it('passes when the same rows come at the same depths in the same states, and ignores browser-only checks', () => {
    const a = report('a.json', [row('person|x|y', 0.05), row('screen|l|f', 0.4, ['mock:floor'], 'screen')]);
    const b = report('b.json', [row('person|x|y', 0.053)]);
    const r = run(a, b);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/1 of 1 rows match/);
  });

  it('leaves out rows seen in seeded games unless --seeds asks for them', () => {
    const a = report('e.json', [row('person|a|b', 0.05, ['mock:floor']), row('person|c|d', 0.05, ['seed:1:w10'])]);
    const b = report('f.json', [row('person|a|b', 0.05, ['mock:floor']), row('person|c|d', 0.2, ['seed:1:w10'])]);
    const r = run(a, b);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/1 of 1 rows match.*1 rows seen only in seeded games left out/);
    const s = spawnSync(process.execPath, [script('scripts/studio/sweep-parity.mjs'), a, b, '--seeds'], { encoding: 'utf8' });
    expect(s.status).toBe(1);
    expect(s.stdout).toMatch(/differ\s+person\|c\|d/);
  });

  it('compares a row seen in a mock and a seeded game on its non-seeded states, without its depth', () => {
    const a = report('g.json', [row('person|m|n', 0.05, ['mock:floor', 'seed:1:w10'])]);
    const same = report('h.json', [row('person|m|n', 0.2, ['mock:floor', 'seed:1:w20'])]);
    const r = run(a, same);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/1 of 1 rows match.*1 seen in both kinds/);
    const other = report('i.json', [row('person|m|n', 0.05, ['mock:hq', 'seed:1:w10'])]);
    const s = run(a, other);
    expect(s.status).toBe(1);
    expect(s.stdout).toMatch(/states\s+person\|m\|n/);
  });

  it('fails on a row in one run only, a depth past the tolerance, and a different state', () => {
    const a = report('c.json', [row('person|x|y', 0.05), row('overlap|p|q', 0.02), row('person|s|t', 0.03, ['mock:floor'])]);
    const b = report('d.json', [row('person|x|y', 0.09), row('person|new|row', 0.04), row('person|s|t', 0.03, ['mock:hq'])]);
    const r = run(a, b);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/first only\s+overlap\|p\|q/);
    expect(r.stdout).toMatch(/second only\s+person\|new\|row/);
    expect(r.stdout).toMatch(/differ\s+person\|x\|y/);
    expect(r.stdout).toMatch(/states\s+person\|s\|t/);
    rmSync(dir, { recursive: true, force: true });
  });
});

// The three runs are independent of each other, so they overlap.
describe.concurrent('sweep --engine', () => {
  it('runs the mocks on the studio engine and finds what the browser sweep finds there', async () => {
    const out = mkdtempSync(join(toolTmp(), 'sweep-engine-'));
    const r = await spawnAsync(process.execPath, [script('blender/checks/sweep.mjs'), '--no-screen', '--mocks', 'garage,night', '--seeds', 'none', '--out', out], { timeout: 240000, env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });
    rmSync(out, { recursive: true, force: true });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/mock:garage 0 violation/);
    expect(r.stdout).toMatch(/mock:night 0 violation/);
  }, 260000);

  it('skips a run whose inputs passed before and hands back that pass\'s reports', async () => {
    const dir = mkdtempSync(join(toolTmp(), 'sweep-cache-'));
    const env = { ...process.env, HITL_CHECK_CACHE_DIR: join(dir, 'cache') };
    delete env.HITL_NO_CHECK_CACHE;
    const sweep = (out) => spawnAsync(process.execPath, [script('blender/checks/sweep.mjs'), '--no-screen', '--mocks', 'garage', '--seeds', 'none', '--out', join(dir, out)], { timeout: 240000, env });
    const a = await sweep('a');
    expect(a.status, a.stdout + a.stderr).toBe(0);
    expect(a.stdout).toMatch(/mock:garage 0 violation/);
    const b = await sweep('b');
    expect(b.status, b.stdout + b.stderr).toBe(0);
    expect(b.stdout).toMatch(/inputs unchanged since .*, skipped/);
    for (const f of ['report.json', 'report.md']) expect(readFileSync(join(dir, 'b', f), 'utf8')).toBe(readFileSync(join(dir, 'a', f), 'utf8'));
    rmSync(dir, { recursive: true, force: true });
  }, 260000);

  it('replays one state from a report, and refuses an indexed moment', async () => {
    const dir = mkdtempSync(join(toolTmp(), 'sweep-replay-'));
    const v = (state) => ({ check: 'person', key: 'person|a|b', state, states: [state], a: 'a', b: 'b', value: 0.1 });
    const write = (name, report) => { const f = join(dir, name); writeFileSync(f, JSON.stringify({ mode: 'fast', ...report })); return f; };
    const r = await spawnAsync(process.execPath, [script('blender/checks/sweep.mjs'), '--no-screen', '--replay', write('seed.json', { windows: [], violations: [v('seed:1:w0')] }), '--out', join(dir, 'out')], { timeout: 180000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/seed:1 played to week 1; windows: w0/);
    expect(r.stdout).toMatch(/replay: 0 of 1 reported violation\(s\) still present, 1 gone/);
    rmSync(dir, { recursive: true, force: true });
  }, 200000);

  // A cold event index builds 60 seeded runs first, which takes longer than a hosted runner allows
  // this test; where the index is warm (a lane's machine, the local CI) it runs.
  it.skipIf(process.env.GITHUB_ACTIONS)('plays an indexed moment from its snapshot, replays it from the report, and takes it as a control run', async () => {
    const dir = mkdtempSync(join(toolTmp(), 'sweep-moment-'));
    const sweep = (...args) => spawnAsync(process.execPath, [script('blender/checks/sweep.mjs'), '--no-screen', '--seeds', 'none', '--mocks', 'none', ...args], { timeout: 500000 });
    // The control run does not read the first run's report, so the two start together.
    const [first, control] = await Promise.all([
      sweep('--moments', 'printer_jam --choice 0', '--out', join(dir, 'a')),
      sweep('--moments', 'printer_jam --choice 0', '--against', 'HEAD', '--out', join(dir, 'c')),
    ]);
    let r = first;
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/sweep: event:printer_jam:\S+ \d+ violation/);
    // Whether the scene has a violation of its own depends on the sim, and a replay wants one to check, so the
    // report gets a made-up row in the moment's state: that one is gone, and every real one is still there.
    const report = JSON.parse(readFileSync(join(dir, 'a/report.json'), 'utf8'));
    const real = report.violations.length;
    const { state } = report.windows[0];
    report.violations.push({ check: 'person', key: 'person|a|b', state, states: [state], a: 'a', b: 'b', value: 0.1 });
    writeFileSync(join(dir, 'a/report.json'), JSON.stringify(report));
    r = await sweep('--replay', join(dir, 'a/report.json'), '--out', join(dir, 'b'));
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain(`replay: ${real} of ${real + 1} reported violation(s) still present, 1 gone`);
    // The same moment on this checkout as the control: nothing is new against itself.
    r = control;
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/has \d+ violation\(s\) in the same states/);
    expect(r.stdout).toMatch(/, 0 new,/);
    rmSync(dir, { recursive: true, force: true });
  }, 600000);
});
