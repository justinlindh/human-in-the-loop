// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { createProductPage } from './productPage.js';
import { hireView } from './panels/hire.js';
import { runwayWords } from './hireRunway.js';
import { game, addProduct } from '../../tests/sim/helpers.js';
import { runwayAfterHire } from '../sim/hire-runway.js';
import { productCauses } from '../sim/causes.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => document.body.replaceChildren());

// A failing product with nobody in the company who could look after it.
function alone(cash) {
  const s = game(1);
  s.staff = [];
  const p = addProduct(s, { name: 'Planio', health: 22, mrr: 0, customers: 200 });
  s.ops.maintenanceShortfall = 1;
  s.cash = cash;
  return { s, p };
}

describe('hiring for a cause nobody can help with', () => {
  it('words the weeks a hire would leave', () => {
    expect(runwayWords({ weeks: 9 })).toBe('Hiring would leave about 9 weeks of cash');
    expect(runwayWords({ weeks: 1 })).toBe('Hiring would leave about 1 week of cash');
    expect(runwayWords({ weeks: 0 })).toBe('Hiring would leave no cash');
    expect(runwayWords({ weeks: null })).toBeNull();
  });

  it('warns on the product page and takes the job to the hiring list', () => {
    const { s, p } = alone(30000);
    expect(productCauses(s, p.id).some((c) => c.fix === 'staff' && !c.helpers.length)).toBe(true);
    const open = vi.fn();
    const ctx = {
      getState: () => s, act: vi.fn(), open,
      openModal: ({ body, onClose }) => { document.body.append(body); return () => { body.remove(); onClose(); }; },
    };
    createProductPage(ctx, { showIncident: vi.fn() }).open(p.id);
    const line = document.querySelector('.hud-helpers .hud-runway');
    const want = runwayAfterHire(s, { job: 'maintenance' });
    expect(line.textContent).toBe(runwayWords(want));
    expect(line.classList.contains('warn')).toBe(want.warn);
    expect(want.warn).toBe(true);
    [...document.querySelectorAll('.hud-helpers button')].find((b) => b.textContent === 'See who you can hire').click();
    expect(open).toHaveBeenCalledWith('staff', { tab: 'hire', job: 'maintenance' });
    // The page is a box over the drawer, so it has to be gone for the list to be seen.
    expect(document.querySelector('.hud-product')).toBeNull();
  });

  it('shows each candidate their own, only when the list was opened for that work, and never blocks a hire', () => {
    const { s } = alone(30000);
    const view = hireView({ getState: () => s, act: vi.fn(), open: vi.fn(), sfx: vi.fn() });
    view.update(s, true);
    expect(view.el.querySelector('.hud-runway')).toBeNull();
    view.focus('maintenance');
    view.update(s);
    for (const c of s.candidates) {
      view.focus('maintenance', false, c.id);
      view.update(s);
      expect(view.el.querySelector('.cand .hud-runway').textContent).toBe(c.role === 'engineer'
        ? runwayWords(runwayAfterHire(s, { job: 'maintenance', candidateId: c.id })) : "Can't take on maintenance");
      expect(view.el.querySelector('.cand .btn.go').disabled).toBe(false);
    }
  });
});
