// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createToasts } from './toasts.js';
import { createAnnouncer } from './announce.js';

it('hands good news to the new screen, and keeps warnings and answers as toasts', () => {
  const news = vi.fn(() => true);
  const root = document.createElement('div');
  const toasts = createToasts(root, { news });
  toasts.push('Goal complete', 'good');
  expect(news).toHaveBeenCalledWith('Goal complete', expect.anything());
  expect(root.querySelector('.toast')).toBeNull();
  toasts.push('Not enough cash', 'warn', { player: true });
  toasts.push('Saved', 'good', { player: true });
  expect(news).toHaveBeenCalledTimes(1);
  expect(root.querySelectorAll('.toast')).toHaveLength(2);
});

it('closes a one-button card on Enter wherever the focus is', () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const cards = createAnnouncer({ layer, sfx: () => {}, openMenu: () => {} });
  cards.unlock('marketing', null, null);
  expect(cards.open).toBe(true);
  cards.onKey({ key: 'Enter', target: document.body, preventDefault: () => {} });
  expect(cards.open).toBe(false);
});
