import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROCKET_MODEL } from './ambition-pieces.js';

// The closing scene of what the company is for on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
// Without its model a piece has no scene to play.
const modelled = existsSync(resolve(ROOT, `public/models/${ROCKET_MODEL}.glb`));
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const { emoteMaterial } = await at('src/render/emotes.js');
  const S = made ?? state, A = R.ambition, out = {}, mark = emoteMaterial('sparkle');
  const told = [];
  window.addEventListener('hitl:ambitionScene', (e) => told.push(e.detail.phase + ' ' + e.detail.id));
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); note?.(); } };
  const closing = (id) => ({ id, line: 'x', staffIds: [], productId: null, canFail: false });
  const reach = (id) => {
    S.ambition = { id, stage: 3, steps: [], finished: [], paidSteps: [], closing: closing(id) };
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

  out.toldNone = told.splice(0);

  const phases = {}, note = () => { const p = A.debug.phase; if (p) (phases[p] ??= new Set()).add(mark.visible); };
  reach('growth');
  await new Promise((r) => setTimeout(r, 1500));   // its model loads
  for (let i = 0; i < 60 && A.debug.phase !== 'settled'; i++) { run(1, note); await new Promise((r) => setTimeout(r, 5)); }
  run(3, note);
  out.phases = Object.fromEntries(Object.entries(phases).map(([p, seen]) => [p, [...seen]]));
  answer();
  run(3);
  out.after = { mark: mark.visible, phase: A.debug.phase };
  out.told = told.splice(0);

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
  it.skipIf(!modelled)('are there until the scene begins, gone until the ending is answered, and back after it', () => {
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
    expect(out.toldNone).toEqual(['settled nothing']);
    if (modelled) expect(out.told).toEqual(['start growth', 'settled growth', 'end growth']);
    expect(out.early).toEqual({ phase: null, told: [] });
  });
  it.skipIf(!modelled)('goes to the last picture when it is pressed away, and frees everybody and the clock once it is answered', () => {
    expect(out.cut).toEqual({ phase: 'settled', up: 0, phaseLater: 'settled', holds: true });
    expect(out.freed).toEqual({ cast: 0, clock: true, told: ['start growth', 'settled growth', 'end growth'] });
  });
});
