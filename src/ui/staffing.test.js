import { describe, it, expect } from 'vitest';
import { createGame } from '../sim/index.js';
import { staffingNote } from './staffing.js';
import { needList } from './needs.js';
import { assignmentOptions } from './panels/common.js';

const company = (role, customers, job = 'maintenance') => {
  const s = createGame({ seed: 3 });
  for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
  s.staff.find((p) => p.role === role).assignment = { type: job, targetId: null };
  s.products = [{ id: 'p1', name: 'Ledger', customers, status: 'live' }];
  s.ops.maintenanceShortfall = 1;
  return s;
};
const upkeepRow = (s) => needList(s, { full: true }).find((r) => r.key.startsWith('upkeep'));

describe('how many are on it and how many it needs', () => {
  it('counts maintenance, and says when it is enough', () => {
    expect(staffingNote(company('engineer', 400000), 'maintenance')).toMatch(/^1 of \d+$/);
    expect(staffingNote(company('engineer', 0), 'maintenance')).toBe('1 on it, enough');
    expect(staffingNote(company('designer', 0), 'maintenance')).toBe('1 on it, not enough');
  });
  it('does not say enough after somebody is taken off, before a week has run', () => {
    const s = company('engineer', 150000);
    s.ops.maintenanceShortfall = 0;
    expect(staffingNote(s, 'maintenance')).toMatch(/^1 of \d+$/);
    expect(upkeepRow(s)).toBeUndefined();
  });
  it('counts support with the share covered, and says customers are leaving while it is short', () => {
    expect(staffingNote(company('engineer', 400000, 'support'), 'support')).toMatch(/^1 of \d+, \d+% covered, customers are leaving$/);
    expect(staffingNote(company('engineer', 0, 'support'), 'support')).toBe('');
  });
  it('is under the job where work is given out', () => {
    const s = company('engineer', 400000);
    const p = s.staff.find((x) => x.role === 'engineer');
    expect(assignmentOptions(s, p).find((o) => o.type === 'maintenance').sub).toMatch(/^1 of \d+$/);
  });
  it('is in the line of the needs row itself', () => {
    expect(upkeepRow(company('designer', 0)).text).toBe('Maintenance needs an engineer');
    const s = company('engineer', 150000);
    expect(upkeepRow(s).text).toBe('Maintenance needs 1 more person');
    expect(upkeepRow(s).note).toContain('every customer or sold box');
  });
});
