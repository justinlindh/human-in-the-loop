// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { createGame } from '../../sim/state.js';
import { companySheet, lowNumbers } from './companySheet.js';

it('names what is low, once it has been shown', () => {
  const s = createGame({ seed: 11 });
  s.brand = 3;
  s.institutionalKnowledge = 31;
  expect(lowNumbers(s, new Set())).toEqual([]);
  expect(lowNumbers(s, new Set(['brand', 'ik']))).toEqual(['Brand 3', 'Know-how 31']);
  s.brand = 40;
  s.institutionalKnowledge = 60;
  expect(lowNumbers(s, new Set(['brand', 'ik']))).toEqual([]);
});

it('carries the numbers, what each effect does and what is still to pay', () => {
  const s = createGame({ seed: 11 });
  s.modifiers.push({ id: 'x1', key: 'churn', value: 0.2, untilWeek: s.week + 6, label: 'Offsite glow' });
  s.scheduled.push({ id: 'sch1', week: s.week + 4, kind: 'effects', payload: { note: 'Loan repayment', effects: { cash: -12000 } } });
  const text = companySheet(s).textContent;
  for (const part of ['Brand', 'Know-how', 'Income', 'Team', 'Offsite glow', '6 weeks left', 'How many customers leave.', 'Loan repayment', '$12K due in 4 weeks']) expect(text).toContain(part);
  expect(text).not.toContain('None right now');
});

it('says what a figure does when it is pressed', () => {
  const sheet = companySheet(createGame({ seed: 11 }));
  const key = sheet.querySelector('.nx-cs-fig');
  const says = key.nextElementSibling;
  expect(says.hidden).toBe(true);
  key.click();
  expect(says.hidden).toBe(false);
  expect(key.getAttribute('aria-expanded')).toBe('true');
  key.click();
  expect(says.hidden).toBe(true);
});
