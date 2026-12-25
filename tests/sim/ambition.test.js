import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tick, dispatch, AMBITIONS, ambitionStatus, ambitionScore, retireOptions, scoreRun } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { ambitionSystem, incomePerPerson } from '../../src/sim/ambition.js';
import { purposeSystem, setMission } from '../../src/sim/purpose.js';
import { launchMoonshot } from '../../src/sim/moonshot.js';
import { raiseDecision } from '../../src/sim/events.js';
import { headAsk } from '../../src/sim/asks.js';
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

// A company past its first $1M month that has just picked `id`.
function company(id, { week = 400, customers = 12000, era = 'agents' } = {}) {
  const s = classicGame();
  s.week = week;
  s.era = { id: era, since: 0 };
  addProduct(s, { model: null, angle: 'web', customers, mrr: 1_300_000 });
  s.goals.mrr_1m = { done: true, week };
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
const junior = (s, over = {}) => addStaff(s, 'engineer', 'senior', { mood: 'ok', meaning: 80, growth: [{ week: 1, kind: 'promoted', detail: { seniority: 'mid' } }, { week: 2, kind: 'promoted', detail: { seniority: 'senior' } }], ...over });
const release = (s, score, { fresh = true, byAgents = false } = {}) => {
  const p = addProduct(s, { score, byAgents, model: null, angle: 'web' });
  return { type: 'launch', productId: p.id, prevScore: fresh ? null : 5 };
};
const dialsTo = (s, level) => { for (const a of Object.values(s.automation)) a.level = level; };
const bad = { type: 'incident', kind: 'outage', caught: false, severity: 3 };
const steps = (s) => ambitionStatus(s).steps;

describe('the answer to "What are we for?"', () => {
  it('has the same four answers as the card, in the card\'s order', () => {
    expect(AMBITIONS).toEqual(EVENTS.mission_statement.choices.map((c) => c.effects.mission));
  });

  it('is asked after the first $1M month, without a word about agents before they exist', () => {
    const s = company(null, { era: 'classic' });
    purposeSystem(makeCtx(s));
    expect(s.asks.map((a) => a.ref.eventId)).toContain('mission_statement');
    raiseDecision(makeCtx(s), 'mission_statement', null, { asked: true });
    expect(s.pendingDecision.text).toContain('A million dollars in one month');
    expect(s.pendingDecision.text).not.toMatch(/agent/i);
  });

  it('is asked at its old time when the Agents era comes first', () => {
    const s = company(null);
    s.goals.mrr_1m = { done: false, week: null };
    s.era.since = s.week - B.missionAfterWeeks + 1;
    purposeSystem(makeCtx(s));
    expect(s.asks).toEqual([]);
    s.week++;
    purposeSystem(makeCtx(s));
    expect(s.asks.map((a) => a.ref.eventId)).toContain('mission_statement');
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

  it('becomes the ambition, counted from the pick', () => {
    const s = company('people');
    expect(s.ambition).toMatchObject({ id: 'people', pickedWeek: 400, since: 400, base: { grown: 0, customers: 12000 }, stage: 0, finished: [], closing: null });
    expect(s.ambition.steps.map((x) => x.target)).toEqual([10, 52, 52]);
  });

  it('waits for the first $1M month when it was given before', () => {
    const s = company(null);
    s.goals.mrr_1m = { done: false, week: null };
    setMission(s, 'trust');
    weeks(s, 60);
    expect(s.ambition.since).toBe(null);
    expect(ambitionStatus(s).waits).toBe('Starts with your first $1M month');
    s.goals.mrr_1m = { done: true, week: s.week };
    week(s);
    expect(s.ambition.since).toBe(s.week);
    expect(steps(s)[0].have).toBe(0);
    expect(ambitionStatus(s).waits).toBe(null);
  });
});

describe('when the question and the steps start', () => {
  const kept = { asked: B.ambition.asked, starts: B.ambition.starts };
  const starts = (id, list) => { B.ambition.starts = { ...kept.starts, [id]: list }; };
  // A company of the Classic years that hasn't had its first $1M month.
  const early = (id) => {
    const s = company(null, { era: 'classic' });
    s.goals.mrr_1m = { done: false, week: null };
    if (id) setMission(s, id);
    return s;
  };
  afterEach(() => { Object.assign(B.ambition, kept); });

  it('has a start for each step of each ambition: at once, a week or a goal', () => {
    const { goals } = classicGame();
    const known = (when) => when === null || Number.isInteger(when) || when in goals;
    expect(Object.keys(B.ambition.starts)).toEqual(AMBITIONS);
    for (const list of Object.values(B.ambition.starts)) { expect(list).toHaveLength(3); expect(list.every(known)).toBe(true); }
    expect(known(B.ambition.asked)).toBe(true);
  });

  it('asks in a set week, or with another goal', () => {
    const asked = (s) => { purposeSystem(makeCtx(s)); return s.asks.some((a) => a.ref.eventId === 'mission_statement'); };
    B.ambition.asked = 401;
    const s = early();
    expect(asked(s)).toBe(false);
    s.week++;
    expect(asked(s)).toBe(true);
    B.ambition.asked = 'mrr_100k';
    const other = early();
    other.goals.mrr_100k = { done: false, week: null };
    expect(asked(other)).toBe(false);
    other.goals.mrr_100k = { done: true, week: 400 };
    expect(asked(other)).toBe(true);
  });

  it('counts a step from its own start, against what the company has then', () => {
    starts('trust', [null, 'mrr_1m', 410]);
    const s = early('trust');
    expect(s.ambition).toMatchObject({ since: 400, base: { customers: 12000 } });
    expect(s.ambition.steps.map((x) => x.target)).toEqual([52, null, null]);
    expect(ambitionStatus(s).waits).toBe(null);
    expect(steps(s).map((x) => x.waits)).toEqual([null, 'Starts with your first $1M month', 'Starts in 10 weeks']);
    weeks(s, 9);
    expect(steps(s).map((x) => [x.have, x.waits])).toEqual([[9, null], [0, 'Starts with your first $1M month'], [0, 'Starts in 1 week']]);
    s.products[0].customers = 40000;
    s.goals.mrr_1m = { done: true, week: s.week };
    week(s);
    expect(s.ambition.steps.map((x) => [x.count, x.target])).toEqual([[10, 52], [0, 50000], [0, 208]]);
    expect(s.ambition).toMatchObject({ since: 400, base: { customers: 12000 } });
    week(s);
    expect(steps(s).map((x) => [x.have, x.waits])).toEqual([[11, null], [40000, null], [1, null]]);
  });

  it('never takes a step that has not started for reached', () => {
    starts('people', ['mrr_1m', null, null]);
    const s = early('people');
    s.era.id = 'agents';
    for (let i = 0; i < 12; i++) junior(s);
    for (const p of s.staff) Object.assign(p, { mood: 'ok', meaning: 90 });
    expect(weeks(s, 5).filter((e) => e.type === 'ambitionStep')).toEqual([]);
    expect(steps(s).map((x) => x.have)).toEqual([0, 5, 0]);
    expect(steps(s)[2].waits).toBe('Opens after step 1');
    expect(ambitionStatus(s).next).toBe(1);
  });

  it('says it once when all three wait for the same thing, on the card too', () => {
    const s = early();
    for (const id of AMBITIONS) expect(ambitionStatus(s, id).waits).toBe('Starts with your first $1M month');
    starts('craft', ['mrr_1m', null, 'mrr_1m']);
    expect(ambitionStatus(s, 'craft').waits).toBe(null);
    expect(ambitionStatus(s, 'craft').steps.map((x) => x.waits)).toEqual(['Starts with your first $1M month', null, 'Starts with your first $1M month']);
  });
});

describe('Make software people love', () => {
  it('counts new products at 8 or more, and one release at 9 or more', () => {
    const s = company('craft');
    week(s, [release(s, 8.5), release(s, 7.9)]);
    expect(steps(s).map((x) => x.have)).toEqual([8.5, 1, 1]);
    const events = week(s, [release(s, 9.1, { fresh: false })]);
    expect(events[0]).toMatchObject({ type: 'ambitionStep', id: 'craft', step: 0, stage: 1, name: 'A release at 9+' });
    expect(steps(s).map((x) => x.have)).toEqual([9, 1, 1]);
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

  it('counts a moonshot that works', () => {
    const s = company('craft');
    launchMoonshot(makeCtx(s), { name: 'Icarus' });
    week(s);
    expect(steps(s).map((x) => x.have)).toEqual([8.6, 1, 1]);
    week(s);
    expect(steps(s)[1].have).toBe(1);
  });
});

describe('A place where people grow', () => {
  it('asks for five more than today, and at least ten', () => {
    const s = company(null);
    for (let i = 0; i < 8; i++) junior(s);
    addStaff(s, 'engineer', 'senior');
    expect(ambitionStatus(s, 'people').steps[0].name).toBe('13 seniors who joined as juniors');
    expect(ambitionStatus(s, 'people').today).toBe('Today: 8 of your seniors joined as juniors');
  });

  it('adds up weeks without anybody worn out, and forgets none', () => {
    const s = company('people');
    for (const p of s.staff) p.mood = 'ok';
    weeks(s, 30);
    s.staff[0].mood = 'coasting';
    weeks(s, 5);
    expect(steps(s)[1].have).toBe(30);
    s.staff[0].mood = 'away';
    weeks(s, 2);
    expect(steps(s)[1].have).toBe(32);
  });

  it('opens its last step after the first one, in the Agents era', () => {
    const s = company('people', { era: 'classic' });
    for (const p of s.staff) Object.assign(p, { mood: 'ok', meaning: 90 });
    week(s);
    expect(steps(s)[2]).toMatchObject({ waits: 'Opens after step 1', have: 0 });
    for (let i = 0; i < 10; i++) junior(s);
    week(s);
    expect(steps(s)[2]).toMatchObject({ waits: 'Opens in the Agents era', have: 0 });
    s.staff = s.staff.filter((p) => p.founder);
    s.era.id = 'agents';
    week(s);
    expect(steps(s)[2]).toMatchObject({ waits: null, have: 1 });
    s.staff[0].meaning = 0;
    s.staff[1].meaning = 0;
    week(s);
    expect(steps(s)[2].have).toBe(1);
  });
});

describe('The company customers trust', () => {
  it('starts over after a bad incident that nobody caught, and only then', () => {
    const s = company('trust');
    weeks(s, 10);
    week(s, [{ ...bad, severity: 2 }, { ...bad, caught: true }]);
    expect(steps(s).map((x) => x.have)).toEqual([11, 12000, 11]);
    week(s, [bad]);
    expect(steps(s).map((x) => x.have)).toEqual([0, 12000, 0]);
    expect(ambitionStatus(s).today).toBe('Today: 0 weeks since a bad incident');
  });

  it('keeps the first year once it is reached', () => {
    const s = company('trust');
    const events = weeks(s, 52);
    expect(events.filter((e) => e.type === 'ambitionStep')).toHaveLength(1);
    week(s, [bad]);
    expect(steps(s)[0]).toMatchObject({ have: 52, week: 452 });
    expect(steps(s)[2].have).toBe(0);
  });

  it('asks for a quarter more customers, and at least 25,000', () => {
    expect(steps(company('trust')).at(1).name).toBe('25,000 customers');
    expect(steps(company('trust', { customers: 40960 })).at(1).name).toBe('51,200 customers');
  });
});

describe('Grow as fast as the tools allow', () => {
  it('counts dials, then weeks with checked agents and with enough income a person', () => {
    const s = company('growth');
    s.automation.engineering.level = 1;
    week(s);
    expect(steps(s).map((x) => x.have)).toEqual([1, 0, 0]);
    dialsTo(s, 1);
    week(s);
    expect(steps(s).map((x) => x.have)).toEqual([6, 0, 1]);
    for (let i = 0; i < 40; i++) addStaff(s, 'engineer', 'senior', { mood: 'ok', assignment: { type: 'oversight', targetId: null } });
    week(s);
    expect(steps(s).map((x) => x.have)).toEqual([6, 1, 1]);
  });

  it('says it starts when the agents arrive', () => {
    const s = company(null, { era: 'classic' });
    expect(ambitionStatus(s, 'growth').today).toBe('Starts when the agents arrive');
    expect(ambitionStatus(s, 'growth').steps.map((x) => x.waits)).toEqual(Array(3).fill('Starts when the agents arrive'));
  });

  it('asks less of the starts with a lower bar for going public', () => {
    const s = company('growth');
    expect(incomePerPerson(s)).toBe(60000);
    s.founding.startEra = 'plateau';
    expect(incomePerPerson(s)).toBe(39000);
    expect(ambitionStatus(s, 'trust').steps[1].target).toBe(16300);
    s.founding.startEra = 'dotcom';
    expect(incomePerPerson(s)).toBe(60000);
  });
});

describe('reaching a step', () => {
  it('pays eight weeks of income, once per company, and a founder says something', () => {
    const s = company('growth');
    dialsTo(s, 1);
    const cash = s.cash;
    const events = week(s);
    const paid = Math.round(8 * 1_300_000 * 12 / 52);
    expect(s.cash - cash).toBe(paid);
    expect(ambitionStatus(s).pays).toBe(paid);
    expect(events.map((e) => e.type)).toEqual(['ambitionStep', 'chat']);
    expect(events[0]).toEqual({ type: 'ambitionStep', id: 'growth', step: 0, stage: 1, name: 'All agents at 100%', paid });
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'trust' });
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'growth' });
    expect(steps(s)[0].pays).toBe(false);
    const again = s.cash;
    expect(week(s)[0]).toMatchObject({ type: 'ambitionStep', paid: 0 });
    expect(s.cash).toBe(again);
  });

  it('counts the ones reached, in any order', () => {
    const s = company('trust', { customers: 12000 });
    s.products[0].customers = 60000;
    expect(week(s)[0]).toMatchObject({ step: 1, stage: 1 });
    expect(s.ambition.stage).toBe(1);
    expect(ambitionStatus(s)).toMatchObject({ stage: 1, next: 0 });
  });

  it('finishes with the last missing one: a scene, a trophy and a better score', () => {
    const s = company('people');
    for (let i = 0; i < 10; i++) junior(s);
    for (const p of s.staff) Object.assign(p, { mood: 'ok', meaning: 90 });
    const before = scoreRun({ ...s, gameOver: { won: true } }).score;
    expect(ambitionScore(s)).toBe(1);
    const events = weeks(s, 52);
    const done = events.filter((e) => e.type === 'ambitionDone');
    expect(events.filter((e) => e.type === 'ambitionStep')).toHaveLength(2);
    expect(done).toHaveLength(1);
    expect(done[0].closing).toMatchObject({ id: 'people', line: '10 seniors who joined as juniors are still here.', productId: null, canFail: false });
    expect(done[0].closing.staffIds).toHaveLength(10);
    expect(s.ambition).toMatchObject({ stage: 3, finished: [{ id: 'people', week: 452 }], closing: done[0].closing });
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
    expect(s.purpose).toMatchObject({ mission: 'growth', value: 40, tests: [{ week: 1 }] });
    s.purpose.value = 20;
    s.ambition.freeChange = true;
    dispatch(s, { type: 'changeAmbition', id: 'craft' });
    expect(s.purpose.value).toBe(20);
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

describe('saves and the switch', () => {
  it('an older save goes for the answer it gave, with a free change', () => {
    B.ambition.enabled = false;
    const s = company('people', { week: 700 });
    expect(s.ambition).toBe(null);
    delete s.ambition;
    B.ambition.enabled = true;
    const loaded = reload(s);
    expect(loaded.ambition).toMatchObject({ id: 'people', pickedWeek: 700, since: 700, freeChange: true });
    expect(dispatch(loaded, { type: 'changeAmbition', id: 'craft' }).ok).toBe(true);
    expect(loaded.ambition.freeChange).toBe(false);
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
    purposeSystem(makeCtx(s));
    expect(s.asks).toEqual([]);
  });

  it('every status is whole and leaves the game alone', () => {
    const s = company('craft');
    const before = snapshot(s);
    for (const id of AMBITIONS) {
      const st = ambitionStatus(s, id);
      expect(st.steps.map((x) => x.key)).toEqual([1, 2, 3].map((n) => `${id}.${n}`));
      for (const x of st.steps) { expect(x.name.length).toBeLessThanOrEqual(34); expect(x.rule).toMatch(/\.$/); expect(Number.isInteger(x.target)).toBe(true); }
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
