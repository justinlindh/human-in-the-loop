import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { MOVE } from './swoop.js';

// A company moves into the HQ, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const THREE = await import('three');
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  let S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const motion = { matches: false, addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(globalThis, 'matchMedia', { get: () => () => motion, set() {} });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const frame = () => { clock.tick(); R.render(1 / 30, { draw: false }); };
  const run = (seconds, each) => { for (let i = 0; i < Math.round(seconds * 30); i++) { R.sync(S); frame(); each?.((i + 1) / 30); } };
  const named = (name) => { let f = null; R.scene.traverse((o) => { if (o.name === name) f = o; }); return f; };
  const shows = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  // The new office's: the one they leave is on show until this one lands.
  const desks = () => S.office.placed.filter((p) => p.itemId === 'desk').map((p) => R.office.placed.get(p.id).obj);
  const merged = () => desks().every((d) => d.children.some((c) => c.userData.drawnByBatch));
  const move = (stage) => { S.officeStage = stage; R.handleEvents([{ type: 'officeUpgrade', stage }], S); R.sync(S); };
  const anims = () => S.staff.map((s) => R.walkOf(s.id)?.anim);
  const v = new THREE.Vector3(), m = new THREE.Matrix4(), inv = new THREE.Matrix4(), box = new THREE.Box3();
  // The least room between the parts and anybody's head, a box round its hair and hat: { part: { moving, rest } }.
  const near = {}, before = new Map();
  function measure(wave) {
    R.scene.updateMatrixWorld(true);
    const heads = [];
    R.scene.traverse((o) => { if (o.isMesh && o.userData.part === 'head' && shows(o)) heads.push(o); });
    for (const mesh of wave.children) for (let k = 0; k < (mesh.count ?? 1); k++) {
      if (mesh.isInstancedMesh) { mesh.getMatrixAt(k, m); m.premultiply(mesh.matrixWorld); } else m.copy(mesh.matrixWorld);
      const id = mesh.uuid + k, was = before.get(id);
      before.set(id, m.elements.slice());
      if (!was || !mesh.visible || Math.abs(m.determinant()) < 1e-6) continue;
      const how = was.every((x, i) => Math.abs(x - m.elements[i]) < 1e-5) ? 'rest' : 'moving', row = near[mesh.name.slice(5)] ??= { moving: 9, rest: 9 };
      for (const h of heads) {
        inv.copy(h.matrixWorld).invert().multiply(m);
        box.copy((h.geometry.computeBoundingBox(), h.geometry.boundingBox));
        const p = mesh.geometry.attributes.position;
        for (let j = 0; j < p.count; j++) row[how] = Math.min(row[how], box.distanceToPoint(v.fromBufferAttribute(p, j).applyMatrix4(inv)));
      }
    }
  }
  const out = { film: 0 };
  run(3);
  S.staff.forEach((s, i) => { s.path = i === 0 ? 'architect' : s.path; });
  // The ordinary move.
  move(2);
  let n = 0;
  run(6, (t) => {
    const wave = named('move_wave');
    if (R.swoop.kind) out.film = t;
    if (!wave) { if (out.until) out.merged ??= merged(); return; }
    n++;
    if (out.meshes === undefined) { out.from = t; out.meshes = wave.children.length; out.pieces = R.moveWave.of; out.hidden = desks().every((d) => !d.visible); out.typing = anims().filter((a) => a === 'typing').length; out.sitting = anims().filter((a) => a === 'sit').length; }
    out.until = t;
    out.papers = Math.max(out.papers ?? 0, named('loose')?.children.filter((c) => c.visible && c.count).length ?? 0);
    const up = R.moveWave.up;
    if (!up) out.platesBefore = !!named('nameplates');
    if (up === R.moveWave.of) { out.upAt ??= t; if (t - out.upAt < 0.1) out.typingAfter = anims().filter((a) => a === 'typing').length; out.platesAfter = !!named('nameplates'); }
    if (t > 2.9 && n % 2) measure(wave);
  });
  out.near = near;
  out.after = { shown: desks().every((d) => d.visible), scale: desks().every((d) => d.scale.x === 1), wave: !!named('move_wave') };
  // Skipped halfway, on Low, and asked for with less motion.
  const back = () => { S.officeStage = 1; R.sync(S); run(70); };
  back(); move(2); run(3.6); out.half = !!named('move_wave');
  R.endSpotlight(); frame();
  out.skipped = { wave: !!named('move_wave'), shown: desks().every((d) => d.visible), merged: merged(), sitting: anims().filter((a) => a === 'sit').length };
  back(); move(2); run(3.6); R.setQuality('low'); frame();
  out.turnedLow = { wave: !!named('move_wave'), shown: desks().every((d) => d.visible) };
  const plain = () => { let any = false, hid = false; back(); move(2); run(5, () => { any ||= !!named('move_wave'); hid ||= desks().some((d) => !d.visible); }); return { any, hid }; };
  out.low = plain();
  R.setQuality('medium'); motion.matches = true;
  out.less = plain();
  // The office goes from under it: back to the last one, then for another company's.
  motion.matches = false;
  const left = () => ({ wave: !!named('move_wave'), hidden: [...R.office.placed.values()].filter((e) => !e.obj.visible).length, waiting: [...R.office.placed.keys()].filter((id) => R.office.waiting(id)).length });
  back(); move(2); run(3.6); out.under = [!!named('move_wave')];
  S.officeStage = 1; run(0.1); out.under.push(left());
  back(); move(2); run(3.6); out.under.push(!!named('move_wave'));
  S = createMockSim({ scenario: 'floor', seed: 13 }).state; run(0.1); out.under.push(left());
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('the wave of furniture as a company moves in', () => {
  let out;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
    out = JSON.parse(line.slice(7));
  }, 190000);

  it('stands in for the desks from before the office comes into view until the close-up ends, no longer than that takes', () => {
    expect(out.from).toBeLessThan(MOVE.fall);
    expect(out.hidden).toBe(true);
    expect(out.film).toBeCloseTo(MOVE.seconds, 1);
    expect(out.until).toBeLessThanOrEqual(MOVE.seconds + 0.05);
    expect(out.upAt).toBeLessThan(MOVE.seconds - 0.2);
    expect(out.after).toEqual({ shown: true, scale: true, wave: false });
  });
  it('has the real furniture merged by then', () => expect(out.merged).toBe(true));
  it('draws what the desks have in common once', () => {
    expect(out.pieces).toBeGreaterThan(5);
    expect(out.meshes).toBeLessThan(out.pieces * 7);
  });
  it('comes no nearer to a head than a finished desk nearly does', () => {
    for (const [part, { moving, rest }] of Object.entries(out.near)) if (moving < 9) expect(moving, part).toBeGreaterThan(Math.min(0.08, rest - 0.03));
    expect(Object.keys(out.near)).toEqual(expect.arrayContaining(['top', 'screen', 'legs', 'drawers', 'keys']));
  });
  it('has people sit back until their desk is up, and their nameplates and papers wait too', () => {
    expect(out.typing).toBe(0);
    expect(out.sitting).toBeGreaterThan(0);
    expect(out.typingAfter).toBeGreaterThan(0);
    expect(out.platesBefore).toBe(false);
    expect(out.platesAfter).toBe(true);
    expect(out.papers).toBe(0);
  });
  it('leaves the finished office at once when it is skipped or the quality drops, and never plays on Low or with less motion', () => {
    expect(out.half).toBe(true);
    expect(out.skipped).toEqual({ wave: false, shown: true, merged: true, sitting: 0 });
    expect(out.turnedLow).toEqual({ wave: false, shown: true });
    expect(out.low).toEqual({ any: false, hid: false });
    expect(out.less).toEqual({ any: false, hid: false });
  });
  it('leaves nothing hidden and nobody waiting when another office or another company takes its place', () => {
    const clear = { wave: false, hidden: 0, waiting: 0 };
    expect(out.under).toEqual([true, clear, true, clear]);
  });
});
