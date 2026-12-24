// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { checkingLine, automationPanel } from './automation.js';
import { fullFunctionCost } from './models.js';
import { automationWeeklyCost } from '../../sim/economy.js';
import { createMockSim } from '../../dev/mockSim.js';

// A company with engineering on the agents, and the first `checkers` people checking them at the given Rigor.
function company(checkers, rigor) {
  const s = createMockSim({ scenario: 'hq' }).state;
  for (const fn of Object.keys(s.automation)) s.automation[fn].level = fn === 'engineering' ? 0.5 : 0;
  s.staff.forEach((p, i) => {
    p.mood = 'ok';
    p.assignment = { type: i < checkers ? 'oversight' : 'idle', targetId: null };
    p.skills.reliability = rigor;
  });
  return s;
}

describe('what checking the agents costs, in words', () => {
  it('says nothing without automation', () => {
    const s = company(2, 90);
    s.automation.engineering.level = 0;
    expect(automationWeeklyCost(s, 'engineering')).toBe(0);
    expect(checkingLine(s)).toBe(null);
  });

  it('warns when nobody is checking', () => {
    expect(checkingLine(company(0, 90))).toMatchObject({ good: false, text: expect.stringMatching(/^Nobody is checking: that adds \$/) });
  });

  it('counts good checking as a saving', () => {
    const s = company(100, 95);
    expect(checkingLine(s)).toMatchObject({ good: true, text: expect.stringMatching(/^Good checking saves \$/) });
  });

  it('prices a vendor with its checking while nothing is automated yet', () => {
    const s = company(0, 90);
    s.automation.engineering.level = 0;
    const model = s.automation.support.model;
    const quoted = fullFunctionCost(s, model);
    s.automation.support.level = 1;
    expect(quoted).toBeCloseTo(automationWeeklyCost(s, 'support'));
  });

  it('moves each function’s price with the total when somebody starts checking', () => {
    const s = company(0, 95);
    s.automation.support.level = 0.5;
    const panel = automationPanel({ getState: () => s, act: () => ({ ok: true }), sfx: () => {}, open: () => {} });
    const money = (el) => Number(el.textContent.replace(/[^0-9]/g, ''));
    const rows = () => [...panel.el.querySelectorAll('.autorow .ro')].filter((e) => /^\$[\d,]+\/wk$/.test(e.textContent)).map(money);
    const before = rows();
    for (const p of s.staff) p.assignment = { type: 'oversight', targetId: null };
    panel.update(s);
    const after = rows();
    expect(after.length).toBe(2);
    expect(after[0]).toBeLessThan(before[0]);
    expect(after[0]).toBe(Math.round(automationWeeklyCost(s, 'engineering')));
  });

  it('blames low Rigor when every hour is covered', () => {
    expect(checkingLine(company(100, 45)).text).toMatch(/^Low Rigor on checking adds \$/);
  });
});
