import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';

const DUMP = resolve(__dirname, '../../blender/checks/dump.mjs');
const tmp = mkdtempSync(join(toolTmp(), 'dump-sweep-row-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const report = join(tmp, 'report.json');
writeFileSync(report, JSON.stringify({ mode: 'fast', violations: [{ check: 'person', key: 'person|person|person', state: 'seed:1:w0', states: ['seed:1:w0'], detail: 's1 (walking) in s2 (idle)' }] }));
const run = (...a) => spawnSync(process.execPath, [DUMP, '--out', join(tmp, 'out'), ...a], { encoding: 'utf8' });

// Every case replays a game or a mock in its own process, and a mock is replayed frame by frame with the
// sweep's checks on: minutes on a busy machine. The limit is for a hung run; dump.mjs has its own.
describe('dump.mjs --sweep-row', { timeout: 300000 }, () => {
  it('loads the window the report names, by state or by violation key, and checks a person is there', () => {
    const r = run('--sweep-row', report, 'seed:1:w0', 's1');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('the scene as the window starts');
    expect(r.stdout).toContain("the report's rows in it: s1 (walking) in s2 (idle)");
    expect(r.stdout).toContain('s1 is in the scene at (');
    const d = JSON.parse(readFileSync(join(tmp, 'out/dump.json'), 'utf8'));
    expect(d.scene.sweepRow).toBe('seed:1:w0');
    expect(d.frames[0].people.length).toBeGreaterThan(0);
    expect(run('--sweep-row', report, 'person|person|person').status).toBe(0);
  });
  it('measures frame 0 from the placed camera: off the origin, each person on screen', () => {
    expect(run('--sweep-row', report, 'seed:1:w0', '--frames', '0,30').status).toBe(0);
    const f0 = JSON.parse(readFileSync(join(tmp, 'out/dump.json'), 'utf8')).frames[0];
    expect(Math.hypot(...[].concat(f0.camera?.pos ?? f0.camera))).toBeGreaterThan(1);
    expect(f0.people.length).toBeGreaterThan(0);
    for (const p of f0.people) {
      const [x, y, w, h] = p.screen;
      expect(x, p.id).toBeGreaterThanOrEqual(0);
      expect(y, p.id).toBeGreaterThanOrEqual(0);
      expect(x + w, p.id).toBeLessThanOrEqual(1600);
      expect(y + h, p.id).toBeLessThanOrEqual(1000);
    }
  });
  it('warns when the report names no commit or another commit than this checkout', () => {
    expect(run('--sweep-row', report, 'seed:1:w0').stderr).toContain("dump: warning: report has no commit; can't check it was made from this checkout");
    const other = join(tmp, 'other.json');
    writeFileSync(other, JSON.stringify({ ...JSON.parse(readFileSync(report, 'utf8')), checkout: { commit: '0123456789abcdef0123456789abcdef01234567', dirty: false } }));
    const r = run('--sweep-row', other, 'seed:1:w0');
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/dump: warning: report made at 01234567, this checkout is at [0-9a-f]{8}( \(with uncommitted changes\))?: its scenes may differ/);
  });
  it('exits 1 when the named person is not in the scene', () => {
    const r = run('--sweep-row', report, 'seed:1:w0', 's99999');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('s99999 is not in the scene');
  });
  it('exits 2 for a missing key, an unknown state and a missing report', () => {
    expect(run('--sweep-row', report).status).toBe(2);
    expect(run('--sweep-row', report, 'seed:1:w7x').status).toBe(2);
    const m = run('--sweep-row', join(tmp, 'none.json'), 'seed:1:w0');
    expect(m.status).toBe(2);
    expect(m.stderr).toContain('cannot read the report');
  });
  describe('a mock or moment the sweep plays on purpose', () => {
    const mockReport = join(tmp, 'mock.json');
    // A sweep's report lists the windows it played: the floor mock and its moments, and seed 1.
    const windows = (played) => [{ state: 'mock:floor', why: 'mock' }, { state: 'mock:floor', why: 'moments', played }, { state: 'seed:1:w0', why: 'stage 0' }];
    const reportOf = (played) => ({ mode: 'fast', windows: windows(played), violations: [{ check: 'person', key: 'person|a|b', state: 'moment:resignation_letter', states: ['moment:resignation_letter', 'seed:1:w0'], detail: 's1 in s2' }] });
    writeFileSync(mockReport, JSON.stringify(reportOf(['resignation_letter', 'pet:dog'])));
    const scene = () => JSON.parse(readFileSync(join(tmp, 'out/dump.json'), 'utf8'));

    it('loads the moment named, not another window of the row it is in', () => {
      const r = run('--sweep-row', mockReport, 'moment:resignation_letter', '--frames', '0,60');
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain('moment:resignation_letter (moment), the scene as the window starts');
      expect(scene().scene).toMatchObject({ sweepRow: 'moment:resignation_letter', why: 'moment' });
      // The moment's decision is open and its prop comes in after the window starts.
      expect(JSON.stringify(scene().frames[0].props)).not.toContain('envelope');
      expect(JSON.stringify(scene().frames[1].props)).toContain('envelope');
    });
    it("loads a mock's office window, and takes a seeded state first for a violation key", () => {
      expect(run('--sweep-row', mockReport, 'mock:floor').status).toBe(0);
      expect(scene().scene).toMatchObject({ sweepRow: 'mock:floor', why: 'office window' });
      expect(run('--sweep-row', mockReport, 'person|a|b').status).toBe(0);
      expect(scene().scene.sweepRow).toBe('seed:1:w0');
    });
    it('exits 2 for a moment in a mock the mode plays none in', () => {
      const none = run('--sweep-row', mockReport, 'moment:resignation_letter', '--mock', 'hq');
      expect(none.status).toBe(2);
      expect(none.stderr).toContain('hq plays no moments in a fast sweep');
    });
    it('exits 2 for a mock, moment or seed the report never played, naming what it did play', () => {
      const garage = run('--sweep-row', mockReport, 'mock:garage');
      expect(garage.status).toBe(2);
      expect(garage.stderr).toContain('never played the garage mock (it played mocks floor)');
      const moment = run('--sweep-row', mockReport, 'moment:hackathon');
      expect(moment.status).toBe(2);
      expect(moment.stderr).toContain('never played the moment hackathon in the floor mock (it played 2 moments there, among them resignation_letter, pet:dog)');
      const seed = run('--sweep-row', mockReport, 'seed:9:w0');
      expect(seed.status).toBe(2);
      expect(seed.stderr).toContain('never played seed 9 (it played seeds 1)');
    });
  });
  it('exits 1 for a window the replay never reaches', () => {
    const r = run('--sweep-row', report, 'seed:1:w7');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('without a window at week 7');
  });
  it('applies --patch-js (an awaited body) to the loaded window, and --trace-js writes a value into every frame', () => {
    const r = run('--sweep-row', report, 'seed:1:w0', 's1', '--frames', '0,15', '--trace-js', 'S.staff.length',
      '--patch-js', "await import('/src/render/checks.js'); S.staff[0].name = 'PatchedName';");
    expect(r.status, r.stderr).toBe(0);
    const d = JSON.parse(readFileSync(join(tmp, 'out/dump.json'), 'utf8'));
    expect(d.frames.map((f) => f.people.some((p) => p.name === 'PatchedName'))).toEqual([true, true]);
    expect(d.frames.map((f) => typeof f.traceJs)).toEqual(['number', 'number']);
  });
});
