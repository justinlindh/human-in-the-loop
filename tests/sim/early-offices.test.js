import { describe, it, expect } from 'vitest';
import { createGame, dispatch, officeGateReason, officeStage } from '../../src/sim/index.js';
import { exitMrr } from '../../src/sim/endgame.js';
import { exitBar } from '../../src/sim/pace.js';
import { B } from '../../src/sim/balance.js';
import { OFFICE_STAGES } from '../../src/data/office.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { openEverything, addStaff, addProduct, expectFail } from './helpers.js';

const OTHERS = Object.keys(B.eraStarts).filter((id) => id !== 'classic');

// A company that meets every need of the next office but its dates and its income.
// before: a save from before new games said which office rules they play by.
function company({ week = 0, stage = 0, mrr = 0, cash = 1e7, startEra = 'classic', before = false } = {}) {
  const s = openEverything(createGame({ seed: 1, startEra }));
  if (before) delete s.founding.earlyOffices;
  s.week = week;
  s.cash = cash;
  s.brand = 40;
  s.stats.launches = 3;
  s.officeStage = s.office.stage = stage;
  while (s.staff.length < 12) addStaff(s, 'engineer', 'mid');
  while (s.products.length < 3) addProduct(s, { mrr: 0 });
  s.products[0].mrr = mrr;
  return s;
}

describe('a Classic company buys the next office when it can afford it', () => {
  it('opens the Office Floor from week 52 at $100K a month, for $120K', () => {
    expect(officeGateReason(company({ week: 51, mrr: 100000 }), 1)).toMatch(/^Available from/);
    expect(officeGateReason(company({ week: 52, mrr: 99999, cash: 0 }), 1)).toMatch(/^Needs \$100,000 monthly income/);
    const s = company({ week: 52, mrr: 100000, cash: 119999 });
    expect(officeGateReason(s, 1)).toBeNull();
    expectFail(expect, dispatch, s, { type: 'upgradeOffice' }, 'Not enough cash');
    s.cash = 120000;
    expect(dispatch(s, { type: 'upgradeOffice' }).ok).toBe(true);
    expect(s.officeStage).toBe(1);
    expect(s.cash).toBe(0);
  });

  it('takes $450K in the bank instead of the income from week 83', () => {
    expect(officeGateReason(company({ week: 82, cash: 450000 }), 1)).not.toBeNull();
    expect(officeGateReason(company({ week: 83, cash: 449999 }), 1)).not.toBeNull();
    expect(officeGateReason(company({ week: 83, cash: 450000 }), 1)).toBeNull();
  });

  it('opens the HQ on no date, for $3M, with its other needs as before', () => {
    const s = company({ week: 60, stage: 1, mrr: 499999, cash: 2999999 });
    expect(officeGateReason(s, 2)).toBe('Needs $500,000 monthly income');
    s.products[0].mrr = 500000;
    expect(officeGateReason(s, 2)).toBeNull();
    expectFail(expect, dispatch, s, { type: 'upgradeOffice' }, 'Not enough cash');
    s.cash = 3000000;
    expect(dispatch(s, { type: 'upgradeOffice' }).ok).toBe(true);
    expect(s.officeStage).toBe(2);
    expect(s.cash).toBe(0);
    const { week, ...rest } = OFFICE_STAGES[2].gate;
    expect(officeStage(s, 2).gate).toEqual(rest);
  });

  it('keeps the dates on the HQ expansions', () => {
    expect(officeStage(company(), 2).expansions).toBe(OFFICE_STAGES[2].expansions);
  });

  it('needs 2% more monthly income to go public or be bought', () => {
    const s = company();
    expect(exitMrr(s, B.ipoMrr)).toBe(2904720);
    expect(exitMrr(s, B.acquisitionOfferMrr)).toBe(2598960);
  });
});

describe('officeStage', () => {
  it.each(OTHERS)('keeps the dates and prices of a %s start', (startEra) => {
    const s = company({ startEra });
    for (let i = 0; i < OFFICE_STAGES.length; i++) {
      const { early, ...shared } = OFFICE_STAGES[i];
      expect(officeStage(s, i)).toEqual(shared);
    }
    expect(officeGateReason(company({ startEra, week: 103, mrr: 1e6 }), 1)).toBe('Available after 104 company weeks');
    expect(officeGateReason(company({ startEra, week: 259, stage: 1, mrr: 1e6 }), 2)).toBe('Available after 260 company weeks');
    expect(exitMrr(s, B.ipoMrr)).toBe(Math.round(B.ipoMrr * exitBar(startEra)));
  });

  it('answers the gate the same by index, by its own stage and by the shared stage', () => {
    for (const s of [company({ week: 52, mrr: 100000 }), company({ week: 52, mrr: 100000, startEra: 'web2' })]) {
      const reason = officeGateReason(s, 1);
      expect(officeGateReason(s, officeStage(s, 1))).toBe(reason);
      expect(officeGateReason(s, OFFICE_STAGES[1])).toBe(reason);
    }
  });

  it('is undefined past the last office', () => {
    expect(officeStage(company(), OFFICE_STAGES.length)).toBeUndefined();
  });
});

describe('which rules a game plays by', () => {
  // Through a real save slot and back.
  function reload(s) {
    const kept = new Map();
    const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
    expect(saveGame(s, storage)).toBe(true);
    return loadGame(storage).state;
  }

  it('is stored on a new Classic game, and on no other start', () => {
    expect(createGame({ seed: 1 }).founding.earlyOffices).toBe(true);
    for (const startEra of OTHERS) expect(createGame({ seed: 1, startEra }).founding).not.toHaveProperty('earlyOffices');
  });

  it('comes with a company that is taken over', () => {
    const s = createGame({ seed: 1, startMode: 'takeover', startEra: 'chatgbt' });
    expect(s.founding.earlyOffices).toBe(true);
    expect(officeStage(s, 2).upgradeCost).toBe(3000000);
    expect(exitMrr(s, B.ipoMrr)).toBe(2904720);
  }, 60000);

  it('survives a save', () => {
    const s = reload(company({ week: 52, mrr: 100000 }));
    expect(s.founding.earlyOffices).toBe(true);
    expect(officeGateReason(s, 1)).toBeNull();
  });

  it('gives a save from before them the later dates and prices, and exit bars without the 4%', () => {
    const s = reload(company({ before: true, week: 103, mrr: 1e6, cash: 60000 }));
    expect(s.founding).not.toHaveProperty('earlyOffices');
    for (let i = 0; i < OFFICE_STAGES.length; i++) {
      const { early, ...shared } = OFFICE_STAGES[i];
      expect(officeStage(s, i)).toEqual(shared);
    }
    expect(officeGateReason(s, 1)).toBe('Available from 2021 · Q1 · Wk 1');
    s.week = 104;
    expect(dispatch(s, { type: 'upgradeOffice' }).ok).toBe(true);
    expect(s.cash).toBe(0);
    expect(officeGateReason(s, 2)).toBe('Available from 2024 · Q1 · Wk 1');
    expect(exitMrr(s, B.ipoMrr)).toBe(Math.round(B.ipoMrr * exitBar('classic')));
    expect(exitMrr(s, B.acquisitionOfferMrr)).toBe(Math.round(B.acquisitionOfferMrr * exitBar('classic')));
  });
});
