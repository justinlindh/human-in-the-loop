// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { createTrainingCard } from './trainingCard.js';

afterEach(() => document.body.replaceChildren());

const person = (staffId, more = {}) => ({ staffId, program: 'design_school', stats: [{ key: 'polish', from: 62, to: 74 }], level: { from: 3, to: 3 }, ...more });

function open(people, more = {}) {
  const layer = document.body.appendChild(document.createElement('div'));
  const names = { a: 'Ilya Novak', b: 'Maya Chen', c: 'Tove Lund' };
  const card = createTrainingCard(layer, { getState: () => ({ staff: Object.entries(names).map(([id, name]) => ({ id, name })) }) });
  const send = (detail) => window.dispatchEvent(new CustomEvent('hitl:trainingCard', { detail }));
  send({ phase: 'open', size: 'full', group: 'design_school', people, landed: people[0], others: [], more: 0, ...more });
  const all = (css) => [...layer.querySelectorAll(css)];
  return { card, send, all, lit: () => all('.trg-col').map((c) => c.classList.contains('trc-lit')) };
}

it('gives each person a column, and lights them one at a time', () => {
  const { send, all, lit } = open([person('a'), person('b', { promoted: 'senior', salary: { from: 2000, to: 2600 } }), person('c')]);
  expect(all('.trg-who').map((e) => e.textContent)).toEqual(['Ilya', 'Maya', 'Tove']);
  expect(all('.trg-col')[0].textContent).toContain('Craft');
  expect(all('.trg-col')[0].textContent).toContain('62 \u203a 74');
  expect(all('.trg-col')[0].textContent).toContain('+12');
  expect(all('.trg-col')[1].textContent).toContain('Pay $2,000');
  expect(all('.trg-col')[0].querySelector('.trg-changes')).toBeNull();
  expect(lit()).toEqual([false, false, false]);
  send({ phase: 'person', size: 'full', i: 1 });
  expect(lit()).toEqual([false, true, false]);
  send({ phase: 'skip', size: 'full' });
  expect(lit()).toEqual([true, true, true]);
});

it("takes the width of the scene's row of people when the scene gives one", () => {
  const { all } = open([person('a'), person('b')], { width: 697 });
  expect(all('.trc-card')[0].classList.contains('trg-sized')).toBe(true);
  expect(all('.trc-card')[0].style.getPropertyValue('--row-w')).toBe('697px');
  // --row is the colour behind a lit column.
  expect(all('.trc-card')[0].style.getPropertyValue('--row')).toBe('');
  document.body.replaceChildren();
  expect(open([person('a'), person('b')]).all('.trg-sized')).toHaveLength(0);
});

it('lights everybody at once, and reveals a breakthrough in its own column', () => {
  const { send, all, lit } = open([person('a'), person('b', { breakthrough: { skill: 'polish', gain: 4 } })]);
  send({ phase: 'person', size: 'medium', all: true });
  expect(lit()).toEqual([true, true]);
  expect(all('.trg-extra.trc-lit')).toHaveLength(0);
  send({ phase: 'breakthrough', size: 'medium', i: 1 });
  expect(all('.trg-col')[1].querySelector('.trg-extra.trc-lit').textContent).toContain('Breakthrough in Craft: +4');
});
