import { describe, it, expect } from 'vitest';
import { createGame } from '../sim/index.js';
import { worthOf, worthText } from './jobWorth.js';
import { needList } from './needs.js';
import { assignmentOptions } from './panels/common.js';

const company = (role, customers, job = 'maintenance') => {
  const s = createGame({ seed: 3 });
  for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
  s.staff.find((p) => p.role === role).assignment = { type: job, targetId: null };
  s.products = [{ id: 'p1', name: 'Ledger', customers, status: 'live', category: 'productivity', hype: 0, score: 5 }];
  s.ops.maintenanceShortfall = 1;
  return s;
};
const upkeepRow = (s) => needList(s).find((r) => r.key.startsWith('upkeep'));
const line = (s, type) => worthText(worthOf(s, type));

describe('how many are on a job and what one more would bring', () => {
  it('counts maintenance against what it needs, and says when more will not help', () => {
    expect(line(company('engineer', 400000), 'maintenance')).toMatch(/^1 of \d+ · 1 more: \+[\d.]+% covered$/);
    expect(line(company('engineer', 0), 'maintenance')).toBe("1 on it · More won't help");
  });
  it('says nothing for a job with no work, or one sim does not measure', () => {
    expect(worthOf(createGame({ seed: 3 }), 'support')).toBeNull();
    expect(worthOf(company('engineer', 1000), 'idle')).toBeNull();
    expect(worthText(null)).toBe('');
  });
  it('reads again once somebody is moved', () => {
    const s = company('engineer', 400000);
    const before = line(s, 'maintenance');
    s.staff.find((p) => p.role === 'engineer').assignment = { type: 'idle', targetId: null };
    expect(line(s, 'maintenance')).not.toBe(before);
  });
  it('is under the job where work is given out', () => {
    const s = company('engineer', 400000);
    const p = s.staff.find((x) => x.role === 'engineer');
    expect(assignmentOptions(s, p).find((o) => o.type === 'maintenance').sub).toMatch(/^Keeps products working · 1 of \d+/);
  });
  it('is in the line of the needs row itself', () => {
    expect(upkeepRow(company('designer', 0)).text).toBe('Maintenance needs an engineer');
    const s = company('engineer', 150000);
    expect(upkeepRow(s).text).toBe('Maintenance needs 1 more person');
    expect(upkeepRow(s).note).toContain('every customer or sold box');
  });
});
