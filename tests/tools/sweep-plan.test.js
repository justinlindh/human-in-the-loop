import { describe, it, expect } from 'vitest';
import { judge, mentions, planReplay, reportRows } from '../../blender/checks/sweep-plan.js';

describe('report rows', () => {
  const rows = [
    { key: 'added', value: 0.1, states: ['mock:hq'], crop: 'data:x' },
    { key: 'deeper', value: 0.2, states: ['mock:hq'] },
    { key: 'seeded', value: 0.1, states: ['seed:1:w5', 'event:printer_jam:s1'] },
    { key: 'known', value: 0.1, states: ['mock:hq'] },
  ];
  const ref = [{ key: 'deeper', worst: 0.1 }, { key: 'known', worst: 0.1 }];
  const statuses = (strict) => reportRows(rows, judge(rows, ref, strict)).map((r) => r.status);

  it('marks new, worse, advisory and accepted rows', () => {
    expect(statuses(false)).toEqual(['new', 'new', 'advisory', 'baseline']);
  });
  it('fails a seed-only row in a strict run', () => {
    expect(statuses(true)).toEqual(['new', 'new', 'new', 'baseline']);
  });
  it('leaves the crop out and names the owner', () => {
    const [first] = reportRows(rows, judge(rows, ref, false));
    expect(first).toEqual({ key: 'added', value: 0.1, states: ['mock:hq'], status: 'new', owner: 'art' });
  });
});

describe('sweep scoping', () => {
  it('matches an item id as a whole token', () => {
    expect(mentions('noc', 'noc/pal_plastic_charcoal', 'desk/pal_wood')).toBe(true);
    expect(mentions('noc', 'person', 'noc#4[frame]')).toBe(true);
    expect(mentions('noc', 'person', 'noc_l2#4[frame]')).toBe(false);
    expect(mentions('desk', 'standing_desk/pal_wood', 'person')).toBe(false);
    expect(mentions('desk', 'desk/pal_wood', 'person')).toBe(true);
    expect(mentions('noc', 'a', 'b', 'noc L3 reaches 0.05 m past its footprint')).toBe(true);
    expect(mentions('noc', 'snocone/x', 'desk/y')).toBe(false);
    expect(mentions('noc', 'bookshelf', 'person/walking_head', null)).toBe(false);
  });
});

describe('planReplay', () => {
  const report = {
    windows: [{ state: 'event:printer_jam:s3balancedw40', query: 'printer_jam --choice 0' }],
    violations: [
      { key: 'a', state: 'seed:1:w263', states: ['seed:1:w263', 'seed:1:w300', 'seed:2:w12'] },
      { key: 'b', state: 'mock:floor', states: ['mock:floor', 'moment:pet:dog'] },
      { key: 'c', state: 'event:printer_jam:s3balancedw40', states: ['event:printer_jam:s3balancedw40'] },
      { key: 'd', state: 'weird', states: ['weird'] },
    ],
  };
  it('collects weeks per seed, mocks, indexed moments and what it cannot re-check', () => {
    const p = planReplay(report);
    expect(p.seeds).toEqual({ 1: [263, 300], 2: [12] });
    expect(p.mocks).toEqual(['floor']);
    expect(p.events).toEqual(['printer_jam --choice 0']);
    expect(p.skipped).toEqual(['weird']);
  });
  it('narrows to the named states', () => {
    const p = planReplay(report, ['seed:1:w300', 'mock:floor']);
    expect(p.seeds).toEqual({ 1: [300] });
    expect(p.mocks).toEqual(['floor']);
    expect(p.events).toEqual([]);
    expect(planReplay(report, ['seed:9:w1']).seeds).toEqual({});
  });
});
