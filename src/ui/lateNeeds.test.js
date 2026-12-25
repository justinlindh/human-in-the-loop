import { describe, it, expect, afterEach } from 'vitest';
import { needList, idleStaff } from './needs.js';
import { game } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';

const was = B.pace?.enabled;
afterEach(() => { if (B.pace) B.pace.enabled = was; });

function company(paced = true) {
  B.pace ??= {};
  B.pace.enabled = paced;
  const s = game(1);
  s.products = [];
  s.projects = [];
  s.cash = 1e7;
  for (const p of s.staff) { p.assignment = { type: 'maintenance', targetId: null }; p.mood = 'ok'; }
  return s;
}
const idle = (p) => { p.assignment = { type: 'idle' }; };
const busy = (p) => { p.assignment = { type: 'maintenance', targetId: null }; };
const row = (s) => needList(s).find((r) => r.key === 'idle');
const next = (s) => { s.week += 1; return row(s); };

describe('the rows the office mostly fixes, with the paced weeks on', () => {
  it('shows one only when the same person had the trouble at the week before', () => {
    const s = company();
    const [a, b] = s.staff;
    idle(a);
    expect(row(s)).toBeUndefined();
    busy(a); idle(b);
    expect(next(s)).toBeUndefined();
    expect(next(s).leave).toEqual([`idle:${b.id}`]);
  });

  it('counts only those who were there last week, and starts again after it is solved', () => {
    const s = company();
    const [a, b] = s.staff;
    idle(a);
    row(s);
    idle(b);
    expect(next(s).leave).toEqual([`idle:${a.id}`]);
    busy(a);
    expect(row(s)).toBeUndefined();
    idle(a);
    expect(row(s)).toBeUndefined();
    expect(next(s).leave).toEqual([`idle:${b.id}`]);
  });

  it('shows at once with the switch off', () => {
    const s = company(false);
    idle(s.staff[0]);
    expect(idleStaff(s).length).toBe(1);
    expect(row(s).leave).toEqual([`idle:${s.staff[0].id}`]);
  });
});
