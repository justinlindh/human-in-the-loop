// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { campaignCost } from '../../sim/marketing.js';
import { fmtMoney } from '../dom.js';
import { audienceOn } from '../audience.js';
import { marketingPanel } from './marketing.js';
import { offersOpen } from './reports.js';

afterEach(() => document.body.replaceChildren());

const cards = (state) => {
  const panel = marketingPanel({ getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn() });
  document.body.append(panel.el);
  panel.update(state);
  return [...panel.el.querySelectorAll('.card.chan')];
};
const card = (all, name) => all.find((c) => c.querySelector('b').textContent === name);

it('leaves out an offer the sim would refuse, its week being up', () => {
  const offer = (id, expiresWeek) => ({ id, expiresWeek });
  expect(offersOpen({ week: 10, market: { forSale: [offer('gone', 10), offer('open', 11)] } }).map((c) => c.id)).toEqual(['open']);
});

it('prices a fame campaign as the sim charges it and locks one that waits for a later era', () => {
  const state = createGame({ seed: 3 });
  state.officeStage = 2;
  state.cash = 1e9;
  state.products.push({ id: 'p', name: 'Pager', category: 'notes', status: 'live', version: 1, score: 7, hype: 0, mrr: 2e6, customers: 10, killed: false });
  const doc = card(cards(state), 'The Documentary');
  // With the audience rule on, a big campaign has no card before its era.
  if (audienceOn()) { expect(doc).toBeUndefined(); return; }
  expect(campaignCost(state, 'documentary')).toBeGreaterThan(400000);
  expect(doc.querySelector('b.num').textContent).toBe(fmtMoney(campaignCost(state, 'documentary')));
  expect(doc.querySelector('button').disabled).toBe(true);
  expect(doc.querySelector('.why').textContent).toBe('Arrives with the Consolidation era');
});
