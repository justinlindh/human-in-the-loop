import { describe, it, expect } from 'vitest';
import { EVENTS } from '../../src/data/events.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision, carefulChoice, resolveSubjects } from '../../src/sim/events.js';
import { founderCall } from '../../src/sim/value.js';
import { defaultChoiceOf } from '../../src/sim/asks.js';
import { game, addStaff } from './helpers.js';

const quietly = (s, eventId, subjectId) => {
  const ctx = makeCtx(s);
  expect(raiseDecision(ctx, eventId, subjectId, { quiet: true })).toBe(true);
  return ctx.events;
};
const chosen = (events) => events.find((e) => e.type === 'quietEvent').choice;
const officeToasts = (events) => events.filter((e) => e.type === 'toast' && /^The office chose/.test(e.text));
const open = (ev) => ev.choices.map((c, i) => i);

function company() {
  const s = game(1);
  s.cash = 500000;
  const senior = addStaff(s, 'engineer', 'senior', { remote: false });
  const junior = addStaff(s, 'engineer', 'junior', { remote: false });
  return { s, senior, junior };
}

describe('issue #2033: raises and project starts are the founder\'s call', () => {
  it('a raise for one person or the team, and a craft greenlight, are founder calls', () => {
    const { s } = company();
    expect(founderCall(s, { effects: { salaryPct: 8 } })).toBe(true);
    expect(founderCall(s, { effects: { teamSalaryPct: 8 } })).toBe(true);
    expect(founderCall(s, { effects: { startCraft: true, meaning: 5 } })).toBe(true);
    expect(founderCall(s, { effects: { cond: { test: 'x', then: { salaryPct: 5 }, else: {} } } })).toBe(true);
    expect(founderCall(s, { effects: { meaning: 5 } })).toBe(false);
  });

  it('an unseen recruiter takes the cheap ask default, never "Match the offer"', () => {
    const { s, senior } = company();
    const ev = EVENTS.poached_by_bigco;
    expect(carefulChoice(s, ev, open(ev), senior.id)).toBe(defaultChoiceOf(ev));
    const before = senior.salary;
    const events = quietly(s, 'poached_by_bigco', senior.id);
    expect(ev.choices[chosen(events)].label).toBe('Make a small counter-offer');
    expect(senior.salary).toBeGreaterThan(before);
    expect(senior.salary).toBeLessThan(before * 1.1);
  });

  it('an unseen pay equity question promises a review instead of a team raise', () => {
    const { s, junior } = company();
    const ev = EVENTS.pay_equity_question;
    const payroll = s.staff.reduce((a, p) => a + p.salary, 0);
    const events = quietly(s, 'pay_equity_question', junior.id);
    expect(chosen(events)).toBe(defaultChoiceOf(ev));
    expect(ev.choices[chosen(events)].effects?.teamSalaryPct ?? 0).toBe(0);
    expect(s.staff.reduce((a, p) => a + p.salary, 0)).toBe(payroll);
  });

  it('an unseen side project starts no craft project', () => {
    const { s, senior } = company();
    const events = quietly(s, 'senior_side_project', senior.id);
    expect(EVENTS.senior_side_project.choices[chosen(events)].label).toBe('Not now');
    expect(s.projects.some((j) => j.kind === 'craft')).toBe(false);
  });
});

describe('issue #2033: repeats on the same person', () => {
  it('the second unseen run of an event on the same person takes the ask default', () => {
    const { s, junior } = company();
    const ev = EVENTS.junior_asks_mentor;
    expect(carefulChoice(s, ev, open(ev), junior.id)).not.toBe(defaultChoiceOf(ev));
    expect(chosen(quietly(s, 'junior_asks_mentor', junior.id))).toBe(carefulChoice(s, ev, open(ev), junior.id));
    for (const p of s.staff) if (p.assignment.type === 'mentor') p.assignment = { type: 'idle', targetId: null };
    expect(chosen(quietly(s, 'junior_asks_mentor', junior.id))).toBe(defaultChoiceOf(ev));
  });

  it('a different person is not a repeat', () => {
    const { s, junior } = company();
    const other = addStaff(s, 'engineer', 'junior', { remote: false });
    const ev = EVENTS.junior_asks_mentor;
    quietly(s, 'junior_asks_mentor', junior.id);
    for (const p of s.staff) if (p.assignment.type === 'mentor') p.assignment = { type: 'idle', targetId: null };
    expect(chosen(quietly(s, 'junior_asks_mentor', other.id))).toBe(carefulChoice(s, ev, open(ev), other.id));
  });

  it('the recruiter never comes for the same person twice', () => {
    const { s, senior } = company();
    const other = addStaff(s, 'designer', 'senior', { remote: false });
    expect(resolveSubjects(s, EVENTS.poached_by_bigco).map((p) => p.id)).toContain(senior.id);
    quietly(s, 'poached_by_bigco', senior.id);
    const left = resolveSubjects(s, EVENTS.poached_by_bigco).map((p) => p.id);
    expect(left).not.toContain(senior.id);
    expect(left).toContain(other.id);
  });

  it('what it remembers stays JSON and finite', () => {
    const { s, senior } = company();
    quietly(s, 'poached_by_bigco', senior.id);
    expect(JSON.parse(JSON.stringify(s.flags))).toEqual(s.flags);
  });
});

describe('issue #2033: "The office chose X" for quiet costs', () => {
  it('a quiet outcome that costs money says so in a toast that names the event and the choice', () => {
    const { s, senior } = company();
    const events = quietly(s, 'poached_by_bigco', senior.id);
    const [t] = officeToasts(events);
    expect(t).toMatchObject({ tone: 'warn' });
    expect(t.topic).toBeUndefined();
    expect(t.text).toContain('"Make a small counter-offer"');
    expect(t.text).toContain('A recruiter is circling');
    expect(t.text).toMatch(/payroll \+\$[\d,]+\/wk/);
  });

  it('a quiet outcome that leaves an Active effect names it', () => {
    const { s } = company();
    const id = Object.keys(EVENTS).find((k) => {
      const ev = EVENTS[k];
      return ev.choices && !ev.subject && ev.choices[defaultChoiceOf(ev)]?.effects?.modifier && !founderCall(s, ev.choices[defaultChoiceOf(ev)]);
    });
    expect(id).toBeTruthy();
    const ev = EVENTS[id];
    ev.quiet = true;
    let events;
    try { events = quietly(s, id, null); } finally { delete ev.quiet; }
    const [t] = officeToasts(events);
    expect(t).toBeTruthy();
    expect(t.text).toContain('Active effect');
    const mod = s.modifiers.at(-1);
    expect(mod.source).toBe(id);
  });

  it('a quiet outcome with no cost raises no toast', () => {
    const { s, senior } = company();
    const events = quietly(s, 'senior_side_project', senior.id);
    expect(officeToasts(events)).toEqual([]);
  });
});
