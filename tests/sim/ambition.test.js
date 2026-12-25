import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tick, dispatch, createGame, AMBITIONS, ambitionStatus, ambitionScore, retireOptions, scoreRun } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { ambitionSystem, incomePerPerson } from '../../src/sim/ambition.js';
import { purposeSystem, setMission } from '../../src/sim/purpose.js';
import { launchMoonshot } from '../../src/sim/moonshot.js';
import { raiseDecision } from '../../src/sim/events.js';
import { headAsk } from '../../src/sim/asks.js';
import { ambitionPiece } from '../../src/sim/office.js';
import { EVENTS } from '../../src/data/events.js';
import { EPILOGUES } from '../../src/data/epilogues.js';
import { AMBITION_DATA } from '../../src/data/ambitions.js';
import { botDecide, botTurn } from '../../src/sim/bots.js';
import { B } from '../../src/sim/balance.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { classicGame, addProduct, addStaff, expectFail, snapshot } from './helpers.js';

beforeEach(() => { B.ambition.enabled = true; });
afterEach(() => { B.ambition.enabled = false; });

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const reload = (s) => { const m = memory(); saveGame(s, m); return loadGame(m).state; };

// A company on the Office Floor that has just picked `id`.
function company(id, { week = 400, customers = 12000, era = 'agents', stage = 1 } = {}) {
  const s = classicGame();
  s.week = week;
  s.era = { id: era, since: 0 };
  s.officeStage = s.office.stage = stage;
  addProduct(s, { model: null, angle: 'web', customers, mrr: 1_300_000 });
  if (id) setMission(s, id);
  return s;
}
// One week of the ambition alone, with these events in it.
function week(s, events = []) {
  s.week++;
  const c = makeCtx(s);
  c.events.push(...events);
  ambitionSystem(c);
  return c.events.slice(events.length);
}
const weeks = (s, n, events) => { const out = []; for (let i = 0; i < n; i++) out.push(...week(s, events)); return out; };
// Plays this step of the picked ambition to its end, by setting it one short and giving it the week that fills it.
function reachStep(s, i, events) {
  expect(s.ambition.stage).toBe(i);
  const step = s.ambition.steps[i];
  if (step.target - step.count > 1) step.count = step.target - 1;
  const out = week(s, events);
  expect(s.ambition.stage).toBe(i + 1);
  return out;
}
const junior = (s, over = {}) => addStaff(s, 'engineer', 'senior', { mood: 'ok', meaning: 80, growth: [{ week: 1, kind: 'promoted', detail: { seniority: 'mid' } }, { week: 2, kind: 'promoted', detail: { seniority: 'senior' } }], ...over });
const release = (s, score, { fresh = true, byAgents = false } = {}) => {
  const p = addProduct(s, { score, byAgents, model: null, angle: 'web' });
  return { type: 'launch', productId: p.id, prevScore: fresh ? null : 5 };
};
const dialsTo = (s, level) => { for (const a of Object.values(s.automation)) a.level = level; };
const bad = { type: 'incident', kind: 'outage', caught: false, severity: 3 };
const steps = (s) => ambitionStatus(s).steps;
const asked = (s) => { purposeSystem(makeCtx(s)); return s.asks.some((a) => a.ref.eventId === 'mission_statement'); };

describe('the answer to "What are we for?"', () => {
  it('has the same four answers as the card, in the card\'s order', () => {
    expect(AMBITIONS).toEqual(EVENTS.mission_statement.choices.map((c) => c.effects.mission));
  });

  it('is asked on the Office Floor, without a word about agents before they exist', () => {
    const s = company(null, { era: 'classic', stage: 0 });
    expect(asked(s)).toBe(false);
    s.officeStage = 1;
    expect(asked(s)).toBe(true);
    raiseDecision(makeCtx(s), 'mission_statement', null, { asked: true });
    expect(s.pendingDecision.text).toContain('blank wall');
    expect(s.pendingDecision.text).not.toMatch(/agent|million/i);
  });

  it('is asked in the garage a couple of months into the Agents era', () => {
    const s = company(null, { stage: 0 });
    s.era.since = s.week - B.missionAfterWeeks + 1;
    expect(asked(s)).toBe(false);
    s.week++;
    expect(asked(s)).toBe(true);
  });

  it.each(['agents', 'consolidation', 'plateau'])('gives a company that starts in %s its first weeks', (startEra) => {
    const s = createGame({ seed: 1, startEra });
    s.week = B.missionAfterWeeks - 1;
    expect(asked(s)).toBe(false);
    s.week++;
    expect(asked(s)).toBe(true);
  });

  it('goes ahead of every waiting question but an emergency and a follow-up', () => {
    const s = company(null);
    const order = ['team_offsite', 'era_agents', 'moonshot_result', 'mission_statement', 'agent_db_wipe'];
    for (const id of order) { raiseDecision(makeCtx(s), id, null, { queue: true }); s.week++; }
    const next = () => { const a = headAsk(s); s.asks = s.asks.filter((x) => x !== a); return a.ref.eventId; };
    const waiting = [...s.asks];
    expect(order.map(next)).toEqual(['agent_db_wipe', 'mission_statement', 'era_agents', 'moonshot_result', 'team_offsite']);
    s.asks = waiting;
    s.asks.find((a) => a.ref.eventId === 'team_offsite').attackId = 'x';
    s.flags.lastAskAttackId = 'x';
    expect(next()).toBe('team_offsite');
    B.ambition.enabled = false;
    s.asks = waiting.filter((a) => a.ref.eventId !== 'team_offsite');
    expect([next(), next()]).toEqual(['agent_db_wipe', 'era_agents']);
  });

  it('becomes the ambition, and its first step counts from the pick', () => {
    const s = company('people');
    expect(s.ambition).toMatchObject({ id: 'people', pickedWeek: 400, since: 400, base: { grown: 0, customers: 12000 }, stage: 0, finished: [], closing: null });
    expect(s.ambition.steps.map((x) => x.target)).toEqual([52, null, null]);
  });
});

describe('one step after the other', () => {
  const kept = { eras: B.ambition.eras, targets: B.ambition.targets };
  afterEach(() => { Object.assign(B.ambition, kept); });

  it('has an earliest era and a target for each step, in words the player can read', () => {
    for (const table of [B.ambition.eras, B.ambition.targets]) {
      expect(Object.keys(table)).toEqual(AMBITIONS);
      for (const list of Object.values(table)) expect(list).toHaveLength(3);
    }
    const s = company(null, { era: 'classic' });
    for (const id of AMBITIONS) {
      B.ambition.eras = { ...kept.eras, [id]: [kept.eras[id][2] ?? 'agents', null, null] };
      expect(ambitionStatus(s, id).steps[0].waits, id).toEqual(expect.any(String));
    }
  });

  it('counts a step once the one before it is reached, against what the company has then', () => {
    const s = company('trust', { era: 'classic' });
    expect(steps(s).map((x) => x.waits)).toEqual([null, 'Opens after step 1', 'From the Agents era on']);
    weeks(s, 9);
    expect(steps(s).map((x) => x.have)).toEqual([9, 0, 0]);
    s.products[0].customers = 40000;
    reachStep(s, 0);
    expect(s.ambition.steps.map((x) => [x.count, x.target])).toEqual([[52, 52], [0, 50000], [0, null]]);
    expect(s.ambition).toMatchObject({ since: 400, base: { customers: 12000 } });
    week(s);
    expect(steps(s).map((x) => [x.have, x.waits])).toEqual([[52, null], [40000, null], [0, 'From the Agents era on']]);
    expect(ambitionStatus(s).next).toBe(1);
    for (const id of AMBITIONS) expect(ambitionStatus(company(null, { era: 'chatgbt' }), id).steps[2].waits, id).toBe('From the Agents era on');
    s.era.id = 'agents';
    expect(steps(s)[2].waits).toBe('Opens after step 2');
  });

  it('holds a step back until its era, and counts nothing from before', () => {
    B.ambition.eras = { ...kept.eras, trust: [null, null, 'agents'] };
    const s = company('trust', { era: 'classic' });
    reachStep(s, 0);
    s.products[0].customers = 60000;
    reachStep(s, 1);
    expect(steps(s)[2]).toMatchObject({ waits: 'From the Agents era on', have: 0 });
    weeks(s, 30);
    expect(steps(s)[2].have).toBe(0);
    s.era.id = 'agents';
    weeks(s, 3);
    expect(steps(s)[2]).toMatchObject({ waits: null, have: 2, target: 208 });
  });

  it('names a step after its target', () => {
    B.ambition.targets = { ...kept.targets, people: [26, 4, 104], trust: [52, 9000, 156], craft: [9, 2, 5], growth: [4, 30, 52] };
    const s = company(null);
    const names = (id) => ambitionStatus(s, id).steps.map((x) => x.name);
    expect(names('people')).toEqual(['Half a year with nobody burnt out', 'At least 5 seniors who joined as juniors', `2 years of meaningful work (Meaning ${B.ambition.meaning}+)`]);
    expect(names('trust')).toEqual(['A year with no bad incident', 'At least 9,000 customers', '3 clean years in total']);
    expect(names('craft')).toEqual(['A release at 9+', '2 new products at 8+', '5 new products at 8+']);
    expect(names('growth')).toEqual(['4 new products in a year', '30 weeks of every agent at 100% and checked', 'A year earning $60K a person a month']);
  });

  it('shows the number of a step that goes by what the company has only once it begins', () => {
    const s = company('trust', { customers: 40960 });
    expect(steps(s)[1]).toMatchObject({ name: 'At least 25,000 customers',target: null, have: 0, rule: 'Have 25,000 customers at once, or a quarter more than you have when this step starts, whichever is more.' });
    reachStep(s, 0);
    expect(steps(s)[1]).toMatchObject({ name: '51,200 customers', target: 51200, rule: 'Have 51,200 customers at once.' });
    const small = company('trust');
    reachStep(small, 0);
    expect(steps(small)[1].name).toBe('25,000 customers');
    const people = company('people');
    for (let i = 0; i < 8; i++) junior(people);
    for (const p of people.staff) p.mood = 'ok';
    expect(steps(people)[1]).toMatchObject({ name: 'At least 10 seniors who joined as juniors', target: null });
    expect(ambitionStatus(people).today).toBe('Today: 8 of your seniors joined as juniors');
    reachStep(people, 0);
    expect(steps(people)[1]).toMatchObject({ name: '13 seniors who joined as juniors', target: 13 });
  });

  it('never gives two steps in one week, however far along the company is', () => {
    for (const id of AMBITIONS) {
      const s = company(id, { customers: 900000 });
      for (let i = 0; i < 40; i++) junior(s);
      dialsTo(s, 1);
      for (let i = 0; i < 80; i++) {
        const events = week(s, [release(s, 9.8), release(s, 9.9)]).filter((e) => e.type.startsWith('ambition'));
        expect(events.length, id).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('Make software people love', () => {
  it('asks for one release at 8.5 or more, then counts new products at 8 or more', () => {
    const s = company('craft');
    week(s, [release(s, 8.4), release(s, 7.9)]);
    expect(steps(s).map((x) => x.have)).toEqual([8.4, 0, 0]);
    const events = week(s, [release(s, 9.1, { fresh: false })]);
    expect(events[0]).toMatchObject({ type: 'ambitionStep', id: 'craft', step: 0, stage: 1, name: 'A release at 8.5+' });
    expect(steps(s).map((x) => x.have)).toEqual([8.5, 0, 0]);
    week(s, [release(s, 8.2), release(s, 7.9), release(s, 9.5, { fresh: false })]);
    expect(steps(s).map((x) => x.have)).toEqual([8.5, 1, 0]);
  });

  it('takes the products of step 2 along to step 3', () => {
    const s = company('craft');
    week(s, [release(s, 9.1)]);
    for (let i = 0; i < 3; i++) week(s, [release(s, 8.2)]);
    expect(s.ambition.stage).toBe(2);
    expect(steps(s)[2]).toMatchObject({ have: 3, target: 6 });
    for (let i = 0; i < 3; i++) week(s, [release(s, 8.2)]);
    expect(s.ambition.finished).toHaveLength(1);
  });

  it('leaves out what agents did too much of', () => {
    const s = company('craft');
    week(s, [release(s, 9.5, { byAgents: true })]);
    expect(steps(s).map((x) => x.have)).toEqual([0, 0, 0]);
  });

  it('remembers one week above 50% for the whole project, and says so', () => {
    const s = company('craft');
    const job = { id: 'j1', kind: 'new', byAgents: false };
    s.projects.push(job);
    dialsTo(s, 0.75);
    expect(ambitionStatus(s).dialTooHigh).toBe(true);
    s.projects = [];
    dispatch(s, { type: 'startProject', kind: 'new', name: 'Loved', category: s.market.unlockedCategories[0], angle: s.market.unlockedAngles[0], model: 'chatgbt', size: 'small' });
    s.cash = 1e7;
    tick(s);
    dialsTo(s, 0.5);
    tick(s);
    expect(ambitionStatus(s)).toMatchObject({ dialTooHigh: false, wontCount: s.projects.filter((j) => j.kind === 'new').map((j) => j.id) });
    expect(s.projects[0].byAgents).toBe(true);
  });

  it('counts a moonshot that works, once', () => {
    const s = company('craft');
    reachStep(s, 0, [release(s, 9.1)]);
    launchMoonshot(makeCtx(s), { name: 'Icarus' });
    week(s);
    expect(steps(s)[1].have).toBe(1);
    week(s);
    expect(steps(s)[1].have).toBe(1);
  });
});

describe('A place where people grow', () => {
  it('adds up weeks without anybody worn out, and forgets none', () => {
    const s = company('people');
    for (const p of s.staff) p.mood = 'ok';
    weeks(s, 30);
    s.staff[0].mood = 'coasting';
    weeks(s, 5);
    expect(steps(s)[0].have).toBe(30);
    s.staff[0].mood = 'away';
    weeks(s, 2);
    expect(steps(s)[0].have).toBe(32);
  });

  it('counts the weeks of high Meaning last, in the Agents era', () => {
    const s = company('people', { era: 'classic' });
    for (const p of s.staff) p.mood = 'ok';
    reachStep(s, 0);
    for (let i = 0; i < 10; i++) junior(s);
    for (const p of s.staff) p.meaning = 90;
    reachStep(s, 1);
    week(s);
    expect(steps(s)[2]).toMatchObject({ waits: 'From the Agents era on', have: 0 });
    s.staff = s.staff.filter((p) => p.founder);
    s.era.id = 'agents';
    weeks(s, 2);
    expect(steps(s)[2]).toMatchObject({ waits: null, have: 1 });
    for (const p of s.staff) p.meaning = B.ambition.meaning - 1;
    week(s);
    expect(steps(s)[2].have).toBe(1);
    for (const p of s.staff) p.meaning = B.ambition.meaning;
    week(s);
    expect(steps(s)[2].have).toBe(2);
  });
});

describe('The company customers trust', () => {
  it('starts over after a bad incident that nobody caught, and only then', () => {
    const s = company('trust');
    weeks(s, 10);
    week(s, [{ ...bad, severity: 2 }, { ...bad, caught: true }]);
    expect(steps(s)[0].have).toBe(11);
    week(s, [bad]);
    expect(steps(s)[0].have).toBe(0);
    expect(ambitionStatus(s).today).toBe('Today: 0 weeks since a bad incident');
  });

  it('counts clean years last: a bad incident costs only the year it falls in', () => {
    const s = company('trust');
    reachStep(s, 0);
    s.products[0].customers = 60000;
    reachStep(s, 1);
    const [first, , last] = steps(s);
    expect([first.inRow, last.inRow]).toEqual([true, false]);
    expect(last).toMatchObject({ name: '4 clean years in total', target: 208, have: 0,
      rule: '4 years in total without a SEV1, SEV2 or SEV3 that nobody caught early. One of those costs only the year you are in.' });
    weeks(s, 30);
    week(s, [bad]);
    expect(steps(s)[2].have).toBe(0);
    weeks(s, 130);
    week(s, [bad]);
    expect(steps(s)[2].have).toBe(104);
    week(s, [bad]);
    expect(steps(s)[2].have).toBe(104);
    expect(weeks(s, 104).filter((e) => e.type === 'ambitionDone')).toHaveLength(1);
  });

  it('keeps the first year once it is reached', () => {
    const s = company('trust');
    const events = weeks(s, 52);
    expect(events.filter((e) => e.type === 'ambitionStep')).toHaveLength(1);
    week(s, [bad]);
    expect(steps(s)[0]).toMatchObject({ have: 52, week: 452 });
  });
});

describe('Grow as fast as the tools allow', () => {
  it('asks for three new products within a year, whoever built them, and none from before the pick', () => {
    const s = company('growth', { era: 'classic' });
    for (let i = 0; i < 5; i++) release(s, 7);
    week(s);
    expect(steps(s)[0].have).toBe(0);
    week(s, [release(s, 5, { byAgents: true }), release(s, 9, { fresh: false })]);
    weeks(s, 20);
    week(s, [release(s, 6)]);
    expect(steps(s)[0]).toMatchObject({ have: 2, target: 3 });
    weeks(s, 30);
    expect(steps(s)[0].have).toBe(2);
    week(s);
    expect(steps(s)[0].have).toBe(1);
    expect(reload(s).ambition).toEqual(s.ambition);
    week(s, [release(s, 6)]);
    expect(week(s, [release(s, 6)])[0]).toMatchObject({ type: 'ambitionStep', step: 0, name: '3 new products in a year' });
  });

  it('then counts weeks with checked agents, then weeks with enough income a person', () => {
    const s = company('growth');
    reachStep(s, 0, [release(s, 7), release(s, 7), release(s, 7)]);
    dialsTo(s, 1);
    s.automation.engineering.level = 0.5;
    for (let i = 0; i < 40; i++) addStaff(s, 'engineer', 'senior', { mood: 'ok', assignment: { type: 'oversight', targetId: null } });
    week(s);
    expect(steps(s)[1].have).toBe(0);
    dialsTo(s, 1);
    week(s);
    expect(steps(s)[1].have).toBe(1);
    reachStep(s, 1);
    week(s);
    expect(steps(s)[2].have).toBe(0);
    s.products[0].mrr = 1e7;
    week(s);
    expect(steps(s)[2].have).toBe(1);
  });

  it('waits for the agents after its first step', () => {
    const s = company('growth', { era: 'classic' });
    expect(ambitionStatus(s).today).toBe(null);
    expect(ambitionStatus(s, 'craft').note).toBe(null);
    expect(ambitionStatus(company('growth'))).toMatchObject({ today: expect.stringMatching(/^Today: agents do \d+% of the work$/), note: null });
    expect(ambitionStatus(company('craft')).note).toBe(AMBITION_DATA.craft.note);
    expect(ambitionStatus(s).waits).toBe(null);
    expect(steps(s).map((x) => x.waits)).toEqual([null, 'From the Agents era on', 'From the Agents era on']);
    reachStep(s, 0, [release(s, 7), release(s, 7), release(s, 7)]);
    expect(steps(s).map((x) => x.waits)).toEqual([null, 'From the Agents era on', 'From the Agents era on']);
    expect(ambitionStatus(s).next).toBe(1);
  });

  it('shows a first step that waits for its era on the card too', () => {
    const kept = B.ambition.eras;
    B.ambition.eras = { ...kept, growth: ['agents', 'agents', 'agents'] };
    const s = company('growth', { era: 'classic' });
    expect(s.ambition).toMatchObject({ since: null, base: null });
    expect(ambitionStatus(s).waits).toBe('From the Agents era on');
    s.era.id = 'agents';
    week(s);
    expect(s.ambition.since).toBe(s.week);
    expect(ambitionStatus(s).waits).toBe(null);
    B.ambition.eras = kept;
  });

  it('asks less of the starts with a lower bar for going public', () => {
    const s = company('growth');
    expect(incomePerPerson(s)).toBe(60000);
    s.founding.startEra = 'plateau';
    expect(incomePerPerson(s)).toBe(39000);
    expect(ambitionStatus(s, 'trust').steps[1].rule).toContain('16,300 customers');
    s.founding.startEra = 'dotcom';
    expect(incomePerPerson(s)).toBe(60000);
  });
});

describe('reaching a step', () => {
  it('pays eight weeks of income, once per company, and a founder says something', () => {
    const s = company('growth');
    const three = () => [release(s, 7), release(s, 7), release(s, 7)];
    const cash = s.cash;
    const events = week(s, three());
    const paid = Math.round(8 * 1_300_000 * 12 / 52);
    expect(s.cash - cash).toBe(paid);
    expect(ambitionStatus(s).pays).toBe(paid);
    expect(events.map((e) => e.type)).toEqual(['ambitionStep', 'chat']);
    expect(events[0]).toEqual({ type: 'ambitionStep', id: 'growth', step: 0, stage: 1, name: '3 new products in a year', paid });
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'trust' });
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'growth' });
    expect(steps(s)[0].pays).toBe(false);
    const again = s.cash;
    expect(week(s, three())[0]).toMatchObject({ type: 'ambitionStep', paid: 0 });
    expect(s.cash).toBe(again);
  });

  it('finishes with the third: a scene, a trophy and a better score', () => {
    const s = company('people');
    for (const p of s.staff) p.mood = 'ok';
    const first = weeks(s, 52);
    for (let i = 0; i < 10; i++) junior(s);
    for (const p of s.staff) p.meaning = 90;
    const before = scoreRun({ ...s, cash: classicGame().cash, gameOver: { won: true } }).score;
    expect(ambitionScore(s)).toBe(1);
    const events = [...first, ...weeks(s, 53)];
    const done = events.filter((e) => e.type === 'ambitionDone');
    expect(events.filter((e) => e.type === 'ambitionStep').map((e) => [e.step, e.stage])).toEqual([[0, 1], [1, 2]]);
    expect(done).toHaveLength(1);
    expect(done[0].closing).toMatchObject({ id: 'people', line: '10 seniors who joined as juniors are still here.', productId: null, canFail: false });
    expect(done[0].closing.staffIds).toHaveLength(10);
    expect(s.ambition).toMatchObject({ stage: 3, finished: [{ id: 'people', week: 505 }], closing: done[0].closing });
    expect(ambitionStatus(s).next).toBe(null);
    expect(ambitionScore(s)).toBe(1.1);
    expect(scoreRun({ ...s, cash: classicGame().cash, gameOver: { won: true } }).score).toBeGreaterThan(before * 1.09);
    expect(scoreRun({ ...s, gameOver: { won: false } }).score * 2.2).toBeCloseTo(scoreRun({ ...s, gameOver: { won: true } }).score, -1);
    expect(weeks(s, 60).filter((e) => e.type.startsWith('ambition'))).toEqual([]);
  });
});

describe('ending on it', () => {
  const finished = (wk) => { const s = company('trust', { week: wk }); s.ambition.finished = [{ id: 'trust', week: wk }]; s.ambition.closing = { id: 'trust', line: 'x', staffIds: [], productId: null, canFail: false }; return s; };

  it('opens in year 10, and only with a reached ambition', () => {
    const s = company('trust', { week: 600 });
    expectFail(expect, dispatch, s, { type: 'retire', via: 'ambition' }, 'Reach what you are for first');
    const early = finished(519);
    expect(retireOptions(early).ambition).toEqual({ ok: false, reason: 'Opens in year 10', id: 'trust' });
    expectFail(expect, dispatch, early, { type: 'retire', via: 'ambition' }, 'Opens in year 10');
  });

  it('is a win with words of its own', () => {
    const s = finished(520);
    expect(dispatch(s, { type: 'retire', via: 'ambition' }).ok).toBe(true);
    expect(s.gameOver).toMatchObject({ won: true, reason: 'retired', retiredVia: 'ambition', ambitionId: 'trust' });
    expect(s.gameOver.epilogue[0]).toContain('an ordinary day when nothing broke');
    for (const id of AMBITIONS) expect(EPILOGUES.some((e) => e.id === `ambition_${id}`)).toBe(true);
  });

  it('or keeps going, and survives a save until the player says so', () => {
    const s = reload(finished(520));
    expect(s.ambition.closing.id).toBe('trust');
    expect(dispatch(s, { type: 'closeAmbition' }).ok).toBe(true);
    expect(s.ambition.closing).toBe(null);
    expectFail(expect, dispatch, s, { type: 'closeAmbition' }, 'Nothing to close');
    expect(retireOptions(s).ambition.ok).toBe(true);
  });
});

describe('changing your mind', () => {
  it('waits a year, starts from zero and lowers Purpose at most', () => {
    const s = company('people');
    s.purpose.value = 90;
    s.purpose.tests.push({ week: 1, text: 'x', delta: 3 });
    expectFail(expect, dispatch, s, { type: 'changeAmbition', id: 'growth' }, 'You can change again in 52 weeks');
    s.week = 451;
    expect(ambitionStatus(s).change).toEqual({ ok: false, reason: 'You can change again in 1 week', week: 452 });
    s.week = 452;
    expect(ambitionStatus(s).change).toEqual({ ok: true, reason: null, week: null });
    expectFail(expect, dispatch, s, { type: 'changeAmbition', id: 'fame' }, 'No such ambition');
    expectFail(expect, dispatch, s, { type: 'changeAmbition', id: 'people' }, 'That is already what you are for');
    expect(dispatch(s, { type: 'changeAmbition', id: 'growth' }).ok).toBe(true);
    expect(s.ambition).toMatchObject({ id: 'growth', pickedWeek: 452, since: 452, stage: 0 });
    expect(s.purpose).toMatchObject({ mission: 'growth', value: B.ambition.purposeStart.growth, tests: [{ week: 1 }] });
    s.purpose.value = 20;
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'craft' });
    expect(s.purpose.value).toBe(20);
  });

  it('halfway, begins at step 1 against what the company has now', () => {
    const s = company('people', { customers: 900000 });
    for (const p of s.staff) p.mood = 'ok';
    reachStep(s, 0);
    for (let i = 0; i < 14; i++) junior(s);
    reachStep(s, 1);
    s.week += 52;
    dispatch(s, { type: 'changeAmbition', id: 'trust' });
    expect(s.ambition).toMatchObject({ stage: 0, since: s.week, steps: [{ count: 0, target: 52, week: null }, { count: 0, target: null }, { count: 0, target: null }] });
    expect(week(s)).toEqual([]);
    reachStep(s, 0);
    expect(s.ambition.steps[1].target).toBe(1125000);
    expect(weeks(s, 5)).toEqual([]);
    s.week += 52;
    dispatch(s, { type: 'changeAmbition', id: 'people' });
    expect(s.ambition.steps.map((x) => [x.count, x.target])).toEqual([[0, 52], [0, null], [0, null]]);
    reachStep(s, 0);
    expect(s.ambition.steps[1].target).toBe(19);
    expect(week(s)).toEqual([]);
  });

  it('keeps what was reached, and never goes back to it', () => {
    const s = company('trust', { week: 600 });
    s.ambition.finished = [{ id: 'trust', week: 590 }];
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'growth' });
    s.week += 52;
    expectFail(expect, dispatch, s, { type: 'changeAmbition', id: 'trust' }, 'You have reached that one');
    expect(retireOptions(s).ambition).toMatchObject({ ok: true, id: 'trust' });
    expect(ambitionScore(s)).toBe(1.1);
  });
});

describe('saves, takeovers and the switch', () => {
  // As a save from before the feature: no ambition in it.
  const older = (s) => { delete s.ambition; B.ambition.enabled = true; return reload(s); };

  it('an older save goes for the answer it gave, with a free change', () => {
    B.ambition.enabled = false;
    const s = company('people', { week: 700, stage: 2 });
    expect(s.ambition).toBe(null);
    const loaded = older(s);
    expect(loaded.ambition).toMatchObject({ id: 'people', pickedWeek: 700, since: 700, freeChange: true });
    expect(asked(loaded)).toBe(false);
    expect(dispatch(loaded, { type: 'changeAmbition', id: 'craft' }).ok).toBe(true);
    expect(loaded.ambition.freeChange).toBe(false);
  });

  it('an older save that was never asked gets the question, however far past the Office Floor', () => {
    B.ambition.enabled = false;
    for (const era of ['classic', 'chatgbt', 'agents']) {
      const s = company(null, { week: 300, era, stage: 2 });
      s.goals.mrr_1m = { done: true, week: 150 };
      s.era.since = 298;
      const loaded = older(s);
      expect(loaded.ambition).toBe(null);
      expect(asked(loaded), era).toBe(true);
      B.ambition.enabled = false;
    }
  });

  it('an older save far along has no step reached at once', () => {
    for (const id of AMBITIONS) {
      B.ambition.enabled = false;
      const s = company(id, { week: 700, stage: 2, customers: 900000 });
      dialsTo(s, 1);
      s.goals.mrr_1m = { done: true, week: 200 };
      for (let i = 0; i < 40; i++) junior(s);
      for (let i = 0; i < 6; i++) release(s, 9.6);
      const loaded = older(s);
      expect(loaded.ambition.id).toBe(id);
      expect(weeks(loaded, 12), id).toEqual([]);
      expect(loaded.ambition.stage).toBe(0);
    }
  });

  it('a company taken over is asked anew, with nothing of the last boss\'s answer', () => {
    const s = createGame({ seed: 1, startEra: 'agents', startMode: 'takeover' });
    expect(s.officeStage).toBeGreaterThan(0);
    expect(s).toMatchObject({ ambition: null, purpose: null });
    expect(ambitionPiece(s)).toBe(null);
    expect(s.asks.some((a) => a.ref.eventId === 'mission_statement')).toBe(false);
    expect(asked(s)).toBe(true);
  });

  it('is nothing at all while it is off', () => {
    B.ambition.enabled = false;
    const s = company('growth', { era: 'classic' });
    dialsTo(s, 1);
    expect(s.ambition).toBe(null);
    const before = snapshot(s);
    ambitionSystem(makeCtx(s));
    expect(snapshot(s)).toBe(before);
    expect(ambitionStatus(s)).toBe(null);
    expect(ambitionStatus(s, 'growth')).toBe(null);
    s.purpose = null;
    expect(asked(s)).toBe(false);
  });

  it('every status is whole and leaves the game alone', () => {
    const s = company('craft');
    const before = snapshot(s);
    for (const id of AMBITIONS) {
      const st = ambitionStatus(s, id);
      expect(st.steps.map((x) => x.key)).toEqual([1, 2, 3].map((n) => `${id}.${n}`));
      for (const x of st.steps) { expect(x.name.length).toBeLessThanOrEqual(41); expect(x.rule).toMatch(/\.$/); expect(x.target === null || x.target > 0).toBe(true); }
      expect(AMBITION_DATA[id].chat).toHaveLength(3);
      expect(JSON.parse(JSON.stringify(st))).toEqual(st);
    }
    expect(snapshot(s)).toBe(before);
  });
});

describe('the bots that go for one', () => {
  it('pick theirs, whatever they would have answered', () => {
    for (const id of AMBITIONS) {
      const s = company(null);
      raiseDecision(makeCtx(s), 'mission_statement', null, { asked: true });
      botDecide('balanced', s, { ambition: id });
      expect(s.ambition.id).toBe(id);
    }
  });

  it('turn the dials their way, and back while the money is short', () => {
    const s = company('growth');
    s.unlocks.automation = 0;
    s.cash = 5e7;
    botTurn('balanced', s, { ambition: 'growth' });
    expect(Object.values(s.automation).map((a) => a.level)).toEqual(Array(6).fill(1));
    s.cash = 1;
    s.products[0].mrr = 0;
    botTurn('balanced', s, { ambition: 'growth' });
    expect(s.automation.engineering.level).toBe(0.5);
  });
});
