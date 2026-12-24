// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from '../index.js';
import { createGame } from '../../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { localStorage.clear(); window.happyDOM.setURL('http://localhost/'); });
afterEach(() => { document.body.replaceChildren(); });

function screen(change = () => {}) {
  const s = createGame({ seed: 11 });
  change(s);
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  ui.update(s);
  const top = root.querySelector('.hud-top');
  return { s, root, top };
}

it('gives a new, happy company the smile', () => {
  const { top } = screen();
  expect(top.querySelector('.hud-teammood [data-icon^="mood."]').dataset.icon).toBe('mood.ok');
});

it('shows Know-how once it is low', () => {
  const { top } = screen((s) => { s.institutionalKnowledge = 10; });
  expect(top.querySelector('.hud-m-know').hidden).toBe(false);
});

it('opens the money card from the cash, with no money warning', () => {
  const { root, top } = screen((s) => { s.cash = 5e6; });
  top.querySelector('.hud-money').click();
  expect(root.textContent).toContain('Where a week of cash goes');
});

it('counts the weeks of money left beside the weekly figure', () => {
  const { top } = screen((s) => { s.cash = -100; s.lowCashWeeks = 2; });
  expect(top.querySelector('.hud-runway.hud-bad').textContent).toMatch(/^\d+ losing wk left$/);
});

it('writes a debt with the minus first', () => {
  const { top } = screen((s) => { s.cash = -1888888; });
  expect(top.querySelector('.hud-counter').textContent).toBe('-$1,888,888');
});

it('says holding, not losing, for a week that earns in the red', () => {
  const { top } = screen((s) => {
    s.cash = -100; s.lowCashWeeks = 2;
    s.products.push({ id: 'p1', name: 'Earner', mrr: 1e7, customers: 10, health: 100, features: [] });
    s.stats.launches = 1;
  });
  expect(top.querySelector('.hud-runway.hud-warn').textContent).toMatch(/^holding, \d+ wk left$/);
  expect(top.querySelector('.hud-runway.hud-bad')).toBeNull();
});

it('says the clock is stopped while a drawer holds it, and runs again on a speed', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  let speed = 1;
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: { getSpeed: () => speed, setSpeed: (k) => { speed = k; } } });
  ui.update(s);
  root.querySelectorAll('.hud-menu .hud-item')[1].click();
  ui.update(s);
  const line = root.querySelector('.hud-stopped');
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe('Stopped while this is open');
  const [pause, run] = root.querySelectorAll('.hud-speed');
  expect(pause.classList.contains('hud-held')).toBe(true);
  run.click();
  expect(root.querySelector('.panel-wrap .panel-head .x')).toBeNull();
});

it('says why the game is paused after the window lost focus', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  const controls = { getSpeed: () => 0, awayPaused: true };
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls });
  ui.update(s);
  const line = root.querySelector('.hud-stopped');
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe('Paused while you were away');
  controls.awayPaused = false;
  ui.update(s);
  expect(line.hidden).toBe(true);
});

it('reads box sales where nothing earns by the month', () => {
  const { top } = screen((s) => { s.stats.launches = 1; s.products.push({ id: 'p1', boxed: true, mrr: 0, customers: 0, name: 'Boxed', health: 100 }); });
  expect(top.textContent).toContain('Boxes');
  expect(top.textContent).not.toContain('$0/mo');
});
