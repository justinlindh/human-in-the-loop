import { describe, it, expect, beforeAll, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Group } from 'three';
import { createMillion, LATE_S, LAST_CALL_S } from './million.js';

// Only the tests in this process: the check's face needs a canvas.
vi.mock('./big-check.js', async (real) => ({ ...await real(), createBigCheck: () => ({ held: () => new Group(), wall() {}, hung: null }) }));

// The giant check for the first $1M month on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
// Play that only has to go by, in steps of a tenth of a second: nothing is measured meanwhile.
const WAIT = 'const wait = (seconds) => { for (let i = 0; i < seconds * 10; i++) { for (let k = 0; k < 3; k++) clock.tick(); R.sync(S); R.swoop.step(0.1); R.advance(0.1, 0.1); } };';
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const THREE = await import('three');
  const S = made ?? state, M = R.million, out = {};
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); note?.(); } };
  const goal = (done) => { S.goals = { ...S.goals, mrr_1m: { done, week: S.week } }; };
  const reach = () => { goal(true); R.sync(S); R.handleEvents([{ type: 'goal', goalId: 'mrr_1m' }], S); };
  ${WAIT}
  goal(false);
  run(4);
  out.before = !!M.debug.hung;

  // A question is open: it waits, and the wall stays empty.
  S.pendingDecision = { id: 'q' };
  reach();
  run(5);
  out.waits = { phase: M.debug.phase, hung: !!M.debug.hung };
  S.pendingDecision = null;

  // The two of them meet while the clock runs, and it stands still for the scene.
  const seen = [], meet = [];
  run(30, () => {
    const d = M.debug;
    if (d.phase === 'meet') meet.push(!!R.spotlight());
    if (d.phase !== 'show') return;
    const box = new THREE.Box3().setFromObject(d.held), mid = d.held.position, f = [Math.sin(d.held.rotation.y), Math.cos(d.held.rotation.y)];
    out.walk = d.walk;
    // The check's top edge where each of them stands.
    const slant = d.held.rotation.z, top = mid.y + 0.31 * d.held.scale.y / Math.cos(slant);
    const hands = M.cast.map((c) => ({ y: (c.hands[0].y + c.hands[1].y) / 2, edge: top + ((c.x - mid.x) * f[1] - (c.z - mid.z) * f[0]) * Math.tan(slant), ahead: (mid.x - c.x) * f[0] + (mid.z - c.z) * f[1], aside: Math.abs((mid.x - c.x) * f[1] - (mid.z - c.z) * f[0]) }));
    const ahead = new THREE.Vector3(1, 0, 1).normalize();   // the first view looks from here
    seen.push({ t: d.t, slant, scale: d.held.scale.x, low: box.min.y, hands, facing: f[0] * ahead.x + f[1] * ahead.z, holds: !!R.spotlight()?.holds, kind: R.spotlight()?.kind, cheering: S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'company_party').length });
  });
  out.meetClock = meet.some(Boolean);
  out.meetSeconds = meet.length / 30;
  out.scene = { frames: seen.length, first: seen[0]?.t, last: seen.at(-1)?.t, kinds: [...new Set(seen.map((q) => q.kind))], held: seen.filter((q) => q.t < 4.9).every((q) => q.holds) };
  const shown = seen.filter((q) => q.t > 1.9 && q.t < 4.6);
  out.grip = Math.max(...shown.flatMap((q) => q.hands.map((h) => Math.abs(h.edge - h.y))));
  out.slant = [Math.min(...shown.map((q) => q.slant)), Math.max(...shown.map((q) => q.slant))];
  out.ahead = [Math.min(...shown.flatMap((q) => q.hands.map((h) => h.ahead))), Math.max(...shown.flatMap((q) => q.hands.map((h) => h.ahead)))];
  out.aside = Math.max(...shown.flatMap((q) => q.hands.map((h) => h.aside)));
  out.low = Math.min(...shown.map((q) => q.low));
  out.facing = Math.min(...shown.map((q) => q.facing));
  out.cheering = Math.max(...seen.map((q) => q.cheering));
  run(3);
  out.after = { hung: !!M.debug.hung, phase: M.debug.phase, clock: !R.spotlight(), scale: M.debug.hung?.scale.x, held: M.debug.held };
  const { L } = R.office.current, span = M.debug.hung?.userData.span;
  out.span = span && { ...span, inside: span.a > -(span.wall === 'x' ? L.D : L.W) / 2 && span.b < (span.wall === 'x' ? L.D : L.W) / 2,
    window: L.openings.filter((o) => o.wall === span.wall).some((o) => o.at - o.width / 2 < span.b && o.at + o.width / 2 > span.a) };

  // Pressed: it is over at once, and the check is up.
  R.million.reset(); goal(false); wait(70); reach();
  let cut = false;
  run(30, () => { if (!cut && M.debug.phase === 'show' && M.debug.t > 1) { cut = R.endSpotlight(); } });
  out.cut = { cut, hung: !!M.debug.hung };

  // No free place in two minutes: the ordinary party, and the check goes up anyway.
  R.million.reset(); goal(false); run(1);
  S.pendingDecision = { id: 'q' };
  reach();
  let party = 0, shows = 0;
  run(125, () => { party = Math.max(party, S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'company_party').length); if (M.debug.phase === 'show') shows++; });
  out.late = { party, shows, hung: !!M.debug.hung };
  S.pendingDecision = null;

  // A save already past it: on the wall at once, without a scene.
  R.million.reset(); goal(true); shows = 0;
  run(70, () => { if (M.debug.phase) shows++; });
  out.save = { shows, hung: !!M.debug.hung };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

// The scene in a window of this size: how far across the picture the check goes, -1 to 1, while they cheer.
function across(width, height) {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: ${width}, height: ${height} });
  const THREE = await import('three');
  const S = made ?? state, M = R.million, edges = [], v = new THREE.Vector3();
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.render(1 / 30, { draw: false }); if (note?.() === false) return; } };
  const goal = (done) => { S.goals = { ...S.goals, mrr_1m: { done, week: S.week } }; };
  goal(false); run(4);
  goal(true); R.sync(S); R.handleEvents([{ type: 'goal', goalId: 'mrr_1m' }], S);
  run(30, () => {
    const d = M.debug;
    if (d.phase !== 'show' || d.t < 2) return;
    if (d.t > 4.6) return false;
    d.held.updateWorldMatrix(true, true);
    for (const x of [-0.75, 0.75]) edges.push(v.set(x, 0, 0).applyMatrix4(d.held.matrixWorld).project(R.camera).x);
  });
  console.log('RESULT ' + JSON.stringify({ from: Math.min(...edges), to: Math.max(...edges) }));
  process.exit(0);
`;
}
// The company moves to a bigger office while the scene waits for a question to close.
function moving() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'floor', quality: 'medium', width: 1280, height: 720 });
  const S = made ?? state, M = R.million, out = { shown: 0, party: 0 };
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); note?.(); } };
  const goal = (done) => { S.goals = { ...S.goals, mrr_1m: { done, week: S.week } }; };
  ${WAIT}
  goal(false); wait(70);
  S.pendingDecision = { id: 'q' };
  goal(true); R.sync(S); R.handleEvents([{ type: 'goal', goalId: 'mrr_1m' }], S);
  run(3);
  const before = R.office.current;
  S.officeStage = 2; S.office.placed = [];
  run(3);
  out.moved = R.office.current !== before;
  out.waiting = M.debug.waiting !== null && !M.debug.hung;
  S.pendingDecision = null;
  run(125, () => {
    if (M.debug.phase === 'show') out.shown++;
    if (M.debug.hung) out.popped = Math.min(out.popped ?? 9, M.debug.hung.scale.x);
    out.party = Math.max(out.party, S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'company_party').length);
  });
  out.hung = !!M.debug.hung;
  // Later the company moves on, and then takes another name: how small the check on the wall gets.
  const smallest = (change) => {
    const was = M.debug.hung; let least = 9;
    change();
    run(1, () => { if (M.debug.hung) least = Math.min(least, M.debug.hung.scale.x); });
    return { again: !!M.debug.hung && M.debug.hung !== was, least };
  };
  out.later = smallest(() => { S.officeStage = 1; S.office.placed = []; });
  out.renamed = smallest(() => { S.companyName = 'Another Name'; });
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}
// A career path is picked and a legend is due, with menus closing, while the check is up.
function crowded() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const S = made ?? state, M = R.million, G = R.growthScenes, out = { both: 0, shown: 0, seated: 0 };
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); note?.(); } };
  const tell = (name, detail = {}) => window.dispatchEvent(new CustomEvent(name, { detail }));
  const goal = (done) => { S.goals = { ...S.goals, mrr_1m: { done, week: S.week } }; };
  for (const p of S.staff) { p.path = null; p.legend = false; p.seniority = 'mid'; }
  ${WAIT}
  goal(false); wait(70);
  goal(true); R.sync(S); R.handleEvents([{ type: 'goal', goalId: 'mrr_1m' }], S);
  let legend = null, other = null;
  run(30, () => {
    const d = M.debug;
    if (d.phase !== 'show') return;
    out.shown++;
    if (!legend) {
      const free = S.staff.filter((p) => !d.who.includes(p.id) && R.walkOf(p.id)?.anim === 'typing');
      out.seated = free.length;
      legend = free[0]; other = free[1];
      legend.legend = true;
      legend.growth = [...(legend.growth ?? []), { week: S.week, kind: 'legend', detail: {} }];
      R.handleEvents([{ type: 'celebrate', staffId: legend.id }], S);
      other.path = 'tech_lead';
      tell('hitl:pathPicked', { staffId: other.id, pathId: 'tech_lead' });
    }
    tell('hitl:stopOver');
    if (G.debug?.size === 'full') out.both++;
  });
  // A menu closes a minute later: the legend has their scene then. Until then the other one, boxed in at
  // their desk, looks for open floor to celebrate on.
  const { growthSpot } = R.moments;
  out.looks = 0;
  R.moments.growthSpot = (...args) => { out.looks++; return growthSpot(...args); };
  wait(60);
  R.moments.growthSpot = growthSpot;
  for (let i = 0; i < 20 && G.debug?.size !== 'full'; i++) { tell('hitl:stopOver'); if (G.debug?.size !== 'full') run(1); }
  out.later = G.debug && { kind: G.debug.kind, own: G.debug.id === legend.id };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}
// The goal is reached with a standup in every state it can be in: how long until the check is shown.
function standups() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const S = made ?? state, M = R.million, out = {};
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); if (note?.() === false) return; } };
  const goal = (done) => { S.goals = { ...S.goals, mrr_1m: { done, week: S.week } }; };
  const reach = () => { goal(true); R.sync(S); R.handleEvents([{ type: 'goal', goalId: 'mrr_1m' }], S); };
  const lines = S.staff.slice(0, 8).map((p, i) => ({ staffId: p.id, text: 'Line ' + (i + 1) + ' of the plan for this week.' }));
  // A week back counts as a loaded game, so this standup is held in person however recent the last one was.
  const standup = () => { S.week -= 1; R.handleEvents([{ type: 'standup', mode: 'daily', lines }], S); };
  const inIt = () => S.staff.filter((p) => R.walkOf(p.id)?.temp?.standup).length;
  ${WAIT}
  const fresh = () => { M.reset(); goal(false); wait(75); };
  const watch = (more = {}) => { let t = 0; run(130, () => { t += 1 / 30; return M.debug.phase !== 'show'; }); return { ...more, seconds: t }; };
  fresh(); reach(); out.alone = watch();
  fresh(); standup(); run(0.5); const gathered = inIt(); reach(); out.gathering = watch({ gathered });
  fresh(); standup(); run(6); const talking = inIt(); reach(); out.talking = watch({ gathered: talking });
  fresh(); reach(); run(20, () => M.debug.phase !== 'meet'); run(0.4); const phase = M.debug.phase; standup(); out.meeting = watch({ phase });
  S.pendingDecision = { id: 'q' };
  fresh(); reach(); run(1); standup(); S.pendingDecision = null; out.waiting = watch();
  // Afterwards the standups are back.
  run(20); standup(); run(1); out.after = inIt();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}
function played(script) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  return JSON.parse(line.slice(7));
}

describe('the first $1M month', () => {
  let out;
  beforeAll(() => {
    out = played(play());
    if (process.env.SHOW) console.log(JSON.stringify(out, null, 1));
  }, 260000);

  it('fills an upright window with the check, all of it in the picture', () => {
    const { from, to } = played(across(390, 844));
    expect(to - from).toBeGreaterThan(1.1);
    expect(from).toBeGreaterThan(-0.95);
    expect(to).toBeLessThan(0.95);
  }, 120000);
  it('comes in on a wide window until the check is about a third of the picture', () => {
    const { from, to } = played(across(1280, 720));
    expect((to - from) / 2).toBeGreaterThan(0.28);
    expect((to - from) / 2).toBeLessThan(0.42);
  }, 120000);
  it('waits for the floor to be free, with nothing on the wall yet', () => {
    expect(out.before).toBe(false);
    expect(out.waits).toEqual({ phase: null, hung: false });
  });
  it('lets the clock run while the two of them meet, and holds it for the scene', () => {
    expect(out.meetSeconds).toBeGreaterThan(0.5);
    expect(out.meetClock).toBe(false);
    expect(out.scene.kinds).toEqual(['million']);
    expect(out.scene.held).toBe(true);
    expect(out.scene.last).toBeGreaterThan(4.8);
    expect(out.scene.last).toBeLessThan(5.1);
  });
  it('keeps the check in both their hands, facing the camera and off the floor', () => {
    expect(out.grip).toBeLessThan(0.08);
    expect(out.ahead[0]).toBeGreaterThan(0.22);
    expect(out.ahead[1]).toBeLessThan(0.38);
    expect(out.aside).toBeLessThan(0.55);
    expect(out.low).toBeGreaterThan(0);
    expect(out.facing).toBeGreaterThan(0.9);
  });
  it('has the office cheer', () => { expect(out.cheering).toBeGreaterThan(5); });
  it('hangs the check on a wall afterwards, off the windows, with the clock running', () => {
    expect(out.after).toMatchObject({ hung: true, phase: null, clock: true, scale: 1, held: null });
    expect(out.span).toMatchObject({ inside: true, window: false });
  });
  it('keeps the camera when a career path is picked or a legend is due, and the legend plays later', () => {
    const got = played(crowded());
    if (process.env.SHOW) console.log(JSON.stringify(got));
    expect(got.seated).toBeGreaterThan(1);
    expect(got.shown).toBeGreaterThan(140);
    expect(got.both).toBe(0);
    expect(got.later).toEqual({ kind: 'legend', own: true });
    // About once a second, not in every frame.
    expect(got.looks).toBeGreaterThan(10);
    expect(got.looks).toBeLessThan(70);
  }, 240000);
  it('still plays in the new office when the company moves while it waits, and pops onto the wall only once', () => {
    const got = played(moving());
    if (process.env.SHOW) console.log(JSON.stringify(got));
    expect(got.popped).toBeLessThan(0.7);
    expect(got.later).toEqual({ again: true, least: 1 });
    expect(got.renamed).toEqual({ again: true, least: 1 });
    expect(got).toMatchObject({ moved: true, waiting: true, hung: true });
    expect(got.shown).toBeGreaterThan(140);
    expect(got.party).toBeGreaterThan(0);
  }, 240000);
  it('goes before a standup, whether it is gathering, talking, about to start or due while the check waits', () => {
    const got = played(standups());
    if (process.env.SHOW) console.log(JSON.stringify(got));
    expect(got.gathering.gathered).toBeGreaterThan(3);
    expect(got.talking.gathered).toBeGreaterThan(3);
    expect(got.meeting.phase).toBe('meet');
    for (const k of ['gathering', 'talking', 'meeting', 'waiting']) expect(got[k].seconds, k).toBeLessThan(got.alone.seconds + 6);
    expect(got.after).toBeGreaterThan(3);
  }, 240000);
  // An empty floor with the camera looking along z: the two founders, and people who walk past in x.
  function crossing(walkers) {
    const recs = new Map(), person = (id, x, z, path = [], speed = 1.2) => {
      const r = { id, mode: 'placed', staff: { founder: !path.length, hiredWeek: 0, mood: 'ok' }, pos: { x, z }, yaw: 0, path, speed, temp: null,
        char: { seated: false, express() {}, probe: () => ({ hands: [{ y: 0.5 }, { y: 0.5 }] }) } };
      recs.set(id, r);
      return r;
    };
    person('a', 0, -2); person('b', 1, -2);
    const m = createMillion({ office: { current: { L: { W: 14, D: 14 }, columns: [] }, nav: () => ({ isBlocked: () => false }) }, recs, parent: new Group(),
      walkTo: (r, goal) => { r.pos.x = goal.x; r.pos.z = goal.z; }, spotlights: { begin: () => 'key', end() {} }, clear: () => true, busy: () => false,
      sinceStaged: () => 999, getYaw: () => 0, party() {}, banner() {} });
    m.sync({ companyName: 'Test', goals: {} });
    m.land([{ type: 'goal', goalId: 'mrr_1m' }]);
    m.update(0);
    const { spot } = m.debug, seen = [];
    const past = walkers.map((w, i) => person(`w${i}`, spot.x + w.from, spot.z + 1.5, [{ x: spot.x + 5, z: spot.z + 1.5 }], w.speed));
    // `sits` is somebody at a desk in the picture, who gets up when the party starts.
    walkers.forEach((w, i) => { if (w.sits) past[i].path = []; });
    for (let t = 0; t < 12 && m.active; t += 1 / 30) {
      m.update(1 / 30);
      if (m.debug.phase === 'show' && seen.length === 60) walkers.forEach((w, i) => { if (w.sits) past[i].path = [{ x: spot.x, z: spot.z + 1.5 }]; });
      for (const r of past) if (r.path.length && !m.keepsOut(r)) {
        r.pos.x += r.speed / 30;
        if (r.pos.x >= r.path[0].x) r.path = [];
      }
      if (m.debug.phase === 'show') seen.push(past.map((r) => r.pos.x - spot.x));
    }
    return { seen, over: !m.active };
  }
  it('lets someone already in the picture walk out of it first, and stops the next one before it', () => {
    const { seen, over } = crossing([{ from: 0 }, { from: -2.5 }]);
    expect(over).toBe(true);
    expect(seen.length).toBeGreaterThan(140);
    for (const [first, next] of seen) {
      expect(first).toBeGreaterThan(1);
      expect(next).toBeLessThan(-1);
    }
  });
  it('starts within a few seconds even when someone is slow, and they still walk on out', () => {
    const { seen, over } = crossing([{ from: -0.9, speed: 0.4 }]);
    expect(over).toBe(true);
    expect(seen.length).toBeGreaterThan(140);
    expect(seen[0][0]).toBeLessThan(1.1);
    expect(seen.at(-1)[0]).toBeGreaterThan(1.1);
  });
  it('keeps someone sitting in the picture from stepping in front of it when the party starts', () => {
    const { seen, over } = crossing([{ from: -0.6, sits: true }]);
    expect(over).toBe(true);
    expect(seen.length).toBeGreaterThan(140);
    for (const [x] of seen) expect(x).toBeCloseTo(-0.6);
  });
  it('leaves a minute after another scene, unless it has waited that long itself', () => {
    let tries = 0;
    const m = createMillion({ office: { current: null }, recs: new Map(), spotlights: { end() {} }, clear: () => { tries++; return true; }, sinceStaged: () => 5, party() {} });
    const run = (seconds) => { for (let i = 0; i < seconds * 10; i++) m.update(0.1); };
    m.land([{ type: 'goal', goalId: 'mrr_1m' }]);
    expect(m.wanted).toBe(true);
    run(LATE_S - 1);
    expect(tries).toBe(0);
    run(2);
    expect(tries).toBeGreaterThan(0);
    run(LAST_CALL_S);
    expect(m.wanted).toBe(false);
  });
  it('ends at a press', () => { expect(out.cut).toEqual({ cut: true, hung: true }); });
  it('throws the ordinary party when no place comes free', () => {
    expect(out.late.party).toBeGreaterThan(5);
    expect(out.late).toMatchObject({ shows: 0, hung: true });
  });
  it('hangs it without a scene in a save already past it', () => { expect(out.save).toEqual({ shows: 0, hung: true }); });
});
