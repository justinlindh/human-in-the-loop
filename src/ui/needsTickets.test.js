import { describe, it, expect } from 'vitest';
import { needsYou } from './hud.js';
import { TICKETS_NOTE } from './needs.js';
import { game, addProduct } from '../../tests/sim/helpers.js';

const note = (role) => {
  const s = game(1);
  addProduct(s, { customers: 5000 });
  for (const p of s.staff) p.assignment = { type: 'maintenance', targetId: null };
  Object.assign(s.staff[0], { role, assignment: { type: 'idle', targetId: null } });
  return needsYou(s).find((n) => n.key === 'idle').note;
};

describe('the idle row when tickets go unanswered', () => {
  it('says who can answer them when the idle person cannot', () => {
    expect(note('designer')).toContain(TICKETS_NOTE);
  });
  it('stays as it is for someone who can', () => {
    expect(note('engineer')).not.toContain(TICKETS_NOTE);
  });
});
