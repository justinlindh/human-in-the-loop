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
  const phases = {}, note = () => { const p = A.debug.phase; if (p) (phases[p] ??= new Set()).add(mark.visible); };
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
  ROCKET_PLACES.extras = 0;
  told.length = 0;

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
  let called = 0;
  run(12, () => { called = Math.max(called, A.cast.length); });
  out.fenced = { fence: fence.length, called, phase: A.debug.phase, cast: S.staff.filter((p) => R.walkOf(p.id)?.temp?.moment === 'ambition').length, told: told.splice(0) };
  answer();

  // Two people are too few for the button and somebody to watch.
  S.office.placed = open;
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
  it('goes to the last picture when it is pressed away, and frees everybody and the clock once it is answered', () => {
    expect(out.cut).toEqual({ phase: 'settled', up: 0, phaseLater: 'settled', holds: true });
    expect(out.freed).toEqual({ cast: 0, clock: true, told: ['start growth', 'settled growth', 'end growth'] });
  });
});
