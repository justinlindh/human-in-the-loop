import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { createVisits, juniorOf, VISIT } from './mentoring.js';

const person = (id, over = {}) => ({ id, mood: 'ok', remote: false, menteeId: null, assignment: { type: 'project', targetId: 'p1' }, ...over });
const mentor = person('s4', { menteeId: 's9' }), junior = person('s9');

// Plays a pair for some seconds; the mentor takes `walk` seconds to get there. Returns when each visit was on.
function play(seconds, { m = mentor, j = junior, walk = 8, free, visits = createVisits() } = {}) {
  const spans = [];
  let on = null;
  for (let t = 0; t < seconds; t += 0.5) {
    const who = visits.with(m, [m, j], t, false, free);
    if (who && !on) spans.push(on = { from: t, to: t });
    if (who) { on.to = t; if (t - on.from >= walk) visits.arrived(m.id, t); } else on = null;
  }
  return spans;
}

describe('mentors at their junior\'s desk', () => {
  it('come over beside their own job, stay a while after the walk, and leave time between visits', () => {
    const [a, b] = play(300);
    expect(a.from).toBeLessThanOrEqual(VISIT.gap);
    expect(Math.abs(a.to - a.from - 8 - VISIT.stay)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.from - a.to - VISIT.gap)).toBeLessThanOrEqual(1);
  });

  it('give up a visit they cannot reach', () => {
    const [a] = play(300, { walk: 1000 });
    expect(Math.abs(a.to - a.from - VISIT.giveUp)).toBeLessThanOrEqual(1);
  });

  it('wait to come over until both are free, and neither is off for a break meanwhile', () => {
    let free = false;
    const visits = createVisits();
    expect(play(200, { free: () => free, visits })).toEqual([]);
    free = true;
    expect(visits.with(mentor, [mentor, junior], 200, false, () => free)).toBe(junior);
    expect(['s4', 's9', 's1'].map((id) => visits.meeting(id, 201))).toEqual([true, true, false]);
    expect(visits.meeting('s9', 200 + VISIT.giveUp + VISIT.stay)).toBe(false);
  });

  it('take turns in an office with many pairs', () => {
    const starts = Array.from({ length: 12 }, (_, i) => play(70, { m: person(`s${i + 1}`, { menteeId: 's99' }), j: person('s99') })[0].from);
    for (let t = 0; t < VISIT.gap; t += 10) expect(starts.filter((s) => s >= t && s < t + 10).length).toBeLessThan(6);
  });

  it('stay at their own place while either is out, burnt out, or the junior works away from their desk', () => {
    const none = [
      [mentor, { ...junior, mood: 'away' }], [mentor, { ...junior, remote: true }],
      [mentor, { ...junior, assignment: { type: 'hardProblem' } }], [mentor, { ...junior, assignment: { type: 'sabbatical' } }],
      [{ ...mentor, mood: 'away' }, junior], [{ ...mentor, mood: 'burnout' }, junior], [{ ...mentor, remote: true }, junior],
      [{ ...mentor, menteeId: null }, junior], [{ ...mentor, menteeId: 'gone' }, junior],
    ];
    for (const [m, j] of none) { expect(juniorOf(m, [m, j])).toBe(null); expect(play(200, { m, j })).toEqual([]); }
  });

  it('on the security crew stay at their posts during an alert', () => {
    const m = { ...mentor, assignment: { type: 'security' } };
    expect(juniorOf(m, [m, junior], true)).toBe(null);
    expect(juniorOf(m, [m, junior], false)).toBe(junior);
  });

  it('stand there all the time when mentoring is their whole job', () => {
    const m = person('s4', { menteeId: undefined, assignment: { type: 'mentor', targetId: 's9' } });
    expect(play(300, { m })).toEqual([{ from: 0, to: 299.5 }]);
    expect(play(300, { m, j: { ...junior, mood: 'away' } })).toEqual([]);
  });

  // The whole renderer on the studio engine, in a process of its own.
  it('get there in a real office, wait for a junior who is up, and the junior turns round to them', () => {
    const ROOT = resolve(__dirname, '../..');
    const body = `
      const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
      const { createRuntime } = await at('scripts/studio/runtime.mjs');
      const { createGame } = await at('src/sim/index.js');
      const S = createGame({ seed: 7 }), [m, j] = S.staff;
      const transform = (f, s) => (f.endsWith('/render/sync.js') ? s.replace('const recs = new Map();', 'const recs = globalThis.recs = new Map();') : s);
      const { R, clock } = await createRuntime({ state: S, quality: 'medium', transform });
      m.menteeId = j.id;
      const out = { apart: Infinity, turn: 0, waited: false, early: false, heart: false, back: false };
      let up = false;
      for (let i = 0; i < 100 * 30 && !out.back; i++) {
        clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30);
        const a = recs.get(m.id), b = recs.get(j.id);
        if (a.goal.mentoring && !up) { up = true; b.temp = { anim: 'idle', t: 15, keepPos: true }; }
        const there = a.goal.mentoring && !a.path.length;
        if (there && b.temp) { out.waited = true; out.early ||= a.char.emote === 'heart'; }
        if (there && !b.temp) {
          out.apart = Math.min(out.apart, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
          out.turn = Math.max(out.turn, Math.abs(Math.atan2(Math.sin(b.yaw - b.goal.yaw), Math.cos(b.yaw - b.goal.yaw))));
          out.heart ||= a.char.emote === 'heart';
        } else if (out.heart) out.back = a.char.seated && !a.path.length;
      }
      console.log('RESULT ' + JSON.stringify(out));
      process.exit(0);`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', body], { encoding: 'utf8', timeout: 110000, env: { ...process.env, NODE_OPTIONS: '' } });
    const line = run.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(run.stderr.slice(-800) || run.stdout.slice(-400));
    const out = JSON.parse(line.slice(7));
    expect(out.apart).toBeLessThan(1.3);
    expect(out.turn).toBeGreaterThan(0.6);
    expect(out).toMatchObject({ waited: true, early: false, heart: true, back: true });
  }, 120000);
});
