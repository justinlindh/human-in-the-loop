// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createWire } from './beads.js';

const heard = [];
const hear = (e) => heard.push(e.detail);
addEventListener('hitl:beads', hear);
afterEach(() => { heard.length = 0; document.body.replaceChildren(); });

const shown = () => { const w = createWire('know'); document.body.append(w.el); w.set(80); return w; };

describe('the bead knock event', () => {
  it('says how many beads slid, and whether they fell together', () => {
    const w = shown();
    expect(heard).toEqual([]);
    w.set(100);
    w.set(40);
    expect(heard).toEqual([{ count: 2, together: false }, { count: 6, together: true }]);
  });

  it('is silent for a jump, a tried choice, a lean alone and a wire that is not on the page', () => {
    const w = shown();
    w.set(100, { jump: true });
    w.set(100, { preview: 20 });
    w.set(101);
    createWire('know').set(10);
    const away = createWire('know');
    away.set(10);
    away.set(90);
    expect(heard).toEqual([]);
  });
});
