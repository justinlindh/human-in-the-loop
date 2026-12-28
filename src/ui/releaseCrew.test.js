import { describe, expect, test } from 'vitest';
import { needList } from './needs.js';
import { breathing, breatherWeeks } from './releaseCrew.js';
import { game } from '../../tests/sim/helpers.js';

// Two founders and a hire, all idle; the founders shipped a product `ago` weeks ago.
function shipped(ago) {
  const s = game();
  const [a, b] = s.staff;
  s.staff.push({ ...a, id: 'x', name: 'Xan Other' });
  for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
  s.week = 20;
  s.products = [{ id: 'p1', name: 'Inboxly', killed: false, health: 90, customers: 10, launchedWeek: s.week - ago, model: null, migrationDueWeek: null }];
  s.flags.releaseCrew = { p1: [a.id, b.id] };
  s.flags.releasedWeek = { p1: s.week - ago };
  return { s, a, b };
}
const idleRows = (s, opts) => needList(s, opts).filter((r) => r.key === 'idle' || r.key.startsWith('crew:'));

describe('the crew of a launch', () => {
  test('is not said to be idle for the first weeks, others are', () => {
    const { s, a } = shipped(breatherWeeks() - 1);
    const rows = idleRows(s);
    expect(rows.map((r) => r.text)).toEqual(['Xan has nothing to do']);
    expect(breathing(s).has(a.id)).toBe(true);
  });

  test('then gets one row, which opens a new product with them', () => {
    const { s, a, b } = shipped(breatherWeeks());
    const [crew, other] = idleRows(s);
    expect(crew).toMatchObject({ text: 'The Inboxly team is free', verb: 'New product with them', go: ['build', { view: 'new', team: [a.id, b.id] }] });
    expect(crew.leave).toEqual([`idle:${a.id}`, `idle:${b.id}`]);
    expect(other.text).toBe('Xan has nothing to do');
    expect(breathing(s).size).toBe(0);
  });

  test('left alone, neither the row nor the single ones come', () => {
    const { s } = shipped(breatherWeeks());
    expect(idleRows(s, { left: (k) => k.startsWith('idle:') })).toEqual([]);
  });

  test('one person still free is named', () => {
    const { s, a, b } = shipped(breatherWeeks());
    b.role = 'engineer';
    b.assignment = { type: 'maintenance', targetId: null };
    const [row] = idleRows(s);
    expect(row.text).toBe(`${a.name.split(' ')[0]} is free after Inboxly`);
    // Whoever went to a standing job is still picked for the new product.
    expect(row.go[1].team).toEqual([a.id, b.id]);
    b.assignment = { type: 'project', targetId: 'j9' };
    expect(idleRows(s)[0].go[1].team).toEqual([a.id]);
  });

  test('somebody moved to other work is left out, and a retired product gets no row', () => {
    const { s, a, b } = shipped(breatherWeeks());
    b.assignment = { type: 'hardProblem', targetId: null };
    expect(idleRows(s)[0].go[1].team).toEqual([a.id]);
    s.products[0].killed = true;
    expect(idleRows(s).some((r) => r.key.startsWith('crew:'))).toBe(false);
  });
});
