// @vitest-environment happy-dom
import { it, expect } from 'vitest';
import { createSwoopFade } from './swoop.js';

const swoop = (active) => window.dispatchEvent(new CustomEvent('hitl:swoop', { detail: { active, kind: 'office_move' } }));

it('fades the interface for a swoop and never hides a card', () => {
  const layer = document.createElement('div');
  let card = false;
  const fade = createSwoopFade(layer, () => card);

  swoop(true);
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(true);
  swoop(false);
  expect(layer.classList.contains('swooping')).toBe(false);
  expect(layer.classList.contains('swoop-back')).toBe(true);

  swoop(true);
  card = true;
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(false);
  expect(layer.classList.contains('swoop-back')).toBe(false);

  swoop(true);
  expect(layer.classList.contains('swooping')).toBe(false);
});
