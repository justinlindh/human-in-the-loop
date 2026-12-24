// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettings, loadSettings } from './settings.js';

afterEach(() => { document.body.replaceChildren(); localStorage.clear(); vi.restoreAllMocks(); });

const open = (classicShown, controls = {}) => {
  const layer = document.createElement('div');
  layer.className = 'hitl';
  document.body.append(layer);
  const toast = vi.fn();
  const settings = createSettings({ layer, controls, sfx: vi.fn(), getState: () => ({ companyName: 'Acme' }), toast, classicShown });
  settings.open();
  const sw = [...layer.querySelectorAll('.setrow')].find((r) => r.textContent.includes('Classic interface')).querySelector('.switch');
  return { layer, sw, toast };
};

describe('the Classic interface switch', () => {
  it('is read once for the page, so another tab cannot half-change this one', async () => {
    window.location.href = 'http://localhost/';
    const { nextWanted } = await import('./next/index.js');
    expect(nextWanted()).toBe(true);
    localStorage.setItem('hitl.settings', JSON.stringify({ classicUi: true }));
    expect(nextWanted()).toBe(true);
  });

  it('saves the company, stores the choice and loads the page without ?ui', () => {
    window.location.href = 'http://localhost/?ui=next&seed=3';
    const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {});
    const save = vi.fn(() => true);
    open(() => false, { save, newGame: vi.fn() }).sw.click();
    expect(save).toHaveBeenCalled();
    expect(loadSettings().classicUi).toBe(true);
    expect(replace).toHaveBeenCalledWith('http://localhost/?seed=3');
  });

  it('stays put when the company cannot be saved', () => {
    window.location.href = 'http://localhost/';
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    const { sw, toast } = open(() => false, { save: () => false, newGame: vi.fn() });
    sw.click();
    expect(reload).not.toHaveBeenCalled();
    expect(loadSettings().classicUi).toBeUndefined();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Could not save'), 'warn');
  });

  it('survives the panel saving another setting, and goes back to the new screens', () => {
    window.location.href = 'http://localhost/';
    vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    const { layer, sw } = open(() => true);
    localStorage.setItem('hitl.settings', JSON.stringify({ classicUi: true }));
    [...layer.querySelectorAll('.setrow')].find((r) => r.textContent.includes('Tilt-shift blur')).querySelector('.switch').click();
    expect(loadSettings().classicUi).toBe(true);
    sw.click();
    expect(loadSettings().classicUi).toBe(false);
  });
});
