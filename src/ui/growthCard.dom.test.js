// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGrowthCard, promotedLine, seniorGain } from './growthCard.js';
import { createStopWatch } from './stopWatch.js';
import { createGrowth, growthToastCarded } from './growth.js';

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const state = { staff: [
  { id: 1, name: 'Priya Rao', role: 'engineer', pathPending: true },
  { id: 2, name: 'Sam Ito', role: 'designer', pathPending: false },
] };
const send = (detail) => window.dispatchEvent(new CustomEvent('hitl:growthCard', { detail }));
const lead = { staffId: 1, pathId: null, salary: { from: 2000, to: 2600 } };

function card() {
  const layer = document.createElement('div');
  document.body.append(layer);
  return { layer, growth: createGrowthCard(layer, { getState: () => state }) };
}

it('tells a promotion with its pay, and the next one as a line more', () => {
  const { layer } = card();
  send({ phase: 'open', kind: 'promotion', size: 'small', lead, others: [] });
  expect(layer.textContent).toContain('Priya Rao is a senior engineer now.');
  expect(layer.textContent).toContain('Pay $2,000 \u203a $2,600 a week');
  expect(layer.textContent).toContain('You can pick a career path for them.');
  send({ phase: 'open', kind: 'promotion', size: 'small', lead, others: [{ staffId: 2, pathId: null, salary: null }] });
  expect(layer.querySelectorAll('.grc')).toHaveLength(1);
  expect(layer.querySelectorAll('.grc-person')).toHaveLength(2);
  expect(layer.textContent).toContain('Sam Ito is a senior designer now.');
});

it('names the job, so a support person is not "a senior support"', () => {
  expect(promotedLine('Aisha', 'support')).toBe('Aisha is a senior support specialist now.');
  expect(promotedLine('Lee', 'sales')).toBe('Lee is a senior account executive now.');
});

it('lights the numbers and then the path, one beat at a time', () => {
  const { layer } = card();
  send({ phase: 'open', kind: 'path', size: 'full', lead: { ...lead, pathId: 'tech_lead' }, others: [] });
  const rows = [...layer.querySelectorAll('.grc-row')];
  expect(rows.map((r) => r.textContent)).toEqual([`Work done as a senior+${seniorGain()}%`, 'Pay a week$2,000 \u203a $2,600']);
  send({ phase: 'stat', i: 0 });
  expect(rows.map((r) => r.classList.contains('trc-lit'))).toEqual([true, false]);
  send({ phase: 'means' });
  expect(layer.querySelector('.trc-means').textContent).toBe('Tech Lead: Mentees grow much faster.');
});

it('tells a legend what their path does now, or that one waits', () => {
  const { layer } = card();
  send({ phase: 'open', kind: 'legend', size: 'full', lead, others: [] });
  expect(layer.textContent).toContain('Priya Rao is a legend.');
  expect(layer.textContent).toContain('Pick a career path, and it will be a quarter stronger.');
});

it('takes itself away after a skip, since a cut scene sends no close', () => {
  vi.useFakeTimers();
  const { layer, growth } = card();
  send({ phase: 'open', kind: 'path', size: 'full', lead: { ...lead, pathId: 'tech_lead' }, others: [] });
  send({ phase: 'skip' });
  expect(layer.querySelectorAll('.grc-row.trc-lit')).toHaveLength(2);
  vi.advanceTimersByTime(2000);
  expect(growth.open).toBe(false);
});

it('keeps the notices it replaces quiet, for the week the news landed', () => {
  const { growth } = card();
  send({ phase: 'due', ids: [1] });
  const told = growth.carded(10);
  expect(growthToastCarded(state, told, 'Priya Rao is ready to choose a career path.')).toBe(true);
  expect(growthToastCarded(state, told, 'Priya Rao is a Legend. People will tell stories.')).toBe(true);
  expect(growthToastCarded(state, told, 'Sam Ito is a Legend. People will tell stories.')).toBe(false);
  const [b] = createGrowth().add([{ type: 'promoted', staffId: 1, seniority: 'senior' }], 10, new Set(), told);
  expect(b.promoted).toBe(null);
  expect(growth.carded(11).size).toBe(0);
});

it('says a stop is over once, when nothing holds the clock any more', () => {
  let speed = 1;
  const s = { pendingDecision: null };
  const heard = [];
  for (const n of ['hitl:stopOver', 'hitl:pathPicked']) window.addEventListener(n, () => heard.push(n));
  const watch = createStopWatch({ getState: () => s, getSpeed: () => speed });
  watch.check(false);
  s.pendingDecision = {};
  watch.check(true);
  watch.pathPicked(1, 'tech_lead');
  watch.check(false);
  expect(heard).toEqual([]);
  s.pendingDecision = null;
  speed = 0;
  watch.check(false);
  expect(heard).toEqual([]);
  speed = 1;
  watch.check(false);
  watch.check(false);
  expect(heard).toEqual(['hitl:pathPicked', 'hitl:stopOver']);
});

it('keeps every path picked in one stop, in the order they were picked', () => {
  const s = { pendingDecision: null };
  const who = [];
  const hear = (e) => who.push(e.detail.staffId);
  window.addEventListener('hitl:pathPicked', hear);
  const watch = createStopWatch({ getState: () => s });
  watch.check(true);
  watch.pathPicked(3, 'architect');
  watch.pathPicked(1, 'ux_lead');
  watch.check(false);
  window.removeEventListener('hitl:pathPicked', hear);
  expect(who).toEqual([3, 1]);
});
