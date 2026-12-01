// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToasts, toastCondition } from './toasts.js';
import { pTick, pReset } from './pclock.js';
import { createGame } from '../sim/index.js';
import { economySystem } from '../sim/economy.js';
import { makeCtx } from '../sim/registry.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { pReset(); vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

// A company whose week takes it into the red, and the warning the sim raises for it.
function intoTheRed() {
  const state = createGame({ seed: 3 });
  state.cash = 1;
  const ctx = makeCtx(state);
  economySystem(ctx);
  expect(state.cash).toBeLessThan(0);
  const warning = ctx.events.find((e) => e.type === 'toast' && e.tone === 'warn');
  return { state, warning };
}

function setup({ quiet = true } = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  let cardOpen = false;
  const toasts = createToasts(root, { canShow: () => !cardOpen, quiet: () => quiet });
  const { state, warning } = intoTheRed();
  const push = () => toasts.push(warning.text, warning.tone, { stillTrue: toastCondition(warning.text, () => state) });
  const shown = () => [...root.querySelectorAll('.toast:not(.out) .tt, .dtoast .tt')].map((x) => x.textContent);
  const run = (ms) => { for (let t = 0; t < ms; t += 100) { pTick(100); vi.advanceTimersByTime(100); } };
  return { root, toasts, state, warning, push, shown, run, card: (on) => { cardOpen = on; } };
}

describe('The negative cash warning', () => {
  it('recognizes the sim warning and no other toast', () => {
    const { state, warning } = intoTheRed();
    expect(toastCondition(warning.text, () => state)()).toBe(true);
    expect(toastCondition('Ana joined the team!', () => state)).toBeUndefined();
  });

  it('is never shown when a card held it and the card put cash back above zero', () => {
    const t = setup();
    t.card(true);
    t.push();
    t.run(2000);
    expect(t.shown()).toEqual([]);
    t.state.cash = 50000;
    t.card(false);
    t.run(40000);
    expect(t.shown()).toEqual([]);
  });

  it('is shown after the card when cash is still negative', () => {
    const t = setup();
    t.card(true);
    t.push();
    t.card(false);
    t.run(2000);
    expect(t.shown()).toEqual([t.warning.text]);
  });

  it('leaves the screen, and a panel dock, once cash recovers', () => {
    for (const docked of [false, true]) {
      const t = setup({ quiet: false });
      const dock = document.createElement('div');
      t.root.append(dock);
      if (docked) t.toasts.setDock(dock);
      t.push();
      expect(t.shown()).toEqual([t.warning.text]);
      t.toasts.prune();
      expect(t.shown()).toEqual([t.warning.text]);
      t.state.cash = 10;
      t.toasts.prune();
      expect(t.shown()).toEqual([]);
      document.body.replaceChildren();
    }
  });

  it('does not come back after a phone hid the toasts behind a card', () => {
    const t = setup({ quiet: false });
    t.push();
    t.toasts.setHidden(true);
    t.state.cash = 10;
    t.toasts.setHidden(false);
    t.run(2000);
    expect(t.shown()).toEqual([]);
  });
});
