// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createSettings } from './settings.js';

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

  it('keeps the player\'s camera swoop choice and tells the renderer', () => {
    const sent = [];
    const hear = (e) => sent.push(e.detail);
    window.addEventListener('hitl:cameraSettings', hear);
    const sw = named(open(), 'Camera swoops').querySelector('.switch');
    expect(sent.at(-1)).toEqual({ momentCamera: true, swoops: true });
    sw.click();
    expect(sent.at(-1)).toEqual({ momentCamera: true, swoops: false });
    document.body.replaceChildren();
    expect(named(open(), 'Camera swoops').querySelector('.switch').classList.contains('on')).toBe(false);
    window.removeEventListener('hitl:cameraSettings', hear);
  });

  it('treats Yak, a two-choice setting, as a toggle', () => {
    expect(named(open(), 'Yak').classList.contains('togglerow')).toBe(true);
  });

  it('reads Sound off at zero volume, and keeps the switch and the slider together', () => {
    const rows = open();
    const sw = named(rows, 'Sound').querySelector('.switch');
    const slider = named(rows, 'Master volume').querySelector('input');
    slider.value = '0';
    slider.dispatchEvent(new Event('input'));
    expect(sw.getAttribute('aria-checked')).toBe('false');
    sw.click();
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(Number(slider.value)).toBeGreaterThan(0);
  });
});
