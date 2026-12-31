import { describe, it, expect } from 'vitest';
import { pickLeads, sceneSize, sceneBeats, groupBeats, inOrder, FULL_GAP_S } from './training-beats.js';

const landed = (staffId, rises, more = {}) => ({ staffId, program: 'course', first: false, stats: rises.map((n) => ({ key: 'features', from: 40, to: 40 + n })), breakthrough: null, legend: false, promoted: null, ...more });

describe('who a training scene is about', () => {
  const most = landed('most', [4, 4]), senior = landed('senior', [1], { promoted: 'senior' }), idea = landed('idea', [1], { idea: { category: 'crm' } });
  const mid = landed('mid', [1], { promoted: 'mid' }), legend = landed('legend', [0], { legend: true }), big = landed('big', [1], { breakthrough: { traitId: 'x' } });
  it('leads with a breakthrough, then a legend, a new senior, a product idea, a promotion, and the most gained', () => {
    const order = [big, legend, senior, idea, mid, most, landed('a', [1])];
    order.forEach((e, i) => expect(pickLeads(order.slice(i).reverse())[0].lead).toBe(e));
  });

  it('names two more people and counts the rest', () => {
    const [p, ...none] = pickLeads([1, 5, 3, 2, 4].map((n) => landed(`s${n}`, [n])));
    expect(none).toEqual([]);
    expect([p.lead, ...p.others].map((e) => e.staffId)).toEqual(['s5', 's4', 's3']);
    expect(p.more).toBe(2);
  });

  it('gives every breakthrough and legend of the week a card of its own', () => {
    const second = landed('second', [2], { breakthrough: { traitId: 'y' } });
    expect(pickLeads([most, legend, big, senior, second])).toEqual([
      { lead: second, others: [senior, most], more: 0 }, { lead: big, others: [], more: 0 }, { lead: legend, others: [], more: 0 },
    ]);
  });

  it('keeps workshops apart from people who come back, on one card for all of them', () => {
    const shop = landed('a', [3], { program: 'workshop' }), course = landed('b', [1]);
    const made = ['c', 'd'].map((id) => landed(id, [1], { program: 'workshop', legend: true }));
    expect(pickLeads([shop])).toEqual([]);
    expect(pickLeads([shop, course])).toEqual([{ lead: course, others: [], more: 0 }]);
    expect(pickLeads([shop, course, ...made], { desk: true })).toEqual([{ lead: made[0], others: [made[1], shop], more: 0 }]);
  });
});

describe('several back from a big training', () => {
  it('has the biggest news last', () => {
    const [a, b, c] = [landed('a', [12]), landed('b', [10], { idea: { category: 'crm' } }), landed('c', [14])];
    expect(inOrder([a, b, c]).map((e) => e.staffId)).toEqual(['a', 'c', 'b']);
  });

  it('gives everybody a turn after the pause, then the news, then what it means', () => {
    for (const n of [2, 3, 4]) for (const extras of [0, 1, 2]) {
      const b = groupBeats(n, extras), order = [b.card, b.hush, ...b.turns, ...b.extras, b.means, b.close, b.end];
      expect(b.turns).toHaveLength(n);
      expect(b.extras).toHaveLength(extras);
      order.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(order[i]));
      expect(b.turns[0] - b.hush).toBeGreaterThan(0.8);
      for (let i = 1; i < n; i++) expect(b.turns[i] - b.turns[i - 1]).toBeGreaterThan(1.1);
      expect(b.close - b.turns.at(-1)).toBeGreaterThanOrEqual(3);
      expect(b.end).toBeLessThan(12.5);
    }
  });

  it('is filmed at any speed, or waits for the camera, and is seen from above when the player has films off', () => {
    const plain = landed('a', [10]);
    expect(sceneSize(plain, { must: true, sinceStaged: 0, speed: 4 })).toBe('full');
    expect(sceneSize(plain, { must: true, camera: false })).toBe('wait');
    expect(sceneSize(plain, { must: true, camera: false, films: false })).toBe('medium');
  });
});

describe('how big it is', () => {
  const plain = landed('a', [2]);
  it('plays in full for the first of a program, the first senior, or five minutes after the last scene', () => {
    expect(sceneSize(plain, { sinceStaged: FULL_GAP_S - 1 })).toBe('medium');
    expect(sceneSize(plain, { sinceStaged: FULL_GAP_S })).toBe('full');
    expect(sceneSize({ ...plain, first: true }, { sinceStaged: 0 })).toBe('full');
    expect(sceneSize(plain, { sinceStaged: 0, firstSenior: true })).toBe('full');
  });
  it('steps down to the small one at top speed or when the camera is busy', () => {
    expect(sceneSize({ ...plain, first: true }, { speed: 4 })).toBe('medium');
    expect(sceneSize({ ...plain, first: true }, { camera: false })).toBe('medium');
  });
  it('waits rather than shrink a breakthrough or a legend, and plays them at top speed', () => {
    for (const e of [{ ...plain, legend: true }, { ...plain, breakthrough: { skill: 'features', gain: 8 } }]) {
      expect(sceneSize(e, { sinceStaged: 0, speed: 4 })).toBe('full');
      expect(sceneSize(e, { camera: false })).toBe('wait');
    }
  });
  it('plays them small at once for a player who turned the camera moves off', () => {
    for (const e of [{ ...plain, legend: true }, { ...plain, breakthrough: { skill: 'features', gain: 8 } }]) {
      expect(sceneSize(e, { camera: false, films: false })).toBe('medium');
    }
  });
});

describe('when things happen', () => {
  it('keeps the pause before the first number, and the biggest number last after a longer gap', () => {
    const b = sceneBeats({ rows: 3 });
    expect(b.stats[0] - b.hush).toBeCloseTo(1.8, 5);
    expect(b.stats[2] - b.stats[1]).toBeGreaterThan(b.stats[1] - b.stats[0]);
    expect(b.end).toBeGreaterThan(8);
    expect(b.end).toBeLessThan(9);
  });
  it('is about five seconds when it is not a first', () => {
    const b = sceneBeats({ rows: 3, long: false });
    expect(b.end).toBeLessThan(5.7);
    expect(b.stats[0]).toBeGreaterThan(b.hush + 0.85);
  });
  it('keeps the numbers half a second apart, so every one is heard', () => {
    for (const rows of [2, 3, 4, 5]) for (const long of [true, false]) {
      const { stats } = sceneBeats({ rows, long, extra: true, others: true });
      stats.slice(1).forEach((t, i) => expect(t - stats[i]).toBeGreaterThanOrEqual(0.5));
    }
  });
  it('never runs past ten seconds, and keeps its beats in order', () => {
    for (const rows of [1, 2, 3, 4, 5, 6]) for (const long of [true, false]) for (const extra of [true, false]) for (const others of [true, false]) {
      const b = sceneBeats({ rows, long, extra, others });
      const order = [b.card, b.hush, ...b.stats, ...(extra ? [b.extra] : []), ...(others ? [b.others] : []), b.means, b.close, b.end];
      expect(order).toEqual([...order].sort((p, q) => p - q));
      expect(b.stats).toHaveLength(rows);
      expect(b.end).toBeLessThanOrEqual(10);
    }
  });
});
