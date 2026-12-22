import { describe, it, expect } from 'vitest';
import { companyChoices } from '../../src/sim/sizes.js';
import { choiceEffects } from '../../src/sim/index.js';
import { EVENTS } from '../../src/data/events.js';
import { game, addProduct, addStaff } from './helpers.js';

const labels = (s, id, subjectId = null) => EVENTS[id].choices.filter((c, i) => companyChoices(s, { eventId: id, subjectId })[i]).map((c) => c.label);

function company(cash = 900000) {
  const s = game(1);
  s.week = 60;
  s.cash = cash;
  addStaff(s, 'engineer', 'senior');
  addProduct(s, { customers: 1000, mrr: 10000 });
  return s;
}

describe('which choices change the company', () => {
  it('marks selling it, setting its course and giving equity away, but not saying no', () => {
    const s = company();
    expect(labels(s, 'acquisition_offer')).toEqual(expect.arrayContaining(['Accept and retire', 'Keep it on the table']));
    expect(labels(s, 'vc_offer')).toContain('Take the money');
    expect(labels(s, 'pivot_pitch', s.staff[0].id)).toEqual(['Pivot']);
    expect(labels(s, 'work_policy')).toHaveLength(EVENTS.work_policy.choices.length);
  });

  it('marks a certain cost over a quarter of the cash in hand, and only then', () => {
    const rich = company(10000000), poor = company(20000);
    const id = Object.keys(EVENTS).find((k) => EVENTS[k].choices?.some((c) => c.effects?.cash < -5000 && Object.keys(c.effects).every((x) => ['cash', 'teamMeaning', 'brand'].includes(x))));
    const i = EVENTS[id].choices.findIndex((c) => c.effects?.cash < -5000);
    expect(choiceEffects(poor, { eventId: id, subjectId: null })[i].some((x) => x.key === 'cash' && x.amount < 0)).toBe(true);
    expect(companyChoices(rich, { eventId: id, subjectId: null })[i]).toBe(false);
    expect(companyChoices(poor, { eventId: id, subjectId: null })[i]).toBe(true);
  });
});
