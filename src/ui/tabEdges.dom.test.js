// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createMenu } from './menu.js';
import { h } from './dom.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));

afterEach(() => { document.body.replaceChildren(); });

it('marks the ends of a tab strip that go on past its edge', () => {
  const tabs = h('div.panel-tabs', null, h('button.tab', { text: 'Money' }), h('button.tab', { text: 'Combos' }));
  const widths = { scrollWidth: 475, clientWidth: 340 };
  for (const [k, v] of Object.entries(widths)) Object.defineProperty(tabs, k, { configurable: true, value: v });
  const bottom = h('div'), panelRoot = h('div');
  document.body.append(bottom, panelRoot);
  const menu = createMenu({ bottom, panelRoot, ctx: { getState: () => ({}) }, panels: { reports: { build: () => ({ el: h('div'), tabs }) } } });
  menu.open('reports');
  const marks = () => ['more-left', 'more-right'].filter((c) => tabs.classList.contains(c));
  expect(marks()).toEqual(['more-right']);
  tabs.scrollLeft = 60;
  tabs.dispatchEvent(new Event('scroll'));
  expect(marks()).toEqual(['more-left', 'more-right']);
  tabs.scrollLeft = 135;
  tabs.dispatchEvent(new Event('scroll'));
  expect(marks()).toEqual(['more-left']);
});
