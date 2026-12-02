// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createSettings } from './settings.js';
import { UNLOCKS_KEY } from '../save/unlocks.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

const open = () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const controls = { setVolume() {}, setBusVolume() {}, setMuted() {}, setQuality() {}, setTiltShift() {}, setAutoPause() {}, setPauseOnBlur() {}, getQuality: () => 'auto', autoQuality: 'high' };
  const toast = vi.fn();
  createSettings({ layer, controls, sfx: vi.fn(), getState: () => null, toast }).open();
  return { layer, toast };
};
const byText = (layer, text) => [...layer.querySelectorAll('button')].find((b) => b.textContent.trim() === text);

describe('Settings: Reset unlocks', () => {
  it('asks first, then forgets the earned packs', () => {
    localStorage.setItem(UNLOCKS_KEY, JSON.stringify({ packs: ['throwback'] }));
    const { layer, toast } = open();
    const confirm = layer.querySelector('[aria-label="Reset unlocks"]');
    expect(confirm.style.display).toBe('none');
    byText(layer, 'Reset unlocks').click();
    expect(confirm.style.display).toBe('');
    expect(localStorage.getItem(UNLOCKS_KEY)).not.toBeNull();
    byText(layer, 'Reset').click();
    expect(localStorage.getItem(UNLOCKS_KEY)).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Unlocks reset'), 'info');
  });

  it('keeps them when the player backs out', () => {
    localStorage.setItem(UNLOCKS_KEY, JSON.stringify({ packs: ['throwback'] }));
    const { layer } = open();
    byText(layer, 'Reset unlocks').click();
    byText(layer, 'Keep them').click();
    expect(localStorage.getItem(UNLOCKS_KEY)).not.toBeNull();
  });
});
