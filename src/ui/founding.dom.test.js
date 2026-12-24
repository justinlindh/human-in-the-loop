// @vitest-environment happy-dom
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { createTitle } from './title.js';
import { loadSettings } from './settings.js';
import { createGame } from '../sim/state.js';
import { clockHeld } from '../sim/clock.js';
import { DEFAULT_FOUNDERS } from '../data/founders.js';

// The ordinary start: Play, then Open the garage.
vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const click = (text) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(text));
  expect(button, text).toBeTruthy();
  button.click();
};

it('founds in two taps, leaves who pays to the game, and starts the very game shown behind the card', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  const layer = document.createElement('div');
  document.body.append(layer);
  const newGame = vi.fn();
  const previewScene = vi.fn((options) => (options ? createGame(options) : null));
  const title = createTitle({ layer, controls: { newGame, previewScene }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} });
  title.show();
  click('Play');
  click('Color and more');
  expect(document.querySelector('[data-fund]')).toBeNull();
  click('Less');
  click('Open the garage');
  const options = newGame.mock.calls[0][0];
  expect(options).not.toHaveProperty('startMode');
  expect(options).toMatchObject({ funding: 'ask', seed: 250000000, founders: DEFAULT_FOUNDERS, startEra: 'classic', clock: 'firstProduct' });
  // Time starts with the first product.
  expect(clockHeld(createGame(options))).toBe(true);
  const shown = previewScene.mock.calls.findLast(([o]) => o)[0];
  const look = (s) => s.staff.map((p) => [p.name, p.role, p.appearance]);
  expect(look(createGame(options))).toEqual(look(createGame(shown)));
});

it('gives a player who had chosen the classic interface the same founding, with their settings kept', () => {
  localStorage.setItem('hitl.settings', JSON.stringify({ classicUi: true, volume: 0.3, yakLevel: 'off' }));
  const layer = document.createElement('div');
  document.body.append(layer);
  const newGame = vi.fn();
  createTitle({ layer, controls: { newGame }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} }).show();
  click('Play');
  click('Open the garage');
  expect(newGame.mock.calls[0][0]).toMatchObject({ clock: 'firstProduct' });
  expect(loadSettings()).toMatchObject({ volume: 0.3, yakLevel: 'off' });
  localStorage.clear();
});

it('lists the founders with a Swap where there is no renderer, and a swap changes only the role', () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const newGame = vi.fn();
  createTitle({ layer, controls: { newGame }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} }).show();
  click('Play');
  const who = () => [...document.querySelectorAll('.fc-who')].map((e) => e.textContent);
  const before = who();
  document.querySelector('.fc-founder .fc-swap').click();
  const drawer = document.querySelector('.fc-drawer');
  expect(drawer.hidden).toBe(false);
  expect(drawer.querySelectorAll('.fc-pick')).toHaveLength(6);
  // The person stays and only the job changes, so the question is about them.
  expect(drawer.querySelector('.fc-drawhead b').textContent).toBe(`What does ${before[0].split(',')[0]} do?`);
  expect(drawer.querySelectorAll('.fc-pick canvas, .fc-pick img')).toHaveLength(0);
  expect(drawer.querySelector('[data-archetype="designer"]').disabled).toBe(true);
  expect(drawer.textContent).toContain('Already at the other desk');
  drawer.querySelector('[data-archetype="seller"]').click();
  expect(drawer.hidden).toBe(true);
  expect(who()).toEqual([before[0].replace('engineer', 'seller'), before[1]]);
  // Two founders who cannot build say so before the garage opens.
  document.querySelectorAll('.fc-founder .fc-swap')[1].click();
  drawer.querySelector('[data-archetype="hustler"]').click();
  expect(document.querySelector('.fc-warn').textContent).toMatch(/builder|builds/i);
  click('Open the garage');
  expect(newGame.mock.calls[0][0].founders).toEqual(['seller', 'hustler']);
});
