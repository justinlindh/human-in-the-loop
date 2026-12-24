// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { officePanel } from './office.js';
import { adjacencyPreview, ownsAll } from '../placement.js';
import { createGame } from '../../sim/state.js';

const withFridge = () => {
  const s = createGame({ seed: 3 });
  s.cash = 100000;
  s.office.placed.push({ id: 'f1', itemId: 'fridge', level: 1, x: 0, y: 0, rot: 0 });
  return s;
};

it('says an item is owned instead of offering to place another', () => {
  const s = withFridge();
  expect(ownsAll(s, 'fridge')).toBe(true);
  expect(ownsAll(createGame({ seed: 3 }), 'fridge')).toBe(false);
  const view = officePanel({ getState: () => s, sfx: () => {} }, null);
  const el = view.el ?? view.node ?? view;
  view.update?.(s);
  const card = el.querySelector('[data-item="fridge"]');
  expect(card.textContent).toContain('You own one');
  expect(card.textContent).not.toContain('Place ·');
});

const officeCard = (s, id) => {
  const view = officePanel({ getState: () => s, sfx: () => {} }, null);
  const el = view.el ?? view.node ?? view;
  view.update?.(s);
  return el.querySelector(`[data-item="${id}"]`);
};

// `ownsAll` reads the sim's refusal words, so this fails if they change for a two-copy item.
it('counts both copies of a shop item once, keeping their buttons', () => {
  const s = createGame({ seed: 3 });
  s.cash = 1000000;
  for (const [id, x] of [['e1', 0], ['e2', 3]]) s.office.placed.push({ id, itemId: 'espresso', level: 1, x, y: 0, rot: 0 });
  expect(ownsAll(s, 'espresso')).toBe(true);
  const card = officeCard(s, 'espresso');
  expect(card.textContent).toContain('You own 2');
  expect(card.textContent).not.toContain('Placed:');
  expect(card.querySelectorAll('.placedrow button')).toHaveLength(2);
});

it('offers no upgrade on a unique item at its top level', () => {
  const s = createGame({ seed: 3 });
  s.era = { ...s.era, id: 'agents' };
  s.office.placed.push({ id: 'u1', itemId: 'office_robot', level: 3, x: 0, y: 0, rot: 0 });
  const card = officeCard(s, 'office_robot');
  expect(card.textContent).toContain('Move or sell');
  expect(card.textContent).not.toContain('Upgrade');
});

it('words the fridge preview without a decimal', () => {
  const s = createGame({ seed: 3 });
  const text = adjacencyPreview(s, { itemId: 'fridge', x: 2, y: 2 }).texts.join(' ');
  expect(text).toBe('Crunch Mode tires people a third less');
});
