// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { createGame } from '../sim/index.js';
import { B } from '../sim/balance.js';
import { newInventory } from '../sim/boxed.js';
import { orderRow } from './panels/boxedOrder.js';
import { addProduct } from '../../tests/sim/helpers.js';

function boxedGame() {
  const s = createGame({ seed: 17, startEra: 'preinternet' });
  const p = addProduct(s);
  p.angle = 'boxed'; p.customers = p.mrr = 0; p.boxed = newInventory();
  s.cash = 1e6;
  return [s, p];
}

describe('order buttons', () => {
  it('dispatch orderBatch for their size and report success to the caller', () => {
    const [s, p] = boxedGame();
    const act = vi.fn(() => ({ ok: true }));
    const done = vi.fn();
    const row = orderRow({ act }, p, { onOrdered: done });
    row.update(s);
    row.el.querySelectorAll('button')[1].click();
    expect(act).toHaveBeenCalledWith({ type: 'orderBatch', productId: p.id, units: B.preinternet.batches[1] });
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('do not report success when the sim refuses', () => {
    const [s, p] = boxedGame();
    const done = vi.fn();
    const row = orderRow({ act: () => ({ ok: false, reason: 'Not enough cash' }) }, p, { onOrdered: done });
    row.update(s);
    row.el.querySelector('button').click();
    expect(done).not.toHaveBeenCalled();
  });

  it('grey out with the reason in view when the company cannot pay', () => {
    const [s, p] = boxedGame();
    s.cash = 10;
    const row = orderRow({ act: () => ({ ok: true }) }, p);
    row.update(s);
    const buttons = [...row.el.querySelectorAll('button')];
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect(row.el.textContent).toContain('Not enough cash');
  });
});
