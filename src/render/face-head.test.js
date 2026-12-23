import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// What a strong reaction does with the head, on top of the authored clips (Medium and High) and of the
// procedural poses (Low), on the studio engine in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  await createRuntime({ state: createGame({ seed: 7 }), quality: 'medium' });
  const { createCharacter } = await at('src/render/character.js');
  const rig = await at('src/render/rig.js');
  const THREE = await import('three');
  const LOOK = { skin: 1, hair: 0, style: 0, hairColor: '#3a2a20', shirt: '#4a6fa5', pants: '#333333', accessory: 'none', build: 1 };
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  // The mean and spread of the way the face points, in degrees: up from level, and to the side.
  const run = (anim, name, steady = false) => {
    const c = createCharacter(LOOK, '#888888', { rng: () => 0.5 });
    c.setAnim(anim);
    c.setHeadSteady(steady);
    if (name) c.express(name, { hold: 3 });
    const ups = [], sides = [];
    for (let i = 0; i < 180; i++) {
      c.update(1 / 30);
      c.root.updateMatrixWorld(true);
      v.set(0, 0, 1).applyQuaternion(c.head.getWorldQuaternion(q));
      ups.push(Math.asin(v.y) * 57.3); sides.push(Math.atan2(v.x, v.z) * 57.3);
    }
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const span = (a) => Math.max(...a) - Math.min(...a);
    return { up: mean(ups.slice(30, 80)), side: span(sides.slice(30, 80)), after: mean(ups.slice(130)) };
  };
  const out = {};
  for (const on of [true, false]) {
    rig.setRigEnabled(on);
    out[on ? 'rig' : 'plain'] = Object.fromEntries(['typing', 'idle', 'nap'].map((a) => [a, Object.fromEntries([null, 'ok', 'delighted', 'shocked', 'frustrated', 'eyeroll'].map((f) => [f ?? 'none', run(a, f)]))]));
    out[on ? 'rig' : 'plain'].staged = { none: run('typing', null, true), delighted: run('typing', 'delighted', true), frustrated: run('typing', 'frustrated', true) };
  }
  out.clips = !!rig.rigClips()?.get('typing');
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let r;
beforeAll(() => {
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 });
  const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
  r = JSON.parse(line.slice(7));
}, 140000);

describe('the head during a strong reaction', () => {
  it('has the authored clips to work on', () => expect(r.clips).toBe(true));
  for (const mode of ['rig', 'plain']) {
    for (const anim of ['typing', 'idle']) {
      it(`${mode}, ${anim}: comes up for a laugh, a gasp and an eye-roll, and shakes when frustrated`, () => {
        const a = r[mode][anim];
        for (const f of ['delighted', 'shocked', 'eyeroll']) expect([f, a[f].up - a.none.up > 14]).toEqual([f, true]);
        expect(a.frustrated.side - a.none.side).toBeGreaterThan(15);
      });
      it(`${mode}, ${anim}: goes back when the reaction ends, and stays put for the ordinary face`, () => {
        const a = r[mode][anim], SWAY = 3;   // each run sways out of step with the others
        expect(Math.abs(a.delighted.after - a.none.after)).toBeLessThan(SWAY);
        expect(Math.abs(a.ok.up - a.none.up)).toBeLessThan(SWAY);
      });
    }
    it(`${mode}: keeps the head on what a scene has them facing`, () => {
      const a = r[mode].staged;
      expect(Math.abs(a.delighted.up - a.none.up)).toBeLessThan(3);
      expect(a.frustrated.side - a.none.side).toBeLessThan(5);
    });
    it(`${mode}: leaves a sleeper's head where it lies`, () => {
      expect(Math.abs(r[mode].nap.delighted.up - r[mode].nap.none.up)).toBeLessThan(3);
    });
  }
});
