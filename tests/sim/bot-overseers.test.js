import { describe, it, expect } from 'vitest';
import { botTurn } from '../../src/sim/bots.js';
import { oversightRequired } from '../../src/sim/automation.js';
import { addProduct, addStaff, dispatch, game } from './helpers.js';

const checking = (s) => s.staff.filter((p) => p.mood !== 'away' && p.assignment.type === 'oversight');
const needed = (s) => Math.ceil(oversightRequired(s) / 20);
const put = (s, p, type) => { expect(dispatch(s, { type: 'assign', staffId: p.id, assignment: { type, targetId: null } }).ok, type).toBe(true); return p; };

// A company with a live product and money, and as many people checking the agents as roles are named, oldest hire first.
function company(...roles) {
  const s = game(1);
  s.cash = 280000;
  addProduct(s);
  return { s, people: roles.map((role) => put(s, addStaff(s, role, 'mid'), 'oversight')) };
}

describe('the careful bots keep only as many people checking the agents as they need', () => {
  for (const bot of ['balanced', 'squads', 'sensible']) {
    it(`${bot} sends the extra ones to their usual job, newest hire first`, () => {
      const { s, people } = company('security', 'marketer', 'sales');
      s.week = 60;
      botTurn(bot, s);
      expect(needed(s)).toBe(1);
      expect(checking(s).map((p) => p.id)).toEqual([people[0].id]);
      expect(people[1].assignment.type).toBe('marketing');
      expect(people[2].assignment.type).toBe('sales');
    });
  }

  it('leaves them alone when there are exactly enough', () => {
    const { s, people } = company('security');
    s.week = 60;
    botTurn('balanced', s);
    expect(checking(s).map((p) => p.id)).toEqual([people[0].id]);
  });

  it('allHumans runs no agents, so nobody checks them', () => {
    const { s, people } = company('security');
    s.week = 60;
    addStaff(s, 'engineer', 'mid');
    botTurn('allHumans', s);
    expect(needed(s)).toBe(0);
    expect(checking(s).length).toBe(0);
    expect(people[0].assignment.type).toBe('security');
  });
});
