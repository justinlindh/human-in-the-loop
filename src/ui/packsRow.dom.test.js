// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createTitle } from './title.js';
import { UNLOCKS_KEY } from '../save/unlocks.js';

vi.mock('./eraPreview.js', () => ({ erasPreview: false }));
vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

const click = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(text)).click();

function founding() {
  const layer = document.createElement('div');
  document.body.append(layer);
  const newGame = vi.fn();
  const title = createTitle({ layer, controls: { newGame }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} });
  title.show();
  click('New Game');
  return { layer, newGame };
}

describe('the founding Packs row', () => {
  it('lists every pack: base ones as switches, earned ones locked with what earns them', () => {
    const { layer } = founding();
    const rows = [...layer.querySelectorAll('.packrow')];
    expect(rows).toHaveLength(5);
    const locked = rows.filter((r) => r.classList.contains('locked'));
    expect(locked).toHaveLength(3);
    for (const r of locked) {
      expect(r.querySelector('.switch').disabled).toBe(true);
      expect(r.textContent).toContain('Locked:');
    }
    expect(layer.querySelector('.fpacks summary').textContent).toContain('2 on, 3 to earn');
  });

  it('shows an earned pack as a switch that starts on', () => {
    localStorage.setItem(UNLOCKS_KEY, JSON.stringify({ packs: ['throwback'] }));
    const { layer } = founding();
    const row = layer.querySelector('[data-pack="throwback"]');
    expect(row.classList.contains('locked')).toBe(false);
    expect(row.querySelector('.switch').classList.contains('on')).toBe(true);
  });

  it('passes the chosen packs to the new game', () => {
    const { layer, newGame } = founding();
    layer.querySelector('[data-pack="incubator_season"] .switch').click();
    expect(layer.querySelector('.fpacks summary').textContent).toContain('1 on');
    click('Next: founders');
    document.querySelectorAll('.fcard')[0].click();
    document.querySelectorAll('.fcard')[1].click();
    click('Next: funding');
    click('Start the company');
    expect(newGame).toHaveBeenCalledTimes(1);
    expect(newGame.mock.calls[0][0].packs).toEqual(['cubicle_classics']);
  });
});
