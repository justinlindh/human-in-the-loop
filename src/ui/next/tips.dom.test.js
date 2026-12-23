// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createGame } from '../../sim/index.js';
import { createTips } from './tips.js';

const building = () => {
  const s = createGame({ seed: 3 });
  s.projects.push({ id: 'j1', kind: 'new' });
  return s;
};
const setup = () => {
  const seen = [];
  const tips = createTips({ root: document.createElement('div'), seen: (key) => seen.push(key) });
  return { tips, seen, press: () => tips.el.querySelector('button').click() };
};

describe('the tip on screen', () => {
  it('does not follow the player into another company, or use up its turn there', () => {
    const { tips, seen, press } = setup();
    tips.update(building(), { clear: true, menus: false });
    expect(tips.el.hidden).toBe(false);
    tips.update(createGame({ seed: 4 }), { clear: true, menus: false });
    expect(tips.el.hidden).toBe(true);
    press();
    expect(seen).toEqual([]);
  });

  it('shows none to a company from before tips', () => {
    const { tips } = setup();
    tips.update(building(), { clear: true, menus: false });
    const old = building();
    old.tipsSeen = null;
    tips.update(old, { clear: true, menus: false });
    expect(tips.el.hidden).toBe(true);
  });

  it('keeps a tip that came due under something else, after its moment has passed', () => {
    const { tips } = setup();
    const s = createGame({ seed: 3 });
    s.outage = { productId: 'p1' };
    tips.update(s, { clear: false, menus: false });
    expect(tips.el.hidden).toBe(true);
    s.outage = null;
    tips.update(s, { clear: true, menus: false });
    expect([tips.el.hidden, tips.el.textContent.startsWith('An outage')]).toEqual([false, true]);
  });
});
