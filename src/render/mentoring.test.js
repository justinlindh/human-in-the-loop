import { describe, it, expect } from 'vitest';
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
});
