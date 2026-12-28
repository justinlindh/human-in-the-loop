import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { agentKeys, assignPlaces, covers, givesWay, planStations, FNS } from './agents.js';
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

it('keeps what is written on a whiteboard in view', () => {
  const L = stageLayout(1), door = { x: L.door.x + 0.5 - L.W / 2, z: L.door.y + 0.5 - L.D / 2 };
  const rects = [{ x0: -1, x1: 1, z0: -0.2, z1: 0.2 }], boards = [-0.5, 0, 0.5].map((x) => ({ x, z: 0 })), written = { far: 0.95, side: 0.4 };
  const at = { L, nav: createNav(L, rects), rects, door, most: 80 };
  const hiding = (plan) => plan.filter((p) => boards.some((b) => covers(p.x, p.z, b, written))).length;
  expect(hiding(planStations(at))).toBeGreaterThan(0);
  expect(hiding(planStations({ ...at, boards }))).toBe(0);
});

it('tells which of the four views a station hides somebody from', () => {
  const s = { x: 0, z: 0 }, hides = (x, z) => [0, 1, 2, 3].filter((view) => covers(x, z, s, { view }));
  expect([hides(0.6, 0.6), hides(0.6, -0.6), hides(-0.6, -0.6), hides(-0.6, 0.6)]).toEqual([[0], [1], [2], [3]]);
  expect(hides(2, 2)).toEqual([]);
});

it('gives way to whoever needs its floor, and to a staged scene it would hide', () => {
  const p = { x: 0, z: 0, rect: { x0: -0.25, x1: 0.25, z0: -0.25, z1: 0.25 } }, gives = (who, view) => givesWay(p, { path: [], ...who }, view);
  expect(gives({ x: 0.4, z: 0 })).toBe(true);
  expect(gives({ x: 0.4, z: 0, seated: true })).toBe(false);
  expect(gives({ x: 0.8, z: 0 })).toBe(false);
  // On their way over it, but only once they are near.
  expect(gives({ x: -1.5, z: 0, path: [{ x: 3, z: 0 }] })).toBe(true);
  expect(gives({ x: -4, z: 0, path: [{ x: 3, z: 0 }] })).toBe(false);
  expect(gives({ x: -1.5, z: 0, path: [{ x: -1.5, z: 1 }, { x: 3, z: 1 }] })).toBe(false);
  expect(gives({ x: -1, z: 1.6, path: [{ x: -1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 0 }] })).toBe(false);
  expect(gives({ x: -1, z: 1, path: [{ x: -1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 0 }] })).toBe(true);
  // Behind it, as the camera sees them, in view 0 and in view 2.
  expect([0, 2].map((view) => gives({ x: -1.2, z: -1.2, staged: true }, view))).toEqual([true, false]);
  expect([0, 2].map((view) => gives({ x: 1.2, z: 1.2, staged: true }, view))).toEqual([false, true]);
  expect(gives({ x: -1.2, z: -1.2 }, 0)).toBe(false);
  // Where a staged person is going to stand counts already.
  expect(gives({ x: -6, z: 6, staged: true, path: [{ x: -1.2, z: -1.2 }] }, 0)).toBe(true);
});

// The whole renderer on the studio engine, in a process of its own: the dials go up, the view turns, an outage
// comes, the dials go down again. Then a minute in a full garage, and a move to an office without agents.
const ROOT = resolve(__dirname, '../..');
function play() { return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  let S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  S.staff.splice(8);      // everybody has a desk: two of them go free
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const dial = (level) => { for (const f of Object.keys(S.automation)) S.automation[f].level = level; };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
  const heard = [], glances = [];
  window.addEventListener('hitl:agents', (e) => heard.push(e.detail));
  dial(0); run(3);
  const old = R.agents.count;
  heard.length = 0;
  dial(1); run(1);
  const early = R.agents.units.filter((u) => u.k > 0).length;
  run(7);
  const units = R.agents.units, faces = R.agents.group.children.find((m) => m.name === 'faces');
  // How far the screens look away from the camera, at most, in degrees.
  const away = () => {
    const p = faces.geometry.attributes.position, V = (i) => [p.getX(i), p.getY(i), p.getZ(i)], cam = Math.PI / 4 + R.yawStep * Math.PI / 2;
    let worst = 0;
    for (let i = 0; i < faces.geometry.drawRange.count / 6; i++) {
      const [a, b] = [V(i * 4), V(i * 4 + 1)], ux = b[0] - a[0], uz = b[2] - a[2];
      const yaw = Math.atan2(-uz, ux);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(yaw - cam), Math.cos(yaw - cam))));
    }
    return Math.round(worst * 180 / Math.PI);
  };
  const lit = () => faces.geometry.drawRange.count / 6, views = [away()], shown = [lit()];
  for (let v = 0; v < 3; v++) { R.rotateView(1); run(3); views.push(away()); shown.push(lit()); }
  const up = heard.splice(0);
  const free = units.filter((u) => u.id.startsWith('desk:')).length, floor = R.office.agentFloor.length;
  // The mock's staff carry no desk of their own: they sit at the first desks placed.
  const sat = S.office.placed.filter((p) => R.office.deskById(p.id)).slice(0, S.staff.length).map((p) => 'desk:' + p.id);
  const shared = units.filter((u) => sat.includes(u.id)).length;
  const red = [!!faces.material.userData.red];
  for (const o of [{ productId: 'none', weeks: 1 }, null]) { S.outage = o; run(0.2); red.push(!!faces.material.userData.red); }
  // A shelf is put where a station stands: how many floors of the stations it is on, at once and a little later.
  const on = units.find((u) => u.x !== undefined), { W, D } = R.office.current.L;
  const under = () => {
    const shelf = R.office.obstacles().filter((o) => o.by === 'fresh');
    return { shelf: shelf.length, stations: R.office.agentFloor.filter((r) => shelf.some((o) => o.x0 < r.x1 && o.x1 > r.x0 && o.z0 < r.z1 && o.z1 > r.z0)).length };
  };
  S.office.placed = [...S.office.placed, { id: 'fresh', itemId: 'bookshelf', level: 1, rot: 0, x: Math.floor(on.x + W / 2), y: Math.floor(on.z + D / 2) }];
  R.sync(S);
  const covered = [under()];
  run(3); covered.push(under());
  S.office.placed = S.office.placed.filter((p) => p.id !== 'fresh');
  run(8); heard.length = 0;
  dial(0); run(8);
  const down = heard.splice(0), left = R.agents.units.length, still = R.office.agentFloor.length;

  S = createMockSim({ scenario: 'garage', seed: 7 }).state;
  dial(1); run(6);
  // Metres between the nearest bot that is up and anybody on their feet, and how many bots ducked.
  let near = 9, ducked = new Set();
  for (let i = 0; i < 60 * 30; i++) {
    clock.tick(); R.sync(S); R.render(1 / 30, { draw: false });
    const who = R.agents.people().filter((p) => !p.seated);
    for (const u of R.agents.units) if (u.x !== undefined) {
      if (u.duck) ducked.add(u.id);
      if (u.duck < 0.5) for (const p of who) near = Math.min(near, Math.max(Math.abs(p.x - u.x), Math.abs(p.z - u.z)));
    }
  }
  // The player stands on each bot's place in turn as the dials go up, then walks: metres they get, at the least.
  let least = 9;
  for (const { x, z } of R.agents.units.filter((u) => u.x !== undefined)) {
    dial(0); run(6);
    R.firstPerson.walk({ x, z, yaw: 0 });
    dial(1); run(4);
    let far = 0;
    for (const yaw of [0, 1, 2, 3]) {
      const from = R.firstPerson.walker;
      for (let i = 0; i < 20; i++) { R.firstPerson.input({ moveZ: 1, yaw: i ? 0 : -Math.PI / 2 }); run(1 / 30); }
      far = Math.max(far, Math.hypot(R.firstPerson.walker.x - from.x, R.firstPerson.walker.z - from.z));
    }
    least = Math.min(least, far);
    R.firstPerson.exit();
  }
  // Another company in an office of the same size, with the same dials, then with none.
  heard.length = 0;
  S = createMockSim({ scenario: 'garage', seed: 8 }).state;
  dial(1); run(1);
  const again = heard.splice(0);
  S = createMockSim({ scenario: 'garage', seed: 9 }).state;
  dial(0); run(1 / 30);
  const none = { units: R.agents.units.length, heard: heard.splice(0) };
  S = createMockSim({ scenario: 'garage', seed: 10 }).state;
  dial(1); run(1);

  heard.length = 0;
  S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  dial(0); run(1);
  const moved = heard.splice(0);
  // A company moves out of the garage with the camera flying in, and without: the bots that ducked.
  const flown = [];
  while (R.yawStep) { R.rotateView(1); run(3); }
  for (const swoops of [true, false]) {
    window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { swoops } }));
    S = createMockSim({ scenario: 'garage', seed: 7 }).state;
    dial(1); run(5);
    S.officeStage = 1; S.office = { ...S.office, stage: 1, expansion: 0, props: [] };
    R.handleEvents([{ type: 'officeUpgrade', stage: 1 }], S);
    const under = new Set();
    for (let i = 0; i < 5 * 30; i++) { run(1 / 30); for (const u of R.agents.units) if (u.duck > 0.5) under.add(u.id); }
    flown.push(under.size);
  }
  console.log('RESULT ' + JSON.stringify({ covered, least, again, none, old, early, units: units.length, free, floor, sat: sat.length, shared, views, shown, red, up, down, left, still, near, ducked: ducked.size, moved, flown }));
  process.exit(0);
`; }

describe('in the office', () => {
  let out;
  beforeAll(() => {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
    const line = run.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(run.stderr.slice(-2000));
    out = JSON.parse(line.slice(7));
  }, 120000);

  it('brings the agents up one after another, a free desk first, and says so', () => {
    expect(out.old).toBe(0);
    expect(out.early).toBeGreaterThan(1);
    expect(out.early).toBeLessThan(12);
    expect(out.units).toBe(24);
    expect(out.free).toBeGreaterThan(0);
    expect(out.free).toBeLessThan(24);
    expect(out.floor).toBe(24 - out.free);
    expect(out.up.map((h) => h.phase)).toEqual([...Array(out.free).fill('desk'), ...Array(24 - out.free).fill('in')]);
    expect(out.up.map((h) => h.running)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });
  it('takes nobody\'s desk', () => {
    expect(out.sat).toBeGreaterThan(0);
    expect(out.shared).toBe(0);
  });
  it('turns their screens to the camera in all four views', () => {
    for (const n of out.shown) expect(n).toBeGreaterThan(8);
    for (const deg of out.views) expect(deg).toBeLessThanOrEqual(46);
  });
  it('turns their screens red for as long as an outage lasts', () => {
    expect(out.red).toEqual([false, true, false]);
  });
  it('lets nobody walk into a bot: it ducks first', () => {
    expect(out.ducked).toBeGreaterThan(0);
    expect(out.near).toBeGreaterThan(0.33);
  });
  it('ducks out of the way of a camera that flies right by', () => {
    const [filmed, plain] = out.flown;
    expect(filmed).toBeGreaterThan(plain);
  });
  it('never shuts in a player who walks where a bot is to come up', () => {
    expect(out.least).toBeGreaterThan(0.3);
  });
  it('starts afresh with another company in an office of the same size', () => {
    expect(out.again.map((h) => [h.phase, h.running])).toEqual([['here', out.again[0].running]]);
    expect(out.again[0].running).toBeGreaterThan(0);
    expect(out.none).toEqual({ units: 0, heard: [{ phase: 'here', fn: null, running: 0 }] });
  });
  it('says that nobody runs any more when the next office has no agents', () => {
    expect(out.moved).toEqual([{ phase: 'here', fn: null, running: 0 }]);
  });
  it('makes room for new furniture, but not in the frame that builds it', () => {
    const [atOnce, later] = out.covered;
    expect(atOnce.shelf).toBeGreaterThan(0);
    expect(atOnce.stations).toBeGreaterThan(0);
    expect(later).toEqual({ shelf: atOnce.shelf, stations: 0 });
  });
  it('sends them all away when the dials go down, and gives the floor back', () => {
    expect(out.down.map((h) => h.phase)).toEqual(Array(24).fill('out'));
    expect(out.down.at(-1).running).toBe(0);
    expect(out.left).toBe(0);
    expect(out.still).toBe(0);
  });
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
