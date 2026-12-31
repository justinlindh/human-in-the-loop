// A squad's lead hands out work (#3458), all behind B.squadLeads.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch, leadInfo, leadPreview, tick } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { rightJob } from '../../src/sim/squad-leads.js';
import { outputMult } from '../../src/sim/staff.js';
import { strainDelta } from '../../src/sim/strain.js';
import { advice } from '../../src/sim/advisors.js';
import { securityPosture } from '../../src/sim/incidents.js';
import { maintenanceNeed, shortOf, supportLoad } from '../../src/sim/products.js';
import { planWork, projectRates } from '../../src/sim/work.js';
import { B } from '../../src/sim/balance.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addProduct, addDesks, expectFail } from './helpers.js';

const L = B.squadLeads;
let keep;
beforeEach(() => { keep = structuredClone(L); L.enabled = true; });
afterEach(() => { Object.assign(L, keep); });

const run = (s, name) => { const ctx = makeCtx(s); getSystems().find((x) => x.name === name).fn(ctx); return ctx.events; };
// One week as in tick(): the systems run first, and the player sees the next week.
const system = (s) => { const events = run(s, 'squad-leads'); s.week++; return events; };
const of = (events, type) => events.filter((e) => e.type === type);
const job = (type, targetId = null) => ({ type, targetId });
const jobs = (...people) => people.map((p) => p.assignment.type);

// A company at week 300 with an office floor, no staff, no products and no agents.
function company({ products = false } = {}) {
  const s = game(1);
  Object.assign(s, { week: 300, candidatesWeek: 300, cash: 1e6, staff: [], rival: null, officeStage: 1, squads: [] });
  s.unlocks.squads = 0;
  addDesks(s, 12);
  for (const fn of Object.keys(s.automation)) s.automation[fn].level = 0;
  if (products) addProduct(s, { model: null, customers: 10, novelty: 9 });
  return s;
}
// The same with one small product that is looked after, old enough to be attacked.
function guarded() {
  const s = company({ products: true });
  Object.assign(s.products[0], { launchedWeek: 0, mrr: 5000 });
  person(s, { assignment: job('support'), level: 20 }, 'support');
  for (let i = 0; i < 3; i++) person(s, { assignment: job('maintenance'), level: 20 });
  return s;
}
const person = (s, over = {}, role = 'engineer') => {
  const p = addStaff(s, role, over.seniority ?? 'mid', { mood: 'ok', traits: [], level: 10, xp: 0, strain: 0, meaning: 60, remote: false, menteeId: null, assignment: job('idle'), ...over });
  (s.flags.vacationDue ??= {})[p.id] = s.week + 500;
  return p;
};
const squad = (s, members, lead = null) => {
  const { squadId } = dispatch(s, { type: 'createSquad', name: `Squad ${s.squads.length + 1}`, memberIds: members.map((p) => p.id) });
  if (lead) dispatch(s, { type: 'setSquadLead', squadId, staffId: lead.id });
  return s.squads.find((q) => q.id === squadId);
};
const lead = (s, level = 18, over = {}) => person(s, { level, seniority: 'senior', assignment: job('hardProblem'), ...over });
const start = (s, kind = 'refactor', more = {}) => {
  const res = dispatch(s, { type: 'startProject', kind, ...more });
  if (!res.ok) throw new Error(res.reason);
  return s.projects.find((j) => j.id === res.projectId);
};
const fresh = (s, size = 'small') => {
  const j = start(s, s.projects.some((x) => x.kind === 'refactor') ? 'craft' : 'refactor');
  return Object.assign(j, { kind: 'new', size, name: `New ${size}`, category: 'email', angle: 'summarizer' });
};
const on = (j, ...people) => { for (const p of people) p.assignment = job('project', j.id); };
const weeks = (s, n, each = () => {}) => { const out = []; for (let i = 0; i < n; i++) { out.push(...system(s)); each(i + 1); } return out; };
function reload(s) {
  const slots = new Map();
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, String(v)), removeItem: (k) => slots.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
}

describe('switched off', () => {
  beforeEach(() => { L.enabled = false; });

  it('sets no field, sends no event, refuses giveToLead and answers null', () => {
    const s = company({ products: true });
    const boss = lead(s), a = person(s), b = person(s);
    const q = squad(s, [boss, a, b], boss);
    const j = start(s);
    dispatch(s, { type: 'postSquad', squadId: q.id, posting: job('project', j.id) });
    dispatch(s, { type: 'assign', staffId: a.id, assignment: job('maintenance') });
    j.progress = j.pointsNeeded - 0.01;
    const events = [];
    for (let i = 0; i < 4; i++) { if (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 }); events.push(...tick(s)); }
    expect(events.filter((e) => ['leadGaveWork', 'squadMemberWaiting', 'squadLeadLost'].includes(e.type))).toEqual([]);
    for (const p of s.staff) expect(p).not.toHaveProperty('placedBy');
    for (const x of ['waiting', 'moves']) expect(q).not.toHaveProperty(x);
    expect(s.flags).not.toHaveProperty('squadLeads');
    expect(leadInfo(s, q.id)).toBeNull();
    expect(leadPreview(s, q.id, a.id)).toBeNull();
    expectFail(expect, dispatch, s, { type: 'giveToLead', squadId: q.id, staffIds: null }, 'Not available yet');
  });

  it('a lead does all of their own work, and a finished project benches the squad', () => {
    const s = company({ products: true });
    const boss = lead(s), a = person(s);
    const before = outputMult(s, boss);
    const q = squad(s, [boss, a], boss);
    expect(outputMult(s, boss)).toBe(before);
    const j = start(s);
    dispatch(s, { type: 'postSquad', squadId: q.id, posting: job('project', j.id) });
    j.progress = j.pointsNeeded;
    const ctx = makeCtx(s);
    for (const n of ['work', 'projects']) getSystems().find((x) => x.name === n).fn(ctx);
    expect(q.benchUntil).toBe(s.week + B.squadBenchWeeks);
  });
});

describe('how good a lead is', () => {
  it('goes by level alone, from 5 to 18, in three words', () => {
    const s = company();
    const at = (level) => { s.squads = []; const p = lead(s, level); return leadPreview(s, squad(s, [p]).id, p.id); };
    const all = [1, 5, 8, 9, 10, 12, 14, 15, 18, 30].map(at);
    expect(all.map((x) => Math.round(x.good * 100))).toEqual([0, 0, 23, 31, 38, 54, 69, 77, 100, 100]);
    expect(all.map((x) => x.word)).toEqual(['weak', 'weak', 'weak', 'weak', 'okay', 'okay', 'okay', 'good', 'good', 'good']);
  });

  it('costs them 2.5% of their own work for each other member, away or not', () => {
    const s = company();
    const boss = lead(s), others = [person(s), person(s), person(s), person(s, { mood: 'away', assignment: job('sabbatical'), sabbaticalWeeksLeft: 9 })];
    const alone = outputMult(s, boss), mate = outputMult(s, others[0]);
    const q = squad(s, [boss, ...others]);
    expect(leadPreview(s, q.id, boss.id).ownWork).toBeCloseTo(0.9);
    expect(outputMult(s, boss)).toBe(alone);
    dispatch(s, { type: 'setSquadLead', squadId: q.id, staffId: boss.id });
    expect(outputMult(s, boss)).toBeCloseTo(alone * 0.9, 10);
    expect(outputMult(s, others[0])).toBe(mate);
    expect(leadInfo(s, q.id)).toMatchObject({ staffId: boss.id, good: 1, word: 'good', ownWork: 0.9 });
  });

  it('shows before the choice what gets worse, and changes nothing', () => {
    const s = company({ products: true });
    s.products[0].customers = 60000;
    const boss = person(s, { assignment: job('maintenance') }), a = person(s), b = person(s);
    const q = squad(s, [boss, a, b]);
    expect(shortOf(planWork(s).maintenance, maintenanceNeed(s))).toBeGreaterThan(0);
    const before = JSON.stringify(s);
    const x = leadPreview(s, q.id, boss.id);
    expect(x.worse.map((w) => w.label)).toContain('Maintenance covered');
    expect(leadPreview(s, q.id, 'nobody')).toBeNull();
    expect(leadPreview(s, 'nothing', boss.id)).toBeNull();
    expect(leadInfo(s, q.id)).toBeNull();
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('what the lead hands out', () => {
  it('the best lead places somebody the week they have nothing to do', () => {
    const s = company();
    const boss = lead(s), a = person(s);
    const q = squad(s, [boss, a], boss);
    const j = start(s);
    const rng = JSON.stringify(s.rng);
    const events = system(s);
    expect(a.assignment).toEqual(job('project', j.id));
    expect(a.placedBy).toBe('lead');
    expect(of(events, 'leadGaveWork')).toEqual([{ type: 'leadGaveWork', squadId: q.id, staffId: a.id, assignment: job('project', j.id) }]);
    expect(q.moves).toEqual([{ week: 300, staffId: a.id, assignment: job('project', j.id) }]);
    expect(q.waiting).toEqual([]);
    expect(events.filter((e) => e.type === 'toast')).toEqual([]);
    expect(JSON.stringify(s.rng)).toBe(rng);
  });

  it('in this order for an engineer: a project nobody is on, maintenance, a new product short of people, support, the usual job', () => {
    const s = company({ products: true });
    const boss = lead(s), a = person(s), helper = person(s);
    squad(s, [boss, a], boss);
    expect(shortOf(supportLoad(s).have, supportLoad(s).need)).toBeGreaterThan(0.05);
    expect(rightJob(s, a)).toEqual(job('maintenance'));
    for (let i = 0; i < 3; i++) person(s, { assignment: job('maintenance'), level: 20 });
    expect(shortOf(planWork(s).maintenance, maintenanceNeed(s))).toBe(0);
    expect(rightJob(s, a)).toEqual(job('support'));
    const big = fresh(s, 'large');
    on(big, helper);
    expect(rightJob(s, a)).toEqual(job('project', big.id));
    s.products[0].customers = 60000;
    for (const p of s.staff) if (p.assignment.type === 'maintenance') p.assignment = job('sales');
    expect(shortOf(planWork(s).maintenance, maintenanceNeed(s))).toBeGreaterThan(0.05);
    expect(rightJob(s, a)).toEqual(job('maintenance'));
    const alone = start(s);
    expect(rightJob(s, a)).toEqual(job('project', alone.id));
  });

  it('designers and founders put new products before support too, and nobody else changes', () => {
    const s = company({ products: true });
    s.products[0].customers = 60000;
    for (let i = 0; i < 9; i++) person(s, { assignment: job('maintenance'), level: 20 });
    const boss = lead(s), drawer = person(s, {}, 'designer'), founder = person(s, { founder: true }, 'support'), helper = person(s, {}, 'support');
    squad(s, [boss, drawer, founder, helper], boss);
    const j = fresh(s, 'large');
    on(j, person(s));
    expect(shortOf(supportLoad(s).have, supportLoad(s).need)).toBeGreaterThan(0.05);
    expect([drawer, founder, helper].map((p) => rightJob(s, p))).toEqual([job('project', j.id), job('project', j.id), job('support')]);
  });

  it('new products are filled up to their size, everything else to two, and an update or a craft project to one', () => {
    const s = company();
    const boss = lead(s), a = person(s);
    squad(s, [boss, a], boss);
    const crew = [];
    const most = (j) => { let n = 0; for (const p of crew) p.assignment = job('idle'); while (rightJob(s, a)?.targetId === j.id && n < 9) { crew[n] ??= person(s); on(j, crew[n]); n++; } s.projects = []; return n; };
    expect(['small', 'medium', 'large'].map((size) => most(fresh(s, size)))).toEqual([2, 3, 5]);
    expect(['refactor', 'research', 'migration', 'y2k_compliance'].map((kind) => { const j = start(s); j.kind = kind; return most(j); })).toEqual([2, 2, 2, 2]);
    expect(['update', 'craft'].map((kind) => { const j = start(s); j.kind = kind; return most(j); })).toEqual([1, 1]);
  });

  it('counts people from outside the squad, and those who are away and come back to it', () => {
    const s = company();
    const boss = lead(s), a = person(s), out = person(s);
    squad(s, [boss, a], boss);
    const j = start(s);
    j.kind = 'update';
    on(j, out);
    expect(rightJob(s, a)).toBeNull();
    Object.assign(out, { mood: 'away', assignment: job('sabbatical'), sabbaticalWeeksLeft: 3 });
    s.flags[`returnTo_${out.id}`] = job('project', j.id);
    expect(rightJob(s, a)).toBeNull();
    delete s.flags[`returnTo_${out.id}`];
    expect(rightJob(s, a)).toEqual(job('project', j.id));
  });

  it('gives projects only to engineers, designers and founders, and cover only to a role that does it', () => {
    const s = company({ products: true });
    s.products[0].customers = 4000;
    const boss = lead(s), seller = person(s, {}, 'sales'), helper = person(s, {}, 'support'), drawer = person(s, {}, 'designer');
    squad(s, [boss, seller, helper, drawer], boss);
    const j = start(s);
    expect(supportLoad(s).need).toBeGreaterThan(0);
    expect(rightJob(s, drawer)).toEqual(job('project', j.id));
    expect(rightJob(s, seller).type).not.toBe('project');
    expect(rightJob(s, helper)).toEqual(job('support'));
    on(j, drawer, boss);
    expect(rightJob(s, drawer)?.type).not.toBe('maintenance');
  });

  it('a lead who knows little gives the right job 40% of the time, the best always', () => {
    const share = (level) => {
      let right = 0;
      for (let i = 0; i < 400; i++) {
        const s = company();
        s.seed = i;
        const boss = lead(s, level), a = person(s);
        L.waitWeeks = 0;
        squad(s, [boss, a], boss);
        const first = start(s);
        for (let k = 0; k < 3; k++) { const j = start(s, 'craft'); j.kind = 'research'; j.pointsNeeded = first.pointsNeeded + 1 + k; }
        const best = rightJob(s, a);
        system(s);
        expect(a.assignment.type).toBe('project');
        if (a.assignment.targetId === best.targetId) right++;
      }
      return right / 400;
    };
    expect(share(5)).toBeGreaterThan(0.33);
    expect(share(5)).toBeLessThan(0.47);
    expect(share(18)).toBe(1);
  }, 60000);

  it('leaves an update to the agents, and still puts somebody on every other project that nobody is on', () => {
    const s = company({ products: true });
    const boss = lead(s), a = person(s), cared = person(s, { assignment: job('maintenance') });
    squad(s, [boss, a, cared], boss);
    person(s, { assignment: job('support'), level: 20 }, 'support');
    for (let i = 0; i < 3; i++) person(s, { assignment: job('maintenance'), level: 20 });
    const j = start(s);
    j.kind = 'update';
    // Somebody on a hard problem moves it a little, which is not what agents do.
    expect(boss.assignment.type).toBe('hardProblem');
    expect(projectRates(s)[j.id]).toBeGreaterThan(0);
    expect(rightJob(s, a)).toEqual(job('project', j.id));
    s.automation.engineering.level = 1;
    expect(rightJob(s, a)).toEqual(job('oversight'));
    weeks(s, 3);
    expect(s.staff.filter((p) => p.assignment.type === 'project')).toEqual([]);
    for (const kind of ['new', 'migration', 'refactor']) {
      Object.assign(j, { kind, size: 'small' });
      expect(rightJob(s, a), kind).toEqual(job('project', j.id));
    }
  });

  it('never adds anybody to an update that has somebody, and never takes anybody off these', () => {
    const s = company({ products: true });
    const boss = lead(s), kept = [person(s, { assignment: job('hardProblem'), seniority: 'senior' }), person(s, { assignment: job('sales') }), person(s, { assignment: job('marketing') })];
    squad(s, [boss, ...kept], boss);
    start(s);
    weeks(s, 10);
    expect(jobs(boss, ...kept)).toEqual(['hardProblem', 'hardProblem', 'sales', 'marketing']);
  });

  it('takes somebody off covered maintenance for a project, but not off a job that is short without them', () => {
    const s = company({ products: true });
    const boss = lead(s), a = person(s, { assignment: job('maintenance') }), b = person(s, { assignment: job('maintenance') });
    squad(s, [boss, a, b], boss);
    s.products[0].customers = 10;
    const without = (n) => shortOf(planWork({ ...s, staff: s.staff.filter((p) => p !== a || n < 1) }).maintenance, maintenanceNeed(s));
    expect(without(1)).toBe(0);
    weeks(s, 3);
    expect(jobs(a, b)).toEqual(['maintenance', 'maintenance']);
    start(s);
    weeks(s, 1);
    expect(jobs(a, b).sort()).toEqual(['maintenance', 'project']);
    s.products[0].customers = 60000;
    const other = start(s, 'craft');
    weeks(s, 3);
    expect(s.staff.some((p) => p.assignment.targetId === other.id)).toBe(false);
  });

  it('security that is short comes after a new product short of people, and before the usual job', () => {
    const s = guarded();
    const boss = lead(s), a = person(s), helper = person(s);
    squad(s, [boss, a], boss);
    expect(securityPosture(s)).toBeLessThan(B.jobs.posture * 0.9);
    expect(rightJob(s, a)).toEqual(job('security'));
    const j = fresh(s, 'small');
    on(j, helper);
    expect(rightJob(s, a)).toEqual(job('project', j.id));
    on(j, helper, boss);
    expect(rightJob(s, a)).toEqual(job('security'));
    s.products[0].customers = 60000;
    for (let i = 0; i < 9; i++) person(s, { assignment: job('maintenance'), level: 20 });
    expect(rightJob(s, a)).toEqual(job('support'));
  });

  it('takes a builder off support for a project even while it is short, unless it is their usual job', () => {
    const s = guarded();
    s.products[0].customers = 60000;
    for (let i = 0; i < 9; i++) person(s, { assignment: job('maintenance'), level: 20 });
    const boss = lead(s), a = person(s, { assignment: job('support') }), usual = person(s, { assignment: job('support'), founder: true }, 'support');
    squad(s, [boss, a, usual], boss);
    weeks(s, 3);
    expect(jobs(a, usual)).toEqual(['support', 'support']);
    const j = start(s);
    weeks(s, 3);
    expect(shortOf(supportLoad(s).have, supportLoad(s).need)).toBeGreaterThan(0.05);
    expect(a.assignment).toEqual(job('project', j.id));
    expect(usual.assignment).toEqual(job('support'));
  });

  it('takes somebody off security for a project even while it is short, unless it is their usual job', () => {
    const s = guarded();
    const boss = lead(s), a = person(s, { assignment: job('security') }), guard = person(s, { assignment: job('security'), founder: true }, 'security');
    squad(s, [boss, a, guard], boss);
    weeks(s, 3);
    expect(securityPosture(s)).toBeLessThan(B.jobs.posture * 0.9);
    expect(jobs(a, guard)).toEqual(['security', 'security']);
    const j = start(s);
    weeks(s, 3);
    expect(a.assignment).toEqual(job('project', j.id));
    expect(guard.assignment).toEqual(job('security'));
  });

  it('somebody at an incident is left alone', () => {
    const s = company();
    const boss = lead(s), a = person(s);
    squad(s, [boss, a], boss);
    start(s);
    s.outage = { productId: 'x', kind: 'hallucination', severity: 2, weeks: 1, unrecoverable: false, responderIds: [a.id], etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '', misread: false };
    system(s);
    expect(a.assignment.type).toBe('idle');
  });

  it('hands out to the lead too, and keeps the last 12 moves', () => {
    const s = company();
    const boss = lead(s, 18, { assignment: job('idle') });
    const q = squad(s, [boss], boss);
    for (let i = 0; i < 15; i++) {
      const j = start(s);
      weeks(s, 1);
      expect(boss.assignment.targetId).toBe(j.id);
      dispatch(s, { type: 'cancelProject', projectId: j.id });
    }
    expect(q.moves).toHaveLength(12);
    expect(q.moves.at(-1).week).toBe(314);
    expect(q.moves[0].week).toBe(303);
  });
});

describe('waiting', () => {
  const waits = (level, n = 300) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const s = company();
      s.seed = i;
      const boss = lead(s, level), a = person(s);
      squad(s, [boss, a], boss);
      start(s);
      system(s);
      let w = 0;
      while (a.assignment.type === 'idle' && w < 20) { weeks(s, 1); w++; }
      out.push(w);
    }
    return { most: Math.max(...out), least: Math.min(...out), mean: out.reduce((x, y) => x + y, 0) / n };
  };

  it('takes up to 14 weeks x (1 - how good) squared, drawn each time', () => {
    const novice = waits(5), rio = waits(8), ryan = waits(12);
    expect(novice).toMatchObject({ least: 0, most: 14 });
    expect(novice.mean).toBeGreaterThan(6.2);
    expect(novice.mean).toBeLessThan(7.8);
    expect(rio).toMatchObject({ least: 0, most: 8 });
    expect(rio.mean).toBeGreaterThan(3.6);
    expect(rio.mean).toBeLessThan(4.7);
    expect(ryan).toMatchObject({ least: 0, most: 3 });
    expect(waits(18, 40).most).toBe(0);
  }, 60000);

  // A squad whose member waits: the lead is away, so nobody gets placed.
  function stuck() {
    const s = company();
    const boss = lead(s, 5), a = person(s), busy = person(s);
    const q = squad(s, [boss, a, busy], boss);
    const j = start(s), other = fresh(s, 'large');
    on(j, busy);
    Object.assign(boss, { mood: 'burnout' });
    return { s, boss, a, busy, q, j, other };
  }

  it('is on the list, and after 4 weeks says so once', () => {
    const { s, a, q } = stuck();
    system(s);
    const shown = () => leadInfo(s, q.id).waiting;
    expect(shown()).toEqual([{ staffId: a.id, weeks: 0 }]);
    expect(of(weeks(s, 3), 'squadMemberWaiting')).toEqual([]);
    expect(shown()).toEqual([{ staffId: a.id, weeks: 3 }]);
    expect(of(weeks(s, 1), 'squadMemberWaiting')).toEqual([{ type: 'squadMemberWaiting', squadId: q.id, staffId: a.id }]);
    expect(shown()).toEqual([{ staffId: a.id, weeks: L.tellWeeks }]);
    expect(of(weeks(s, 5), 'squadMemberWaiting')).toEqual([]);
    expect(shown()).toEqual([{ staffId: a.id, weeks: 9 }]);
  });

  it('nobody is placed while the lead is away or burnt out, and whoever is due goes when they are back', () => {
    for (const mood of ['burnout', 'away']) {
      const { s, boss, a } = stuck();
      Object.assign(boss, { mood });
      system(s);
      weeks(s, 12);
      expect(a.assignment.type).toBe('idle');
      boss.mood = 'ok';
      weeks(s, 1);
      expect(a.assignment.type).toBe('project');
    }
  });

  it('tires every squad mate at work, by 1 each and 3 at most, and nobody else', () => {
    const { s, a, busy, q } = stuck();
    const outside = person(s, { assignment: { ...busy.assignment } });
    const base = strainDelta(s, busy, 0), rest = strainDelta(s, a, 0), out = strainDelta(s, outside, 0);
    const mult = (strainDelta(s, busy, 1) - base) / B.strainSlack;
    system(s);
    expect(strainDelta(s, busy, 0)).toBeCloseTo(base + mult, 8);
    expect(strainDelta(s, a, 0)).toBe(rest);
    expect(strainDelta(s, outside, 0)).toBe(out);
    dispatch(s, { type: 'setSquadMembers', squadId: q.id, memberIds: [...q.memberIds, ...[1, 2, 3, 4].map(() => person(s).id)] });
    weeks(s, 1);
    expect(q.waiting).toHaveLength(5);
    expect(strainDelta(s, busy, 0)).toBeCloseTo(base + 3 * mult, 8);
  });

  it('does not count weeks without any work, which leadInfo tells for the whole squad', () => {
    const s = company();
    const boss = lead(s), a = person(s);
    const q = squad(s, [boss, a], boss);
    expect(of(weeks(s, 6), 'squadMemberWaiting')).toEqual([]);
    expect(q.waiting).toEqual([]);
    expect(leadInfo(s, q.id)).toMatchObject({ waiting: [], noWork: { since: 301, staffIds: [a.id] } });
    const j = start(s);
    expect(leadInfo(s, q.id).noWork).toBeNull();
    weeks(s, 1);
    expect(a.assignment.targetId).toBe(j.id);
  });

  it('a good lead lets a tired member catch their breath for two weeks first, a poor one does not', () => {
    const go = (level) => {
      const s = company();
      const boss = lead(s, level), a = person(s, { strain: 65 }), busy = person(s);
      const q = squad(s, [boss, a, busy], boss);
      on(start(s), busy);
      fresh(s, 'large');
      L.waitWeeks = 0;
      const base = strainDelta(s, busy, 0);
      system(s);
      return { s, a, q, busy, base };
    };
    const good = go(18);
    expect(good.a.assignment.type).toBe('idle');
    expect(good.q.waiting).toEqual([]);
    expect(leadInfo(good.s, good.q.id)).toMatchObject({ tired: [good.a.id], waiting: [], noWork: null });
    expect(strainDelta(good.s, good.busy, 0)).toBe(good.base);
    good.a.strain = 20;
    weeks(good.s, 1);
    expect(good.a.assignment.type).toBe('idle');
    expect(leadInfo(good.s, good.q.id).tired).toEqual([good.a.id]);
    weeks(good.s, 1);
    expect(good.a.assignment.type).toBe('project');
    const poor = go(5);
    expect(poor.a.assignment.type).toBe('project');
    expect(leadInfo(poor.s, poor.q.id).tired).toEqual([poor.a.id]);
  });

  it('somebody the lead means to move keeps working and is not on the list', () => {
    const s = company({ products: true });
    const boss = lead(s, 5), a = person(s, { assignment: job('maintenance') }), b = person(s, { assignment: job('maintenance') });
    const q = squad(s, [boss, a, b], boss);
    s.products[0].customers = 10;
    start(s);
    boss.mood = 'burnout';
    weeks(s, 9);
    expect(jobs(a, b)).toEqual(['maintenance', 'maintenance']);
    expect(q.waiting).toEqual([]);
  });
});

describe('low Meaning, with care on', () => {
  beforeEach(() => { L.care.enabled = true; });
  const hard = job('hardProblem');
  // Somebody who coasts on maintenance that somebody else covers, in a squad with nothing else to do.
  function low(level = 18, over = {}) {
    const s = guarded();
    s.products[0].customers = 10;
    const boss = lead(s, level), a = person(s, { seniority: 'senior', mood: 'coasting', meaning: 30, assignment: job('maintenance'), ...over });
    return { s, boss, a, q: squad(s, [boss, a], boss) };
  }

  it('is off until the owner says yes, and then changes nothing', () => {
    expect(keep.care).toEqual({ enabled: false, until: 60 });
    L.care.enabled = false;
    const { s, a } = low();
    weeks(s, 6);
    expect(a.assignment.type).not.toBe('hardProblem');
    Object.assign(a, { assignment: { ...hard }, placedBy: 'lead', mood: 'ok', meaning: 90 });
    weeks(s, 6);
    expect(a.assignment).toEqual(hard);
  });

  it('the best lead gives somebody who coasts a hard problem, whatever job they have, and says so like any move', () => {
    for (const type of ['idle', 'maintenance', 'security', 'sales']) {
      const { s, a, q } = low(18, { assignment: job(type) });
      const events = system(s);
      expect(a.assignment, type).toEqual(hard);
      expect(a.placedBy).toBe('lead');
      expect(of(events, 'leadGaveWork')).toEqual([{ type: 'leadGaveWork', squadId: q.id, staffId: a.id, assignment: hard }]);
      expect(q.moves.at(-1)).toEqual({ week: 300, staffId: a.id, assignment: hard });
    }
  });

  it('works for people who do not build too', () => {
    const s = guarded();
    const boss = lead(s), a = person(s, { seniority: 'senior', mood: 'coasting', meaning: 30, assignment: job('support') }, 'support');
    squad(s, [boss, a], boss);
    system(s);
    expect(a.assignment).toEqual(hard);
  });

  it('is also for somebody the lead has no other work for', () => {
    const s = company();
    const boss = lead(s), a = person(s, { seniority: 'senior', mood: 'coasting', meaning: 30 });
    squad(s, [boss, a], boss);
    expect(rightJob(s, a)).toBeNull();
    system(s);
    expect(a.assignment).toEqual(hard);
  });

  it('is for seniors only, as for the player, and everybody else gets the usual work', () => {
    for (const seniority of ['junior', 'mid']) {
      const kept = low(18, { seniority });
      weeks(kept.s, 6);
      expect(kept.a.assignment, seniority).toEqual(job('maintenance'));
      expectFail(expect, dispatch, kept.s, { type: 'assign', staffId: kept.a.id, assignment: hard }, 'Hard problems need a senior');
      const free = low(18, { seniority, assignment: job('idle') });
      const usual = rightJob(free.s, free.a);
      system(free.s);
      expect(free.a.assignment, seniority).toEqual(usual);
    }
  });

  it('leaves alone who is on a project, was placed by the player, or is well', () => {
    const { s, a } = low();
    const j = start(s);
    on(j, a);
    weeks(s, 4);
    expect(a.assignment).toEqual(job('project', j.id));
    for (const over of [{ placedBy: 'player' }, { mood: 'ok', meaning: 36 }]) {
      const x = low();
      Object.assign(x.a, over);
      weeks(x.s, 4);
      expect(x.a.assignment.type).toBe('maintenance');
    }
  });

  it('comes after the wait, with a chance of how good the lead is, and otherwise they try again', () => {
    L.waitWeeks = 0;
    let first = 0, later = 0;
    for (let i = 0; i < 300; i++) {
      const { s, a } = low(12);
      s.seed = i;
      system(s);
      if (a.assignment.type === 'hardProblem') { first++; continue; }
      weeks(s, 12);
      if (a.assignment.type === 'hardProblem') later++;
    }
    expect(first / 300).toBeGreaterThan(0.45);
    expect(first / 300).toBeLessThan(0.63);
    expect(later / (300 - first)).toBeGreaterThan(0.95);
    Object.assign(L, { waitWeeks: 14 });
    let waited = 0;
    for (let i = 0; i < 40; i++) { const { s, a } = low(8); s.seed = i; system(s); if (a.assignment.type !== 'hardProblem') waited++; }
    expect(waited).toBeGreaterThan(30);
  }, 60000);

  // A coasting senior who is free, in a company with no other work for them.
  function stuck(level, seed) {
    const s = company();
    const boss = lead(s, level), a = person(s, { seniority: 'senior', mood: 'coasting', meaning: 30 });
    const q = squad(s, [boss, a], boss);
    s.seed = seed;
    return { s, boss, a, q };
  }

  it('is one wait and then a try every week for somebody with no other work', () => {
    const took = [];
    for (let i = 0; i < 100; i++) {
      const { s, a } = stuck(8, i);
      let n = 0;
      while (n < 156 && a.assignment.type === 'idle') { system(s); n++; }
      took.push(n);
    }
    took.sort((x, y) => x - y);
    expect(took[0]).toBeLessThan(5);
    expect(took[50]).toBeLessThan(12);
    expect(took[90]).toBeLessThan(24);
    expect(took[99]).toBeLessThan(52);
  }, 60000);

  it('somebody with no other work counts as without work, not as waiting, until there is some', () => {
    for (let i = 0; i < 10; i++) {
      const { s, boss, a, q } = stuck(8, i);
      boss.mood = 'away';
      const events = weeks(s, 6);
      expect(of(events, 'squadMemberWaiting')).toEqual([]);
      expect(q.waiting).toEqual([]);
      expect(leadInfo(s, q.id)).toMatchObject({ waiting: [], tired: [], noWork: { since: 301, staffIds: [a.id] } });
      start(s);
      system(s);
      expect(leadInfo(s, q.id)).toMatchObject({ waiting: [{ staffId: a.id, weeks: 0 }], noWork: null });
      expect(of(weeks(s, 5), 'squadMemberWaiting')).toHaveLength(1);
    }
  });

  it('goes back to work above 60 Meaning, and only if the lead gave the hard problem', () => {
    const { s, a } = low();
    system(s);
    Object.assign(a, { mood: 'ok', meaning: 60 });
    weeks(s, 3);
    expect(a.assignment).toEqual(hard);
    a.meaning = 61;
    weeks(s, 2);
    expect(a.assignment.type).not.toBe('hardProblem');
    for (const placedBy of [null, 'player']) {
      Object.assign(a, { assignment: { ...hard }, placedBy, meaning: 90 });
      weeks(s, 3);
      expect(a.assignment).toEqual(hard);
    }
  });

  it('nobody has to have a job to go back to, and that is not a squad without work', () => {
    const s = company();
    const boss = lead(s), a = person(s, { assignment: { ...hard }, placedBy: 'lead', meaning: 90, seniority: 'senior' });
    const q = squad(s, [boss, a], boss);
    a.placedBy = 'lead';
    weeks(s, 6);
    expect(a.assignment).toEqual(hard);
    expect(s.flags.squadLeads[q.id].drySince).toBeNull();
  });
});

describe('after a project', () => {
  const finish = (s, j) => {
    j.progress = j.pointsNeeded;
    const ctx = makeCtx(s);
    for (const n of ['work', 'projects']) getSystems().find((x) => x.name === n).fn(ctx);
    return ctx.events;
  };

  it('members have nothing to do until the lead places them, with no bench and no upkeep crew', () => {
    const s = company({ products: true });
    const boss = lead(s, 18), a = person(s), b = person(s), outside = person(s);
    person(s, { assignment: job('support'), level: 20 }, 'support');
    const q = squad(s, [boss, a, b], boss);
    const j = start(s);
    on(j, a, b, outside);
    dispatch(s, { type: 'assign', staffId: b.id, assignment: job('project', j.id) });
    expect(b.placedBy).toBe('player');
    const events = [...finish(s, j)];
    expect(jobs(a, b, outside)).toEqual(['idle', 'idle', 'maintenance']);
    expect([a.placedBy, b.placedBy]).toEqual([null, null]);
    events.push(...run(s, 'squad-leads'), ...run(s, 'squads'));
    expect(q).toMatchObject({ benchUntil: null, crewIds: [] });
    expect(events.filter((e) => /^squad(Freed|BenchEnded)$/.test(e.type))).toEqual([]);
    expect(jobs(a, b)).toEqual(['maintenance', 'maintenance']);
    expect([a.placedBy, b.placedBy]).toEqual([null, null]);
  });

  it('the same when a project is cancelled or its product goes', () => {
    for (const how of ['cancel', 'sunset']) {
      const s = company({ products: true });
      const boss = lead(s, 5), a = person(s);
      squad(s, [boss, a], boss);
      const j = start(s, 'update', { productId: s.products[0].id });
      dispatch(s, { type: 'assign', staffId: a.id, assignment: job('project', j.id) });
      const res = dispatch(s, how === 'cancel' ? { type: 'cancelProject', projectId: j.id } : { type: 'killProduct', productId: s.products[0].id });
      expect(res.ok, how).toBe(true);
      expect(a.assignment.type, how).toBe('idle');
      expect(a.placedBy, how).toBeNull();
    }
  });

  it('the posting is what most of them do, and stays on a tie', () => {
    const s = company({ products: true });
    const boss = lead(s), [a, b, c, d] = [person(s), person(s), person(s), person(s)];
    const q = squad(s, [boss, a, b, c, d], boss);
    const j = start(s);
    on(j, a, b, c);
    d.assignment = job('maintenance');
    for (const p of [a, b, c, d]) p.placedBy = 'player';
    system(s);
    expect(q.posting).toEqual(job('project', j.id));
    expect(q.postedWeek).toBe(300);
    c.assignment = job('maintenance');
    weeks(s, 1);
    expect(q.posting).toEqual(job('project', j.id));
    b.assignment = job('maintenance');
    weeks(s, 1);
    expect(q.posting).toEqual(job('maintenance'));
    expect(q.postedWeek).toBe(302);
    for (const p of [a, b, c, d]) p.assignment = job('sales');
    weeks(s, 1);
    expect(q.posting).toEqual(job('idle'));
  });

  it('the advisor says nothing about an idle squad that has a lead', () => {
    const s = company();
    const boss = lead(s), a = person(s);
    const q = squad(s, [boss, a]);
    q.postedWeek = 0;
    const said = () => advice(s).some((x) => x.key.startsWith('squadIdle'));
    const without = said();
    dispatch(s, { type: 'setSquadLead', squadId: q.id, staffId: boss.id });
    expect([without, said()]).toEqual([true, false]);
  });

  it('other work from the lead ends "new product with the same team"', () => {
    const s = company({ products: true });
    const boss = lead(s), a = person(s), b = person(s, { assignment: job('sales') });
    squad(s, [boss, a, b], boss);
    s.flags.releaseCrew = { [s.products[0].id]: [a.id, b.id] };
    start(s);
    system(s);
    expect(s.flags.releaseCrew).toEqual({ [s.products[0].id]: [b.id] });
  });
});

describe('placed by hand', () => {
  function team({ level = 18 } = {}) {
    const s = company({ products: true });
    const boss = lead(s, level), a = person(s), b = person(s);
    return { s, boss, a, b, q: squad(s, [boss, a, b]) };
  }
  const place = (s, p, type, targetId = null) => dispatch(s, { type: 'assign', staffId: p.id, assignment: job(type, targetId) });
  const setLead = (s, q, p) => dispatch(s, { type: 'setSquadLead', squadId: q.id, staffId: p?.id ?? null });

  it('counts only while the squad has a lead, and the lead leaves them alone', () => {
    const { s, boss, a, b, q } = team();
    place(s, a, 'maintenance');
    expect(a.placedBy).toBeNull();
    setLead(s, q, boss);
    expect(a.placedBy).toBeNull();
    place(s, b, 'maintenance');
    expect(b.placedBy).toBe('player');
    start(s);
    start(s, 'craft');
    weeks(s, 5);
    expect(jobs(a, b)).toEqual(['project', 'maintenance']);
    expect(leadInfo(s, q.id).byHand).toEqual([b.id]);
  });

  it('"nothing" by hand and a sabbatical give them back, and posting the squad marks whom it placed', () => {
    const { s, boss, a, b, q } = team();
    setLead(s, q, boss);
    place(s, a, 'support');
    place(s, a, 'idle');
    expect(a.placedBy).toBeNull();
    s.policies.sabbatical = true;
    place(s, b, 'support');
    place(s, b, 'sabbatical');
    expect(b.placedBy).toBeNull();
    const c = person(s);
    dispatch(s, { type: 'setSquadMembers', squadId: q.id, memberIds: [...q.memberIds, c.id] });
    dispatch(s, { type: 'postSquad', squadId: q.id, posting: job('support'), exclude: [c.id] });
    expect([boss, a, b, c].map((p) => p.placedBy)).toEqual(['player', 'player', null, null]);
  });

  it('giveToLead hands them back without changing their job', () => {
    const { s, boss, a, b, q } = team();
    expectFail(expect, dispatch, s, { type: 'giveToLead', squadId: q.id, staffIds: null }, 'This squad has no lead');
    setLead(s, q, boss);
    expectFail(expect, dispatch, s, { type: 'giveToLead', squadId: 'q0', staffIds: null }, 'No such squad');
    expect(dispatch(s, { type: 'giveToLead', squadId: q.id, staffIds: null }).ok).toBe(false);
    place(s, a, 'maintenance');
    place(s, b, 'support');
    expectFail(expect, dispatch, s, { type: 'giveToLead', squadId: q.id, staffIds: ['nobody'] }, 'Not in this squad');
    expect(dispatch(s, { type: 'giveToLead', squadId: q.id, staffIds: [a.id] }).ok).toBe(true);
    expect([a.placedBy, b.placedBy]).toEqual(['lead', 'player']);
    expect(dispatch(s, { type: 'giveToLead', squadId: q.id, staffIds: null }).ok).toBe(true);
    expect([a.placedBy, b.placedBy]).toEqual(['lead', 'lead']);
    expect(jobs(a, b)).toEqual(['maintenance', 'support']);
  });

  it('stays through another lead and a gap, and ends when they change squads', () => {
    const { s, boss, a, b, q } = team();
    setLead(s, q, boss);
    place(s, a, 'support');
    setLead(s, q, b);
    expect(a.placedBy).toBe('player');
    setLead(s, q, null);
    expect(a.placedBy).toBe('player');
    setLead(s, q, boss);
    weeks(s, 3);
    expect(a.placedBy).toBe('player');
    const other = squad(s, [a]);
    expect(a.placedBy).toBeNull();
    dispatch(s, { type: 'setSquadLead', squadId: other.id, staffId: a.id });
    place(s, a, 'sales');
    dispatch(s, { type: 'setSquadMembers', squadId: q.id, memberIds: [...q.memberIds, a.id] });
    expect(a.placedBy).toBeNull();
    place(s, a, 'support');
    dispatch(s, { type: 'disbandSquad', squadId: q.id });
    expect(a.placedBy).toBeNull();
  });
});

describe('without the lead', () => {
  it('a lead who quits or is moved out is reported once, one the player takes away is not', () => {
    const go = (leave) => {
      const s = company();
      const boss = lead(s, 5), a = person(s);
      const q = squad(s, [boss, a], boss);
      start(s);
      weeks(s, 1);
      leave(s, q, boss);
      const events = weeks(s, 5);
      return { lost: of(events, 'squadLeadLost'), q, gave: of(events, 'leadGaveWork'), s };
    };
    const fired = go((s, q, boss) => dispatch(s, { type: 'fire', staffId: boss.id }));
    expect(fired.lost).toEqual([{ type: 'squadLeadLost', squadId: fired.q.id }]);
    expect(fired.q).toMatchObject({ leadId: null, waiting: [] });
    expect(fired.gave).toEqual([]);
    expect(leadInfo(fired.s, fired.q.id)).toBeNull();
    const moved = go((s, q) => dispatch(s, { type: 'setSquadMembers', squadId: q.id, memberIds: q.memberIds.slice(1) }));
    expect(moved.lost).toHaveLength(1);
    expect(go((s, q) => dispatch(s, { type: 'setSquadLead', squadId: q.id, staffId: null })).lost).toEqual([]);
    expect(go((s, q) => dispatch(s, { type: 'disbandSquad', squadId: q.id })).lost).toEqual([]);
  });
});

describe('older saves', () => {
  it('a lead who is already set takes over in the first week, and everybody keeps their job', () => {
    L.enabled = false;
    const s = company({ products: true });
    const boss = lead(s), a = person(s, { assignment: job('maintenance') }), b = person(s);
    const q = squad(s, [boss, a, b], boss);
    Object.assign(q, { benchUntil: s.week + 1, crewIds: [a.id] });
    L.enabled = true;
    const r = reload(s);
    const rq = r.squads[0];
    expect(rq).toMatchObject({ waiting: [], moves: [], leadId: boss.id, afterLaunch: q.afterLaunch });
    expect(r.staff.map((p) => p.placedBy)).toEqual([null, null, null]);
    expect(jobs(...r.staff)).toEqual(['hardProblem', 'maintenance', 'idle']);
    const j = start(r);
    system(r);
    expect(rq).toMatchObject({ benchUntil: null, crewIds: [] });
    expect(r.staff[2].assignment).toEqual(job('project', j.id));
  });

  it('a wait goes on after loading', () => {
    const s = company();
    const boss = lead(s, 5, { mood: 'burnout' }), a = person(s);
    squad(s, [boss, a], boss);
    start(s);
    system(s);
    weeks(s, 2);
    const r = reload(s);
    const both = [s, r].map((x) => { x.staff[0].mood = 'ok'; weeks(x, 8); return x; });
    expect(both[1].squads).toEqual(both[0].squads);
    expect(both[1].staff[1].assignment).toEqual(both[0].staff[1].assignment);
  });

  it('new people and squads have the fields from the start', () => {
    const s = company();
    const a = person(s);
    expect(a.placedBy).toBeNull();
    expect(squad(s, [a])).toMatchObject({ waiting: [], moves: [] });
  });
});
