// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildPanel } from './build.js';
import { productMoney, totals, productProblems } from './yourProducts.js';
import { cashLines } from '../cashBreakdown.js';
import { newInventory } from '../../sim/boxed.js';
import { dispatch } from '../../sim/index.js';
import { MODEL } from '../content.js';
import { game, addProduct } from '../../../tests/sim/helpers.js';

beforeEach(() => document.body.replaceChildren());

function company() {
  const s = game(1);
  addProduct(s, { name: 'Planio', mrr: 40000, customers: 900 });
  addProduct(s, { name: 'Boxo', model: null, mrr: 1200, customers: 30,
    boxed: { ...newInventory(), installed: 500, salesWeek: s.week, weeklyNet: 7000 } });
  addProduct(s, { name: 'Gone', mrr: 0, customers: 0, killed: true });
  return s;
}

function open(s, arg, over = {}) {
  const ctx = { getState: () => s, act: vi.fn(() => ({ ok: true })), closeDrawer: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn(),
    productPage: { open: vi.fn() }, ...over };
  const panel = buildPanel(ctx, arg);
  document.body.append(panel.tabs, panel.el);
  return { panel, ctx };
}

describe('what your products bring in', () => {
  it('adds up, boxed and online, to the income and model cost the Numbers sheet shows', () => {
    const s = company();
    const sheet = cashLines(s);
    const rows = s.products.filter((p) => !p.killed).map((p) => productMoney(s, p));
    expect(rows.reduce((n, m) => n + m.monthly + m.boxes, 0)).toBeCloseTo(sheet.incomeTotal, 6);
    expect(rows.reduce((n, m) => n + m.model, 0)).toBeCloseTo(sheet.costs.find((c) => c.key === 'models').amount, 6);
    expect(totals(s).net).toBeCloseTo(sheet.incomeTotal - totals(s).model, 6);
    expect(rows[1].boxes).toBe(7000);
  });

  it('opens the Products menu on the list, and a row opens that product\'s page', () => {
    const s = company();
    const { ctx } = open(s);
    const rows = [...document.querySelectorAll('.yp-row')];
    expect(rows.map((r) => r.dataset.product)).toEqual(s.products.slice(0, 2).map((p) => p.id));
    expect(rows[1].textContent).toContain('500 copies out');
    rows[0].click();
    expect(ctx.productPage.open).toHaveBeenCalledWith(s.products[0].id);
  });

  it('names the owner with no picker, and shows nothing when there is none', () => {
    const s = company();
    s.products[0].ownerId = s.staff[0].id;
    s.products[1].ownerId = null;
    const { panel } = open(s);
    const lines = () => [...document.querySelectorAll('.yp-owner')];
    expect(lines().map((e) => e.textContent)).toEqual([`Owner: ${s.staff[0].name}`]);
    expect(lines()[0].querySelector('.portrait')).not.toBeNull();
    expect(document.querySelector('.yp .picker, .yp select')).toBeNull();
    s.products[0].ownerId = null;
    panel.update(s);
    expect(lines()).toHaveLength(0);
    expect(document.querySelector('.yp').textContent).not.toContain('null');
    s.products[1].ownerId = s.staff[0].id;
    panel.update(s);
    expect(lines().map((e) => e.textContent)).toEqual([`Owner: ${s.staff[0].name}`]);
  });

  it('reaches the New Product form in one press, and comes back', () => {
    const { panel } = open(company());
    const firstTab = () => panel.tabs.querySelector('button').textContent;
    expect(firstTab()).toContain('Your products');
    document.querySelector('.yp-new').click();
    expect(document.querySelector('.yp-row')).toBeNull();
    expect(firstTab()).toContain('New Product');
    const back = document.querySelector('.yp-back');
    expect(back.hidden).toBe(false);
    back.click();
    expect(document.querySelectorAll('.yp-row')).toHaveLength(2);
    expect(firstTab()).toContain('Your products');
  });

  it('opens on the form with no product, and when asked for', () => {
    open(game(1));
    expect(document.querySelector('.yp')).toBeNull();
    document.body.replaceChildren();
    open(company(), { view: 'new' });
    expect(document.querySelector('.yp')).toBeNull();
  });

  it('lists a new product being built, with the AI model it uses', () => {
    const s = game(1);
    expect(dispatch(s, { type: 'startProject', kind: 'new', name: 'Jotly', category: 'notes', angle: 'copilot', model: 'chatgbt', size: 'small' }).ok).toBe(true);
    const { panel } = open(s, { projectId: s.projects[0].id });
    panel.update(s);
    expect(document.querySelector('.card.proj').textContent).toContain(MODEL.chatgbt.name);
  });

  it('says in words that a product is down', () => {
    const s = company();
    s.outage = { productId: s.products[0].id };
    expect(productProblems(s, s.products[0])).toContain('Down right now');
  });
});
