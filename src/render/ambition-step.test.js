import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { STEP, cheerers, facing, shown } from './ambition-step.js';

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

// The moment on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const { setupAmbitionStep } = await at('src/render/checks.js');
  const S = made ?? state, out = {}, told = [];
  window.addEventListener('hitl:ambitionStep', (e) => told.push(e.detail));
  const cast = () => R.moments.active.filter(([, m]) => m === 'ambition_step').map(([id]) => id);
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); note?.(i / 30); } };
  const step = (stage, id = 'craft') => R.handleEvents([{ type: 'ambitionStep', id, step: stage - 1, stage, name: 'x', paid: 0 }], S);
  run(8);

  // Reached before there is a piece: nobody cheers.
  step(1);
  run(1);
  out.none = { told: told.length, cast: cast().length };

  await setupAmbitionStep(R, S, { id: 'craft', stage: 1 });
  const seen = new Set(), beats = new Set(), walked = new Set(), looks = {};
  let spotlight = false, first = null, last = 0;
  run(8, (t) => {
    for (const id of cast()) {
      const beat = R.moments.staging(id)?.beat;
      seen.add(id); beats.add(beat); first ??= t; last = t;
      if (beat === 'walk') walked.add(id);
      if (beat === 'look' && walked.has(id)) looks[id] = (looks[id] ?? 0) + 1 / 30;
    }
    spotlight ||= !!R.spotlight();
  });
  const looked = Math.max(0, ...Object.values(looks));
  out.first = { told: told.splice(0), cast: seen.size, beats: [...beats], looked, spotlight, first, last };
  out.back = [...seen].every((id) => !R.walkOf(id)?.temp);

  // Two steps in one week are one cheer, for the later.
  R.handleEvents([{ type: 'ambitionStep', id: 'craft', step: 0, stage: 1 }, { type: 'ambitionStep', id: 'craft', step: 1, stage: 2 }], S);
  run(8);
  out.two = told.splice(0).map((d) => d.stage);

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
    expect(out.first.told).toEqual([{ id: 'craft', stage: 1, seconds: STEP.after + STEP.look + STEP.cheer }]);
    expect(out.back).toBe(true);
  });
  it('is nothing without a piece in the office', () => expect(out.none).toEqual({ told: 0, cast: 0 }));
  it('is one cheer for two steps in a week, and none beside the last step', () => {
    expect(out.two).toEqual([2]);
    expect(out.done).toBe(0);
  });
  it('waits while a question is open, but not for long', () => {
    expect(out.held).toBe(0);
    expect(out.after).toBe(1);
    expect(out.late).toBe(0);
  });
});
