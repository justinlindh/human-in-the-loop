// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { trainingView, trainingShown } from './panels/training.js';
import { learnedLines } from './panels/personPage.js';
import { groupToast } from './growth.js';
import { dueNotes } from './hud/unlockNote.js';
import { createGame, dispatch } from '../sim/index.js';
import { B } from '../sim/balance.js';

const was = B.bigTraining.enabled;
beforeAll(() => { B.bigTraining.enabled = true; });
afterAll(() => { B.bigTraining.enabled = was; });
afterEach(() => document.body.replaceChildren());

function company() {
  const s = createGame({ seed: 11 });
  const base = s.staff[0];
  for (let i = 0; i < 8; i++) s.staff.push({ ...structuredClone(base), id: `t${i}`, name: `P${i} Lee`, founder: false, assignment: { type: 'idle', targetId: null } });
  s.cash = 500000;
  s.bigTraining = { offers: ['design_school', 'reliability_camp'], until: s.week + 20, used: false, current: null };
  return s;
}

function open(s) {
  const ctx = { getState: () => s, act: vi.fn((a) => dispatch(s, a)), sfx: () => {} };
  const view = trainingView(ctx);
  document.body.append(view.el);
  view.update(s);
  const q = (css) => view.el.querySelector(css);
  const all = (css) => [...view.el.querySelectorAll(css)];
  return { ctx, view, q, all };
}

it('shows nothing with the switch off', () => {
  B.bigTraining.enabled = false;
  expect(trainingShown(company())).toBe(false);
  B.bigTraining.enabled = true;
  expect(trainingShown(company())).toBe(true);
});

it('puts the price and the time away above the button, and sends whoever is picked', () => {
  const s = company();
  const { q, all, ctx } = open(s);
  expect(q('.trn-send').disabled).toBe(true);
  expect(q('.trn-cost').textContent).toContain('each');
  all('.trn-people .pick:not([disabled])')[0].click();
  all('.trn-people .pick:not([disabled]):not(.on)')[0].click();
  expect(q('.trn-cost').textContent).toBe('$20K · 2 people away 6 weeks');
  expect(q('.trn-send').textContent).toBe('Send 2 people');
  q('.trn-send').click();
  expect(ctx.act).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'startBigTraining', trainingId: 'design_school' }));
  expect(s.bigTraining.current.staffIds).toHaveLength(2);
  expect(q('.trn-running').textContent).toContain('Back in 6 weeks.');
  expect(q('.trn-send')).toBeNull();
});

it('lists somebody who cannot go, with why', () => {
  const s = company();
  s.staff[1].bigTrainedWeek = s.week;
  const { q } = open(s);
  const row = q(`.pick[data-staff="${s.staff[1].id}"]`);
  expect(row.disabled).toBe(true);
  expect(row.textContent).toContain('Back from a training recently');
});

it('says so when fewer than three are on offer, or none', () => {
  const s = company();
  expect(open(s).q('.trn-big').textContent).toContain('Only 2 on offer');
  s.bigTraining.offers = [];
  expect(open(s).q('.trn-none').textContent).toContain('Nothing on offer');
});

it('changes the learning level only on the second press, and then says the wait', () => {
  const s = company();
  const { q, ctx } = open(s);
  q('.segb[data-level="regular"]').click();
  expect(ctx.act).not.toHaveBeenCalled();
  expect(q('.trn-learn').textContent).toContain('an hour a week: 2.5% of the work');
  q('.trn-learn .btn.go').click();
  expect(s.learning.level).toBe('regular');
  expect(q('.trn-learn .why').textContent).toContain('You can change it again in 13 weeks');
});

it('words what learning added this year, and one message for a group', () => {
  expect(learnedLines({ learned: { year: { polish: 2 } } })).toEqual(['Better at Craft this year: +2']);
  const landed = ['a', 'b'].map((staffId) => ({ staffId, program: 'design_school', stats: [{ key: 'polish', from: 40, to: 52 }] }));
  expect(groupToast(landed, (id) => ({ a: 'Ilya N', b: 'Maya C' })[id])).toBe('Ilya and Maya are back from the design school: Ilya Craft +12; Maya Craft +12.');
});

it('gives learning its own New note when it opens', () => {
  const s = company();
  s.tipsSeen = { 'new.since': 1 };
  s.unlocks = { ...s.unlocks, learning: 30 };
  expect(dueNotes(s)).toContain('learning');
});
