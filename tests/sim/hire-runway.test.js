import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { dispatch, needsSignals, productCauses, runwayAfterHire } from '../../src/sim/index.js';
import { assertFinite, botTurn, runBot } from '../../src/sim/bots.js';
import { weeklyCosts, weeklyRevenue } from '../../src/sim/economy.js';
import { generateStaff } from '../../src/sim/staff.js';
import { game, addStaff, addProduct, snapshot } from './helpers.js';

const net = (s) => weeklyRevenue(s) - Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
// A company burning cash, with nobody listed to hire.
function burning(cash = 100000) {
  const s = game(1);
  s.products = [];
  s.projects = [];
  s.candidates = [];
  s.cash = cash;
  return s;
}
function candidate(s, role, seniority, salary) {
  const c = Object.assign(generateStaff(s, { role, seniority }), { salary, traits: [] });
  s.candidates.push(c);
  return c;
}
// What the Cash tile says once this person is really hired.
function hired(s, candidateId) {
  const t = structuredClone(s);
  expect(dispatch(t, { type: 'hire', candidateId })).toMatchObject({ ok: true });
  return needsSignals(t).runwayWeeks;
}

describe('runwayAfterHire', () => {
  it('gives the weeks the Cash tile shows once the person is hired, and changes nothing', () => {
    const s = burning();
    const c = candidate(s, 'engineer', 'mid', 1600);
    const before = snapshot(s);
    const out = runwayAfterHire(s, { job: 'maintenance', candidateId: c.id });
    expect(snapshot(s)).toBe(before);
    expect(out).toEqual({ weeks: hired(s, c.id), warn: out.weeks < 26, seniority: 'mid' });
    expect(out.weeks).toBeLessThan(needsSignals(s).runwayWeeks);
  });

  it('counts overhead, policies charged per person or on payroll, fame and payments already committed', () => {
    const s = burning(900000);
    s.officeStage = 2;
    while (s.staff.length <= B.overheadFreeHeadcount) addStaff(s, 'designer', 'mid');
    s.policies.top_pay = s.policies.office_upkeep = true;
    s.fame = 60;
    s.scheduled = [{ week: s.week + 6, kind: 'effects', payload: { effects: { cash: -200000 } } }];
    const c = candidate(s, 'support', 'senior', 2600);
    const alone = { ...s, staff: [...s.staff, c] };
    expect(net(s) - net(alone)).toBeCloseTo(2600 * 1.15 + B.overheadPerHead + 150, 6);
    s.office.placed = [];
    const t = structuredClone(s);
    const fee = c.salary * B.hireFeeWeeks * (1 - B.fameHireRelief * 0.6);
    t.staff.push(structuredClone(c));
    t.cash -= fee;
    expect(runwayAfterHire(s, { job: 'support', candidateId: c.id }).weeks).toBe(needsSignals(t).runwayWeeks);
  });

  it('warns under B.hireWarnWeeks and not at it', () => {
    expect(B.hireWarnWeeks).toBe(26);
    const s = burning();
    const c = candidate(s, 'engineer', 'junior', 900);
    const burn = 900 - net(s);
    s.cash = 900 * B.hireFeeWeeks + burn * 26;
    expect(runwayAfterHire(s, { job: 'maintenance', candidateId: c.id })).toEqual({ weeks: 26, warn: false, seniority: 'junior' });
    s.cash -= 1;
    expect(runwayAfterHire(s, { job: 'maintenance', candidateId: c.id })).toEqual({ weeks: 25, warn: true, seniority: 'junior' });
  });

  it('says 0 weeks when cash is below zero, or would be after the fee', () => {
    const s = burning(-1);
    candidate(s, 'engineer', 'mid', 1600);
    expect(runwayAfterHire(s, { job: 'maintenance' })).toEqual({ weeks: 0, warn: true, seniority: 'mid' });
    s.cash = 1600 * B.hireFeeWeeks - 1;
    addProduct(s, { mrr: 1e7 });
    expect(runwayAfterHire(s, { job: 'maintenance' })).toEqual({ weeks: 0, warn: true, seniority: 'mid' });
  });

  it('has no figure and no warning while cash would not run down', () => {
    const s = burning();
    candidate(s, 'engineer', 'mid', 1600);
    addProduct(s, { mrr: 1e7 });
    expect(runwayAfterHire(s, { job: 'maintenance' })).toEqual({ weeks: null, warn: false, seniority: 'mid' });
  });

  it('works it out for the cheapest listed person who can do the job', () => {
    const s = burning();
    candidate(s, 'designer', 'junior', 100);
    const support = candidate(s, 'support', 'junior', 900);
    const dear = candidate(s, 'engineer', 'senior', 2600);
    const cheap = candidate(s, 'engineer', 'mid', 1500);
    expect(runwayAfterHire(s, { job: 'maintenance' })).toEqual(runwayAfterHire(s, { job: 'maintenance', candidateId: cheap.id }));
    expect(runwayAfterHire(s, { job: 'support' })).toEqual(runwayAfterHire(s, { job: 'support', candidateId: support.id }));
    expect(runwayAfterHire(s, { job: 'maintenance', candidateId: dear.id }).seniority).toBe('senior');
  });

  it('uses a typical mid-level salary with nobody listed for the job', () => {
    const s = burning();
    candidate(s, 'designer', 'junior', 100);
    const none = ['maintenance', 'support'].map((job) => runwayAfterHire(s, { job }));
    const c = candidate(s, 'engineer', 'mid', B.salary.mid);
    const typical = { weeks: hired(s, c.id), warn: none[0].warn, seniority: 'mid' };
    expect(none).toEqual([typical, typical]);
  });

  it('works with nobody listed while automation is running', () => {
    const s = burning();
    s.automation.support = { level: 1, model: 'chatgbt' };
    const none = runwayAfterHire(s, { job: 'maintenance' });
    const c = candidate(s, 'engineer', 'mid', B.salary.mid);
    expect(none.weeks).toBe(hired(s, c.id));
  });

  it('stays finite and leaves the game alone through whole games of every kind of start', () => {
    for (const startEra of [undefined, 'preinternet', 'agents']) {
      runBot('recklessHumans', 3, 300, { founding: { startEra }, onWeek: (s) => {
        if (s.week % 13) return;
        const before = snapshot(s);
        for (const job of ['maintenance', 'support']) {
          for (const candidateId of [undefined, ...s.candidates.map((c) => c.id)]) {
            const out = runwayAfterHire(s, { job, candidateId });
            assertFinite(out);
            expect(out.warn).toBe(out.weeks !== null && out.weeks < B.hireWarnWeeks);
          }
        }
        expect(snapshot(s)).toBe(before);
      } });
    }
  });
});

describe('follower and the hiring warning', () => {
  // A sick product that needs an engineer, one listed, and no engineer on staff.
  function alone(cash) {
    const s = burning(cash);
    s.staff = [];
    addStaff(s, 'designer', 'mid', { founder: true, assignment: { type: 'idle', targetId: null } });
    const p = addProduct(s, { health: 20, baseHealth: 20, mrr: 100, customers: 20 });
    s.ops.maintenanceShortfall = 1;
    const c = candidate(s, 'engineer', 'mid', 1600);
    expect(productCauses(s, p.id).some((x) => x.fix === 'staff' && !x.helpers.length)).toBe(true);
    return { s, c };
  }
  const hires = (s, c) => s.staff.some((x) => x.id === c.id);

  it('skips a hire for a failing product when it carries the warning, unless the option is off', () => {
    const cash = 20000;
    const on = alone(cash);
    expect(runwayAfterHire(on.s, { job: 'maintenance' }).warn).toBe(true);
    botTurn('follower', on.s);
    expect(hires(on.s, on.c)).toBe(false);
    const off = alone(cash);
    botTurn('follower', off.s, { heedHireWarning: false });
    expect(hires(off.s, off.c)).toBe(true);
  });

  it('still hires when there is cash enough', () => {
    const { s, c } = alone(5e6);
    botTurn('follower', s);
    expect(hires(s, c)).toBe(true);
  });
});
