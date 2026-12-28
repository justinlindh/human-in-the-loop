import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { EVENTS } from '../../src/data/events.js';
import { customerPays, customerPrice, salesForce, upkeepHealth } from '../../src/sim/products.js';
import { exitMrr } from '../../src/sim/endgame.js';
import { weeklyCosts } from '../../src/sim/economy.js';
import { dotcomStep, dotcomWeek } from '../../src/sim/dotcom.js';
import { y2kStep } from '../../src/sim/y2k.js';
import { calendarDate, chapterStart } from '../../src/sim/util.js';
import { createGame } from '../../src/sim/index.js';
import { game, addProduct, makeCtx } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

function both(fn) {
  const on = fn();
  B.pace.enabled = false;
  const off = fn();
  B.pace.enabled = true;
  return { on, off };
}

describe('issue #3192: the values of the calmer pace', () => {
  it('customers pay less in every category, and the card that names the price says so', () => {
    const s = game(1);
    for (const id of Object.keys(CATEGORIES)) {
      const p = addProduct(s, { category: id });
      const pays = both(() => customerPays(p, salesForce(s)));
      expect(pays.on / pays.off, id).toBeCloseTo(B.pace.prices, 9);
      const said = both(() => customerPrice(s, id).pays);
      expect(said.on / said.off, id).toBeCloseTo(B.pace.prices, 1);
    }
  });

  it('the exit bars follow, in the starts that have one of their own', () => {
    for (const startEra of Object.keys(B.eraStarts)) {
      const s = { founding: startEra === 'classic' ? {} : { startEra } };
      const bar = both(() => exitMrr(s, 1e6));
      expect(bar.off, startEra).toBe(Math.round(1e6 * B.eraStarts[startEra].exitMrrMult));
      expect(bar.on, startEra).toBe(Math.round(1e6 * (B.pace.exitMrrMult[startEra] ?? B.eraStarts[startEra].exitMrrMult)));
    }
    expect(Object.keys(B.pace.exitMrrMult)).toEqual(['classic', 'chatgbt', 'agents', 'consolidation']);
  });

  it('covered maintenance repairs faster', () => {
    const s = game(1);
    expect(both(() => upkeepHealth(s, 0))).toEqual({ on: B.pace.healthRecovery, off: B.healthRecovery });
  });

  it('a founder runs out while the office still leaves them at work', () => {
    const s = game(1);
    const at = (meaning) => {
      s.staff.forEach((p) => { p.meaning = p.founder ? meaning : 0; });
      return both(() => EVENTS.founder_burnout.when(s));
    };
    const { speaksUpBelow, lowMeaning } = B.pace.chores;
    expect(speaksUpBelow).toBeGreaterThan(lowMeaning);
    expect(at(speaksUpBelow)).toEqual({ on: false, off: false });
    expect(at(speaksUpBelow - 1)).toEqual({ on: true, off: false });
    expect(at(40)).toEqual({ on: true, off: false });
    expect(at(39)).toEqual({ on: true, off: true });
    s.staff.forEach((p) => { p.mood = 'away'; });
    expect(at(39)).toEqual({ on: false, off: false });
  });

  it('the on-call question comes a quarter earlier', () => {
    const asked = () => {
      const s = createGame({ seed: 1, startEra: 'dotcom' });
      while (calendarDate(s).year <= B.y2k.year) {
        y2kStep(makeCtx(s));
        if (s.flags.y2k?.offered) return calendarDate(s).quarter;
        s.week++;
      }
      return null;
    };
    expect(both(asked)).toEqual({ on: B.pace.onCallQuarter, off: B.y2k.onCallQuarter });
  });
});

describe('issue #3306: the pension fund of a 1990 company', () => {
  // A company at the given dot-com week, with every weekly step from the warning up to it, and a payroll that grows.
  function at(week, startEra = 'preinternet') {
    const s = createGame({ seed: 1, startEra });
    const from = chapterStart(s, 'dotcom');
    s.era = { id: 'dotcom', since: from };
    s.eraSchedule = { ...s.eraSchedule, dotcom: from, web2: from + B.dotcom.weeks };
    s.flags.dotcom = { float: null, phase: 'growth' };
    s.staff[0].salary = 3140;
    const payroll = s.staff.reduce((a, p) => a + p.salary, 0);
    const events = [];
    for (let w = B.dotcom.warningWeek; w <= week; w++) {
      s.week = from + w;
      const ctx = makeCtx(s);
      dotcomStep(ctx);
      events.push(...ctx.events);
      s.staff[0].salary += 100;
    }
    expect(dotcomWeek(s)).toBe(week);
    return { s, events, payroll };
  }
  const warning = (events) => events.filter((e) => /inevitable/.test(e.text ?? '')).map((e) => e.text);

  it('is fixed at the warning and paid every week of the bust, as its own line', () => {
    const { s, payroll } = at(B.dotcom.warningWeek);
    const amount = s.flags.dotcom.pension;
    expect(amount).toBe(Math.round(payroll * B.dotcom.pensionPayrolls / 100) * 100);
    const paid = (w) => weeklyCosts(at(w).s).pension;
    expect([paid(B.dotcom.bustWeek - 1), paid(B.dotcom.bustWeek), paid(B.dotcom.weeks - 1), paid(B.dotcom.weeks)]).toEqual([0, amount, amount, 0]);
  });

  it('is named in the warning, a year ahead', () => {
    const { s, events } = at(B.dotcom.warningWeek);
    const said = warning(events);
    expect(said).toHaveLength(2);
    for (const text of said) expect(text).toContain(`The pension fund has a hole in it: $${Math.round(s.flags.dotcom.pension / 1000)}K a week while the bust lasts.`);
  });

  it('is not there for any other start, or with the switch off', () => {
    const other = at(B.dotcom.bustWeek, 'dotcom');
    B.pace.enabled = false;
    for (const { s, events } of [other, at(B.dotcom.bustWeek)]) {
      expect(weeklyCosts(s).pension).toBe(0);
      expect(s.flags.dotcom).not.toHaveProperty('pension');
      expect(warning(events).join()).not.toContain('pension');
    }
  });
});
