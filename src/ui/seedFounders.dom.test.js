// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createTitle } from './title.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

const click = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(text)).click();

describe('the founders listed on the card', () => {
  it('follow a typed seed, without the card being redrawn', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const title = createTitle({ layer, controls: { newGame: vi.fn() }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} });
    title.show();
    click('Play');
    click('Year, color and more');
    const listed = () => [...layer.querySelectorAll('.fc-who')].map((e) => e.textContent);
    const seed = (value) => {
      const field = layer.querySelector('input.seed');
      field.value = value;
      field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new Event('change'));
      return field;
    };
    seed('777');
    const first = listed();
    const field = seed('12345');
    const second = listed();
    expect(second).toHaveLength(2);
    expect(second).not.toEqual(first);
    expect(layer.querySelector('input.seed')).toBe(field);
    // A full redraw lists the same people.
    click('Less');
    expect(listed()).toEqual(second);
  });
});
