// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createSettings, yakLevels } from './settings.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

const open = () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const controls = { setVolume() {}, setBusVolume() {}, setMuted() {}, setQuality() {}, setTiltShift() {}, setAutoPause() {}, setPauseOnBlur() {}, getQuality: () => 'auto', autoQuality: 'high' };
  createSettings({ layer, controls, sfx: vi.fn(), getState: () => ({ companyName: 'Loopworks', flags: {} }), toast: vi.fn() }).open();
  return [...layer.querySelectorAll('.setrow')];
};
const named = (rows, label) => rows.find((r) => r.querySelector('b')?.textContent === label);

describe('Settings rows', () => {
  it('marks every row with an on/off switch as a toggle row, and no other kind of control', () => {
    const rows = open();
    const switched = rows.filter((r) => r.querySelector(':scope > .switch'));
    expect(switched.length).toBeGreaterThanOrEqual(5);
    for (const r of switched) expect(r.classList.contains('togglerow')).toBe(true);
    for (const label of ['Master volume', 'Graphics quality', 'Advisors', 'Default speed']) expect(named(rows, label).classList.contains('togglerow')).toBe(false);
  });

  it('treats a two-choice control as a toggle', () => {
    expect(named(open(), 'Yak').classList.contains('togglerow')).toBe(yakLevels().length === 2);
  });
});
