// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { createNewsLines, readMs, WARNINGS_WAITING } from './newsLines.js';
import { createToasts } from '../toasts.js';
import { pTick, pReset } from '../pclock.js';
import { h } from '../dom.js';

const line = (text) => h('div.hud-line', null, h('span', { text }));
const shown = (list) => list.querySelector('.hud-line:last-child span').textContent;

it('keeps every piece of news until it has had its turn, warnings first', () => {
  const list = h('div');
  const news = createNewsLines(list);
  const push = (text, opts) => news.push(line(text), { keep: true, text, ...opts });
  push('one');
  for (const t of ['two', 'three', 'four', 'five', 'six', 'seven', 'eight']) push(t);
  push('fire', { urgent: true });
  const seen = [shown(list)];
  expect(list.querySelector('.hud-morenews').textContent).toBe('8 more news');
  while (news.holding) { news.seen(readMs('')); if (news.holding) seen.push(shown(list)); }
  expect(seen).toEqual(['one', 'fire', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']);
  expect(list.querySelector('.hud-morenews')).toBeNull();
});

it('lets old warnings pass rather than hold a company moment back, and drops nothing else', () => {
  const list = h('div');
  const news = createNewsLines(list);
  news.push(line('shown'), { keep: true, text: 'shown' });
  for (let i = 0; i < 40; i++) news.push(line(`moment ${i}`), { keep: true, text: `moment ${i}` });
  for (let i = 0; i < 9; i++) news.push(line(`fire ${i}`), { keep: true, urgent: true, text: `fire ${i}` });
  news.push(line('fire 8'), { keep: true, urgent: true, text: 'fire 8' });
  expect(list.querySelector('.hud-morenews').textContent).toBe(`${40 + WARNINGS_WAITING} more news`);
});

it('reaches a moment through a steady run of warnings, and the ten-year line next', () => {
  const list = h('div');
  const news = createNewsLines(list);
  const push = (text, opts) => news.push(line(text), { keep: true, text, ...opts });
  push('shown');
  push('policy');
  for (let i = 0; i < 4; i++) push(`fire ${i}`, { urgent: true });
  push('ten years', { soon: true });
  const seen = [];
  for (let i = 0; i < 6; i++) { news.seen(readMs('')); seen.push(shown(list)); push(`more fire ${i}`, { urgent: true }); }
  expect(seen[0]).toBe('ten years');
  expect(seen.indexOf('policy')).toBeLessThanOrEqual(3);
});

it('skips on by a press, and drops news that stopped being true', () => {
  const list = h('div');
  const news = createNewsLines(list);
  let broke = true;
  news.push(line('hello'), { keep: true });
  news.push(line('cash is negative'), { keep: true, stillTrue: () => broke });
  news.push(line('bye'), { keep: true });
  broke = false;
  list.querySelector('.hud-morenews').click();
  expect(shown(list)).toBe('bye');
});

it('puts a newer keyed line where the old one stands, pushing nothing out', () => {
  const list = h('div');
  const news = createNewsLines(list);
  const sales = (text) => h('div.hud-line', { 'data-key': 'sales' }, h('span', { text }));
  expect(news.swap(sales('one deal'))).toBe(false);
  news.push(line('joke'));
  news.push(sales('one deal'));
  news.push(line('question'));
  expect(news.swap(sales('two deals'))).toBe(true);
  expect([...list.querySelectorAll('span')].map((x) => x.textContent)).toEqual(['joke', 'two deals', 'question']);
});

it('holds the toasts waiting behind the one in a panel until their turn', () => {
  pReset();
  for (const patient of [false, true]) {
    const root = h('div');
    const dock = h('div');
    const toasts = createToasts(root, { patient: () => patient });
    toasts.setDock(dock);
    toasts.push('first', 'warn', { player: true });
    toasts.push('second', 'warn', { player: true });
    pTick(9100);
    expect(!!dock.querySelector('.dtoast')).toBe(patient);
    toasts.clear();
  }
});
