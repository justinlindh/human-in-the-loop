import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { ITEMS } from '../../src/data/items.js';
import { REPLY_ALL } from '../../src/data/mail.js';
import { TALK, SAY_SOLO, RUNNING_JOKES } from '../../src/data/talk.js';
import { POSTS } from '../../src/data/posts.js';
import { strainDelta } from '../../src/sim/strain.js';
import { chatSystem } from '../../src/sim/chat.js';
import { eraAllowsText, eraLines } from '../../src/sim/eras.js';
import { frontCells, purchaseProblem, suggestPlacement } from '../../src/sim/office.js';
import { dispatch as simDispatch } from '../../src/sim/index.js';
import { game, classicGame, addStaff, withItem, makeCtx, dispatch, addProduct, addDesks } from './helpers.js';

const fridge = (s) => withItem(s, 'fridge', 1);
const sell = (s) => { s.office.placed = s.office.placed.filter((i) => i.itemId !== 'fridge'); return s; };
const buy = (s) => dispatch(s, { type: 'placeItem', itemId: 'fridge', ...suggestPlacement(s, 'fridge') });
const joke = RUNNING_JOKES.find((j) => j.id === 'joke_fridge_sign');

describe('the office fridge in the shop', () => {
  it('costs $1,200 once, from the start, one per company, on one tile with a free one in front', () => {
    expect(ITEMS.fridge).toMatchObject({ kind: 'furniture', costs: [1200], minStage: 0, era: null, requires: null, unique: true, footprint: { w: 1, h: 1 }, adjacency: null });
    expect(ITEMS.fridge.desc).toBe('Dinner for whoever stays late. Crunch Mode tires people a third less. Please label your food.');
    expect(frontCells('fridge', 3, 3, 0)).toEqual([[3, 4]]);
    for (const era of ['preinternet', 'dotcom', 'dotcom-bust', 'web2', 'classic', 'chatgbt', 'agents', 'consolidation', 'plateau']) {
      const s = classicGame(3);
      s.era = { id: era, since: 0 };
      s.cash = 5000;
      expect(purchaseProblem(s, 'fridge'), era).toBeNull();
    }
    const s = classicGame(3);
    s.cash = 5000;
    expect(buy(s).ok).toBe(true);
    expect(s.cash).toBe(3800);
    expect(purchaseProblem(s, 'fridge')).toBe('You already have one');
  });
});

describe('what the fridge does', () => {
  const week = (s, over = {}) => strainDelta(s, addStaff(s, 'engineer', 'mid', { traits: [], strain: 50, assignment: { type: 'project', targetId: null }, ...over }), 0);
  const both = (setup, over) => [game(4), fridge(game(4))].map((s) => { setup(s); return week(s, over); });

  it("takes a third off Crunch Mode's extra tiredness, for everyone it tires", () => {
    for (const type of ['project', 'maintenance']) {
      const [off, on] = both((s) => { s.policies.crunch = true; }, { assignment: { type, targetId: null } });
      expect(off - on, type).toBeCloseTo(B.crunchStrain / 3);
    }
  });

  it('changes nothing else: ordinary weeks, outages, pushes, rest and time off', () => {
    const cases = [
      [() => {}],
      [(s) => { s.policies.no_crunch = true; }],
      [(s) => { s.outage = { productId: null, weeks: 0 }; }],
      [(s) => { s.modifiers.push({ key: 'output', value: 0.15, untilWeek: 99, label: 'x' }); }],
      [(s) => { s.policies.crunch = true; }, { assignment: { type: 'idle', targetId: null } }],
      [(s) => { s.policies.crunch = true; }, { assignment: { type: 'support', targetId: null } }],
      [(s) => { s.policies.crunch = true; }, { mood: 'away' }],
    ];
    for (const [setup, over] of cases) {
      const [off, on] = both(setup, over);
      expect(on).toBe(off);
    }
  });
});

describe('jokes that need a fridge', () => {
  it('lines about the fridge fit only an office that has one', () => {
    const s = game(5);
    s.stats.launches = 1;
    addProduct(s);
    const lines = [
      ...TALK.filter((t) => t.id !== 'no_fridge').flatMap((t) => t.turns.flatMap(([, v]) => v)), ...SAY_SOLO.any,
      ...joke.beats.flatMap((b) => [b[0][1]].flat()).flat(), ...REPLY_ALL.subjects, ...REPLY_ALL.agentSubjects,
    ].filter((l) => typeof l === 'string' && /fridge/i.test(l));
    expect(lines.length).toBeGreaterThan(15);
    for (const l of lines) expect(eraAllowsText(s, l), l).toBe(false);
    fridge(s);
    for (const l of lines) expect(eraAllowsText(s, l), l).toBe(true);
  });

  it('putting a kind word on the fridge can be the one at home', () => {
    const line = POSTS.flatMap((p) => p.replies.landed ?? []).find((l) => /fridge/.test(l));
    expect(line).toBeDefined();
    expect(eraAllowsText(game(5), line)).toBe(true);
  });

  it('a reply-all storm is never about a fridge the office does not have', () => {
    expect(eraLines(game(5), REPLY_ALL.subjects)).not.toContain('Fridge cleanup this Friday');
    expect(eraLines(game(5), REPLY_ALL.agentSubjects)).not.toContain('Agent summary of the fridge situation');
    expect(eraLines(fridge(game(5)), REPLY_ALL.subjects)).toContain('Fridge cleanup this Friday');
  });

  it('the anniversary cake waits in the fridge only if there is one', () => {
    const toast = (s) => {
      s.gameOver = { won: true, reason: 'anniversary', score: 1 };
      return simDispatch(s, { type: 'keepPlaying' }).events.find((e) => e.type === 'toast').text;
    };
    expect(toast(game(5))).toMatch(/keeps going\. There is still some anniversary cake left\.$/);
    expect(toast(fridge(game(5)))).toMatch(/The anniversary cake is still in the fridge\.$/);
  });
});

// Ten people who talk, with the fridge sign as the only running joke.
function crowd(seed) {
  const s = game(seed);
  s.officeStage = 1;
  s.office.stage = 1;
  addDesks(s, 8);
  for (const [role, level] of [['engineer', 'senior'], ['engineer', 'junior'], ['designer', 'mid'], ['marketer', 'junior'], ['support', 'mid'], ['sales', 'mid']]) addStaff(s, role, level);
  for (const p of s.staff) { p.meaning = 72; p.mood = 'ok'; }
  s.flags.talk = { rareOff: [], jokes: { joke_fridge_sign: { cast: null, step: 0, next: null } }, recent: [], cd: {} };
  return s;
}
const talk = (s, weeks) => Array.from({ length: weeks }, () => {
  const c = makeCtx(s);
  chatSystem(c);
  s.week++;
  return c.events.filter((e) => e.type === 'chat');
}).flat();

describe('the sign on the fridge', () => {
  const step = (s) => s.flags.talk.jokes.joke_fridge_sign.step;

  it('is never put up without a fridge, and starts once there is one', () => {
    const s = crowd(6);
    talk(s, 120);
    expect(step(s)).toBe(0);
    fridge(s);
    talk(s, 120);
    expect(step(s)).toBe(4);
  });

  it('takes no other joke\'s place: a company that carries it has the usual number besides', () => {
    let carried = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = game(seed);
      talk(s, 1);
      const ids = Object.keys(s.flags.talk.jokes);
      if (ids.includes('joke_fridge_sign')) carried++;
      expect(ids.filter((id) => id !== 'joke_fridge_sign'), `seed ${seed}`).toHaveLength(B.runningJokesPerRun);
    }
    expect(carried).toBeGreaterThan(0);
    expect(carried).toBeLessThan(30);
  });

  it('waits for a new fridge when the old one is sold halfway, then goes on with the same people', () => {
    const s = fridge(crowd(7));
    while (step(s) < 2) talk(s, 1);
    const { cast } = s.flags.talk.jokes.joke_fridge_sign;
    sell(s);
    talk(s, 100);
    expect(step(s)).toBe(2);
    fridge(s);
    talk(s, 30);
    expect(step(s)).toBeGreaterThan(2);
    expect(s.flags.talk.jokes.joke_fridge_sign.cast).toEqual(cast);
  });
});

describe('a new person looks for the fridge', () => {
  const lines = TALK.find((t) => t.id === 'no_fridge')?.turns[0][1] ?? [];
  const asked = (s, weeks) => {
    const at = [];
    for (let w = 0; w < weeks; w++) {
      for (const p of s.staff) if (!p.founder && p.seniority === 'mid') p.hiredWeek = s.week;
      if (talk(s, 1).some((e) => lines.includes(e.text))) at.push(s.week);
    }
    return at;
  };
  const many = (make) => Array.from({ length: 6 }, (_, i) => asked(make(crowd(20 + i)), 260));

  it('comes up while there is none, at most once a year', () => {
    const runs = many((s) => s);
    expect(runs.flat().length).toBeGreaterThan(0);
    for (const at of runs) for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(52);
  });

  it('never comes up with a fridge, or with fewer than five people', () => {
    expect(many(fridge).flat()).toEqual([]);
    expect(many((s) => { s.staff = s.staff.slice(0, 4); return s; }).flat()).toEqual([]);
  });
});
