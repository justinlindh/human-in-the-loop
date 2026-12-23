import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { tiredTurn, tiredPose, cupsFor, cupStack, cupFooting, createTiredDesks, ROUND_S } from './tired.js';

const poseAt = (t) => tiredPose({ bodyY: 0, headY: 0 }, t, 0, -1.32);

describe('somebody low on Energy at their desk', () => {
  it('goes through every turn in a round, and starts somewhere else for each person', () => {
    const seen = new Set();
    for (let t = 0; t < ROUND_S; t += 0.1) seen.add(tiredTurn(t).turn);
    expect([...seen]).toEqual(['prop', 'nod', 'start', 'stretch']);
    expect(tiredTurn(ROUND_S + 0.5).turn).toBe('prop');
    expect(tiredTurn(0, Math.PI).turn).not.toBe('prop');
  });

  it('sinks in the nod, sits up with a jolt and yawns with both arms up', () => {
    const lowest = (turn, key) => {
      let v = -Infinity;
      for (let t = 0; t < ROUND_S; t += 0.05) if (tiredTurn(t).turn === turn) v = Math.max(v, poseAt(t)[key]);
      return v;
    };
    expect(lowest('nod', 'lean')).toBeGreaterThan(lowest('start', 'lean') + 0.1);
    expect(lowest('start', 'bodyY')).toBeGreaterThan(0.03);
    expect(lowest('stretch', 'armRZ')).toBeGreaterThan(1.8);
  });

  it('piles up more cups the less Energy is left', () => {
    const cups = [40, 34, 28, 22, 16].map((energy) => cupsFor(energy, 40, 15));
    expect(cups).toEqual([...cups].sort((a, b) => a - b));
    expect([cups[0], cups.at(-1)]).toEqual([4, 7]);
  });

  it('sets every cup down on the one below, in a crooked stack', () => {
    for (const n of [4, 5, 6, 7]) {
      const at = cupStack(n), stands = cupFooting(at);
      expect(stands).toHaveLength(n - 1);
      for (const s of stands) expect([s.over > 0.9, s.gap < 0.004]).toEqual([true, true]);
      const out = at.map((m) => new THREE.Vector3().setFromMatrixPosition(m)).map((p) => Math.hypot(p.x, p.z));
      expect(Math.max(...out)).toBeGreaterThan(0.08);
    }
    // A cup pushed off to the side is caught.
    const at = cupStack(4);
    at[3] = at[3].clone().premultiply(new THREE.Matrix4().makeTranslation(0.1, 0, 0));
    expect(cupFooting(at)[2].over).toBeLessThan(0.5);
  });

  it('keeps the stack on the desk while its owner is up, until they are rested or move', () => {
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.7), new THREE.MeshBasicMaterial());
    top.position.set(0, 0.7, -0.35);
    const obj = new THREE.Group().add(top);
    obj.position.set(2, 0, 3); obj.rotation.y = Math.PI / 2;
    const desk = { id: 'd1', obj }, parent = new THREE.Group();
    const r = { id: 'a', seat: 'd1', mode: 'placed', goal: { seated: true }, path: [], char: { seated: true }, staff: { strain: 70 } };
    const desks = createTiredDesks({ recs: new Map([['a', r]]), office: { current: { desks: [desk] } }, parent, isTired: (s) => s.strain >= 60, limit: 40, least: 15 });
    const stack = () => { desks.update(); return parent.getObjectByName('cups'); };
    expect(stack().children).toHaveLength(2);   // one mesh for the cups, one for their sleeves
    expect(stack().position.x).toBeCloseTo(2 - 0.605);
    expect(stack().position.z).toBeCloseTo(3 + 0.18);
    r.char.seated = false; r.goal = { seated: false };
    expect(stack()).toBeTruthy();
    r.staff.strain = 40;
    expect(stack()).toBeUndefined();
    r.staff.strain = 70; r.char.seated = true; r.goal = { seated: true };
    expect(stack()).toBeTruthy();
    r.seat = null;
    expect(stack()).toBeUndefined();
  });
});
