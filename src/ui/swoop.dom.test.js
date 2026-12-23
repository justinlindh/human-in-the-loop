// @vitest-environment happy-dom
import { it, expect } from 'vitest';
import { createSwoopFade } from './swoop.js';
import { createToasts } from './toasts.js';
import { pTick, pReset } from './pclock.js';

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

it('holds notices while the interface is away, and they keep their time', () => {
  pReset();
  const layer = document.createElement('div');
  document.body.append(layer);
  const toasts = createToasts(layer);
  const fade = createSwoopFade(layer);
  const shown = () => layer.querySelectorAll('.toast:not(.out)').length;
  toasts.push('Goal complete: Move to the Office Floor', 'good');
  pTick(1000);

  swoop(true);
  expect(fade.hiding).toBe(true);
  toasts.setHidden(fade.hiding);
  pTick(5000);

  swoop(false);
  toasts.setHidden(fade.hiding);
  expect(shown()).toBe(1);
  pTick(6000);
  expect(shown()).toBe(1);
  layer.remove();
});

it('brings every held notice back even while the game is not ready to show new ones', () => {
  pReset();
  const layer = document.createElement('div');
  document.body.append(layer);
  let ready = true;
  const toasts = createToasts(layer, { canShow: () => ready, quiet: () => true });
  const fade = createSwoopFade(layer);
  dispatchEvent(new Event('pointerdown'));
  for (const text of ['Moved into a bigger office!', 'Welcome to the Office Floor!', '4 new things to place']) toasts.push(text, 'good');

  swoop(true);
  toasts.setHidden(fade.hiding);
  pTick(5000);
  ready = false;
  swoop(false);
  toasts.setHidden(fade.hiding);
  expect(layer.querySelectorAll('.toast:not(.out)')).toHaveLength(3);
  layer.remove();
});
