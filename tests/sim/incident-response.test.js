import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/sim/index.js';
import { incidentsSystem, startOutage, clearOutage, fixCapacity, landIncident, responding, fixRanking } from '../../src/sim/incidents.js';
import { processScheduled } from '../../src/sim/effects.js';
import { oversightProvided, oversightRequired } from '../../src/sim/automation.js';
import { raiseDecision } from '../../src/sim/events.js';
import { workSystem } from '../../src/sim/work.js';
import { productsSystem } from '../../src/sim/products.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS, INCIDENT_EVENT } from '../../src/data/events.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addProduct, pinPacing, dispatch, tick, makeCtx } from './helpers.js';

// Postmortems from severity 4; quietEvents' severity-5 threshold is covered in pacing-rates.test.js.
pinPacing({ quietEvents: false });

const step = (s, n = 1) => { const ev = []; for (let i = 0; i < n; i++) { const c = makeCtx(s); incidentsSystem(c); ev.push(...c.events); s.week++; } return ev; };
const quiet = (s) => { for (const fn of Object.keys(s.automation)) s.automation[fn].level = 0; return s; };
const team = (s, n = 4) => Array.from({ length: n }, (_, i) => addStaff(s, 'engineer', i === 0 ? 'senior' : 'mid', { level: 13 - i * 2, traits: [] }));
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

describe('incidents explain themselves (#830)', () => {
  it('an outage names its responders, the top fixers by the fix ranking', () => {
    const s = quiet(game());
    const p = addProduct(s);
    team(s, 5);
    startOutage(makeCtx(s), { productId: p.id, kind: 'db_wipe', severity: 3 });
    const want = fixRanking(s).slice(0, B.fixersCounted).map((x) => x.id);
    expect(s.outage.responderIds).toEqual(want);
    expect(s.outage.responderIds.length).toBe(B.fixersCounted);
    expect(typeof s.outage.cause).toBe('string');
    expect(s.outage.cost).toEqual({ cash: 0, brand: 0, customers: 0 });
  });

  it('etaWeeks counts down at the current fix capacity, and is null while unrecoverable', () => {
    const s = quiet(game());
    const p = addProduct(s);
    s.comprehensionDebt = 0;
    team(s, 3);
    startOutage(makeCtx(s), { productId: p.id, kind: 'ransomware', severity: 5 });
    const need = Math.max(1, Math.ceil(5 / Math.max(fixCapacity(s), 0.1)));
    expect(s.outage.etaWeeks).toBe(need);
    if (need > 1) { step(s); expect(s.outage.etaWeeks).toBe(need - 1); }
    s.outage = null;
    for (const f of s.staff) f.level = 1;
    s.comprehensionDebt = 90;
    startOutage(makeCtx(s), { productId: p.id, kind: 'db_wipe', severity: 5 });
    expect(s.outage.unrecoverable).toBe(true);
    expect(s.outage.etaWeeks).toBe(null);
  });

  it('responders are refreshed weekly: someone away is replaced', () => {
    const s = quiet(game());
    const p = addProduct(s);
    for (const f of s.staff) f.level = 1;
    team(s, 5);
    s.comprehensionDebt = 95;
    startOutage(makeCtx(s), { productId: p.id, kind: 'db_wipe', severity: 5 });
    const first = s.outage.responderIds[0];
    s.staff.find((x) => x.id === first).mood = 'away';
    step(s);
    expect(s.outage.responderIds).not.toContain(first);
    expect(s.outage.responderIds.length).toBe(B.fixersCounted);
  });

  it("responders' project and maintenance output is skipped while they respond; their assignment stays", () => {
    const s = quiet(game());
    const p = addProduct(s);
    const r = dispatch(s, { type: 'startProject', kind: 'refactor' });
    s.staff = [];
    const [a, b, c, d] = team(s, 4);
    for (const x of [a, b]) x.assignment = { type: 'project', targetId: r.projectId };
    for (const x of [c, d]) x.assignment = { type: 'maintenance', targetId: null };
    d.level = 1;
    c.level = 14;
    const before = makeCtx(s);
    workSystem(before);
    const capBefore = s.ops.maintenanceCapacity;
    startOutage(makeCtx(s), { productId: p.id, kind: 'db_wipe', severity: 3 });
    expect(responding(s, a.id) && responding(s, c.id)).toBe(true);
    expect(responding(s, d.id)).toBe(false);
    const during = makeCtx(s);
    workSystem(during);
    const names = (ctx) => (ctx.contributors[r.projectId] ?? []).map((x) => x.staffId);
    expect(names(before)).toContain(a.id);
    expect(names(during)).not.toContain(a.id);
    expect(s.ops.maintenanceCapacity).toBeLessThan(capBefore);
    expect(a.assignment).toEqual({ type: 'project', targetId: r.projectId });
  });

  it('customers lost to outage churn add up in the running cost', () => {
    const s = quiet(game());
    const p = addProduct(s, { customers: 5000 });
    team(s, 3);
    startOutage(makeCtx(s), { productId: p.id, kind: 'db_wipe', severity: 3 });
    productsSystem(makeCtx(s));
    expect(s.outage.cost.customers).toBeGreaterThan(0);
    expect(Number.isFinite(s.outage.cost.customers)).toBe(true);
  });

  it('a landed incident puts its cash and brand hit and a plain cause on the outage', () => {
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    const c = makeCtx(s);
    landIncident(c, { kind: 'ransomware', severity: 3, caught: false, model: null });
    expect(s.outage.cost.cash).toBeGreaterThan(0);
    expect(s.outage.cost.brand).toBe(3);
    expect(s.outage.cause).toMatch(/security posture of \d+/);
    s.outage = null;
    s.automation.engineering = { level: 2, model: 'grokk' };
    landIncident(makeCtx(s), { kind: 'db_wipe', severity: 3, caught: false, model: 'grokk' });
    expect(s.outage.cause).toMatch(/engineering agent/);
  });

  describe('how much of the agents\' work people checked (#2958)', () => {
    const NOBODY = "Nobody was checking the agents' work";
    // An agent incident with the given people: what the review lists as having hurt, and the outage's cause.
    const review = (people) => {
      const s = quiet(game());
      s.automation.engineering = { level: 1, model: 'grokk' };
      s.staff = [];
      people(s);
      const ev = makeCtx(s);
      landIncident(ev, { kind: 'db_wipe', severity: 4, caught: false, model: 'grokk', fn: 'engineering' });
      addProduct(s, { customers: 1000 });
      landIncident(makeCtx(s), { kind: 'db_wipe', severity: 3, caught: false, model: 'grokk', fn: 'engineering' });
      return { hurt: ev.events.find((e) => e.type === 'incidentResolved').hurt, cause: s.outage.cause };
    };
    const checker = (s, over = {}) => addStaff(s, 'engineer', 'mid', { traits: [], assignment: { type: 'oversight', targetId: null }, ...over });
    // One checker who gets through exactly this share of what the agents need.
    const checkedShare = (share) => (s) => {
      checker(s);
      s.modifiers.push({ key: 'oversight', value: share * oversightRequired(s) / oversightProvided(s) - 1, untilWeek: s.week + 100, label: 'Test' });
    };

    it.each([
      ['people work on other things', (s) => team(s, 3)],
      ['the only checker is away', (s) => checker(s, { mood: 'away' })],
      ['nobody is left at the company', () => {}],
    ])('says nobody was checking when %s', (_, people) => {
      const { hurt, cause } = review(people);
      expect(hurt).toContain(NOBODY);
      expect(cause).toBe('the engineering agent at 100% had nobody checking its work');
      expect([...hurt, cause].join(' ')).not.toMatch(/\b0%/);
    });

    it('keeps the share when someone checked part of it, however little', () => {
      const some = review(checkedShare(0.4));
      expect(some.hurt).toContain('People checked only 40% of what the agents needed');
      expect(some.cause).toMatch(/got only 40% of the checking it needed$/);
      const barely = review(checkedShare(0.0001));
      expect(barely.hurt).toContain('People checked only 1% of what the agents needed');
      expect(barely.hurt).not.toContain(NOBODY);
      expect(barely.cause).toMatch(/got only 1% of the checking it needed$/);
    });

    it('never rounds an unfinished check up to everything', () => {
      const almost = review(checkedShare(0.998));
      expect(almost.hurt).toContain('People checked only 99% of what the agents needed');
      expect(almost.cause).toMatch(/got only 99% of the checking it needed$/);
    });

    it('says the agent slipped past them when people checked everything', () => {
      const { hurt, cause } = review((s) => { for (let i = 0; i < 4; i++) checker(s); });
      expect(cause).toBe('the engineering agent at 100% slipped past the people checking it');
      expect(hurt.join(' ')).not.toMatch(/check/i);
    });
  });

  it.each([
    ['engineering', 'db_wipe', 0.25, 'the engineering agent at 25% '],
    ['qa', 'prompt_injection_leak', 0.75, 'the QA agent at 75% '],
    ['marketing', 'mass_email', 0.3, 'the marketing copy agent at 30% '],
  ])('names the %s agent and its setting as the Automation panel does (#2958)', (fn, kind, level, start) => {
    const s = quiet(game());
    s.automation[fn] = { level, model: 'grokk' };
    addProduct(s, { customers: 1000 });
    landIncident(makeCtx(s), { kind, severity: 3, caught: false, model: 'grokk', fn });
    expect(s.outage.cause.slice(0, start.length)).toBe(start);
  });
});

describe('incidents close with a summary (#830)', () => {
  it('incidentResolved fires at the all-clear with the weeks, cost, responders, and what helped or hurt', () => {
    const s = quiet(game());
    const p = addProduct(s, { customers: 3000 });
    team(s, 3);
    s.comprehensionDebt = 34;
    landIncident(makeCtx(s), { kind: 'ransomware', severity: 3, caught: false, model: null });
    const ids = [...s.outage.responderIds];
    const ev = [];
    for (let w = 0; w < 30 && s.outage; w++) { productsSystem(makeCtx(s)); ev.push(...step(s)); }
    const done = ev.find((e) => e.type === 'incidentResolved');
    expect(done).toBeDefined();
    expect(done).toMatchObject({ productId: p.id, kind: 'ransomware', severity: 3, responderIds: ids });
    expect(done.weeks).toBeGreaterThanOrEqual(1);
    expect(done.cost.cash).toBeGreaterThan(0);
    expect(done.cost.customers).toBeGreaterThan(0);
    expect(done.hurt.some((t) => /^Messy code \(34\) made this 1\.9x harder to fix$/.test(t))).toBe(true);
    for (const t of [...done.helped, ...done.hurt]) expect(typeof t).toBe('string');
    expect(JSON.parse(JSON.stringify(done))).toEqual(done);
  });

  it("a rogue agent's severe outage raises its SEV decision at the all-clear, not at the alarm", () => {
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    s.comprehensionDebt = 0;
    landIncident(makeCtx(s), { kind: 'db_wipe', severity: 5, caught: false, model: 'grokk' });
    expect(s.outage).not.toBe(null);
    expect(s.pendingDecision?.eventId).not.toBe(INCIDENT_EVENT.db_wipe);
    s.pendingDecision = null;
    for (let w = 0; w < 30 && s.outage; w++) step(s);
    expect(s.outage).toBe(null);
    expect(s.pendingDecision.eventId).toBe(INCIDENT_EVENT.db_wipe);
    expect(s.pendingDecision.vars.incidentWeeks).toBeGreaterThanOrEqual(1);
    expect(s.pendingDecision.choices.map((c) => c.label).slice(2)).toEqual(['Write it up properly', 'Patch and move on']);
  });

  it('a severe attack that takes nothing down keeps its decision at the alarm and resolves the same week, with a short postmortem after', () => {
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    const c = makeCtx(s);
    landIncident(c, { kind: 'data_exfiltration', severity: 4, caught: false, model: null });
    expect(s.outage).toBe(null);
    const done = c.events.find((e) => e.type === 'incidentResolved');
    expect(done).toMatchObject({ kind: 'data_exfiltration', severity: 4, weeks: 0 });
    expect(s.pendingDecision.eventId).toBe('data_exfiltration');
    expect(dispatch(s, { type: 'resolveDecision', choice: 0 }).ok).toBe(true);
    processScheduled(makeCtx(s));
    expect(s.pendingDecision.eventId).toBe('incident_postmortem');
    expect(s.pendingDecision.choices.map((x) => x.label)).toEqual(['Write it up properly', 'Patch and move on']);
  });

  it('says whether this incident took the product down itself (#2888)', () => {
    const resolvedIn = (c) => c.events.find((e) => e.type === 'incidentResolved');
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    s.comprehensionDebt = 0;
    const breach = makeCtx(s);
    landIncident(breach, { kind: 'data_exfiltration', severity: 4, caught: false, model: null });
    expect(resolvedIn(breach).wentDown).toBe(false);

    landIncident(makeCtx(s), { kind: 'db_wipe', severity: 5, caught: false, model: 'grokk' });
    expect(s.outage.kind).toBe('db_wipe');
    const during = makeCtx(s);
    landIncident(during, { kind: 'pricing_rewrite', severity: 5, caught: false, model: 'grokk' });
    expect(s.outage.kind).toBe('db_wipe');
    expect(resolvedIn(during)).toMatchObject({ kind: 'pricing_rewrite', wentDown: false, weeks: 0 });

    // Fixed before a week has passed: no weeks, but it was down.
    const fixed = makeCtx(s);
    clearOutage(fixed, '');
    expect(resolvedIn(fixed)).toMatchObject({ kind: 'db_wipe', wentDown: true, weeks: 0 });
  });

  it('an attack that takes a product down asks at the alarm, and follows up at the all-clear', () => {
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    s.comprehensionDebt = 0;
    landIncident(makeCtx(s), { kind: 'ransomware', severity: 5, caught: false, model: null });
    expect(s.outage).not.toBe(null);
    expect(s.pendingDecision.eventId).toBe('ransomware');
    s.pendingDecision = null;
    s.scheduled = [];
    clearOutage(makeCtx(s), '');
    expect(s.pendingDecision.eventId).toBe('incident_postmortem');
  });

  it('a mild incident that takes nothing down, and any caught incident, never fire it', () => {
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    for (const [kind, severity, caught] of [['phishing', 2, false], ['db_wipe', 5, true]]) {
      const c = makeCtx(s);
      if (caught) addStaff(s, 'engineer', 'mid', { assignment: { type: 'oversight', targetId: null } });
      landIncident(c, { kind, severity, caught, model: caught ? 'grokk' : null });
      expect(c.events.some((e) => e.type === 'incidentResolved'), kind).toBe(false);
      expect(s.outage).toBe(null);
    }
  });

  it('consultants end an outage with a resolution too', () => {
    const s = quiet(game());
    const p = addProduct(s);
    for (const f of s.staff) f.level = 1;
    s.comprehensionDebt = 90;
    startOutage(makeCtx(s), { productId: p.id, kind: 'db_wipe', severity: 5 });
    s.pendingDecision = null;
    s.cash = 1e6;
    const res = dispatch(s, { type: 'callConsultants' });
    expect(res.ok).toBe(true);
    const done = res.events.find((e) => e.type === 'incidentResolved');
    expect(done).toBeDefined();
    expect(done.helped.join(' ')).toMatch(/consultants/i);
    expect(done.hurt.join(' ')).toMatch(/Nobody on staff/);
  });
});

describe('an outage whose product goes away (#830)', () => {
  const down = () => {
    const s = quiet(game());
    const p = addProduct(s, { customers: 1000 });
    addProduct(s, { customers: 500, name: 'Spare' });
    team(s, 3);
    s.comprehensionDebt = 0;
    landIncident(makeCtx(s), { kind: 'db_wipe', severity: 5, caught: false, model: 'grokk' });
    s.pendingDecision = null;
    s.scheduled = [];
    return { s, p: s.products.find((x) => x.id === s.outage.productId) ?? p };
  };

  it('killing the product resolves the incident and opens its postmortem', () => {
    const { s, p } = down();
    const res = dispatch(s, { type: 'killProduct', productId: p.id });
    expect(res.ok).toBe(true);
    expect(s.outage).toBe(null);
    const done = res.events.find((e) => e.type === 'incidentResolved');
    expect(done).toMatchObject({ productId: p.id, kind: 'db_wipe', severity: 5 });
    expect(done.hurt.join(' ')).toMatch(/shut down/);
    expect(s.pendingDecision.eventId).toBe(INCIDENT_EVENT.db_wipe);
  });

  it('a product gone by the next week resolves it too', () => {
    const { s, p } = down();
    p.killed = true;
    const ev = step(s);
    expect(s.outage).toBe(null);
    expect(ev.some((e) => e.type === 'incidentResolved' && e.productId === p.id)).toBe(true);
    expect(s.pendingDecision.eventId).toBe(INCIDENT_EVENT.db_wipe);
  });
});

describe('the postmortem (#830)', () => {
  // A severe rogue-agent outage cleared at once, with its SEV decision open. Write-up is choice 2, patch 3.
  const resolved = (blameless = false) => {
    const s = quiet(game());
    s.policies.blameless = blameless;
    addProduct(s, { customers: 1000 });
    const eng = team(s, 3);
    s.comprehensionDebt = 20;
    landIncident(makeCtx(s), { kind: 'db_wipe', severity: 5, caught: false, model: 'grokk' });
    s.pendingDecision = null;
    s.scheduled = [];
    clearOutage(makeCtx(s), '');
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
    return { s, eng };
  };

  const ROGUE = ['db_wipe', 'runaway_spend', 'refund_hallucination', 'pricing_rewrite', 'mass_email', 'prompt_injection_leak'];
  const choiceShape = (ev, at) => {
    expect(ev.choices[at].label, ev.id).toBe('Write it up properly');
    expect(ev.choices[at].effects.postmortem, ev.id).toBe(true);
    expect(ev.choices[at + 1].label, ev.id).toBe('Patch and move on');
    expect(ev.choices[at + 1].effects.debt, ev.id).toBe(B.patchDebt);
  };

  it('rogue-agent decisions keep their first two choices and add write-up and patch; attacks get a two-choice follow-up', () => {
    for (const kind of ROGUE) {
      const ev = EVENTS[INCIDENT_EVENT[kind]];
      expect(ev.choices.length, kind).toBe(4);
      expect(ev.choices.some((c) => /public postmortem/i.test(c.label)), kind).toBe(false);
      choiceShape(ev, 2);
    }
    const follow = EVENTS.incident_postmortem;
    expect(follow.choices.length).toBe(2);
    choiceShape(follow, 0);
  });

  it('writing it up pays debt down, teaches the responders, and keeps them one more week', () => {
    const { s } = resolved();
    const ids = s.flags.lastIncident.responderIds;
    const people = ids.map((id) => s.staff.find((x) => x.id === id));
    const xp = people.map((x) => x.xp);
    const m = people.map((x) => x.meaning);
    const debt = s.comprehensionDebt;
    s.week++;
    expect(dispatch(s, { type: 'resolveDecision', choice: 2 }).ok).toBe(true);
    expect(s.comprehensionDebt).toBeCloseTo(debt - B.postmortemDebt);
    people.forEach((x, i) => expect(x.xp).toBe(xp[i] + B.postmortemXp));
    people.forEach((x, i) => expect(x.meaning).toBe(Math.max(0, m[i] - B.postmortemMeaning)));
    for (const id of ids) expect(responding(s, id)).toBe(true);
    tick(s);
    for (const id of ids) expect(responding(s, id)).toBe(false);
  });

  it('a write-up teaches the responders of its own incident, even when another resolved first', () => {
    const { s } = resolved();
    const first = [...s.flags.lastIncident.responderIds];
    const newcomer = addStaff(s, 'engineer', 'senior', { level: 15, traits: [] });
    landIncident(makeCtx(s), { kind: 'data_exfiltration', severity: 5, caught: false, model: null });
    expect(s.flags.lastIncident.responderIds).toContain(newcomer.id);
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
    const { xp } = newcomer;
    expect(dispatch(s, { type: 'resolveDecision', choice: 2 }).ok).toBe(true);
    expect(s.flags.postmortem.staffIds).toEqual(first.filter((id) => s.staff.some((p) => p.id === id)));
    expect(newcomer.xp).toBe(xp);
  });

  it('under Blameless Postmortems the write-up costs no meaning', () => {
    const { s } = resolved(true);
    const people = s.flags.lastIncident.responderIds.map((id) => s.staff.find((x) => x.id === id));
    const m = people.map((x) => x.meaning);
    expect(dispatch(s, { type: 'resolveDecision', choice: 2 }).ok).toBe(true);
    people.forEach((x, i) => expect(x.meaning).toBe(m[i]));
  });

  it('patching and moving on adds tech debt', () => {
    const { s } = resolved();
    const debt = s.comprehensionDebt;
    expect(dispatch(s, { type: 'resolveDecision', choice: 3 }).ok).toBe(true);
    expect(s.comprehensionDebt).toBeCloseTo(debt + B.patchDebt);
  });
});

describe('saves (#830)', () => {
  const summary = (e) => ({ incidentKind: e.kind, incidentSeverity: e.severity, incidentDown: e.wentDown, incidentWeeks: e.weeks, incidentCost: e.cost, incidentResponders: e.responderIds, incidentHelped: e.helped, incidentHurt: e.hurt });

  it("a pending postmortem keeps its incident's summary in vars through a save and reload", () => {
    const st = store();
    const s = quiet(game());
    addProduct(s, { customers: 2000 });
    team(s, 3);
    s.comprehensionDebt = 34;
    landIncident(makeCtx(s), { kind: 'db_wipe', severity: 5, caught: false, model: 'grokk' });
    s.pendingDecision = null;
    s.scheduled = [];
    const c = makeCtx(s);
    clearOutage(c, '');
    const done = c.events.find((e) => e.type === 'incidentResolved');
    expect(done.hurt.length).toBeGreaterThan(0);
    expect(s.pendingDecision.vars).toMatchObject(summary(done));
    saveGame(s, st);
    const res = loadGame(st, s.flags.saveSlot);
    expect(res.ok).toBe(true);
    expect(res.state.pendingDecision.eventId).toBe('agent_db_wipe');
    expect(res.state.pendingDecision.vars).toMatchObject(summary(done));
    const debt = res.state.comprehensionDebt;
    expect(dispatch(res.state, { type: 'resolveDecision', choice: 2 }).ok).toBe(true);
    expect(res.state.comprehensionDebt).toBeCloseTo(debt - B.postmortemDebt);
    expect(res.state.flags.postmortem.staffIds).toEqual(done.responderIds);
  });

  it('the security follow-up carries the same summary', () => {
    const s = quiet(game());
    addProduct(s, { customers: 1000 });
    team(s, 3);
    const c = makeCtx(s);
    landIncident(c, { kind: 'phishing', severity: 5, caught: false, model: null });
    const done = c.events.find((e) => e.type === 'incidentResolved');
    expect(dispatch(s, { type: 'resolveDecision', choice: 0 }).ok).toBe(true);
    processScheduled(makeCtx(s));
    expect(s.pendingDecision.eventId).toBe('incident_postmortem');
    expect(s.pendingDecision.vars).toMatchObject(summary(done));
  });

  it('an incident saved before its card opened, without wentDown, gives the card none of the three new keys', () => {
    const s = quiet(game());
    const p = addProduct(s, { customers: 1000 });
    s.flags.postmortemQueue = [{ eventId: 'incident_postmortem', week: s.week, kind: 'ransomware', label: 'ransomware', productId: p.id,
      severity: 4, weeks: 2, cost: { cash: 10, brand: 1, customers: 5 }, responderIds: [], helped: [], hurt: [] }];
    expect(raiseDecision(makeCtx(s), 'incident_postmortem', p.id)).toBe(true);
    const { vars } = s.pendingDecision;
    expect(vars.incidentWeeks).toBe(2);
    for (const k of ['incidentKind', 'incidentSeverity', 'incidentDown']) expect(vars, k).not.toHaveProperty(k);
  });

  it('an outage from an old save loads with the new fields filled', () => {
    const st = store();
    const s = createGame({ seed: 4, companyName: 'Old' });
    s.outage = { productId: 'p1', kind: 'db_wipe', severity: 3, weeks: 1, unrecoverable: false };
    saveGame(s, st);
    const res = loadGame(st, s.flags.saveSlot);
    expect(res.ok).toBe(true);
    expect(res.state.outage).toEqual({ productId: 'p1', kind: 'db_wipe', severity: 3, weeks: 1, unrecoverable: false,
      responderIds: [], etaWeeks: null, cost: { cash: 0, brand: 0, customers: 0 }, cause: '', misread: false });
  });
});
