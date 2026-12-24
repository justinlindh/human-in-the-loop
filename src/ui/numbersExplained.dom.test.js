// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../sim/state.js';
import { staffPanel } from './panels/staff.js';
import { createGameOver } from './gameover.js';
import { cashBreakdown } from './cashBreakdown.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('Staff list', () => {
  it('shows the total payroll on the list and each person\'s weekly pay under Compare', () => {
    const s = createGame({ seed: 11 });
    const panel = staffPanel({ getState: () => s, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), growth: { hasUnseen: () => false } });
    document.body.append(panel.el);
    panel.update(s, true);
    expect(document.querySelector('.hud-p-tools').textContent).toMatch(/\$[\d,.]+k?\/wk pay/);
    document.querySelector('.hud-p-compare').click();
    expect(document.querySelector('th.hud-c-pay').textContent).toContain('Pay a week');
    const pay = [...document.querySelectorAll('.hud-cmp td.hud-c-pay')].map((c) => c.textContent);
    expect(pay).toHaveLength(s.staff.length);
    expect(pay[0]).toMatch(/^\$/);
  });

  it('calls the growth flag "Grew", not "New"', () => {
    const s = createGame({ seed: 11 });
    const panel = staffPanel({ getState: () => s, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), growth: { hasUnseen: () => true } });
    document.body.append(panel.el);
    panel.update(s, true);
    const flags = [...document.querySelectorAll('.hud-p-flag')].map((f) => f.textContent);
    expect(flags).toContain('Grew');
    expect(flags).not.toContain('New');
  });
});

describe('Money card', () => {
  it('has Coming in, Going out and a net line', () => {
    const s = createGame({ seed: 11 });
    const el = cashBreakdown(s);
    expect(el.textContent).toContain('Going out');
    expect(el.textContent).toContain('Salaries');
    expect(el.textContent).toMatch(/Net, per week/);
  });
});

describe('Game over score lines', () => {
  const over = (patch) => {
    vi.useFakeTimers();
    const s = createGame({ seed: 11, startEra: 'preinternet' });
    s.stats = { ...s.stats, ...patch };
    s.gameOver = { won: false, reason: 'runway', score: 1, epilogue: [] };
    const layer = document.createElement('div');
    document.body.append(layer);
    createGameOver({ layer, controls: {}, sfx: () => {} }).update(s);
    return layer.textContent;
  };

  it('says how many breaches and what each cost, and "none" for no incidents caught', () => {
    const text = over({ breaches: 1, caught: 0 });
    expect(text).toContain('Attacks that got through (1 × 200)');
    expect(text).toContain('Incidents caught (none)');
  });

  it('explains the era multiplier as a share of a Classic run', () => {
    expect(over({})).toMatch(/Scaled so a typical run lands near 95% of a Classic run's score/);
  });
});
