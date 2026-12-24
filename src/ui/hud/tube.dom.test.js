// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { createTube, bandOf, marks } from './tube.js';

it('stands as high as the value, and changes band at the lines the game uses', () => {
  const { warn, slow } = marks();
  const tube = createTube('lg');
  tube.set(82);
  expect(tube.el.style.getPropertyValue('--fill')).toBe('82');
  expect(tube.el.dataset.band).toBe(bandOf(82));
  expect(bandOf(warn)).toBe('bad');
  expect(bandOf(100)).toBe('ok');
  expect(tube.el.querySelectorAll('.hud-tube-mark')).toHaveLength(slow === warn ? 1 : 2);
  tube.set(140);
  expect(tube.el.style.getPropertyValue('--fill')).toBe('100');
});

it('does not move on its first value or when asked to jump', () => {
  const tube = createTube('sm');
  tube.set(60);
  expect(tube.el.classList.contains('hud-jump')).toBe(true);
  tube.set(40, { jump: true });
  expect(tube.el.classList.contains('hud-jump')).toBe(true);
  tube.set(30);
  expect(tube.el.classList.contains('hud-jump')).toBe(false);
});
