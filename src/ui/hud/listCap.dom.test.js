// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { listCap } from './listCap.js';

// A list at the top of the page whose header ends 50 px down and whose first answers end 140 px down.
function list(folded) {
  const needs = document.createElement('div');
  needs.innerHTML = `<button class="hud-needhead"></button>${folded ? '' : '<div class="hud-acts"></div>'}`;
  needs.classList.toggle('hud-folded', folded);
  const at = (el, box) => { if (el) el.getBoundingClientRect = () => box; };
  at(needs, { top: 0 });
  at(needs.querySelector('.hud-needhead'), { bottom: 50 });
  at(needs.querySelector('.hud-acts'), { bottom: 140 });
  return needs;
}

it('leaves the turn buttons a row only when the first answers still fit', () => {
  expect(listCap(list(false), 200, true)).toBe('144px');
  expect(listCap(list(false), 180, true)).toBe('180px');
});

it('never shrinks a folded list into its header', () => {
  expect(listCap(list(true), 68, true)).toBe('68px');
  expect(listCap(list(true), 110, true)).toBe('54px');
});

it('gives a wider window all the room', () => {
  expect(listCap(list(false), 200, false)).toBe('200px');
});
