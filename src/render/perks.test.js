import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { createPerks } from './perks.js';

describe('breaks beside something going on', () => {
  let shut, perks, r, walks;
  const desk = { x: 4, z: 4 };
  const pod = { id: 'p1', itemId: 'nap_pod', level: 2, target: { x: 0, z: 0, rotY: 0 }, obj: new THREE.Group() };
  const run = (s) => { for (let t = 0; t < s; t += 0.1) perks.update(0.1, {}); };

  beforeEach(() => {
    shut = () => false;
    walks = [];
    r = { id: 'a', mode: 'placed', hidden: false, pos: new THREE.Vector3(4, 0, 4), path: [], temp: null, goal: desk, speed: 1, staff: { mood: 'ok' } };
    const office = {
      placed: new Map([[pod.id, pod]]), navVersion: 1, current: { L: { W: 12, D: 12 } }, obstacles: () => [],
      nav: () => ({ cell: 1, nx: 12, nz: 12, blocked: new Uint8Array(144) }),
    };
    perks = createPerks({
      office, recs: new Map([[r.id, r]]), emote() {}, parent: new THREE.Group(), isBusy: () => false, shut: (p) => shut(p),
      walkTo: (who, to) => { walks.push(to); who.path = [{ x: to.x, z: to.z }]; },
    });
  });

  it('sends somebody to a free nap pod', () => {
    run(12);
    expect(r.temp?.perkKey).toBe('p1:0');
  });

  it('starts none while the pod is shut, and starts again after', () => {
    shut = (p) => p === pod.target;
    run(30);
    expect(walks).toEqual([]);
    shut = () => false;
    run(12);
    expect(r.temp?.perkKey).toBe('p1:0');
  });

  it('turns back somebody still on the way there', () => {
    run(12);
    shut = () => true;
    run(0.1);
    expect(r.temp).toBe(null);
    expect(walks.at(-1)).toBe(desk);
  });

  it('leaves somebody already lying there', () => {
    run(12);
    r.path = [];
    shut = () => true;
    run(1);
    expect(r.temp?.perkKey).toBe('p1:0');
  });
});
