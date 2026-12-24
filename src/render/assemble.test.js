import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { BUILD_S, KITS, ready, stepAt } from './assemble.js';

// Desks bought in every office and in the years of the big grey monitors, on the studio engine.
const ROOT = resolve(__dirname, '../..');
// Everything but the desk that can go up on an office floor. The boombox has a look per office, not per level.
const SOLD = Object.keys(KITS).filter((k) => !['desk', 'boombox_l1', 'boombox_l3'].includes(k));
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const THREE = await import('three');
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S0 = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S0, quality: 'medium' });
  const { kitOf, madeKits, KITS } = await at('src/render/assemble.js');
  const { buildPlacedModel } = await at('src/render/office.js');
  const run = (S, seconds, each) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); each?.((i + 1) / 30); } };
  const kits = () => { const out = []; R.scene.traverse((o) => { if (o.name === 'assembly') out.push(o); }); return out; };
  const real = (id) => { let f = null; R.scene.traverse((o) => { if (o.userData.kind === 'placed' && o.userData.placedId === id) f = o; }); return f; };
  const round = (b) => [...b.min.toArray(), ...b.max.toArray()].map((v) => +v.toFixed(3));
  // How many triangles of something are on show, drawn by itself or along with the furniture round it.
  const shown = (o) => {
    let n = 0;
    if (o.isMesh && (o.visible || o.userData.drawnByBatch)) n = (o.geometry.index ?? o.geometry.attributes.position).count / 3;
    else if (!o.visible) return 0;
    for (const c of o.children) n += shown(c);
    return n;
  };
  // How tall the blinking lights drawn on something are together: next to nothing while it is shrunk.
  const lights = (o) => {
    const at = R.scene.getObjectByName('led_batch').children[0]?.geometry.attributes.position, on = new THREE.Box3(), v = new THREE.Vector3();
    const box = new THREE.Box3().setFromObject(o).expandByScalar(0.05);
    for (let i = 0; i < (at?.count ?? 0); i++) if (box.containsPoint(v.fromBufferAttribute(at, i))) on.expandByPoint(v);
    return on.isEmpty() ? 0 : +(on.max.y - on.min.y).toFixed(3);
  };
  const buy = (S, id, x) => S.office.placed.push({ id, itemId: 'desk', level: 1, x, y: 1, rot: 0 });
  // What a purchase still has to make in the very frame it is bought.
  const late = (S) => { const n = madeKits(); clock.tick(); R.sync(S); return madeKits() - n; };
  const out = { offices: {}, late: {} };
  for (const [name, scenario, era] of [['garage', 'garage'], ['floor', 'floor'], ['hq', 'hq'], ['old', 'floor', 'preinternet']]) {
    const S = createMockSim({ scenario, seed: 7 }).state;
    if (era) { S.era = { ...S.era, id: era }; S.founding = { ...S.founding, startEra: era }; }
    run(S, 2);
    const before = kits().length;
    run(S, 4);
    buy(S, 'new1', 1);
    out.late[name] = late(S);
    let up = 0, last = null, shrunk = true, same = true;
    const shows = (k, m) => { let hit = false; k.traverse((o) => { hit ||= o.material === m; }); return hit; };
    run(S, 3, (t) => {
      const k = kits()[0], d = k && real('new1');
      if (k) { up = t; last = k; shrunk &&= d.scale.x < 0.01; same &&= shows(k, d.userData.screen.material) && shows(k, d.userData.rug.material); }
    });
    const model = buildPlacedModel({ itemId: 'desk', level: 1 }, S.officeStage, null, 2, S.era.id), { parts } = kitOf(model);
    const played = last.children.map((p) => p.name.replace('kit_', '')).sort();
    const whole = new THREE.Box3(), kit = new THREE.Box3();
    whole.setFromObject(model); for (const p of Object.values(parts)) kit.expandByObject(p);
    out.offices[name] = { before, up, shrunk, parts: played, same, whole: round(whole), kit: round(kit), after: kits().length, scale: real('new1').scale.x };
  }
  const S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  // Bought as the office comes up, before its parts are cut.
  run(S, 0.1);
  S.office.placed.push({ id: 'early', itemId: 'arcade', level: 3, x: 1, y: 1, rot: 0 });
  out.early = { late: late(S), up: kits().length, there: !!real('early') };
  S.office.placed = S.office.placed.filter((p) => p.id !== 'early');
  run(S, 14);
  for (let lot = 0; lot < 4; lot++) {
    for (let i = 0; i < 3; i++) buy(S, 'lot' + lot + i, 1 + i);
    out.late['desks' + lot] = late(S);
    run(S, 2);
  }
  S.office.placed = S.office.placed.filter((p) => !p.id.startsWith('lot'));
  for (const key of ${JSON.stringify(SOLD)}) {
    const [, itemId, level] = /^(.+)_l([123])$/.exec(key) ?? [null, key, 1];
    const owned = S.office.placed.find((p) => p.id === 'first_' + itemId);
    if (owned) owned.level = +level; else S.office.placed.push({ id: 'first_' + itemId, itemId, level: +level, x: 1, y: 1, rot: 0 });
    out.late[key] = late(S);
    run(S, 2);
  }
  S.office.placed = S.office.placed.filter((p) => !p.id.startsWith('first_'));
  run(S, 1);
  // Two of the same at once, and the second still whole after the first has gone.
  const parts = (k) => { const g = []; k.traverse((o) => { if (o.isMesh) g.push(o.geometry); }); return g; };
  S.office.placed.push({ id: 'shelf1', itemId: 'bookshelf', level: 1, x: 1, y: 1, rot: 0 }); run(S, 0.5);
  S.office.placed.push({ id: 'shelf2', itemId: 'bookshelf', level: 1, x: 5, y: 1, rot: 0 }); run(S, 0.1);
  const [one, two] = kits().map(parts);
  let gone = 0;
  for (const g of two) g.addEventListener('dispose', () => gone++);
  out.shared = { same: one.length > 5 && one.every((g, i) => g === two[i]) };
  run(S, 1); out.shared.left = kits().length; out.shared.gone = gone;
  S.office.placed = S.office.placed.filter((p) => !p.id.startsWith('shelf'));
  run(S, 1);
  out.others = {};
  // Bought one after the other; those with levels upgraded in place.
  for (const key of ${JSON.stringify(SOLD)}) {
    const [, itemId, level] = /^(.+)_l([123])$/.exec(key) ?? [null, key, 1];
    const model = buildPlacedModel({ itemId, level: +level }, S.officeStage, null, 0, S.era.id);
    let last = null;
    const { parts } = kitOf(model);
    const owned = S.office.placed.find((p) => p.id === 'my_' + itemId);
    if (owned) owned.level = +level; else S.office.placed.push({ id: 'my_' + itemId, itemId, level: +level, x: 1, y: 1, rot: 0 });
    // The finished piece as it takes over, before it can turn see-through for somebody behind it.
    let standIn = 0, finished = 0, lit = null;
    run(S, 2, () => {
      last = kits()[0] ?? last;
      if (kits()[0]) standIn = shown(last);
      else if (last && !finished) { finished = shown(real('my_' + itemId)); lit = lights(real('my_' + itemId)); }
    });
    // The alarm light on the wall of screens stays off until something is wrong.
    model.userData.noc?.beacon?.removeFromParent();
    const whole = new THREE.Box3().setFromObject(model), kit = new THREE.Box3();
    for (const p of Object.values(parts)) kit.expandByObject(p);
    out.others[key] = { standIn, finished, lit, stillLit: lights(real('my_' + itemId)), played: last?.children.map((p) => p.name.replace('kit_', '')).sort(), whole: round(whole), kit: round(kit), after: kits().length, scale: real('my_' + itemId).scale.x };
  }
  out.coolers = {};
  for (const era of ['preinternet', 'classic', 'web2', 'agents']) {
    const model = buildPlacedModel({ itemId: 'water_cooler', level: 1 }, 1, null, 0, era), { parts } = kitOf(model), kit = new THREE.Box3();
    for (const p of Object.values(parts)) kit.expandByObject(p);
    out.coolers[era] = { parts: Object.keys(parts).sort(), whole: round(new THREE.Box3().setFromObject(model)), kit: round(kit) };
  }
  out.boomboxes = [0, 1, 2].map((stage) => {
    const model = buildPlacedModel({ itemId: 'boombox', level: 1 }, stage, null, 0, 'agents'), { parts } = kitOf(model), kit = new THREE.Box3();
    for (const p of Object.values(parts)) kit.expandByObject(p);
    return { parts: Object.keys(parts).sort(), whole: round(new THREE.Box3().setFromObject(model)), kit: round(kit) };
  });
  // Upgraded in every view: the wall of screens of the operations center and of the monitoring wall, on the
  // real one and on the stand-in.
  out.views = [];
  for (const [id, tall] of [['my_noc', /wall|screens0/], ['my_monitoring_wall', /posts|tv/]]) for (let turn = 0; turn < 4; turn++) {
    const big = S.office.placed.find((p) => p.id === id);
    big.level = 2; run(S, 2); big.level = 3; run(S, 0.6);
    const down = !!real(id).userData.wallDown;
    out.views.push({ id, down, shown: kits()[0].children.filter((p) => p.visible && tall.test(p.name)).length });
    const alarm = real(id).userData.alarm;
    let before = alarm?.material;      // the real one changes after the stand-in has been placed, so it is a frame ahead
    if (alarm) run(S, 0.5, () => {
      const on = kits()[0].getObjectByName('kit_beacon').children.some((m) => m.material === before);
      before = alarm.material;
      out.alarm = { tries: (out.alarm?.tries ?? 0) + 1, same: (out.alarm?.same ?? 0) + on };
    });
    run(S, 2); R.rotateView(1); run(S, 1);
  }
  // The whiteboard wall out in the room and on the back wall, in every view. Taken down with its wall, it
  // has nothing going up either.
  S.office.placed = S.office.placed.filter((p) => !/^my_/.test(p.id));
  out.boards = [];
  for (const y of [3, 0]) for (let turn = 0; turn < 4; turn++) {
    S.office.placed.push({ id: 'board', itemId: 'whiteboard_wall', level: 2, x: 5, y, rot: 0 }); run(S, 2);
    S.office.placed.find((p) => p.id === 'board').level = 3;
    let legs = false, standIn = 0, finished = 0;
    run(S, 2, () => {
      const k = kits()[0];
      if (k) { legs ||= k.children.some((p) => p.visible && p.name === 'kit_legs'); standIn = shown(k); } else finished ||= shown(real('board'));
    });
    out.boards.push({ onWall: y === 0, legs, standIn, finished, up: real('board').visible });
    S.office.placed = S.office.placed.filter((p) => p.id !== 'board'); run(S, 1); R.rotateView(1); run(S, 1);
  }
  for (let i = 0; i < 5; i++) buy(S, 'many' + i, 1 + i);
  run(S, 0.2); out.many = kits().length;
  S.office.placed = S.office.placed.filter((p) => p.id !== 'many0');
  run(S, 0.1); out.sold = kits().length;
  run(S, 2); out.settled = kits().length;
  R.setQuality('low');
  buy(S, 'low', 7); run(S, 0.2); out.low = kits().length;
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('a bought desk', () => {
  let out;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
    out = JSON.parse(line.slice(7));
  }, 130000);

  it('goes up from its parts in every office and then is the ordinary desk', () => {
    for (const [name, o] of Object.entries(out.offices)) {
      expect(o.before, name).toBe(0);
      expect(o.up, name).toBeGreaterThan(1);
      expect(o.up, name).toBeLessThan(2);
      expect(o.shrunk, name).toBe(true);
      expect(o.after, name).toBe(0);
      expect(o.scale, name).toBe(1);
    }
  });

  it('leaves nothing to make when a piece is bought: in any office, for three desks at once, or for any other piece or level', () => {
    expect(Object.keys(out.late).length).toBe(4 + 4 + SOLD.length);
    for (const [name, n] of Object.entries(out.late)) expect(n, name).toBe(0);
  });

  it('drops in whole, with nothing to make, when it is bought before its parts are ready', () => {
    expect(out.early).toEqual({ late: 0, up: 0, there: true });
  });

  it('shares its parts with another of the same, which stays whole when the first is done', () => {
    expect(out.shared).toEqual({ same: true, left: 1, gone: 0 });
  });

  it('shows the screen and the mat the desk itself has, so neither changes as it takes over', () => {
    for (const [name, o] of Object.entries(out.offices)) expect(o.same, name).toBe(true);
  });

  it('is made of all of the desk and nothing else', () => {
    for (const [name, o] of Object.entries(out.offices)) o.whole.forEach((v, i) => expect(o.kit[i], `${name} ${i}`).toBeCloseTo(v, 2));
    expect(out.offices.garage.parts).toEqual(expect.arrayContaining(['chair', 'drawers', 'legs', 'mat', 'screen', 'top']));
    expect(out.offices.floor.parts).toEqual(expect.arrayContaining(['chair', 'drawers', 'keys', 'legs', 'mat', 'screen', 'top']));
    expect(out.offices.old.parts).toEqual(['chair', 'divider', 'drawers', 'keys', 'legs', 'mat', 'screen', 'top']);
  });

  it('is not the only one: everything else with steps goes up from all of its parts, at every level', () => {
    for (const id of SOLD) {
      const o = out.others[id];
      expect(o.played, id).toEqual(Object.keys(KITS[id].steps).sort());
      expect(o.after, id).toBe(0);
      expect(o.scale, id).toBe(1);
      o.whole.forEach((v, i) => expect(o.kit[i], `${id} ${i}`).toBeCloseTo(v, 2));
    }
  });

  it('shows in its last frame exactly what the finished piece shows', () => {
    for (const [id, o] of Object.entries(out.others)) {
      expect(o.finished, id).toBeGreaterThan(100);
      expect(o.standIn, id).toBe(o.finished);
    }
  });

  it('has its lights on from the first frame of the finished piece', () => {
    for (const level of [1, 2, 3]) expect(out.others['server_rack_l' + level].stillLit).toBeGreaterThan(0.3);
    for (const [id, o] of Object.entries(out.others)) expect(o.lit, id).toBeCloseTo(o.stillLit, 2);
  });

  it('goes up from the same five parts in every shape the water cooler has had', () => {
    expect(new Set(Object.values(out.coolers).map((c) => c.whole.join())).size).toBe(4);
    for (const [era, c] of Object.entries(out.coolers)) {
      expect(c.parts, era).toEqual(Object.keys(KITS.water_cooler.steps).sort());
      c.whole.forEach((v, i) => expect(c.kit[i], `${era} ${i}`).toBeCloseTo(v, 2));
    }
  });

  it('leaves out what is as tall as a wall in the views where the real piece does', () => {
    for (const id of ['my_noc', 'my_monitoring_wall']) {
      const views = out.views.filter((v) => v.id === id);
      expect(new Set(views.map((v) => v.down)).size, id).toBe(2);
      for (const v of views) expect(v.shown, id).toBe(v.down ? 0 : 2);
    }
  });

  it('blinks the alarm light of the monitoring wall as the real one does', () => {
    expect(out.alarm.tries).toBe(60);
    expect(out.alarm.same).toBe(out.alarm.tries);
  });

  it('puts a board on its legs out in the room and without them on a wall, and leaves it out where the wall is cut away', () => {
    const room = out.boards.filter((b) => !b.onWall), wall = out.boards.filter((b) => b.onWall && b.up);
    expect(room.length).toBe(4);
    for (const b of room) expect(b).toMatchObject({ up: true, legs: true });
    expect(wall.length).toBe(2);
    for (const b of wall) expect(b.legs).toBe(false);
    for (const b of [...room, ...wall]) expect(b.standIn).toBe(b.finished);
    for (const b of out.boards) if (!b.up) expect(b.standIn).toBeLessThan(b.finished || 1);
  });

  it('goes up from all of the boombox in each of the three offices', () => {
    expect(new Set(out.boomboxes.map((b) => b.whole.join())).size).toBe(3);
    out.boomboxes.forEach((b, stage) => {
      expect(b.parts).toEqual(Object.keys(KITS[`boombox_l${stage + 1}`].steps).sort());
      b.whole.forEach((v, i) => expect(b.kit[i], `${stage} ${i}`).toBeCloseTo(v, 2));
    });
  });

  it('drops in whole when several go up at once, stops when it is sold, and never plays on Low', () => {
    expect(out.many).toBe(3);
    expect(out.sold).toBe(2);
    expect(out.settled).toBe(0);
    expect(out.low).toBe(0);
  });
});

describe.each(Object.keys(KITS))('a bought %s', (kind) => {
  it('has every part in place before the real one takes over', () => {
    for (const s of Object.values(KITS[kind].steps)) expect(stepAt(s, BUILD_S - 0.05)).toMatchObject({ k: 1, low: 0 });
  });
});

describe('a desk with a motor', () => {
  it('is set up low and then raises everything on it together', () => {
    for (const level of [2, 3]) {
      const { top, screen, plant, feet } = KITS[`standing_desk_l${level}`].steps;
      for (const t of [0.7, 0.85, 1, 1.2]) {
        const low = stepAt(top, t).low;
        expect([stepAt(screen, t).low, stepAt(plant, t).low, stepAt(feet, t).low]).toEqual([low, low, 0]);
      }
      expect(stepAt(top, 0.7).low).toBeGreaterThan(0.2);
    }
  });
});

describe('getting ready', () => {
  it('passes over a piece whose model has not loaded', () => {
    const crate = new THREE.Group();
    Object.assign(crate.userData, { kind: 'boombox', model: '' });
    let done = 0;
    expect(ready(() => crate, () => done++)()).toEqual([]);
    expect(done).toBe(0);
  });
});
