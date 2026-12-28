import { describe, it, expect, vi, afterEach } from 'vitest';
import { needList, standing, comesBack } from './needs.js';
import { game, addProduct } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';

// The sim's maintenance signals, laid over its real ones.
const over = vi.hoisted(() => ({ now: {} }));
vi.mock('../sim/needs.js', async (real) => {
  const sim = await real();
  return { ...sim, needsSignals: (s) => ({ ...sim.needsSignals(s), ...over.now }) };
});

const was = B.pace?.enabled;
afterEach(() => { over.now = {}; if (B.pace) B.pace.enabled = was; });

function company(health) {
  const s = game(1);
  s.products = [];
  s.projects = [];
  s.cash = 1e7;
  const p = addProduct(s, { health, mrr: 5000 });
  s.ops.maintenanceShortfall = 1;
  return { s, p };
}
const rows = (s, left) => needList(s, { left }).filter((r) => r.key.startsWith('weak') || r.key.startsWith('upkeep'));

describe('the maintenance warning', () => {
  it('gives a failing product no row while a short team is still mending it', () => {
    const { s, p } = company(10);
    expect(rows(s).map((r) => r.key)).toContain(`weak:${p.id}`);
    over.now = { upkeepLosing: false, noMaintenance: false };
    expect(rows(s).map((r) => r.key)).not.toContain(`weak:${p.id}`);
  });

  it('counts the small products in one row, with words for when there is no number', () => {
    const { s } = company(100);
    over.now = { upkeepShort: true, upkeepLosing: true, smallWeak: 9, noMaintenance: false };
    expect(rows(s)).toMatchObject([{ key: 'upkeepShort', text: '9 small products are breaking down', go: ['pick', 'maintenance'] }]);
    over.now.smallWeak = 1;
    expect(rows(s)[0].text).toBe('1 small product is breaking down');
    over.now.smallWeak = 0;
    expect(rows(s)[0].text).toBe('Your products are breaking down');
    expect(standing(s).has('upkeepShort')).toBe(true);
    expect(comesBack('upkeepShort')).toBe(true);
    expect(rows(s, (k) => k === 'upkeepShort')).toEqual([]);
  });

  it('adds the small ones to a failing product\'s row and shows no second row', () => {
    const { s, p } = company(10);
    over.now = { upkeepShort: true, upkeepLosing: true, smallWeak: 3 };
    const out = rows(s);
    expect(out.map((r) => r.key)).toEqual([`weak:${p.id}`]);
    expect(out[0].note).toMatch(/3 small products are breaking down too\.$/);
  });

  it('keeps one row at the calmer pace, and says for a while that the trouble is over', () => {
    const { s, p } = company(10);
    B.pace ??= {};
    B.pace.enabled = true;
    over.now = { upkeepShort: false, upkeepLosing: true, noMaintenance: false };
    expect(rows(s)).toMatchObject([{ key: 'upkeepShort', productId: p.id, leave: ['upkeepShort'] }]);
    expect(rows(s, (k) => k === 'upkeepShort')).toEqual([]);
    p.health = 100;
    over.now = { upkeepShort: false, upkeepLosing: false, noMaintenance: false, weakProducts: [] };
    s.week += B.pace.chores.solvedWeeks;
    expect(rows(s)).toMatchObject([{ key: 'upkeepShort', calm: true, text: 'Maintenance keeps up again' }]);
    expect(standing(s).has('upkeepShort')).toBe(true);
    s.week += 1;
    expect(rows(s)).toEqual([]);
    expect(standing(s).has('upkeepShort')).toBe(false);
  });

  it('says nobody is looking after the products only while that costs them health', () => {
    const { s } = company(100);
    B.pace ??= {};
    B.pace.enabled = true;
    over.now = { noMaintenance: true, upkeepLosing: true, upkeepShort: false };
    expect(rows(s).map((r) => r.key)).toEqual(['upkeep']);
    over.now.upkeepLosing = false;
    expect(rows(s)).toEqual([]);
  });

  it('drops the head count while the office does the chores', () => {
    const { s } = company(100);
    const worker = s.staff[0];
    worker.assignment = { type: 'maintenance', targetId: null };
    for (let i = 0; i < 40; i++) addProduct(s, { health: 100, mrr: 5000 });
    over.now = { noMaintenance: false, upkeepShort: false };
    const count = () => rows(s).filter((r) => r.key.startsWith('upkeep:')).length;
    B.pace ??= {};
    B.pace.enabled = false;
    expect(count()).toBe(1);
    B.pace.enabled = true;
    expect(count()).toBe(0);
  });
});
