import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The closing scene of what the company is for on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const { emoteMaterial } = await at('src/render/emotes.js');
  const { pieceTiles } = await at('src/render/checks.js'), { PIECE, ambitionModels } = await at('src/render/ambition.js');
  await (await at('src/render/models.js')).loadModels(ambitionModels({ ambition: { id: 'growth' } }));
  const S = made ?? state, A = R.ambition, out = {}, mark = emoteMaterial('sparkle');
  const told = [];
  window.addEventListener('hitl:ambitionScene', (e) => told.push(e.detail.phase + ' ' + e.detail.id));
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); note?.(); } };
  const closing = (id, staffIds = []) => ({ id, line: 'x', staffIds, productId: null, canFail: false });
  const reach = (id, staffIds) => {
    S.ambition = { id, stage: 3, steps: [], finished: [], paidSteps: [], closing: closing(id, staffIds) };
    R.sync(S);
    R.handleEvents([{ type: 'ambitionDone', id, step: 2, name: 'x', paid: 0, closing: S.ambition.closing }], S);
  };
  const answer = () => { S.ambition = { ...S.ambition, closing: null }; R.sync(S); };
  run(30);
  out.before = mark.visible;

  // Loaded with its ending open: there is no scene.
  S.ambition = { id: 'growth', stage: 0, steps: [], finished: [], paidSteps: [], closing: closing('growth') };
  run(0.1);
  out.loaded = { mark: mark.visible, phase: A.debug.phase };
  answer();
  out.loadedAnswered = mark.visible;

  // An ambition without a scene of its own: the ending opens at once.
  reach('nothing');
  run(0.1);
  out.none = { mark: mark.visible, phase: A.debug.phase };
  answer();

  // Nor has an office without a piece.
  reach('growth');
  run(0.1);
  answer();
  out.toldNone = told.splice(0);

  S.office.placed = [...S.office.placed, { id: 'piece', itemId: PIECE, level: 1, rot: 0, ...pieceTiles(R) }];
  run(2);
  // How many set off for it in one frame, at the most, and how many in all.
  let called = 0, most = 0;
  const phases = {}, note = () => {
    const p = A.debug.phase, n = S.staff.filter((q) => R.walkOf(q.id)?.temp?.moment === 'ambition').length;
    if (p) (phases[p] ??= new Set()).add(mark.visible);
    most = Math.max(most, n - called); called = n; out.setOff = { most, all: Math.max(out.setOff?.all ?? 0, n) };
    if (p === 'meet') out.meet = furniture();
    if (p === 'play') out.begins ??= furniture();
  };
  // Whether the other furniture is drawn merged, whether the piece is, and whether its opened model waits there unseen.
  const furniture = () => {
    const is = (e) => { let yes = false; e.obj.traverse((m) => { yes ||= !!m.userData.drawnByBatch; }); return yes; };
    const all = [...R.office.placed.values()], piece = all.find((e) => e.itemId === PIECE);
    return { merged: all.some((e) => e !== piece && is(e)), piece: is(piece), waits: piece.obj.children.some((o) => o.visible && o.scale.x > 0 && o.scale.x < 0.01) };
  };
  reach('growth');
  for (let i = 0; i < 60 && A.debug.phase !== 'settled'; i++) run(1, note);
  out.open = !!R.office.current.ambition.parts;
  run(3, note);
  out.phases = Object.fromEntries(Object.entries(phases).map(([p, seen]) => [p, [...seen]]));
  answer();
  run(3);
  out.after = { mark: mark.visible, phase: A.debug.phase };
  out.told = told.splice(0);
  out.closed = !R.office.current.ambition.parts;

  // Pressed on the way: straight to the last picture, which stays until the ending is answered.
  run(25);
  out.back = furniture();
  reach('growth');
  let cut = null;
  run(40, () => { if (!cut && A.debug.phase === 'play' && A.debug.t > 1) { R.endSpotlight(); cut = { phase: A.debug.phase, up: A.scene.ship.position.y }; } });
  out.cut = { ...cut, phaseLater: A.debug.phase, holds: !!R.spotlight()?.holds };
  answer();
  run(3);
  out.freed = { cast: S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'ambition').length, clock: !R.spotlight(), told: told.splice(0) };

  // Answered before the scene got going: nothing plays.
  run(25);
  reach('growth');
  answer();
  run(5);
  out.early = { phase: A.debug.phase, told: told.splice(0) };

  // A scene that shows three people somewhere else, first of all the two it is about.
  run(25);
  const { ROCKET_PLACES } = await at('src/render/ambition-rocket.js'), about = S.staff.filter((p) => !p.founder && p.mood === 'ok' && !p.remote).slice(-2).map((p) => p.id).reverse();
  ROCKET_PLACES.extras = 3;
  reach('growth', about);
  let off = null;
  const seen = (list) => list.map((r) => r.char.root.visible);
  run(40, () => { if (!off && A.debug.phase === 'play' && A.debug.t > 1) off = { list: A.extras, during: seen(A.extras), cast: A.cast.map((c) => c.id) }; });
  answer();
  run(1);
  out.extras = { about, ids: off?.list.map((r) => r.id), during: off?.during, after: seen(off?.list ?? []), watching: off?.cast.filter((id) => off.list.some((r) => r.id === id)) };
  // With more places than there are people nobody is left to watch, but for as many as the scene can't do without.
  out.spare = {};
  for (const least of [0, 2]) {
    run(25);
    Object.assign(ROCKET_PLACES, { extras: 99, least });
    reach('growth', about);
    let all = null;
    run(40, () => { if (!all && A.debug.phase === 'play') all = { watch: A.cast.length - 1, extras: A.extras.length }; });
    answer();
    run(1);
    out.spare[least] = all;
  }
  delete ROCKET_PLACES.least;
  ROCKET_PLACES.extras = 0;
  told.length = 0;

  // The treehouse has no prop beside it.
  await (await at('src/render/models.js')).loadModels(ambitionModels({ ambition: { id: 'people' } }));
  run(25);
  reach('people');
  out.tree = { heads: 0 };
  run(40, () => { out.tree.heads = Math.max(out.tree.heads, A.scene?.heads?.length ?? 0); });
  out.tree.phase = A.debug.phase;
  answer();
  run(1);
  out.tree.told = told.splice(0);

  // A question comes up while it looks for its shot: nobody sets off until it is answered.
  run(25);
  reach('growth');
  const setOff = () => S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'ambition').length;
  for (let i = 0; i < 90 && !A.debug.searching; i++) run(1 / 30);
  out.asked = { searching: A.debug.searching, most: 0 };
  S.pendingDecision = { id: 'x', options: [] };
  run(4, () => { out.asked.most = Math.max(out.asked.most, setOff()); });
  S.pendingDecision = null;
  run(2, () => { out.asked.later = Math.max(out.asked.later ?? 0, setOff()); });
  // Answered while they walk over, with the piece ready for the scene: it is put back.
  for (let i = 0; i < 90 && !furniture().waits; i++) run(1 / 30);
  out.left = { phase: A.debug.phase, waited: furniture().waits };
  answer();
  run(3);
  out.left.waits = furniture().waits;
  run(22);
  out.left.after = furniture();
  told.splice(0);

  // The piece is sent away while the scene plays: the ending opens, and everybody is free again.
  run(25);
  reach('growth');
  let gone = false;
  run(40, () => { if (!gone && A.debug.phase === 'play' && A.debug.t > 1) { gone = true; S.office.placed = S.office.placed.filter((p) => p.itemId !== PIECE); } });
  out.gone = { gone, phase: A.debug.phase, cast: S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'ambition').length, clock: !R.spotlight(), told: told.splice(0) };
  answer();

  // Plants all round the piece, further out than anybody would stand, desks or not: there is room for the scene,
  // and no way in.
  const tiles = pieceTiles(R), { W, D } = R.office.current.L, before = S.office.placed;
  S.office.placed = [...before, { id: 'piece2', itemId: PIECE, level: 1, rot: 0, ...tiles }];
  run(25);
  const fence = [];
  for (let x = tiles.x - 4; x <= tiles.x + 5; x++) for (let y = tiles.y - 4; y <= tiles.y + 5; y++) {
    const edge = x === tiles.x - 4 || x === tiles.x + 5 || y === tiles.y - 4 || y === tiles.y + 5;
    if (edge && x >= 0 && y >= 0 && x < W && y < D) fence.push({ id: 'fence' + x + '_' + y, itemId: 'plant', level: 1, rot: 0, x, y });
  }
  const open = S.office.placed;
  S.office.placed = [...open, ...fence];
  run(3);
  reach('growth');
  let cast = 0;
  run(12, () => { cast = Math.max(cast, A.cast.length); });
  out.fenced = { fence: fence.length, called: cast, phase: A.debug.phase, cast: S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'ambition').length, told: told.splice(0) };
  answer();

  // The treehouse seen from above: the founder jumps into it in plain sight, and the others leave their desks
  // one by one. Then the same, pressed away half way through the jump.
  S.office.placed = open;
  const { TREE_BEATS } = await at('src/render/ambition-beats.js'), bodyOf = (id) => { let root = null; R.scene.traverse((o) => { if (o.userData.staffId === id) root = o.parent; }); return root; };
  const swoops = (on) => window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: on } }));
  swoops(false);
  const above = [];
  for (const press of [false, true]) {
    run(25);
    reach('people');
    const o = { filmed: null, right: null, high: 0, step: 0, jumped: false, gone: null, early: 0, most: 0 }, bodies = new Map(S.staff.map((p) => [p.id, bodyOf(p.id)]).filter(([, b]) => b?.visible));
    let last = null, star = null, stood = null, hidden = 0;
    run(40, () => {
      const d = A.debug;
      if (d.phase !== 'play') return;
      star ??= A.cast.find((c) => c.role === 'star').id;
      const b = bodies.get(star), { x, y, z } = b.position;
      stood ??= { x, z };
      Object.assign(o, { filmed: d.filmed, right: d.right });
      if (b.visible && last) { o.high = Math.max(o.high, y); o.step = Math.max(o.step, Math.hypot(x - last.x, y - last.y, z - last.z)); }
      if (!b.visible) o.gone ??= { t: d.t, side: last && Math.hypot(last.x - R.ambition.debug.home.x, last.z - R.ambition.debug.home.z) };
      last = { x, y, z };
      const away = A.extras.filter((r) => !r.char.root.visible).length;
      if (d.t < 1.4) o.early = Math.max(o.early, away);
      if (d.t < TREE_BEATS.creak - 0.05) o.most = Math.max(o.most, away - hidden);
      hidden = away;
      if (press && d.t > TREE_BEATS.leap + 0.3 && !o.jumped) { o.jumped = y > 0.5; R.endSpotlight(); o.after = { phase: A.debug.phase, founder: b.visible }; }
    });
    answer();
    run(0.1);
    const b = bodies.get(star);
    o.back = { all: [...bodies.values()].every((r) => r.visible), y: +b.position.y.toFixed(3), size: +b.scale.x.toFixed(3), off: Math.hypot(b.position.x - stood.x, b.position.z - stood.z) };
    above.push(o);
  }
  swoops(true);
  out.above = above;
  told.splice(0);

  // Nobody is left to look out of the treehouse: nobody from the start, or the only one leaves while the founder
  // walks over.
  const all = S.staff;
  out.nobody = [];
  for (const with_ of [1, 2]) {
    S.staff = all.slice(0, with_);
    run(25);
    reach('people');
    let met = false;
    run(30, () => { if (with_ === 2 && A.debug.phase === 'meet' && !met) { met = true; S.staff[1].mood = 'away'; } });
    out.nobody.push({ met, phase: A.debug.phase, told: told.splice(0) });
    answer();
  }
  all[1].mood = 'ok';
  S.staff = all;

  // Two people are too few for the button and somebody to watch.
  S.staff = S.staff.slice(0, 2);
  run(25);
  reach('growth');
  run(0.1);
  out.few = { phase: A.debug.phase, told: told.splice(0) };
  console.log('OUT ' + JSON.stringify(out));
  process.exit(0);
  `;
}

describe('the marks over heads and the closing scene', () => {
  let out;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('OUT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    out = JSON.parse(line.slice(4));
  }, 180000);
  it('are there until the scene begins, gone until the ending is answered, and back after it', () => {
    expect(out.before).toBe(true);
    expect(out.phases).toEqual({ meet: [true], play: [false], settled: [false] });
    expect(out.after).toEqual({ mark: true, phase: null });
  });
  it('sees everybody set off one a frame', () => {
    expect(out.setOff.most).toBe(1);
    expect(out.setOff.all).toBeGreaterThanOrEqual(3);
  });
  it('calls nobody while a question is open, and plays once it is answered', () => {
    expect(out.asked).toMatchObject({ searching: true, most: 0 });
    expect(out.asked.later).toBeGreaterThanOrEqual(3);
  });
  it('are gone behind an ending that has no scene', () => {
    expect(out.loaded).toEqual({ mark: false, phase: null });
    expect(out.loadedAnswered).toBe(true);
    expect(out.none).toEqual({ mark: false, phase: null });
  });
  it('tells the interface when the scene starts, when its ending may open and when it is over', () => {
    expect(out.toldNone).toEqual(['settled nothing', 'settled growth']);
    expect(out.told).toEqual(['start growth', 'settled growth', 'end growth']);
    expect(out.early).toEqual({ phase: null, told: [] });
  });
  it("opens the office's piece for the scene, puts it back, and ends when the piece goes away", () => {
    expect([out.open, out.closed]).toEqual([true, true]);
    expect(out.gone).toEqual({ gone: true, phase: null, cast: 0, clock: true, told: ['start growth', 'settled growth', 'end growth'] });
  });
  it('plays a scene that has no prop', () => {
    expect(out.tree).toEqual({ heads: 10, phase: 'settled', told: ['start people', 'settled people', 'end people'] });
  });
  it('shows how the founder gets into the treehouse when it is seen from above, in the middle of a phone', () => {
    const [o] = out.above;
    expect(o).toMatchObject({ filmed: false, right: 0 });
    expect(o.high, 'over the roof').toBeGreaterThan(2.5);
    expect(o.step, 'metres in one frame').toBeLessThan(0.5);
    expect(o.gone.side, 'metres from the trunk when they are out of sight').toBeLessThan(0.3);
  });
  it('takes people away from their desks one by one, as they turn up in the house', () => {
    expect(out.above[0]).toMatchObject({ early: 0, most: 1 });
  });
  it('has everybody back on the floor, also when it is pressed away in the middle of the jump', () => {
    expect(out.above[1]).toMatchObject({ jumped: true, after: { phase: 'settled', founder: false } });
    for (const { back } of out.above) { expect(back).toMatchObject({ all: true, y: 0, size: 1 }); expect(back.off).toBeLessThan(0.4); }
  });
  it('opens the ending without the treehouse when nobody is left to look out of it', () => {
    expect(out.nobody).toEqual([{ met: false, phase: null, told: ['settled people'] }, { met: true, phase: null, told: ['settled people'] }]);
  });
  it('has the people it is about first among its extras, out of sight while it plays, and back after it', () => {
    const { about, ids, during, after, watching } = out.extras;
    expect(about.length).toBe(2);
    expect(ids.length).toBe(3);
    expect(ids.slice(0, 2)).toEqual(about);
    expect(watching).toEqual([]);
    expect([during, after]).toEqual([[false, false, false], [true, true, true]]);
  });
  it('opens the ending without a scene when nobody can get to the piece, and lets them go again', () => {
    expect(out.fenced).toEqual({ fence: expect.any(Number), called: expect.any(Number), phase: null, cast: 0, told: ['settled growth'] });
    expect(out.fenced.called).toBeGreaterThan(2);
  });
  it('opens the ending at once when the company has too few people', () => {
    expect(out.few).toEqual({ phase: null, told: ['settled growth'] });
  });
  it('sends people to watch only when they are left over from its extras', () => {
    expect(out.spare[0].watch).toBe(0);
    expect(out.spare[0].extras).toBeGreaterThan(5);
    expect(out.spare[2].watch).toBe(2);
  });
  it('has the piece ready before the scene begins, so that the first frame only shows it and the furniture stays merged', () => {
    expect(out.meet).toEqual({ merged: true, piece: false, waits: true });
    expect(out.begins).toEqual({ merged: true, piece: false, waits: false });
    expect(out.back).toEqual({ merged: true, piece: true, waits: false });
  });
  it('puts the piece back when the ending is answered while they walk over', () => {
    expect(out.left).toEqual({ phase: 'meet', waited: true, waits: false, after: { merged: true, piece: true, waits: false } });
  });
  it('goes to the last picture when it is pressed away, and frees everybody and the clock once it is answered', () => {
    expect(out.cut).toEqual({ phase: 'settled', up: 0, phaseLater: 'settled', holds: true });
    expect(out.freed).toEqual({ cast: 0, clock: true, told: ['start growth', 'settled growth', 'end growth'] });
  });
});
