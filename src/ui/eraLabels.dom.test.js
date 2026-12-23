// @vitest-environment happy-dom
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { reportsPanel } from './panels/reports.js';
import { createGameOver } from './gameover.js';
import { createGame } from '../sim/state.js';
import { ERA_STARTS } from '../data/era-modes.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); vi.clearAllTimers(); vi.useRealTimers(); });

it('names the era start and its score factor in Reports and on the ending', () => {
  vi.useFakeTimers();
  for (const startEra of Object.keys(ERA_STARTS).filter((id) => id !== 'classic')) {
    const state = createGame({ seed: 11, startEra });
    const reports = reportsPanel({ getState: () => state });
    expect(reports.el.textContent).toContain('era score');
    if (state.flags.dotcom) expect(reports.el.textContent).toContain('Dot-com chapter');
    reports.destroy();
    const layer = document.createElement('div');
    document.body.append(layer);
    state.gameOver = { won: false, reason: 'runway', score: 0, epilogue: [] };
    createGameOver({ layer, controls: {}, sfx: () => {} }).update(state);
    expect(layer.textContent).toContain(`${ERA_STARTS[startEra].name} start`);
  }
});

it.each([['preinternet', 'The Long Career, complete'], ['dotcom', 'A career worth keeping']])('titles the %s anniversary screen', (startEra, title) => {
  vi.useFakeTimers();
  const state = createGame({ seed: 11, startEra });
  const layer = document.createElement('div');
  document.body.append(layer);
  state.gameOver = { won: true, reason: 'anniversary', score: 1, epilogue: [] };
  createGameOver({ layer, controls: {}, sfx: () => {} }).update(state);
  expect(layer.querySelector('h1').textContent).toBe(title);
});

it('starts Reports at the card of the product it was opened for', () => {
  vi.useFakeTimers();
  const state = createGame({ seed: 1 });
  state.products = [1, 2].map((id) => ({ id, name: `P${id}`, version: 2, score: 7, reviews: [], customers: 0, mrr: 0, novelty: 5, hype: 0, health: 100, killed: false, category: 'email', angle: 'boxed' }));
  const seen = [];
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function scrolled() { seen.push(this.dataset.product); });
  const reports = reportsPanel({ getState: () => state }, { productId: 2 });
  document.body.append(reports.el);
  vi.advanceTimersByTime(100);
  expect(seen).toEqual(['2']);
  reports.destroy();
  scroll.mockRestore();
});

it('names a takeover and its score factor in Reports and on the ending', () => {
  vi.useFakeTimers();
  const state = createGame({ seed: 1, startEra: 'agents', startMode: 'takeover' });
  const reports = reportsPanel({ getState: () => state });
  expect(reports.el.textContent).toContain(`Agents takeover at company week ${state.founding.takeoverWeek}`);
  expect(reports.el.textContent).toContain(`score x${state.founding.eraScoreMult}`);
  reports.destroy();
  const layer = document.createElement('div');
  document.body.append(layer);
  state.gameOver = { won: false, reason: 'runway', score: 0, epilogue: [] };
  createGameOver({ layer, controls: {}, sfx: () => {} }).update(state);
  expect(layer.textContent).toContain('Agents takeover');
});
