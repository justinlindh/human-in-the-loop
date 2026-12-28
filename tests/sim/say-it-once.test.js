import { describe, it, expect } from 'vitest';
import { choiceEffects } from '../../src/sim/index.js';
import { decisionSize } from '../../src/sim/sizes.js';
import { EVENTS } from '../../src/data/events.js';
import { EVENT_MAIL } from '../../src/data/mail.js';
import { game, addStaff, addDesks, addProduct } from './helpers.js';

// A question's card shows a choice's hint and, under it, what the choice does (choiceEffects). Where that is said in
// words and not as a figure, the hint must not say it too. A letter and a question in the chat show the hint alone, so
// theirs has to say it all, and neither is held to this.
const SMALL = new Set('a an and at about any are as be by for in is it its of on or so that the their then they this to up with you your'.split(' '));
const stem = (w) => w.replace(/(ch|sh|ss|x)es$/, '$1').replace(/s$/, '');
const words = (text) => [...new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !SMALL.has(w)).map(stem))];
const clauses = (hint) => hint.split(/[.;,:]\s+(?:and\s+)?|\s+and\s+/).filter((c) => !/\d/.test(c));
// The clause of `hint` that `label` says as well: two thirds or more of its words.
const repeated = (hint, label) => {
  const said = new Set(words(label));
  return clauses(hint).find((c) => {
    const own = words(c);
    return own.length > 0 && own.filter((w) => said.has(w)).length / own.length >= 2 / 3;
  });
};
const inWords = (parts) => parts.filter((p) => p.amount === null && !p.vague && !p.inWeeks).map((p) => p.label);

function company() {
  const s = game(1);
  // Rich, so a price never moves a question that can open in the chat onto a card.
  Object.assign(s, { week: 60, cash: 5e7, brand: 50, comprehensionDebt: 30 });
  addDesks(s, 6);
  const senior = addStaff(s, 'engineer', 'senior', { remote: false, hiredWeek: 0 });
  const junior = addStaff(s, 'engineer', 'junior', { remote: false, hiredWeek: 0 });
  for (const p of s.staff) Object.assign(p, { meaning: 50, strain: 50 });
  return { s, senior, junior, product: addProduct(s, { name: 'Ledgerly', customers: 1000, mrr: 6000, hype: 40, health: 60 }) };
}

// Every question that always opens as a card: its choices, and what each one does in this company.
function cards() {
  const { s, senior, junior, product } = company();
  // A question that names no subject can still be about a person: a follow-up takes its first question's.
  const about = (ev) => (/roduct/.test(ev.subject ?? '') ? product.id : /unior/.test(ev.subject ?? '') ? junior.id : senior.id);
  return Object.values(EVENTS).filter((ev) => ev.choices && !ev.yak && !EVENT_MAIL[ev.id]?.letter && !ev.id.startsWith('ai_interview'))
    .map((ev) => ({ ev, d: { eventId: ev.id, subjectId: about(ev), vars: null } }))
    .filter(({ d }) => decisionSize(s, d).size !== 'small')
    .map(({ ev, d }) => ({ id: ev.id, choices: ev.choices, does: choiceEffects(s, d) }));
}

describe('a choice says what it does once', () => {
  it('tells a hint that repeats the effect line from one that adds to it', () => {
    expect(repeated('Launch about a week sooner. Any problem is still there at launch', 'Launches about a week sooner')).toBe('Launch about a week sooner');
    expect(repeated('See what goes wrong. About a week to fix it, and better reviews at launch', 'A week later, with better reviews')).toBe('better reviews at launch');
    expect(repeated('They leave', 'Leaves the company')).toBe('They leave');
    expect(repeated('A mid or senior becomes their mentor', 'Becomes a mentor')).toBeUndefined();
    expect(repeated('Any problem is still there at launch', 'Launches about a week sooner')).toBeUndefined();
  });

  it('holds for every question that always opens as a card', () => {
    let checked = 0;
    const twice = [];
    for (const { id, choices, does } of cards()) {
      expect(does, id).toHaveLength(choices.length);
      choices.forEach((c, i) => {
        for (const label of inWords(does[i])) {
          checked++;
          const clause = repeated(c.hint, label);
          if (clause) twice.push(`${id}, "${c.label}": "${clause}" and "${label}"`);
        }
      });
    }
    expect(checked).toBeGreaterThan(20);
    expect(twice).toEqual([]);
  });

  it('leaves out the questions the chat can ask, where only the hint says what a reply does', () => {
    const ids = cards().map((q) => q.id);
    for (const id of ['first_user_test', 'resignation_letter', 'poached_by_bigco', 'no_show_again', 'rival_merge']) expect(ids).toContain(id);
    for (const id of ['pet_request', 'senior_side_project', 'tabs_or_spaces', 'cloud_bill']) expect(ids).not.toContain(id);
  });
});
