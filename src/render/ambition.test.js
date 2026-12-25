import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { ambitionModels, lookKey, pieceOf, quietWeeks, standsAt } from './ambition.js';

const IDS = ['craft', 'people', 'trust', 'growth'];

describe('what the company is for, from state', () => {
  it('shows nothing before the first step, or without an ambition', () => {
    expect(pieceOf({})).toBe(null);
    expect(pieceOf({ ambition: null })).toBe(null);
    expect(pieceOf({ ambition: { id: 'people', stage: 0 } })).toBe(null);
    expect(pieceOf({ ambition: { id: 'people', stage: 2 } })).toEqual({ id: 'people', stage: 2 });
    expect(lookKey({ id: 'people', stage: 2 })).toBe('people.2');
  });
  it('asks for its model from the day it is picked, and for the trophies once there is one', () => {
    expect(ambitionModels({ ambition: null })).toEqual([]);
    expect(ambitionModels({ ambition: { id: 'trust', stage: 0, finished: [] } })).toEqual(['ambition_lighthouse']);
    expect(ambitionModels({ ambition: { id: 'trust', stage: 0, finished: [{ id: 'craft', week: 4 }] } })).toEqual(['ambition_lighthouse', 'ambition_trophies']);
  });
  it('keeps a part from its stage on, or until a later one', () => {
    expect([1, 2, 3].map((s) => standsAt('stage2_tower', s))).toEqual([false, true, true]);
    expect([1, 2, 3].map((s) => standsAt('stage1_cone_until3', s))).toEqual([true, true, false]);
    expect(standsAt('nozzle', 1)).toBe(true);
  });
  it('counts the weeks since a bad incident: not a small one, nor one that was caught', () => {
    const log = [{ week: 10, severity: 4, caught: false }, { week: 30, severity: 5, caught: true }, { week: 40, severity: 1, caught: false }];
    expect(quietWeeks({ week: 50, incidentLog: log })).toBe(40);
    expect(quietWeeks({ week: 50, incidentLog: [] })).toBe(50);
    expect(quietWeeks({ week: 50, incidentLog: log, flags: { badIncidentWeek: 48 } })).toBe(2);
  });
});

// The office on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state } = await createRuntime({ mock: 'floor', quality: 'medium', width: 1280, height: 720 });
  const THREE = await import('three');
  const { loadModels, hasModel } = await at('src/render/models.js');
  const { ambitionModels } = await at('src/render/ambition.js');
  const S = made ?? state, out = { looks: {} };
  const step = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.render(1 / 30, { draw: false }); } };
  const there = (m) => { if (m.userData.drawnByBatch) return true; for (let o = m; o; o = o.parent) if (!o.visible) return false; return true; };
  const e = () => R.office.placed.get('piece');
  const count = () => { let n = 0; e().obj.traverse((m) => { if (m.isMesh && there(m)) n++; }); return n; };
  S.office.props = []; S.staff = [];
  step(2);
  out.without = { model: hasModel('ambition_heart'), current: R.office.current.ambition };
  S.office.placed = [{ id: 'piece', itemId: 'ambition_piece', level: 1, x: 5, y: 4, rot: 0 }];
  for (const id of ${JSON.stringify(IDS)}) for (const stage of [1, 2, 3]) {
    S.ambition = { id, stage, finished: [], steps: [] };
    if (stage === 1) { R.sync(S); out.held ??= !!R.office.placed.get('piece'); await loadModels(ambitionModels(S)); }
    step(60);
    const { obj, target } = e(), box = new THREE.Box3(), part = new THREE.Box3(), cur = R.office.current;
    obj.updateMatrixWorld(true);
    obj.traverse((m) => { if (m.isMesh && there(m)) box.union(part.setFromObject(m, true)); });
    out.looks[id + stage] = { look: e().look, x: [box.min.x - target.x, box.max.x - target.x], z: [box.min.z - target.z, box.max.z - target.z], top: box.max.y, low: box.min.y,
      current: [cur.ambition.id, cur.ambition.stage, cur.ambition.group === obj], blocked: R.office.nav().isBlocked(target.x, target.z), meshes: count() };
  }
  // A scene takes it apart and puts it back.
  const before = count(), open = R.office.stagePiece(true);
  step(60);
  out.open = { parts: Object.keys(open.parts), same: R.office.current.ambition === open, hidden: Object.entries(open.parts).filter(([, o]) => !o.visible).map(([n]) => n), more: count() > before };
  R.office.stagePiece(false);
  step(60);
  out.shut = { parts: R.office.current.ambition.parts, before, after: count() };

  const trophies = () => { const names = []; for (const w of R.office.current.root.getObjectByName('era').userData.spans) names.push(w); return names.length; };
  const spans = trophies();
  S.ambition = { ...S.ambition, finished: [{ id: 'growth', week: 1 }] };
  await loadModels(ambitionModels(S));
  step(3);
  let gold = 0;
  R.office.current.root.getObjectByName('era').traverse((m) => { if (m.isMesh && m.material.name === 'pal_gold') gold++; });
  out.trophy = { spans, now: trophies(), gold };
  S.ambition = null; S.office.placed = [];
  step(30);
  out.gone = { current: R.office.current.ambition, placed: R.office.placed.size };
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);`;
}

describe('what the company is for, in the office', () => {
  let out;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000, maxBuffer: 1 << 24 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('OUT'));
    if (!line) throw new Error((r.stderr || r.stdout).slice(-2000));
    out = JSON.parse(line.slice(3));
  }, 180000);

  it('costs nothing in a company without one', () => {
    expect(out.without).toEqual({ model: false, current: null });
  });
  it('waits for its model rather than standing there as a crate', () => {
    expect(out.held).toBe(false);
  });
  it.each(IDS.flatMap((id) => [1, 2, 3].map((stage) => [id, stage])))('%s at stage %i keeps to its 2 x 2 tiles, on the floor, and is walked round', (id, stage) => {
    const q = out.looks[id + stage];
    expect(q.look).toBe(`${id}.${stage}`);
    expect(q.current).toEqual([id, stage, true]);
    for (const v of [...q.x, ...q.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    expect(q.low).toBeGreaterThan(-0.1);
    expect(q.blocked).toBe(true);
  });
  it('grows with every stage', () => {
    for (const id of IDS) {
      const tops = [1, 2, 3].map((s) => out.looks[id + s].top);
      expect(tops[2], id).toBeGreaterThan(tops[1]);
      expect(tops[1], id).toBeGreaterThan(tops[0]);
    }
  });
  it('comes apart for a scene, and goes back together', () => {
    expect(out.open.parts).toEqual(expect.arrayContaining(['rocket', 'nozzle', 'cable_strip', 'cable_rocket', 'stage1_cable', 'stage1_leds', 'stage2_leds', 'stage3_window', 'stage1_cone_until3']));
    expect(out.open.hidden).toEqual(['stage1_cone_until3']);
    expect(out.open.same && out.open.more).toBe(true);
    expect(out.shut.parts).toBe(null);
    expect(out.shut.after).toBe(out.shut.before);
  });
  it('hangs a trophy for one that is finished', () => {
    expect(out.trophy.gold).toBeGreaterThan(0);
  });
  it('goes when the company changes its mind', () => {
    expect(out.gone).toEqual({ current: null, placed: 0 });
  });
});
