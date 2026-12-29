// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { buildPanel } from './build.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); });

function open(level, era = null) {
  const state = createGame({ seed: 11 });
  if (era) {
    state.era = { ...state.era, id: era };
    state.unlocks = { ...state.unlocks, automation: 0 };
  }
  state.automation.engineering.level = level;
  state.cash = 500000;
  const m = state.market;
  const ctx = { getState: () => state, act: vi.fn(() => ({ ok: true })), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() };
  const panel = buildPanel(ctx, { preset: { category: m.unlockedCategories[0], angle: m.unlockedAngles[0] } });
  document.body.append(panel.el);
  panel.update(state, true);
  document.querySelectorAll('.picker .on').forEach((x) => x.click());
  panel.update(state, true);
  // With the audience rule on, the form also asks who it is for.
  document.querySelector('.whotiles button')?.click();
  panel.update(state, true);
  return { state, panel, ctx };
}
const blockwhy = () => document.querySelector('.blockwhy').textContent;
const start = () => document.querySelector('.hud-figures .go');

it('asks for a person, loudly, when nothing automates the build', () => {
  open(0);
  expect(blockwhy()).toMatch(/Pick at least one person/);
  expect(start().disabled).toBe(true);
});

it('lets an empty team start when engineering automation is on, and says who builds it', () => {
  open(1);
  expect(blockwhy()).toMatch(/will build this/);
  expect(start().disabled).toBe(false);
});

it('does not name the switch before the sim allows engineering automation', () => {
  open(0, 'chatgbt');
  expect(blockwhy()).toBe('Pick at least one person');
  expect(document.querySelector('.toautomation')).toBeNull();
});

it('offers the switch with one press once it can be turned on', () => {
  const { ctx } = open(0, 'agents');
  expect(blockwhy()).toBe('Pick at least one person, or turn on engineering automation');
  document.querySelector('.toautomation').click();
  expect(ctx.open).toHaveBeenCalledWith('automation');
});

it('keeps what was set up while the player is away on the switch, with nobody picked', () => {
  const { panel, ctx, state } = open(0, 'agents');
  const name = document.querySelector('input.text');
  name.value = 'Zebrafish';
  name.dispatchEvent(new Event('input'));
  const chosen = () => [...document.querySelectorAll('.hud-slot:not(.hud-slot-team)')].map((c) => c.getAttribute('aria-label'));
  const before = chosen();
  document.querySelector('.toautomation').click();
  panel.el.remove();
  state.automation.engineering.level = 1;
  const again = buildPanel(ctx);
  document.body.append(again.el);
  again.update(state, true);
  [...document.querySelectorAll('button')].find((b) => /New product/.test(b.textContent))?.click();
  expect(chosen()).toEqual(before);
  expect(document.querySelector('input.text').value).toBe('Zebrafish');
  expect(blockwhy()).toMatch(/will build this/);
  expect(start().disabled).toBe(false);
});
