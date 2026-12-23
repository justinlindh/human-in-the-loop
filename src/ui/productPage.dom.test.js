// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createProductPage } from './productPage.js';
import { needRows, numberOn } from './next/model.js';
import { game, addProduct, addStaff } from '../../tests/sim/helpers.js';
import { customerChange, productCauses } from '../sim/causes.js';

beforeEach(() => document.body.replaceChildren());

function sick() {
  const s = game(1);
  const p = addProduct(s, { name: 'Planio', health: 22, mrr: 4000, customers: 200 });
  s.ops.maintenanceShortfall = 1;
  return { s, p };
}
function make(s) {
  const act = vi.fn(() => ({ ok: true }));
  const open = vi.fn();
  const ctx = {
    getState: () => s, act, open,
    openModal: ({ title, body, onClose }) => {
      const box = document.createElement('div');
      box.append(title, body);
      document.body.append(box);
      return () => { box.remove(); onClose?.(); };
    },
  };
  return { ctx, act, open, page: createProductPage(ctx, { showIncident: vi.fn() }) };
}

describe('a failing product\'s page', () => {
  it('lists the causes biggest first and who could help, each with what sending them costs', () => {
    const { s, p } = sick();
    addStaff(s, 'engineer', 'mid', { name: 'Zed Abbot', assignment: { type: 'idle', targetId: null } });
    // More customers than its market can keep, so the count is falling.
    p.customers = 500000;
    const { page, act } = make(s);
    page.open(p.id);
    const causes = productCauses(s, p.id);
    expect([...document.querySelectorAll('.nx-cause')].map((e) => e.dataset.cause)).toEqual(causes.map((c) => c.key));
    const { net } = customerChange(s, p.id);
    expect(net).toBeLessThan(0);
    expect(document.querySelector('.nx-pstate').textContent).toContain(`losing ${(-net).toLocaleString('en-US')} a week`);
    // Only sending someone is the marked action; a cause people fix points at them.
    expect(document.querySelector('.nx-cause .btn.go')).toBeNull();
    expect(document.querySelector('[data-cause="upkeep"] .nx-above')).not.toBeNull();
    const row = [...document.querySelectorAll('.nx-helper')].find((e) => e.textContent.includes('Zed Abbot'));
    expect(row.textContent).toContain('has nothing else on');
    row.querySelector('button').click();
    expect(act).toHaveBeenCalledWith({ type: 'assign', staffId: row.dataset.staff, assignment: { type: 'maintenance', targetId: null } });
  });

  it('closes when the product is gone', () => {
    const { s, p } = sick();
    const { page } = make(s);
    page.open(p.id);
    p.killed = true;
    page.update(s);
    expect(document.querySelector('.nx-product')).toBeNull();
  });

  it('is where the failing product\'s row leads, and its number stays on Products', () => {
    const { s, p } = sick();
    const row = needRows(s).find((r) => r.key === `weak:${p.id}`);
    expect(row).toMatchObject({ verb: 'See why', go: ['product', p.id] });
    expect(numberOn(row)).toBe('build');
  });
});
