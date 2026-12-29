// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { createGame } from '../../sim/state.js';
import { companySheet, fallenNumbers } from './companySheet.js';
import { TRENDS } from '../../data/trends.js';
import { trendEffects, trendName, trendSummary } from '../content.js';

it('says the market trend with its weeks left, and Fame once there is some', () => {
  const s = createGame({ seed: 11 });
  s.market = { ...s.market, trend: 'steady' };
  expect(companySheet(s).textContent).not.toMatch(/Fame|Market trend/);
  const id = Object.keys(TRENDS).find((k) => trendEffects(k).length);
  s.market = { ...s.market, trend: id, trendWeeksLeft: 7 };
  s.fame = 32;
  const text = companySheet(s).textContent;
  for (const part of ['Fame', '32 of 100', 'Market trend', trendName(id, s), '7 weeks left', trendSummary(id)]) expect(text).toContain(part);
});

it('names Fame campaigns only once one can be bought', () => {
  const s = createGame({ seed: 11 });
  s.fame = 32;
  s.unlocks = { ...s.unlocks, marketing: 0 };
  expect(companySheet(s).textContent).not.toContain('Fame campaigns');
  s.era = { ...s.era, id: 'consolidation' };
  s.officeStage = 0;
  expect(companySheet(s).textContent).not.toContain('Fame campaigns');
  s.officeStage = 2;
  expect(companySheet(s).textContent).toContain('Fame campaigns raise it');
});

it('names what has fallen lately, once it has been shown, and stays quiet over a low but steady number', () => {
  const s = createGame({ seed: 11 });
  const seen = new Set(['brand', 'ik']);
  s.week = 20;
  s.history = [{ week: 16, brand: 3, ik: 40 }];
  s.brand = 3;
  s.institutionalKnowledge = 36;
  expect(fallenNumbers(s, seen)).toEqual([]);
  s.history = [{ week: 16, brand: 12, ik: 44 }];
  expect(fallenNumbers(s, new Set())).toEqual([]);
  expect(fallenNumbers(s, seen)).toEqual(['Brand ▼9', 'Know-how ▼8']);
  expect(companySheet(s).textContent).toContain('3 of 100, down 9 in 4 weeks');
});

it('carries the numbers, what each effect does and what is still to pay', () => {
  const s = createGame({ seed: 11 });
  s.modifiers.push({ id: 'x1', key: 'churn', value: 0.2, untilWeek: s.week + 6, label: 'Offsite glow' });
  s.scheduled.push({ id: 'sch1', week: s.week + 4, kind: 'effects', payload: { note: 'Loan repayment', effects: { cash: -12000 } } });
  const text = companySheet(s).textContent;
  for (const part of ['Brand', 'Know-how', 'Income', 'Team', 'Offsite glow', '6 weeks left', 'Customers leaving +20%','Loan repayment', '$12K due in 4 weeks']) expect(text).toContain(part);
  expect(text).not.toContain('None right now');
});

it('lists only the figures the bar has introduced', () => {
  const s = createGame({ seed: 11 });
  const names = (seen) => [...companySheet(s, seen).querySelectorAll('.hud-cs-fig span')].map((e) => e.textContent);
  expect(names(new Set())).toEqual(['Team']);
  expect(names(new Set(['income', 'brand']))).toEqual(['Brand', 'Income', 'Team']);
});

it('says what a figure does when it is pressed', () => {
  const sheet = companySheet(createGame({ seed: 11 }));
  const key = sheet.querySelector('.hud-cs-fig');
  const says = key.nextElementSibling;
  expect(says.hidden).toBe(true);
  key.click();
  expect(says.hidden).toBe(false);
  expect(key.getAttribute('aria-expanded')).toBe('true');
  key.click();
  expect(says.hidden).toBe(true);
});
