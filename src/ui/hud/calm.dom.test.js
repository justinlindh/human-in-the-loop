// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createCalm } from './calm.js';

afterEach(() => document.body.replaceChildren());

function screen() {
  const el = (tag, cls, parent) => {
    const node = document.createElement(tag);
    node.className = cls;
    parent.append(node);
    return node;
  };
  const layer = el('div', 'hitl', document.body);
  const root = el('div', 'hud', layer);
  const top = el('div', 'hud-top', root);
  const figure = el('button', 'hud-stat', top);
  const name = el('span', 'hud-name', top);
  const time = el('div', 'hud-time', root);
  const keys = el('div', 'hud-keys', time);
  const menuKey = el('button', 'hud-menukey', keys);
  const bulb = document.createElement('button');
  const mail = document.createElement('button');
  menuKey.before(bulb, mail);
  const mailCount = el('span', 'hud-mailcount', mail);
  mailCount.hidden = true;
  const openSettings = vi.fn();
  const openNumbers = vi.fn();
  const calm = createCalm({ layer, root, top, time, keys, menuKey, bulb, mail, mailCount, openSettings, openNumbers });
  return { calm, layer, root, top, figure, name, time, keys, menuKey, bulb, mail, mailCount, openSettings, openNumbers };
}

it('puts the keys in the bar and the advisors and mail behind the menu key, and puts them back', () => {
  const t = screen();
  t.calm.set(true);
  const pop = t.root.querySelector('.hud-morepop');
  expect(t.keys.parentNode).toBe(t.top);
  expect([t.bulb.parentNode, t.mail.parentNode]).toEqual([pop, pop]);
  t.menuKey.click();
  expect(pop.hidden).toBe(false);
  expect(t.openSettings).not.toHaveBeenCalled();
  t.calm.set(false);
  expect(pop.hidden).toBe(true);
  expect(t.keys.parentNode).toBe(t.time);
  expect([...t.keys.children]).toEqual([t.bulb, t.mail, t.menuKey]);
});

it('opens the settings straight away with nothing else behind the menu key', () => {
  const t = screen();
  t.bulb.hidden = true;
  t.mail.hidden = true;
  t.calm.set(true);
  t.menuKey.click();
  expect(t.openSettings).toHaveBeenCalledTimes(1);
});

it('dots the menu key while there is unread mail', () => {
  const t = screen();
  t.calm.set(true);
  t.calm.update();
  expect(t.menuKey.classList.contains('hud-dot')).toBe(false);
  t.mailCount.hidden = false;
  t.calm.update();
  expect(t.menuKey.classList.contains('hud-dot')).toBe(true);
});

it('opens the numbers from the bar, but not from a key or figure on it', () => {
  const t = screen();
  t.calm.set(true);
  t.figure.click();
  expect(t.openNumbers).not.toHaveBeenCalled();
  t.name.click();
  expect(t.openNumbers).toHaveBeenCalledTimes(1);
});
