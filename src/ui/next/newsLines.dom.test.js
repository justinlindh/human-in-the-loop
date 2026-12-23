// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { createNewsLines, readMs } from './newsLines.js';
import { createToasts } from '../toasts.js';
import { pTick, pReset } from '../pclock.js';
import { h } from '../dom.js';

const line = (text) => h('div.nx-line', null, h('span', { text }));
const shown = (list) => list.querySelector('.nx-line:last-child span').textContent;

it('keeps every piece of news until it has had its turn, warnings first', () => {
  const list = h('div');
  const news = createNewsLines(list);
  const push = (text, opts) => news.push(line(text), { keep: true, text, ...opts });
  push('one');
  for (const t of ['two', 'three', 'four', 'five', 'six', 'seven', 'eight']) push(t);
  push('fire', { urgent: true });
  const seen = [shown(list)];
  expect(list.querySelector('.nx-morenews').textContent).toBe('8 more news');
  while (news.holding) { news.seen(readMs('')); if (news.holding) seen.push(shown(list)); }
  expect(seen).toEqual(['one', 'fire', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']);
  expect(list.querySelector('.nx-morenews')).toBeNull();
});

it('skips on by a press, and drops news that stopped being true', () => {
  const list = h('div');
  const news = createNewsLines(list);
  let broke = true;
  news.push(line('hello'), { keep: true });
  news.push(line('cash is negative'), { keep: true, stillTrue: () => broke });
  news.push(line('bye'), { keep: true });
  broke = false;
  list.querySelector('.nx-morenews').click();
  expect(shown(list)).toBe('bye');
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
