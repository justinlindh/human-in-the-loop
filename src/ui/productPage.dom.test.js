// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createProductPage, costWords, causeCost } from './productPage.js';
import { needRows, numberOn } from './hud/model.js';
import { productList } from './panels/yourProducts.js';
import { watchLosing } from './losing.js';
import { game, addProduct, addStaff } from '../../tests/sim/helpers.js';
import { customerChange, productCauses } from '../sim/causes.js';
import { B } from '../sim/balance.js';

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
    expect([...document.querySelectorAll('.hud-cause')].map((e) => e.dataset.cause)).toEqual(causes.map((c) => c.key));
    const { net } = customerChange(s, p.id);
    expect(net).toBeLessThan(0);
    expect(document.querySelector('.hud-pstate').textContent).toContain(`losing ${(-net).toLocaleString('en-US')} a week`);
    // Only sending someone is the marked action; a cause people fix points at them.
    expect(document.querySelector('.hud-cause .btn.go')).toBeNull();
    expect(document.querySelector('[data-cause="upkeep"] .hud-above')).not.toBeNull();
    const row = [...document.querySelectorAll('.hud-helper')].find((e) => e.textContent.includes('Zed Abbot'));
    expect(row.textContent).toContain('has nothing else on');
    row.querySelector('button').click();
    expect(act).toHaveBeenCalledWith({ type: 'assign', staffId: row.dataset.staff, assignment: { type: 'maintenance', targetId: null } });
  });

  it('with the paced weeks on, puts what answers a cause in its row and says a fast loss once', () => {
    const pace = B.pace;
    B.pace = { ...B.pace, enabled: true };
    try {
      const { s, p } = sick();
      addStaff(s, 'engineer', 'mid', { name: 'Zed Abbot', assignment: { type: 'idle', targetId: null } });
      p.health = 55;
      p.baseHealth = 100;
      p.customers = 500000;
      const { page, act } = make(s);
      page.open(p.id);
      expect(document.querySelector('.yp-fast')).not.toBeNull();
      expect(document.querySelector('.hud-pstate').textContent).not.toContain('losing');
      expect(document.querySelector('.hud-above')?.textContent ?? '').not.toContain('people above');
      const costs = [...document.querySelectorAll('.hud-cause')].map((e) => e.dataset.cause);
      expect(costs).toEqual(productCauses(s, p.id).map((c) => c.key));
      document.querySelector('[data-cause="upkeep"] .hud-helper button').click();
      expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'assign', assignment: { type: 'maintenance', targetId: null } }));
    } finally {
      B.pace = pace;
    }
  });

  it('says what a cause costs, and that two amounts do not add up', () => {
    const { s, p } = sick();
    p.customers = 500000;
    const { page } = make(s);
    page.open(p.id);
    const priced = productCauses(s, p.id).filter((c) => c.cost);
    expect(priced.length).toBeGreaterThan(1);
    expect([...document.querySelectorAll('.hud-cost')].map((e) => e.textContent)).toEqual(priced.map((c) => costWords(c.cost, p.mrr)));
    expect(document.querySelector('.hud-overlap').textContent).toBe("These overlap, so don't add them up.");
  });

  it('says a boxed cause with no amount loses no sales, unless it is urgent', () => {
    const boxed = { boxed: { installed: 100 } };
    expect(causeCost(boxed, { cost: null, urgent: false })).toBe('loses no sales this year: everyone who wants it has a copy');
    expect(causeCost(boxed, { cost: null, urgent: true })).toBeNull();
    expect(causeCost({}, { cost: null, urgent: false })).toBeNull();
    expect(causeCost(boxed, { cost: { amount: 850, per: 'week', kind: 'upTo' }, urgent: false })).toContain('over the next year');
  });

  it('words an amount as a cost, by the unit it comes in', () => {
    expect(costWords({ amount: 13000, per: 'month', kind: 'upTo' })).toBe('costs up to $13K a month');
    expect(costWords({ amount: 850, per: 'week', kind: 'upTo' })).toBe('costs up to $850 a week over the next year');
    expect(costWords({ amount: 900, per: 'week', kind: 'missed' })).toBe('missed about $900 of sales this week');
    expect(costWords({ amount: 60, per: 'month', kind: 'upTo' })).toBe('costs under $100 a month');
    expect(costWords({ amount: 60, per: 'week', kind: 'missed' })).toBe('missed under $100 of sales this week');
  });

  it('says when an amount above the income shown would apply', () => {
    const cost = { amount: 15000, per: 'month', kind: 'upTo' };
    expect(costWords(cost, 3000)).toBe('could cost up to $15K a month once sales settle');
    expect(costWords(cost, 20000)).toBe('costs up to $15K a month');
    expect(costWords({ amount: 850, per: 'week', kind: 'upTo' }, 100)).toBe('costs up to $850 a week over the next year');
  });

  it('leads with the outage: what it has cost and who is on it', () => {
    const { s, p } = sick();
    const e = addStaff(s, 'engineer', 'mid', { name: 'Zed Abbot', assignment: { type: 'maintenance', targetId: null } });
    s.outage = { productId: p.id, kind: 'ddos', severity: 3, weeks: 2, unrecoverable: false, responderIds: [e.id],
      etaWeeks: 1, cost: { cash: 42000, brand: 0, customers: 237 }, cause: 'reused passwords got somebody in', misread: false };
    const { page } = make(s);
    page.open(p.id);
    const strip = document.querySelector('.hud-alarm').textContent;
    expect(strip).toContain('It is down, and 1 person is on it');
    expect(strip).toContain('Reused passwords got somebody in. 2 weeks so far. Back in about 1 week.');
    expect(strip).toContain('-$42');
    expect(strip).toContain('237');
    expect(document.querySelector(`.hud-helper[data-staff="${e.id}"]`).textContent).toContain('leaves maintenance');
    expect(document.querySelector('[data-cause="outage"]')).toBeNull();
    expect(document.querySelector('.hud-consult button').textContent).toBe('Call consultants, $45,000');
    e.assignment = { type: 'support', targetId: null };
    page.update(s);
    expect(document.querySelector(`.hud-helper[data-staff="${e.id}"]`).textContent).toContain('also on support');
    expect(page.openId()).toBe(p.id);
    // Help for another cause waits behind its row's button.
    const names = () => [...document.querySelectorAll('.hud-sechead b')].map((x) => x.textContent);
    expect(names()).not.toContain('Who could help with maintenance');
    document.querySelector('[data-cause="upkeep"] button').click();
    expect(names()).toContain('Who could help with maintenance');
    expect(needRows(s).find((r) => r.key === 'outage')?.go).toEqual(['product', p.id]);
  });

  it('offers consultants, with their price, when nobody here can fix it', () => {
    const { s, p } = sick();
    s.outage = { productId: p.id, kind: 'ddos', severity: 5, weeks: 0, unrecoverable: true, responderIds: [], etaWeeks: null, cost: { cash: 0, brand: 0, customers: 0 }, cause: '', misread: false };
    const { page, act } = make(s);
    page.open(p.id);
    const call = [...document.querySelectorAll('.hud-product button')].find((b) => b.textContent.includes('consultants'));
    expect(call.textContent).toBe('Call consultants, $45,000');
    call.click();
    expect(act).toHaveBeenCalledWith({ type: 'callConsultants' });
  });

  it('closes when the product is gone', () => {
    const { s, p } = sick();
    const { page } = make(s);
    page.open(p.id);
    p.killed = true;
    page.update(s);
    expect(document.querySelector('.hud-product')).toBeNull();
  });

  it('does not call a loss of under one customer a week steady', () => {
    const pace = B.pace;
    B.pace = { ...B.pace, enabled: true };
    try {
      const s = game(1);
      const p = addProduct(s, { name: 'Planio', health: 100 });
      const sized = (want) => {
        for (let n = 1; n < 1e6; n++) { p.customers = n; if (customerChange(s, p.id).net === want) return; }
        throw new Error(`no size changes by ${want} a week`);
      };
      // One week of losing one, then three of losing none.
      for (const want of [-1, 0, 0, 0]) { s.week += 1; sized(want); watchLosing(s); }
      const binds = [];
      document.body.append(productList({ getState: () => s }, s, (fn) => binds.push(fn), () => {}));
      for (const fn of binds) fn(s);
      expect(document.querySelector('.yp-row').textContent).toContain('About 1 fewer customer a month');
      expect(document.querySelector('.yp-row').textContent).not.toContain('Steady');
      make(s).page.open(p.id);
      expect(document.querySelector('.hud-pstate').textContent).toContain('losing about 1 a month');
      expect(document.querySelector('.hud-causes .hud-sechead span').textContent).toBe('');
    } finally {
      B.pace = pace;
    }
  });

  it('is where the failing product\'s row leads, and its number stays on Products', () => {
    const { s, p } = sick();
    const row = needRows(s).find((r) => r.key === `weak:${p.id}`);
    expect(row).toMatchObject({ verb: 'See why', go: ['product', p.id] });
    expect(numberOn(row)).toBe('build');
  });
});
