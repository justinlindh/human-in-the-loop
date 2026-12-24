import { expect, it } from 'vitest';
import { agentKeys, assignPlaces, covers, planStations, FNS } from './agents.js';
import { createNav, stageLayout } from './layout.js';

const dials = (level) => Object.fromEntries(FNS.map((fn) => [fn, { level }]));

it('has one agent for each quarter of a dial, every function\'s first one first', () => {
  expect(agentKeys(dials(0))).toEqual([]);
  expect(agentKeys(undefined)).toEqual([]);
  expect(agentKeys(dials(0.25))).toEqual(FNS.map((fn) => `${fn}:0`));
  expect(agentKeys(dials(1))).toHaveLength(24);
  expect(agentKeys({ support: { level: 0.75 }, qa: { level: 0.25 } })).toEqual(['support:0', 'qa:0', 'support:1', 'support:2']);
});

it('keeps an agent where it is when others come and go, and moves it when its desk is taken', () => {
  const half = assignPlaces(agentKeys(dials(0.5)), ['desk:a', ...Array.from({ length: 30 }, (_, i) => `at:${i}`)]);
  expect(half.get('engineering:0')).toBe('desk:a');
  const all = assignPlaces(agentKeys(dials(1)), ['desk:a', ...Array.from({ length: 30 }, (_, i) => `at:${i}`)], half);
  for (const [k, p] of half) expect(all.get(k)).toBe(p);
  expect(new Set(all.values()).size).toBe(24);
  const hired = assignPlaces(agentKeys(dials(1)), Array.from({ length: 30 }, (_, i) => `at:${i}`), all);
  expect(hired.size).toBe(24);
  expect([...hired.values()]).not.toContain('desk:a');
  for (const [k, p] of all) if (p !== 'desk:a') expect(hired.get(k)).toBe(p);
});

it('shows as many as there is room for', () => {
  expect(assignPlaces(agentKeys(dials(1)), ['at:0', 'at:1']).size).toBe(2);
});

it('keeps people at their desks in view of the default camera', () => {
  const L = stageLayout(1), door = { x: L.door.x + 0.5 - L.W / 2, z: L.door.y + 0.5 - L.D / 2 };
  const seats = [{ x: -3, z: -2 }, { x: 0, z: -2 }, { x: -3, z: 1 }], rects = seats.map((s) => ({ x0: s.x - 0.7, x1: s.x + 0.7, z0: s.z - 0.8, z1: s.z + 0.5 }));
  const hidden = (plan) => plan.filter((p) => seats.some((s) => covers(p.x, p.z, s))).length;
  const nav = createNav(L, rects), at = { L, nav, rects, door, most: 40 };
  expect(hidden(planStations(at))).toBeGreaterThan(0);
  const plan = planStations({ ...at, seats });
  expect(hidden(plan)).toBe(0);
  expect(plan.length).toBeGreaterThanOrEqual(24);
});

it.each([0, 1, 2])('finds places in office %i that keep all the floor reachable from the door', (stage) => {
  const L = stageLayout(stage), rects = L.blocked.map(([x, y]) => ({ x0: x - L.W / 2, x1: x + 1 - L.W / 2, z0: y - L.D / 2, z1: y + 1 - L.D / 2 }));
  // Two desks with a gap between them that a station would fit but close.
  rects.push({ x0: -L.W / 2, x1: -L.W / 2 + 1.6, z0: -0.4, z1: 0.4 }, { x0: -L.W / 2 + 2.5, x1: L.W / 2, z0: -0.4, z1: 0.4 });
  const door = { x: L.door.x + 0.5 - L.W / 2, z: L.door.y + 0.5 - L.D / 2 };
  const plan = planStations({ L, nav: createNav(L, rects), rects, door });
  expect(plan.length).toBeGreaterThanOrEqual(12);
  const all = [...rects, ...plan.map((p) => p.rect)], nav = createNav(L, all);
  const over = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
  for (let i = rects.length; i < all.length; i++) for (let j = 0; j < i; j++) expect(over(all[i], all[j])).toBe(false);
  const way = nav.path(door, { x: 0, z: -L.D / 2 + 1 });
  expect(way.length).toBeGreaterThan(0);
  const seen = new Uint8Array(nav.nx * nav.nz), cells = [...seen.keys()].filter((c) => !nav.blocked[c]), open = [cells[0]];
  seen[cells[0]] = 1;
  while (open.length) {
    const c = open.pop(), i = c % nav.nx, k = Math.floor(c / nav.nx);
    for (const [a, b] of [[i - 1, k], [i + 1, k], [i, k - 1], [i, k + 1]]) {
      const m = a + b * nav.nx;
      if (a < 0 || b < 0 || a >= nav.nx || b >= nav.nz || seen[m] || nav.blocked[m]) continue;
      seen[m] = 1; open.push(m);
    }
  }
  expect(cells.filter((c) => !seen[c])).toEqual([]);
});
