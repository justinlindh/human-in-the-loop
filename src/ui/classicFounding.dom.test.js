// @vitest-environment happy-dom
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { createTitle } from './title.js';
import { createGame } from '../sim/state.js';
import { DEFAULT_FOUNDERS } from '../data/founders.js';

// The opt-out path (`?eras=0`): the same founding screen, with no year anywhere.
vi.mock('./eraPreview.js', () => ({ erasPreview: false }));
vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const click = (text) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(text));
  expect(button, text).toBeTruthy();
  button.click();
};

it.each(['bootstrapped', 'family', 'preseed'])('founds in two taps, and starts the very game shown behind the card (%s)', (funding) => {
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  const layer = document.createElement('div');
  document.body.append(layer);
  const newGame = vi.fn();
  const previewScene = vi.fn((options) => (options ? createGame(options) : null));
  const title = createTitle({ layer, controls: { newGame, previewScene }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} });
  title.show();
  click('Play');
  expect(document.querySelector('.fc-year')).toBeNull();
  if (funding !== 'bootstrapped') {
    click('Year, colour and more');
    expect(document.querySelector('.fc-year')).toBeNull();
    document.querySelector(`[data-fund="${funding}"]`).click();
    click('Less');
  }
  click('Open the garage');
  const options = newGame.mock.calls[0][0];
  expect(options).not.toHaveProperty('startEra');
  expect(options).not.toHaveProperty('startMode');
  expect(options).toMatchObject({ funding, seed: 250000000, founders: DEFAULT_FOUNDERS });
  const shown = previewScene.mock.calls.findLast(([o]) => o)[0];
  const look = (s) => s.staff.map((p) => [p.name, p.role, p.appearance]);
  expect(look(createGame(options))).toEqual(look(createGame(shown)));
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
