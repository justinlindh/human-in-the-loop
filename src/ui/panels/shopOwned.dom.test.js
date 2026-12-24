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

it('words the fridge preview without a decimal', () => {
  const s = createGame({ seed: 3 });
  const text = adjacencyPreview(s, { itemId: 'fridge', x: 2, y: 2 }).texts.join(' ');
  expect(text).toBe('Crunch Mode tires people a third less');
});
