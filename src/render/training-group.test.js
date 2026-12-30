import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { BIG_TRAININGS } from '../data/big-trainings.js';
import { extrasOf, lineUp, rowWidth } from './training-group.js';
import { prize } from './training-prizes.js';

const YAW = Math.PI / 4, NEAR = { x: 0, z: 0 };
const room = (blocked = () => false, more = {}) => ({ current: { L: { W: 14, D: 12 }, columns: [], ...more }, placed: new Map(), nav: () => ({ isBlocked: (x, z) => Math.abs(x) > 7 || Math.abs(z) > 6 || blocked(x, z) }) });
const gaps = (slots) => slots.flatMap((a, i) => slots.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z)));

describe('where a group stands', () => {
  it('has a place for each, left to right in the picture and clear of each other', () => {
    for (const n of [1, 2, 3, 4]) {
      const q = lineUp({ n, office: room(), yaw: YAW, near: NEAR });
      expect(q.slots).toHaveLength(n);
      for (const d of gaps(q.slots)) expect(d).toBeGreaterThan(0.6);
      const across = q.slots.map((s) => s.x * Math.cos(YAW) - s.z * Math.sin(YAW));
      expect(across).toEqual([...across].sort((a, b) => a - b));
    }
  });

  it('shares the same width between two, three or four for the close camera, as the columns of the card do', () => {
    const widths = [2, 3, 4].map((n) => {
      const across = lineUp({ n, office: room(), yaw: YAW, near: NEAR, film: true }).slots.map((s) => s.x * Math.cos(YAW) - s.z * Math.sin(YAW));
      const steps = across.slice(1).map((v, i) => v - across[i]);
      for (const v of steps) expect(v).toBeCloseTo(steps[0]);
      return steps[0] * n;
    });
    for (const w of widths) expect(w).toBeCloseTo(widths[0]);
  });

  it('says how wide the row is in the picture, which grows with the window and fits a phone', () => {
    expect(rowWidth(16 / 9, 1080) / rowWidth(16 / 9, 720)).toBeCloseTo(1.5, 1);
    const phone = rowWidth(390 / 844, 844);
    expect(phone).toBeGreaterThan(340);
    expect(phone).toBeLessThan(390);
  });

  it('keeps clear of furniture and of everybody else, and says so when there is no room', () => {
    const other = { x: 0, z: 0 }, q = lineUp({ n: 4, office: room((x) => x < 1), yaw: YAW, near: NEAR, others: [other] });
    for (const s of q.slots) { expect(s.x).toBeGreaterThanOrEqual(1); expect(Math.hypot(s.x - other.x, s.z - other.z)).toBeGreaterThan(0.6); }
    expect(lineUp({ n: 4, office: room((x) => x < 5.5), yaw: YAW, near: NEAR })).toBe(null);
  });

  it('is somewhere the close camera sees all of them, and from above not behind a pillar', () => {
    const wall = ([px, , pz], [qx, , qz]) => !(px < 0 !== qx < 0) && px > 0 && pz !== qz;   // everything left of x = 0 is hidden
    const q = lineUp({ n: 3, office: room(), yaw: YAW, near: NEAR, sees: wall, film: true });
    for (const s of q.slots) expect(s.x).toBeGreaterThan(0);
    const pillar = { x: 1.5, z: 1.5, h: 2.6 }, over = lineUp({ n: 2, office: room(() => false, { columns: [pillar] }), yaw: YAW, near: NEAR, sees: () => true });
    for (const s of over.slots) {
      const u = pillar.x - s.x, v = pillar.z - s.z, deep = (u + v) / Math.SQRT2;
      expect(deep < 0 || Math.abs(u - v) / Math.SQRT2 > 1).toBe(true);
    }
  });
});

describe('what a big training brings back', () => {
  it('is something of its own for each of the six, and nothing for the older programs', () => {
    const made = Object.keys(BIG_TRAININGS).map((id) => prize(id));
    for (const m of made) expect(m.children.length).toBeGreaterThan(0);
    expect(new Set(made.map((m) => m.userData.prize)).size).toBe(6);
    expect(prize('course')).toBe(null);
  });

  it('tells a breakthrough before an idea, and whose', () => {
    expect(extrasOf([{ idea: {} }, {}, { breakthrough: {}, idea: null }])).toEqual([{ what: 'breakthrough', i: 2 }, { what: 'idea', i: 0 }]);
  });
});

// Four people through the real game rules, from the wave to their desks, on the studio engine: the whole
// renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function office() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const transform = (file, src) => (file.endsWith('/render/sync.js') ? src.replace('const recs = new Map();', 'const recs = globalThis.__recs = new Map();')
    : file.endsWith('/render/training.js') ? src.replace('doorT = FILE_S;', 'doorT = globalThis.__doorS ?? FILE_S;') : src);
  const { B } = await at('src/sim/balance.js');
  B.bigTraining.enabled = true;
  const { createGame, dispatch, tick } = await at('src/sim/index.js');
  const S = createGame({ seed: 7 });
  S.cash = 1e8;
  for (let i = 0; i < 60 && S.staff.length < 5; i++) { for (const c of [...(S.candidates ?? [])]) dispatch(S, { type: 'hire', candidateId: c.id }); tick(S); S.pendingDecision = null; }
  // A bigger company, so four can go: copies of the people who are here, each at a place of their own.
  dispatch(S, { type: 'upgradeOffice' });
  const kind = S.staff.at(-1);
  while (S.staff.length < 13) S.staff.push({ ...structuredClone(kind), id: 'x' + S.staff.length, name: 'Kit ' + S.staff.length, founder: false, deskId: null, seat: null });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium', transform });
  const heard = [], recs = globalThis.__recs;
  for (const n of ['hitl:trainingCard', 'hitl:swoop']) window.addEventListener(n, (e) => heard.push({ n: n.slice(5), t: +t.toFixed(2), phase: e.detail.phase ?? e.detail.active, i: e.detail.i, size: e.detail.size, width: e.detail.width, group: e.detail.group, people: e.detail.people?.map((p) => p.staffId), ids: e.detail.ids }));
  let t = 0;
  const run = (seconds, each) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); t += 1 / 30; each?.(); } };
  run(4);
  const out = {}, ids = S.staff.slice(-4).map((p) => p.id);
  const send = () => {
    S.bigTraining = { offers: ['design_school'], until: S.week + 20, used: false, current: null };
    for (const p of S.staff) { p.mood = 'ok'; p.training = null; p.bigTrainedWeek = null; p.skills.polish = 40; }
    const sent = dispatch(S, { type: 'startBigTraining', trainingId: 'design_school', staffIds: ids });
    R.handleEvents(sent.events ?? [], S);
    return sent.ok ? true : sent.reason;
  };
  const NEWS = ['trainingLanded', 'skillTrained', 'levelUp', 'promoted', 'traitEarned'];
  const land = () => { let ev = []; for (let w = 0; w < 12 && !ev.some((e) => e.type === 'trainingLanded'); w++) { ev = tick(S); S.pendingDecision = null; } return ev.filter((e) => NEWS.includes(e.type)); };
  const phases = () => heard.splice(0).filter((e) => e.n === 'trainingCard').map((e) => e.phase);
  const busy = () => ids.filter((id) => recs.get(id).temp?.moment === 'training').length;`;
}
function play() {
  return `${office()}
  out.sent = send();
  const waved = new Set();
  // Somebody who isn't going stands in the middle of the way of the one with the furthest to go.
  run(0.3);
  const long = (r) => r.path.reduce((k, q, i) => k + Math.hypot(q.x - (r.path[i - 1] ?? r.pos).x, q.z - (r.path[i - 1] ?? r.pos).z), 0);
  const walker = ids.map((id) => recs.get(id)).sort((a, b) => long(b) - long(a))[0], other = recs.get(S.staff.find((p) => !ids.includes(p.id) && !p.founder).id);
  let left = long(walker) / 2, k = 0, from = walker.pos;
  while (Math.hypot(walker.path[k].x - from.x, walker.path[k].z - from.z) < left) { left -= Math.hypot(walker.path[k].x - from.x, walker.path[k].z - from.z); from = walker.path[k++]; }
  const f = left / Math.hypot(walker.path[k].x - from.x, walker.path[k].z - from.z), spot = { x: from.x + (walker.path[k].x - from.x) * f, z: from.z + (walker.path[k].z - from.z) * f };
  other.pos.set(spot.x, 0, spot.z);
  other.path = [];
  other.temp = { anim: 'idle', t: 1e6, goal: { ...spot, yaw: 0 } };
  out.way = +long(walker).toFixed(2);
  out.past = 9;
  run(26, () => {
    for (const id of ids) if (recs.get(id).char.anim === 'wave') waved.add(id);
    if (!waved.size) out.past = Math.min(out.past, Math.hypot(walker.pos.x - spot.x, walker.pos.z - spot.z));
  });
  other.temp = null;
  out.waved = waved.size;
  out.away = ids.filter((id) => recs.get(id).hidden).length;
  R.swoop.step(0, 300);
  const events = land();
  out.landed = events.filter((e) => e.type === 'trainingLanded').map((e) => [e.staffId, e.group]);
  R.handleEvents(events, S);
  heard.length = 0;
  t = 0;
  const near = [], held = new Set(), door = [];
  run(26, () => {
    const here = ids.map((id) => recs.get(id)).filter((r) => !r.hidden);
    if (door.at(-1) !== here.length) door.push(here.length);
    const on = here.filter((r) => r.temp?.moment === 'training');
    for (const [i, a] of on.entries()) { if (a.char.root.getObjectByName('prize')) held.add(a.id); for (const b of on.slice(i + 1)) near.push(a.char.root.position.distanceTo(b.char.root.position)); }
  });
  out.near = Math.min(...near);
  out.held = held.size;
  out.door = door;
  out.heard = heard.splice(0);
  out.bags = ids.filter((id) => R.training.bagDown(id)).length;
  out.busy = busy();
  // And cut short by a press, in the middle of the turns.
  R.swoop.step(0, 300);
  R.handleEvents(events.map((e) => ({ ...e })), S);
  for (let i = 0; i < 1500 && !heard.some((e) => e.phase === 'person'); i++) run(1 / 30);
  R.swoop.cancel();
  run(4);
  out.cut = heard.splice(0).filter((e) => e.n === 'trainingCard').map((e) => e.phase);
  out.after = { bags: ids.filter((id) => R.training.bagDown(id)).length, prizes: ids.filter((id) => recs.get(id).char.root.getObjectByName('prize')).length, busy: busy() };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}
// The same four when something comes between them: somebody busy as they set off, somebody sent home as they
// gather, and a door that lets the rest in too late for the scene.
function apart() {
  return `${office()}
  // Another has a long walk, so the group is still gathering when the busy one sets off.
  recs.get(ids[0]).temp = { anim: 'idle', perkKey: 'nap', delay: 2, t: 0 };
  recs.get(ids[0]).path = [];
  const { L } = R.office.current, corner = R.office.nav().freePoint(1 - L.W / 2, 1 - L.D / 2);
  recs.get(ids[1]).pos.set(corner.x, 0, corner.z);
  out.sent = send();
  run(30);
  out.away = ids.filter((id) => recs.get(id).hidden).length;
  const back = (each, seconds = 30) => { R.swoop.step(0, 300); const ev = land(); R.handleEvents(ev, S); heard.length = 0; run(seconds, each); };

  // One who has just come in, and one whose turn at the door is still to come.
  let home = null;
  back(() => {
    if (home || ids.every((id) => recs.get(id).hidden)) return;
    home = [ids.find((id) => !recs.get(id).hidden), ids.find((id) => recs.get(id).hidden)].map((id) => S.staff.find((p) => p.id === id));
    for (const p of home) p.remote = true;
  });
  out.home = { phases: phases(), busy: busy(), hidden: home.filter((p) => recs.get(p.id).hidden).length, inside: ids.filter((id) => !recs.get(id).hidden).length };
  for (const p of home) p.remote = false;
  run(20);
  out.again = { hidden: home.filter((p) => recs.get(p.id).hidden).length, busy: busy() };

  out.sentAgain = send();
  run(30);
  globalThis.__doorS = 14;
  back(null, 70);
  out.late = { phases: phases(), busy: busy(), inside: ids.filter((id) => !recs.get(id).hidden).length };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}
function result(script) {
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
  const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
  return JSON.parse(line.slice(7));
}

describe('four people off to a big training and back', () => {
  let r;
  beforeAll(() => { r = result(play()); }, 260000);

  it('wave together and leave their desks', () => {
    expect(r.sent).toBe(true);
    expect(r.waved).toBe(4);
    expect(r.away).toBe(4);
  });

  it('go round somebody who stands in their way', () => {
    expect(r.way).toBeGreaterThan(1.2);
    expect(r.past).toBeGreaterThan(0.4);
  });

  it('come in one after the other, and never into each other', () => {
    expect(r.landed.map(([, group]) => group)).toEqual(Array(4).fill('design_school'));
    expect(r.door).toEqual([0, 1, 2, 3, 4]);
    expect(r.near).toBeGreaterThan(0.45);
  });

  it('share one filmed scene in which each has a turn', () => {
    const card = r.heard.filter((e) => e.n === 'trainingCard'), opened = card.filter((e) => e.phase === 'open');
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ size: 'full', group: 'design_school' });
    expect(opened[0].width).toBeGreaterThan(300);
    expect([...opened[0].people].sort()).toEqual(r.landed.map(([id]) => id).sort());
    expect(card.filter((e) => e.phase === 'person').map((e) => e.i)).toEqual([0, 1, 2, 3]);
    expect(card.slice(-2).map((e) => e.phase)).toEqual(['means', 'close']);
    expect(r.heard.filter((e) => e.n === 'swoop').map((e) => e.phase)).toEqual([true, false]);
    expect(r.held).toBe(4);
    expect([r.bags, r.busy]).toEqual([0, 0]);
  });

  it('a press skips to the result and lets everybody go', () => {
    expect(r.cut.slice(0, 3)).toEqual(['due', 'open', 'person']);
    expect(r.cut.at(-1)).toBe('skip');
    expect(r.after).toEqual({ bags: 0, prizes: 0, busy: 0 });
  });
});

describe('four people with something between them', () => {
  let r;
  beforeAll(() => { r = result(apart()); }, 260000);

  it('all leave, also when one of them sets off later', () => {
    expect(r.sent).toBe(true);
    expect(r.away).toBe(4);
  });

  it('whoever is sent home as they gather goes, the others have their scene, and nobody is kept', () => {
    expect(r.home.phases[0]).toBe('open');
    expect(r.home.phases.at(-1)).toBe('close');
    expect(r.home).toMatchObject({ busy: 0, hidden: 2, inside: 2 });
    expect(r.again).toEqual({ hidden: 0, busy: 0 });
  });

  it('whoever is still outside as the card opens comes in afterwards', () => {
    expect(r.sentAgain).toBe(true);
    expect(r.late.phases.filter((p) => p === 'open')).toHaveLength(1);
    expect(r.late.phases.at(-1)).toBe('close');
    expect(r.late).toMatchObject({ busy: 0, inside: 4 });
  });
});
