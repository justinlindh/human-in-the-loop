import { describe, it, expect } from 'vitest';
import { checkingCost, oversightRequired, weeklyCosts } from '../../src/sim/index.js';
import { automationWeeklyCost, agentSpend } from '../../src/sim/economy.js';
import { B } from '../../src/sim/balance.js';
import { MODELS } from '../../src/data/models.js';
import { game, addStaff } from './helpers.js';

const plainCost = (s, fn) => MODELS[s.automation[fn].model].autoCost * B.autoCostMult * s.automation[fn].level;
// Support at full, which needs less than one person's hours, and one person on the job for each Rigor given.
function company(...rigors) {
  const s = game();
  s.automation.support.level = 1;
  for (const r of rigors) {
    const p = addStaff(s, 'engineer', 'mid', { traits: [], level: B.levelOutput.par, meaning: 60, assignment: { type: 'oversight', targetId: null } });
    p.skills.reliability = r;
  }
  return s;
}
const share = (s) => automationWeeklyCost(s, 'support') / plainCost(s, 'support');

describe('who checks the agents decides what they cost', () => {
  it.each([[90, 0.8], [70, 1], [50, 1.2]])('Rigor %i with all the work covered costs %f of the usual price', (rigor, want) => {
    expect(share(company(rigor, rigor))).toBeCloseTo(want);
  });

  it('nobody checking costs 30% more', () => {
    expect(share(company())).toBeCloseTo(1.3);
  });

  it('takes the average Rigor of the people on the job', () => {
    expect(share(company(90, 50))).toBeCloseTo(1);
  });

  it('putting anybody on an empty checking job never raises the cost', () => {
    for (const level of [0.25, 1]) for (let rigor = 0; rigor <= 100; rigor += 5) {
      const before = company(), after = company(rigor);
      for (const s of [before, after]) for (const fn of Object.keys(s.automation)) s.automation[fn].level = level;
      const [was, is] = [before, after].map((s) => weeklyCosts(s).automation);
      expect(is, `Rigor ${rigor}, automation at ${level}`).toBeLessThanOrEqual(was + 1e-9);
      if (rigor <= 40) expect(is).toBeCloseTo(was);
      else expect(is).toBeLessThan(was);
    }
  });

  it('a weak checker counts as Rigor 40 beside a good one, not less', () => {
    expect(share(company(90, 10))).toBeCloseTo(share(company(90, 40)));
    expect(share(company(90, 10))).toBeCloseTo(1.05);
  });

  it('work that nobody gets round to checking counts as Rigor 40', () => {
    const s = company(90);
    for (const fn of Object.keys(s.automation)) s.automation[fn].level = 1;
    s.modifiers.push({ key: 'oversight', value: 0, untilWeek: s.week + 9 });
    const need = oversightRequired(s);
    const m = s.modifiers[0];
    // Half the needed hours, whatever one person gives.
    const given = B.oversightHoursPerPerson * (1 + B.jobSkill.slope * (90 - B.jobSkill.par) / 100);
    m.value = need / 2 / given - 1;
    const half = share(s);
    expect(half).toBeGreaterThan(0.8);
    expect(half).toBeLessThan(1.3);
    m.value = -1;
    expect(share(s)).toBeCloseTo(1.3);
  });

  it('someone away checks nothing', () => {
    const s = company(90);
    s.staff.at(-1).mood = 'away';
    expect(share(s)).toBeCloseTo(1.3);
  });

  it('spare hours save nothing more', () => {
    expect(share(company(90, 90, 90, 90))).toBeCloseTo(share(company(90, 90)));
  });

  it('the week is charged the same total as the functions add up to, and a bill for agent work follows it', () => {
    const s = company(50, 50);
    s.automation.engineering.level = 0.25;
    const total = automationWeeklyCost(s, 'support') + automationWeeklyCost(s, 'engineering');
    expect(weeklyCosts(s).automation).toBeCloseTo(total);
    expect(agentSpend(s, 100)).toBe(Math.round(Math.max(B.agentSpendFloor, total) * 100 / 1000) * 1000);
  });
});

describe('checkingCost, the dollars a week for the automation panel', () => {
  it('is below zero when checking saves money and above when it costs', () => {
    const saves = company(90, 90), extra = company();
    expect(checkingCost(saves)).toBeCloseTo(-0.2 * plainCost(saves, 'support'));
    expect(checkingCost(extra)).toBeCloseTo(0.3 * plainCost(extra, 'support'));
    expect(checkingCost(company(70, 70))).toBeCloseTo(0);
  });

  it('is what the week costs over the plain price', () => {
    const s = company(85);
    expect(checkingCost(s)).toBeCloseTo(weeklyCosts(s).automation - plainCost(s, 'support'));
  });

  it('is exactly zero with no automation, with or without someone on the job', () => {
    for (const s of [company(), company(90)]) {
      s.automation.support.level = 0;
      expect(checkingCost(s)).toBe(0);
      expect(weeklyCosts(s).automation).toBe(0);
    }
  });
});
