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
