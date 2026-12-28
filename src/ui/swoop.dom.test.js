// @vitest-environment happy-dom
import { it, expect, vi } from 'vitest';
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

it('steps aside for a swoop that starts while the answered card is still closing', () => {
  const layer = document.createElement('div');
  let card = true;
  const fade = createSwoopFade(layer, () => card);

  swoop(true);
  expect(layer.classList.contains('swooping')).toBe(false);
  card = false;
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(true);
  swoop(false);
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(false);
});

it('steps aside again once a card that came up during a swoop has closed, and never after it ends', () => {
  const layer = document.createElement('div');
  let card = false;
  const fade = createSwoopFade(layer, () => card);

  swoop(true);
  card = true;
  fade.update();
  card = false;
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(true);
  card = true;
  fade.update();
  swoop(false);
  card = false;
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(false);
});

it('forgets a swoop behind a card that never says it ended', () => {
  vi.useFakeTimers();
  const layer = document.createElement('div');
  let card = true;
  const fade = createSwoopFade(layer, () => card);

  swoop(true);
  vi.advanceTimersByTime(13000);
  card = false;
  fade.update();
  expect(layer.classList.contains('swooping')).toBe(false);
  vi.useRealTimers();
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
  const toasts = createToasts(layer, { canShow: () => ready });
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
