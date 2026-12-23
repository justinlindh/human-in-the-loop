// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { switchEl, setSwitch, wire, letGoIn, pressesControl } from './switch.js';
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

it('gives the focus back after a pointer press on any button, and keeps it after a key', () => {
  const root = document.createElement('div');
  letGoIn(root);
  const el = document.createElement('button');
  el.addEventListener('click', (e) => e.stopPropagation());
  root.append(el);
  document.body.append(root);
  el.focus();
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
  expect(document.activeElement).toBe(el);
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(document.activeElement).not.toBe(el);
  root.remove();
});

it('keeps Space for the game on a button a script focused after a pointer press, until a key moves', () => {
  const root = document.createElement('div');
  letGoIn(root);
  const opener = document.createElement('button'), option = document.createElement('button');
  opener.addEventListener('click', () => option.focus());
  root.append(opener, option);
  document.body.append(root);
  const space = { key: ' ', code: 'Space', target: option };
  opener.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(document.activeElement).toBe(option);
  expect(pressesControl(space)).toBe(false);
  option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  expect(pressesControl(space)).toBe(true);
  opener.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  opener.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
  expect(pressesControl(space)).toBe(true);
  root.remove();
});

it('gives Enter and Space to a focused control, and nothing else', () => {
  const button = document.createElement('button');
  expect(pressesControl({ key: 'Enter', target: button })).toBe(true);
  expect(pressesControl({ key: ' ', code: 'Space', target: switchEl({ label: 'Sound' }) })).toBe(true);
  expect(pressesControl({ key: ' ', code: 'Space', target: document.body })).toBe(false);
  expect(pressesControl({ key: 'p', code: 'KeyP', target: button })).toBe(false);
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
