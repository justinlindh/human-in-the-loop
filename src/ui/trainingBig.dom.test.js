// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { felt, trainingView, trainingShown } from './panels/training.js';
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

it('shows what each person does, and says when the picks leave a project or a job empty', () => {
  const s = company();
  s.projects = [{ id: 'j1', kind: 'new', name: 'Inboxly', progress: 10, pointsNeeded: 100 }];
  for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
  s.staff[1].assignment = { type: 'project', targetId: 'j1' };
  s.staff[2].assignment = { type: 'support', targetId: null };
  s.staff[3].assignment = { type: 'support', targetId: null };
  const { q } = open(s);
  const pickRow = (i) => q(`.pick[data-staff="${s.staff[i].id}"]`).click();
  expect(q(`.pick[data-staff="${s.staff[1].id}"] .trn-job`).textContent).toContain('Inboxly');
  expect(q(`.pick[data-staff="${s.staff[4].id}"] .trn-job`).textContent).toBe('Nothing to do');
  pickRow(1);
  pickRow(2);
  const said = () => q('.trn-foot').textContent;
  expect(said()).toMatch(/Nobody works on Inboxly.* until they're back/);
  expect(said()).not.toContain('Nobody is on Support');
  expect(said()).not.toContain('No project or job slips.');
  pickRow(1);
  pickRow(3);
  expect(said()).toContain('Nobody is on Support until they\'re back');
  expect(said()).not.toContain('Inboxly');
});

it('leaves out a cost nobody could notice, and reads a big number whole', () => {
  const line = (from, to) => ({ label: 'x', from, to, unit: 'count' });
  expect(felt([line(508.8, 508.7), line(508.8, 507), line(0.9, 0.6)])).toEqual([line(509, 507), line(0.9, 0.6)]);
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
  expect(q('.trn-learn').textContent).toContain('an hour a week: about 3% of their work time');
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

it('folds the cost lines behind a button that opens them', () => {
  const s = company();
  s.projects = [{ id: 'j1', kind: 'new', name: 'Inboxly', progress: 10, pointsNeeded: 100 }];
  for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
  s.staff[1].assignment = { type: 'project', targetId: 'j1' };
  s.staff[2].assignment = { type: 'support', targetId: null };
  s.bigTraining.offers = ['shipping_school'];
  const { q, all } = open(s);
  for (const i of [1, 2]) q(`.pick[data-staff="${s.staff[i].id}"]`).click();
  const costs = () => all('.trn-sum .warn-t').length;
  expect(costs()).toBeGreaterThan(2);
  // The chance of an idea folds with the costs and isn't counted as one.
  expect(q('.trn-rest').textContent).toContain('product idea');
  expect(q('.trn-more').textContent).toBe(`${costs() - 1} more costs`);
  q('.trn-more').click();
  expect(q('.trn-foot').classList.contains('trn-open')).toBe(true);
  expect(q('.trn-more').textContent).toBe('Less');
});
