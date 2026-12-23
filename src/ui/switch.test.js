// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { switchEl, setSwitch, wire } from './switch.js';
import { liveView } from './widgets.js';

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

it('gives the focus back after a pointer press, and keeps it after a key', () => {
  const el = switchEl({ label: 'Sound' });
  document.body.append(el);
  el.focus();
  el.dispatchEvent(new MouseEvent('click', { detail: 0 }));
  expect(document.activeElement).toBe(el);
  el.dispatchEvent(new MouseEvent('click', { detail: 1 }));
  expect(document.activeElement).not.toBe(el);
  el.remove();
});

it('keeps the keyboard on a pressed switch when its panel is rebuilt', () => {
  let level = 0;
  const view = liveView(() => level, () => switchEl({ label: 'Autoscale', on: level > 0 }));
  document.body.append(view.el);
  view.update({});
  view.el.firstChild.focus();
  level = 1;
  view.update({});
  expect(document.activeElement).toBe(view.el.firstChild);
  expect(document.activeElement.getAttribute('aria-checked')).toBe('true');
});
