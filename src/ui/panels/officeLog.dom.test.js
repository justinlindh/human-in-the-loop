// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { officeLogList, logParts, officeLogTitle } from './officeLog.js';
import { B } from '../../sim/balance.js';
import { createGame } from '../../sim/state.js';

const part = (over) => ({ key: 'cash', label: 'Cash', amount: -100, unit: 'cash', direction: 'down', vague: false, who: 'company', whoIds: [], weeks: null, inWeeks: 0, good: false, ...over });

it('adds up parts that land together and leaves out those that came to nothing', () => {
  const s = createGame({ seed: 3 });
  const out = logParts(s, [part(), part({ amount: -50 }), part({ key: 'brand', label: 'Brand', unit: 'points', amount: 0 })]);
  expect(out).toEqual([{ good: false, text: 'Cash -$150' }]);
});

it('counts the log until it is full, then says it holds only the latest', () => {
  expect(officeLogTitle(1)).toBe('The office decided 1 thing');
  expect(officeLogTitle(B.officeLog.kept - 1)).toBe(`The office decided ${B.officeLog.kept - 1} things`);
  expect(officeLogTitle(B.officeLog.kept)).toBe(`The last ${B.officeLog.kept} things the office decided`);
});

it('lists the newest first and links to a person only while they are here', () => {
  const s = createGame({ seed: 3 });
  const p = s.staff[0];
  s.officeLog = [
    { id: 'a', week: 1, by: 'office', how: 'settled', subjectId: 'gone', title: 'Old one', choice: 'Yes', parts: [] },
    { id: 'b', week: 2, by: 'ops', how: 'unanswered', subjectId: p.id, title: 'New one', choice: 'No', parts: [part()] },
  ];
  const open = vi.fn();
  const el = officeLogList({ open }, s);
  const cards = el.querySelectorAll('.ologentry');
  expect(cards[0].textContent).toContain('You left it. Ops chose: No');
  expect(cards[1].textContent).toContain('The office chose: Yes');
  expect(cards[1].querySelector('.olog-who')).toBeNull();
  cards[0].querySelector('.olog-who').click();
  expect(open).toHaveBeenCalledWith('staff', { staffId: p.id });
});
