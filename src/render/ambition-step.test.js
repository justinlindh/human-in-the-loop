import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { STEP, audience, cheerers, clearOfEach, facing, shown } from './ambition-step.js';

const who = (id, x, z, more = {}) => ({ id, pos: { x, z }, goal: { yaw: 0 }, char: { seated: false }, ...more });
const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('who cheers for a step reached', () => {
  const at = { x: 0, z: 0 };
  it('are the nearest few who are free', () => {
    const all = [who('far', 20, 0), who('c', 3, 0), who('a', 1, 0), who('busy', 0.5, 0), who('d', 4, 0), who('b', 2, 0)];
    const free = (r) => r.id !== 'busy';
    expect(cheerers(all, at, { free }).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(cheerers(all, at, { free, most: STEP.lowMost }).map((r) => r.id)).toEqual(['a', 'b']);
    expect(cheerers([who('far', 20, 0)], at, { free })).toEqual([]);
  });
  it('turn to it, from a chair no further than the desk allows', () => {
    expect(off(facing(who('a', 0, 2), at), Math.PI)).toBeLessThan(1e-6);
    expect(off(facing(who('a', 0, 2, { char: { seated: true } }), at), 0)).toBeCloseTo(STEP.turn);
  });
  it('and cheer where the player sees their arms', () => {
    for (const cam of [Math.PI / 4, (3 * Math.PI) / 4, -Math.PI / 4]) for (let a = 0; a < 6.3; a += 0.3) {
      expect(off(shown(who('a', Math.sin(a), Math.cos(a)), at, cam), cam)).toBeLessThanOrEqual(STEP.show + 1e-6);
    }
  });
});

describe('who cheers once the player asks to see it', () => {
  const at = { x: 0, z: 0 }, yaw = 0;   // the camera looks along -z, so x runs across the picture
  const how = { free: () => true, stands: (r) => r.pos, seen: () => true, room: () => true, way: (r, p) => Math.hypot(r.pos.x - p.x, r.pos.z - p.z), yaw };
  it('are those in full view where they are, not the nearest', () => {
    const all = [who('behind', 1, 0), who('a', 2, 0), who('b', -3, 0), who('c', 4, 0), who('d', 5, 0)];
    const cast = audience(all, at, { ...how, seen: (p) => p.x !== 1 });
    expect(cast.map((c) => c.r.id)).toEqual(['a', 'b', 'c']);
    expect(cast.every((c) => !c.to)).toBe(true);
  });
  it('run up to a place in view where fewer than two are', () => {
    const cast = audience([who('a', 4, 0), who('b', -4, 0), who('c', 8, 0)], at, { ...how, seen: (p) => p.z > 1 });
    expect(cast.map((c) => c.r.id).sort()).toEqual(['a', 'b']);
    for (const c of cast) {
      expect(c.to.z).toBeGreaterThan(1);
      expect(c.far).toBeGreaterThan(0);
    }
    expect(clearOfEach(cast[0].at, cast[1].at, yaw)).toBe(true);
  });
  it('never stand in front of each other', () => {
    expect(clearOfEach({ x: 0, z: 0 }, { x: 0.2, z: 1 }, yaw)).toBe(false);
    expect(clearOfEach({ x: 0, z: 0 }, { x: 0.7, z: 0.4 }, yaw)).toBe(true);
    expect(clearOfEach({ x: 0, z: 0 }, { x: 0.2, z: 2 }, yaw)).toBe(true);
    expect(audience([who('a', 0, 2), who('b', 0.2, 3)], at, how)).toHaveLength(2);
    expect(audience([who('a', 0, 2), who('b', 0.2, 3)], at, how).some((c) => c.to)).toBe(true);
  });
  it('are nobody where nobody can get into view', () => expect(audience([who('a', 2, 0)], at, { ...how, seen: () => false })).toEqual([]));
});

// The moment on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const { setupAmbitionStep } = await at('src/render/checks.js');
  const S = made ?? state, out = {}, told = [], voices = [];
  window.addEventListener('hitl:ambitionStep', (e) => told.push(e.detail));
  window.addEventListener('hitl:ambitionCheer', (e) => voices.push(e.detail));
  const cast = () => R.moments.active.filter(([, m]) => m === 'ambition_step').map(([id]) => id);
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); note?.(i / 30); } };
  const step = (stage, id = 'craft') => R.handleEvents([{ type: 'ambitionStep', id, step: stage - 1, stage, name: 'x', paid: 0 }], S);
  run(8);

  // Reached before there is a piece: nobody cheers.
  step(1);
  run(1);
  out.none = { told: told.length, cast: cast().length };

  await setupAmbitionStep(R, S, { id: 'craft', stage: 1 });
  const seen = new Set(), beats = new Set(), walked = new Set(), looks = {};
  const up = {};
  let spotlight = false, first = null, last = 0;
  run(8, (t) => {
    for (const id of cast()) {
      const beat = R.moments.staging(id)?.beat;
      seen.add(id); beats.add(beat); first ??= t; last = t;
      if (beat === 'cheer') up[id] ??= voices.filter((v) => v.staffId === id).length;
      if (beat === 'walk') walked.add(id);
      if (beat === 'look' && walked.has(id)) looks[id] = (looks[id] ?? 0) + 1 / 30;
    }
    spotlight ||= !!R.spotlight();
  });
  const looked = Math.max(0, ...Object.values(looks));
  out.first = { told: told.splice(0), cast: seen.size, beats: [...beats], looked, spotlight, first, last };
  out.voices = { told: voices.splice(0), cast: [...seen], up };
  out.back = [...seen].every((id) => !R.walkOf(id)?.temp);

  // Two steps in one week are one cheer, for the later. The camera looks at the far corner meanwhile.
  const { x, z, zoom } = R.view(), away = R.office.current.ambition.group.position;
  R.focusAt(-Math.sign(away.x) * 20, -Math.sign(away.z) * 20, 3);
  R.handleEvents([{ type: 'ambitionStep', id: 'craft', step: 0, stage: 1 }, { type: 'ambitionStep', id: 'craft', step: 1, stage: 2 }], S);
  run(8);
  out.offView = told.map((d) => d.inView);
  out.two = told.splice(0).map((d) => d.stage);
  R.focusAt(x, z, zoom);

  // The step that comes with the last one leaves it to the closing scene.
  R.handleEvents([{ type: 'ambitionStep', id: 'craft', step: 1, stage: 2 }, { type: 'ambitionDone', id: 'craft', step: 2 }], S);
  run(4);
  out.done = told.splice(0).length;

  // A question on screen holds it back for a while, and for good when it stays.
  S.pendingDecision = { eventId: 'x', title: 'x', choices: [] };
  step(2);
  run(3);
  out.held = told.length;
  S.pendingDecision = null;
  run(1);
  out.after = told.splice(0).length;
  run(6);
  S.pendingDecision = { eventId: 'x', title: 'x', choices: [] };
  step(2);
  run(${STEP.waits} + 1);
  S.pendingDecision = null;
  run(2);
  out.late = told.length;

  // A card that closes: the piece has long finished growing, and grows again with the cheer.
  const piece = () => R.office.current.ambition.group;
  S.pendingDecision = { eventId: 'x', title: 'x', choices: [] };
  step(2);
  run(2);
  S.pendingDecision = null;
  const again = { small: null, heard: null };
  run(1, (t) => { if (piece().scale.x < 0.5) again.small ??= t; if (told.length) again.heard ??= t; });
  out.again = { ...again, size: piece().scale.x };
  run(6);
  told.length = 0;

  // "Show me", long after: the camera goes to the piece, and only then does it grow again and people cheer.
  // Pressed again while they cheer, it waits for the end of that.
  const shown = { said: R.showAmbitionPiece(), small: null, cheer: null, off: null, zoom: null, seen: 0, both: false };
  run(1.5, (t) => {
    if (piece().scale.x < 0.5) shown.small ??= t;
    if (told.length && shown.cheer === null) {
      const v = R.view(), p = piece().position;
      Object.assign(shown, { cheer: t, off: Math.hypot(v.x - p.x, v.z - p.z), zoom: v.zoom / v.officeScale });
    }
    shown.seen = Math.max(shown.seen, cast().length);
  });
  shown.size = piece().scale.x;
  R.showAmbitionPiece();
  R.showAmbitionPiece();
  run(1);
  shown.during = told.length;
  run(8);
  shown.told = told.splice(0);
  shown.left = cast().length;
  out.shown = shown;

  // In a standup, whoever isn't in it cheers. With everybody in it the step waits, but not "Show me".
  const talking = () => !!R.stats.standup;
  const meet = (ids) => {
    for (let i = 0; i < 200 && talking(); i++) run(1);
    S.week -= 1;
    R.handleEvents([{ type: 'standup', mode: 'daily', lines: ids.map((staffId) => ({ staffId, text: 'On track.' })) }], S);
    run(1);
  };
  const near = [...seen][0], all = S.staff.map((p) => p.id);
  meet(all.filter((id) => id !== near));
  step(2);
  run(1);
  const met = { near, standup: talking(), told: told.splice(0).length, cast: cast() };
  meet(all);
  step(2);
  run(1);
  met.all = { standup: talking(), told: told.splice(0).length };
  R.showAmbitionPiece();
  run(1);
  met.asked = { standup: talking(), told: told.splice(0).length };
  out.met = met;

  const stood = S.office.placed.find((p) => p.itemId === 'ambition_piece');
  S.office.placed = S.office.placed.filter((p) => p !== stood);
  run(0.1);
  shown.gone = R.showAmbitionPiece();

  // The piece's model comes in late, as on a slow network: it grows and is cheered then, unless that takes too long.
  const absent = S.office.placed, there = [...absent, stood];
  for (let i = 0; i < 200 && talking(); i++) run(1);
  const arrive = (seconds) => {
    S.office.placed = absent;
    run(6);
    told.length = 0;
    step(2);
    run(seconds);
    const before = told.length;
    S.office.placed = there;
    let small = false;
    run(1, () => { small ||= piece().scale.x < 0.5; });
    return { before, told: told.splice(0).length, small };
  };
  out.slow = arrive(4);
  out.never = arrive(${STEP.waits} + 1).told;
  process.stdout.write('OUT' + JSON.stringify(out));
  process.exit(0);
  `;
}

describe('a step of what the company is for', () => {
  let out;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
    const at = p.stdout.lastIndexOf('OUT');
    if (at < 0) throw new Error(p.stderr.slice(-2000));
    out = JSON.parse(p.stdout.slice(at + 3));
  }, 180000);

  it('has the nearest few look at the piece and cheer, while the clock runs', () => {
    expect(out.first.cast).toBeGreaterThanOrEqual(2);
    expect(out.first.cast).toBeLessThanOrEqual(STEP.most);
    expect(out.first.beats).toEqual(['walk', 'look', 'cheer']);
    expect(out.first.looked).toBeGreaterThan(STEP.look - 0.1);
    expect(out.first.spotlight).toBe(false);
    expect(out.first.last - out.first.first).toBeLessThan(5);
    expect(out.first.told).toEqual([{ id: 'craft', stage: 1, seconds: STEP.after + STEP.look + STEP.cheer, inView: true }]);
    expect(out.back).toBe(true);
  });
  it('tells whether the piece is in the picture', () => expect(out.offView).toEqual([false]));
  it('tells of each person as their arms go up', () => {
    const { told, cast, up } = out.voices;
    expect(told.map((v) => v.staffId).sort()).toEqual([...cast].sort());
    expect(told.every((v) => v.seconds === STEP.cheer)).toBe(true);
    expect(Object.values(up)).toEqual(cast.map(() => 1));
  });
  it('has the piece grow as people cheer, also when a card held it back', () => {
    expect(out.again.heard).not.toBe(null);
    expect(out.again.small).not.toBe(null);
    expect(Math.abs(out.again.small - out.again.heard)).toBeLessThan(0.1);
    expect(out.again.size).toBe(1);
  });
  it('goes on beside a standup, with those who are not in it', () => {
    expect(out.met).toMatchObject({ standup: true, told: 1, cast: [out.met.near] });
  });
  it('waits when everybody is in the standup, but not once the player asks', () => {
    expect(out.met.all).toEqual({ standup: true, told: 0 });
    expect(out.met.asked).toEqual({ standup: true, told: 1 });
  });
  it('is nothing without a piece in the office', () => expect(out.none).toEqual({ told: 0, cast: 0 }));
  it('waits for a piece whose model comes in late, but not for long', () => {
    expect(out.slow).toEqual({ before: 0, told: 1, small: true });
    expect(out.never).toBe(0);
  });
  it('is one cheer for two steps in a week, and none beside the last step', () => {
    expect(out.two).toEqual([2]);
    expect(out.done).toBe(0);
  });
  it('waits while a question is open, but not for long', () => {
    expect(out.held).toBe(0);
    expect(out.after).toBe(1);
    expect(out.late).toBe(0);
  });
  it('plays once more for "Show me", when the camera is there', () => {
    const s = out.shown;
    expect(s.said).toBe(true);
    expect(s.cheer).toBeGreaterThanOrEqual(STEP.arrive - 0.05);
    expect(s.cheer).toBeLessThan(1);
    expect(Math.abs(s.small - s.cheer)).toBeLessThan(0.1);
    expect(s.off).toBeLessThan(1.5);
    expect(s.zoom).toBeGreaterThan(1.7);
    expect(s.seen).toBeGreaterThanOrEqual(2);
    expect(s.size).toBe(1);
  });
  it('and after the cheer that is running, once however often it is pressed', () => {
    expect(out.shown.during).toBe(1);
    expect(out.shown.told).toEqual(Array(2).fill({ id: 'craft', stage: 1, seconds: STEP.after + STEP.look + STEP.cheer, inView: true }));
    expect(out.shown.left).toBe(0);
  });
  it('and has nothing to show without a piece', () => expect(out.shown.gone).toBe(false));
});
