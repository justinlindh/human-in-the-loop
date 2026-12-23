// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { createWire } from './beads.js';

const heard = [];
const hear = (e) => heard.push(e.detail);
addEventListener('hitl:beads', hear);
afterEach(() => { heard.length = 0; document.body.replaceChildren(); });

const shown = () => { const w = createWire('know'); document.body.append(w.el); w.set(80); return w; };

describe('the bead knock event', () => {
  it('says how many beads slid, and whether they fell together', async () => {
    const w = shown();
    expect(heard).toEqual([]);
    w.set(100);
    await null;
    w.set(40);
    await null;
    expect(heard).toEqual([{ count: 2, together: false }, { count: 6, together: true }]);
  });

  it('sends only the agreed knock when another wire moved first in the same pass', async () => {
    const other = shown();
    const tried = shown();
    tried.set(80, { preview: 60 });
    other.set(100);
    tried.set(60);
    await null;
    expect(heard).toEqual([{ count: 2, together: false, kind: 'agree' }]);
  });

  it('marks a tried choice the player agrees to, which gets home sooner and never falls together', async () => {
    const w = shown();
    w.set(80, { preview: 40 });
    w.set(40);
    await null;
    expect(heard).toEqual([{ count: 4, together: false, kind: 'agree' }]);
    expect([...w.el.children].map((b) => b.style.transitionDuration).slice(4, 8)).toEqual(Array(4).fill('160ms'));
    w.set(40, { preview: 60 });
    w.set(20);
    await null;
    expect(heard[1]).toEqual({ count: 2, together: false });
  });

  it('is silent for a jump, a tried choice, a lean alone and a wire that is not on the page', async () => {
    const w = shown();
    w.set(100, { jump: true });
    w.set(100, { preview: 20 });
    w.set(101);
    createWire('know').set(10);
    const away = createWire('know');
    away.set(10);
    away.set(90);
    await null;
    expect(heard).toEqual([]);
  });
});
