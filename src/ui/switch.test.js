// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { switchEl, setSwitch, wire } from './switch.js';

it('is a named switch that says whether it is on', () => {
  const el = switchEl({ label: 'Sound' });
  expect(el.getAttribute('role')).toBe('switch');
  expect(el.getAttribute('aria-label')).toBe('Sound');
  expect(el.getAttribute('aria-checked')).toBe('false');
  setSwitch(el, true);
  expect(el.getAttribute('aria-checked')).toBe('true');
  expect(el.classList.contains('on')).toBe(true);
});

it('leaves a button that only carries a wire without the held-key class', () => {
  const btn = document.createElement('button');
  btn.append(wire());
  setSwitch(btn, true);
  expect(btn.getAttribute('aria-checked')).toBe('true');
  expect(btn.classList.contains('on')).toBe(false);
});
