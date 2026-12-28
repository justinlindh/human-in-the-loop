import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { customerChange, dispatch, productCauses, tick } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { causesSystem } from '../../src/sim/causes.js';
import { categoryPrice } from '../../src/sim/pace.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { assertFinite, botTurn, runBot } from '../../src/sim/bots.js';
import { competition, maintenanceNeed, marketSize, onlineWeek, productAppeal, productsSystem, salesForce, supportLoad, targetCustomers } from '../../src/sim/products.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { installedCustomers, newInventory, outOfStock } from '../../src/sim/boxed.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { game, addStaff, addProduct, paceOffHere, snapshot } from './helpers.js';

// A company with one product and no staff, up against rivals exactly as strong as that product is when it
// is healthy and as fresh as at its last release.
function company(over = {}) {
  const s = game(1);
  s.week = 60;
  s.cash = 500000;
  s.staff = [];
  s.rival = null;
  const p = addProduct(s, { name: 'Ledgerly', model: 'claudius', customers: 1000, mrr: 6000, health: 90, baseHealth: 90, novelty: 5.3, releaseFreshness: 5.3, hype: 0, uptime: 0.95, ...over });
  const healthy = { ...p, model: 'claudius', novelty: 5.3, uptime: 0.95 };
  const market = Object.assign(s.market.categories[p.category], { clones: 0, incumbentStrength: 1 });
  market.incumbentStrength = 0.999 * productAppeal(s, healthy) / competition(s, p).incumbent;
  cover(s, {});
  return { s, p };
}
// Has automation cover these shares of what the customers and products need, on top of whatever the staff do.
function cover(s, { support = 1.01, upkeep = 1.01 }) {
  s.automation.support.level = support * supportLoad(s).need / B.autoSupportHours;
  s.automation.ops.level = upkeep * maintenanceNeed(s) / (B.autoOpsMaintenance * s.models[s.automation.ops.model].capability / 100);
}
function reload(s) {
  const slots = new Map();
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, String(v)), removeItem: (k) => slots.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
}
const keys = (s, p) => productCauses(s, p.id).map((c) => c.key);
const cause = (s, p, key) => productCauses(s, p.id).find((c) => c.key === key);

describe('productCauses', () => {
  it('finds nothing wrong with a healthy, fresh product that leads its market', () => {
    const { s, p } = company();
    expect(productCauses(s, p.id)).toEqual([]);
    expect(productCauses(s, 'nope')).toEqual([]);
    p.killed = true;
    expect(productCauses(s, p.id)).toEqual([]);
  });

  it('gives every field, finite, and changes neither the state nor its random stream', () => {
    const { s, p } = company({ health: 20, novelty: 0, hype: 90, score: 4 });
    cover(s, { support: 0.4, upkeep: 0.5 });
    addStaff(s, 'support', 'mid', { hiredWeek: 1 });
    const before = snapshot(s);
    const out = productCauses(s, p.id);
    expect(snapshot(s)).toBe(before);
    expect(out).toHaveLength(3);
    assertFinite(out);
    for (const c of out) {
      expect(Object.keys(c).sort()).toEqual(['cost', 'detail', 'fix', 'helpers', 'key', 'label', 'urgent']);
      expect(c.cost).toEqual({ amount: expect.any(Number), per: 'month', kind: 'upTo' });
      expect(c.cost.amount).toBeGreaterThan(0);
      expect(c.label).toBeTruthy();
      if (c.key === 'age') expect(c.detail).toBe('An update makes it feel newer');
      else expect(c.detail).toMatch(/\d/);
      expect(['staff', 'update', 'migrate', 'order', 'consultants', null]).toContain(c.fix); // 'patch' is for boxed products alone
      if (c.fix !== 'staff') expect(c.helpers).toEqual([]);
    }
  });

  it('names each cause alone, with the number the game shows and the fix that works on it', () => {
    paceOffHere();
    let { s, p } = company({ health: 30 });
    cover(s, { upkeep: 0.5 });
    expect(cause(s, p, 'upkeep')).toMatchObject({ label: 'Maintenance', detail: 'Broken 2 days a week', fix: 'staff', urgent: false });

    ({ s, p } = company());
    cover(s, { support: 0.6 });
    expect(keys(s, p)).toEqual(['support']);
    expect(cause(s, p, 'support')).toMatchObject({ detail: 'Support covers 60% of tickets', fix: 'staff' });

    ({ s, p } = company({ novelty: 2.1 }));
    expect(keys(s, p)).toEqual(['age']);
    expect(cause(s, p, 'age')).toMatchObject({ detail: 'An update makes it feel newer', fix: 'update' });

    ({ s, p } = company());
    s.market.categories.email.clones = 3;
    expect(keys(s, p)).toEqual(['copies']);
    expect(cause(s, p, 'copies').detail).toBe('3 copycats in its market');

    ({ s, p } = company());
    s.market.categories.email.incumbentStrength = 5000;
    expect(keys(s, p)).toEqual(['rivals']);

    ({ s, p } = company({ hype: 90, score: 4 }));
    expect(cause(s, p, 'hype')).toMatchObject({ detail: 'Hype 90, score 4.0', fix: 'update' });

    ({ s, p } = company({ category: 'legal', model: 'grokk' }));
    expect(cause(s, p, 'compliance')).toMatchObject({ detail: 'Grokk is not approved for Legal, and a live product keeps its vendor', fix: null });

    ({ s, p } = company({ model: 'deepsleep' }));
    expect(keys(s, p)).toEqual(['trust']);
    expect(cause(s, p, 'trust')).toMatchObject({ detail: 'DeepSleep: brand trust 40%, and a live product keeps its vendor', fix: null });

    ({ s, p } = company({ health: 30, migrationDueWeek: 55 }));
    expect(cause(s, p, 'migration')).toMatchObject({ detail: '5 weeks overdue', fix: 'migrate' });
    expect(keys(s, p)).not.toContain('upkeep');
  });

  it('offers the migration, not a dead end, while a product is due to move to another vendor', () => {
    const { s, p } = company({ category: 'legal', model: 'grokk', migrationDueWeek: 80 });
    // A migration that keeps the vendor (it retired an old version) doesn't help.
    expect(cause(s, p, 'compliance')).toMatchObject({ fix: null, detail: expect.stringContaining('keeps its vendor') });
    s.flags[`migrateTo_${p.id}`] = 'chatgbt';
    expect(cause(s, p, 'compliance')).toMatchObject({ fix: 'migrate', detail: 'Grokk is not approved for Legal, and it is due to move to ChatGBT' });
    s.projects.push({ id: 'j1', kind: 'migration', productId: p.id });
    expect(cause(s, p, 'compliance').fix).toBeNull();
    s.projects = [];
    Object.assign(p, { category: 'email' });
    expect(cause(s, p, 'trust')).toMatchObject({ fix: 'migrate', detail: 'Grokk: brand trust 35%, and it is due to move to ChatGBT' });
  });

  it('never blames rivals for the product\'s own faults', () => {
    const { s, p } = company({ health: 20, uptime: 0.6, novelty: 1 });
    expect(keys(s, p)).toEqual(expect.arrayContaining(['upkeep', 'age']));
    expect(keys(s, p)).not.toContain('rivals');
  });

  it('calls a product old by what it has lost since its last release, however fresh it launched', () => {
    paceOffHere();
    const { s, p } = company({ novelty: 1.5, releaseFreshness: 1.5 });
    expect(keys(s, p)).not.toContain('age');
    p.releaseFreshness = 1.5 + B.causes.staleLoss - 0.1;
    expect(keys(s, p)).not.toContain('age');
    p.releaseFreshness = 1.5 + B.causes.staleLoss;
    expect(keys(s, p)).toContain('age');
    p.releaseFreshness = null;
    expect(keys(s, p)).not.toContain('age');
  });

  it('notes the freshness at each release, and a save without it loads with none', () => {
    paceOffHere();
    const s = game(1);
    for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
    const res = dispatch(s, { type: 'startProject', kind: 'new', name: 'Ledgerly', category: 'email', angle: 'web', size: 'small' });
    const j = s.projects.find((x) => x.id === res.projectId);
    Object.assign(j, { progress: j.pointsNeeded - 0.001, stats: { features: 100, polish: 100, reliability: 100, novelty: 60 } });
    projectsSystem({ ...makeCtx(s), weekEffort: { [j.id]: { features: 1, polish: 0, reliability: 0, novelty: 0 } } });
    const p = s.products.find((x) => x.name === 'Ledgerly');
    expect(p.releaseFreshness).toBe(p.novelty);
    p.novelty = 1;
    const up = dispatch(s, { type: 'startProject', kind: 'update', productId: p.id });
    const u = s.projects.find((x) => x.id === up.projectId);
    u.progress = u.pointsNeeded - 0.001;
    projectsSystem({ ...makeCtx(s), weekEffort: { [u.id]: { features: 1, polish: 0, reliability: 0, novelty: 0 } } });
    expect([p.novelty, p.releaseFreshness]).toEqual([1 + B.updateFreshness, 1 + B.updateFreshness]);
    delete p.releaseFreshness;
    expect(reload(s).products[0].releaseFreshness).toBeNull();
  });

  it('offers no fix that is already under way, or that would not help', () => {
    let { s, p } = company({ novelty: 1 });
    s.projects.push({ id: 'j1', kind: 'update', productId: p.id });
    expect(cause(s, p, 'age').fix).toBeNull();
    ({ s, p } = company({ health: 30, migrationDueWeek: 55 }));
    s.projects.push({ id: 'j1', kind: 'migration', productId: p.id });
    expect(cause(s, p, 'migration').fix).toBeNull();
    // Upkeep is covered and health is climbing back by itself: more people would change nothing.
    ({ s, p } = company({ health: 30 }));
    expect(cause(s, p, 'upkeep')).toMatchObject({ fix: null, helpers: [] });
  });

  it('ranks by the revenue each one costs and shows at most three', () => {
    const { s, p } = company({ novelty: 7 });
    cover(s, { support: 0 });
    s.market.categories.email.clones = 40;
    s.market.categories.email.incumbentStrength = 60;
    const all = keys(s, p);
    expect(all.length).toBeLessThanOrEqual(B.causes.shown);
    expect(all[0]).toBe('copies');
  });

  it('puts an outage first, marked urgent, and still ranks the others as if it were over', () => {
    const { s, p } = company({ novelty: 1, uptime: 0 });
    cover(s, { support: 0.5 });
    const before = keys(s, p);
    s.outage = { productId: p.id, kind: 'ransomware', severity: 4, weeks: 3, responderIds: [], unrecoverable: false };
    const out = productCauses(s, p.id);
    expect(out[0]).toMatchObject({ key: 'outage', urgent: true, detail: 'Down for 3 weeks, nobody on it', fix: null });
    expect(out.slice(1).map((c) => c.key)).toEqual(before.slice(0, 2));
    expect(out.slice(1).every((c) => !c.urgent)).toBe(true);
  });

  it('says who is on an outage, and offers the consultants once nobody can fix it', () => {
    const { s, p } = company();
    const ids = ['engineer', 'engineer'].map((r) => addStaff(s, r, 'mid').id);
    s.outage = { productId: p.id, kind: 'ransomware', severity: 4, weeks: 1, responderIds: ids, unrecoverable: false };
    expect(productCauses(s, p.id)[0]).toMatchObject({ detail: 'Down for 1 week, 2 people on it', fix: null });
    s.outage.unrecoverable = true;
    expect(productCauses(s, p.id)[0]).toMatchObject({ fix: 'consultants', helpers: [] });
    expect(dispatch(s, { type: 'callConsultants' }).ok).toBe(true);
    expect(keys(s, p)).not.toContain('outage');
  });

  it('puts an empty shelf first for a boxed product, with an order as the fix until one is on its way', () => {
    const { s, p } = company({ boxed: newInventory(), customers: 0, mrr: 0 });
    expect(productCauses(s, p.id)[0]).toMatchObject({ key: 'stock', urgent: true, fix: 'order', detail: '0 copies on the shelf' });
    p.boxed.deliveries.push({ units: 500, cost: 100, dueWeek: s.week + 2 });
    expect(productCauses(s, p.id)[0]).toMatchObject({ key: 'stock', fix: null, detail: '500 copies arrive in 2 weeks' });
    p.boxed.stock = 500;
    expect(keys(s, p)).not.toContain('stock');
  });

  it('splits a boxed product\'s lost health into bugs, which a patch fixes, and thin upkeep, which people do', () => {
    const { s, p } = company({ boxed: { ...newInventory(), stock: 500, installed: 1000 }, customers: 0, mrr: 0, health: 40, uptime: 0.7 });
    cover(s, {});
    expect(cause(s, p, 'bugs')).toMatchObject({ detail: 'Crashes 2 days a week', fix: 'patch', helpers: [], urgent: false });
    expect(keys(s, p)).not.toContain('upkeep');
    cover(s, { upkeep: 0.6 });
    expect(cause(s, p, 'upkeep')).toMatchObject({ label: 'Maintenance is thin', detail: 'Maintenance covered 60%', fix: 'staff' });
    // The patch works, and thin upkeep stays on the list, since it is what wears the patch off.
    expect(dispatch(s, { type: 'mailPatch', productId: p.id }).ok).toBe(true);
    expect(keys(s, p)).not.toContain('bugs');
    expect(cause(s, p, 'upkeep')).toMatchObject({ label: 'Maintenance is thin', detail: 'Maintenance covered 60%', fix: 'staff' });
    // No cash still points at the patch; nobody to mail it to means there is nothing to do.
    Object.assign(p, { health: 40 });
    s.cash = 0;
    expect(cause(s, p, 'bugs').fix).toBe('patch');
    p.boxed.installed = 0;
    cover(s, {});
    expect(cause(s, p, 'bugs').fix).toBeNull();
  });

  it('reads today\'s assignments, so sending enough people settles a cause before the week turns', () => {
    const { s, p } = company();
    cover(s, { support: 0.8 });
    s.ops.supportShortfall = 0.2;
    const helper = addStaff(s, 'support', 'senior', { assignment: { type: 'idle', targetId: null } });
    expect(cause(s, p, 'support')).toMatchObject({ detail: 'Support covers 80% of tickets', fix: 'staff' });
    expect(cause(s, p, 'support').helpers.map((h) => h.staffId)).toEqual([helper.id]);
    expect(dispatch(s, { type: 'assign', staffId: helper.id, assignment: { type: 'support', targetId: null } }).ok).toBe(true);
    expect(keys(s, p)).not.toContain('support');

    const sick = company({ health: 30 });
    cover(sick.s, { upkeep: 0.5 });
    sick.s.ops.maintenanceShortfall = 0.5;
    const eng = addStaff(sick.s, 'engineer', 'senior', { assignment: { type: 'idle', targetId: null } });
    expect(cause(sick.s, sick.p, 'upkeep').fix).toBe('staff');
    eng.assignment = { type: 'maintenance', targetId: null };
    expect(cause(sick.s, sick.p, 'upkeep')).toMatchObject({ fix: null, helpers: [] });
  });

  it('says what each cause costs a month, in two digits: more the worse it is', () => {
    const { s, p } = company();
    let last = 0;
    for (const support of [0.8, 0.5, 0.2]) {
      cover(s, { support });
      const { amount, per } = cause(s, p, 'support').cost;
      expect(per).toBe('month');
      expect(amount).toBeGreaterThan(last);
      expect(amount).toBe(Math.round(Number(amount.toPrecision(2))));
      last = amount;
    }
    // Left running with support covered or at 20%, the product's monthly income settles about that far apart.
    const settles = (supportShortfall) => {
      const st = { ...s, ops: { ...s.ops, supportShortfall } };
      let customers = p.customers;
      for (let i = 0; i < 1000; i++) customers = onlineWeek(st, { ...p, customers }, targetCustomers(st, p), salesForce(st)).kept;
      return customers * categoryPrice(p.category);
    };
    const apart = settles(0) - settles(0.8);
    expect(Math.abs(last - apart) / apart).toBeLessThan(0.1);
  });

  it('never shows a cause costing more than the one above it', () => {
    paceOffHere();
    const { s, p } = company({ novelty: 2 });
    let capped = 0;
    for (let x = 0.01; x <= 1; x += 0.01) {
      cover(s, { support: 1 - x });
      p.causeOrder = [];
      const alone = Object.fromEntries(productCauses(s, p.id).map((c) => [c.key, c.cost.amount]));
      p.causeOrder = ['age', 'support'];
      const [first, second] = productCauses(s, p.id);
      if (!second) continue;
      expect(second.cost.amount).toBeLessThanOrEqual(first.cost.amount);
      if (first.key === 'age' && alone.support > alone.age) { expect(second.cost).toEqual(first.cost); capped++; }
    }
    expect(capped).toBeGreaterThan(0);
  });

  it('gives an outage no cost, and does not let it cap the causes below it', () => {
    const { s, p } = company();
    cover(s, { support: 0.3 });
    const before = cause(s, p, 'support').cost;
    s.outage = { productId: p.id, kind: 'ransomware', severity: 4, weeks: 1, responderIds: [], unrecoverable: false };
    expect(cause(s, p, 'outage').cost).toBeNull();
    expect(cause(s, p, 'support').cost).toEqual(before);
  });

  // The same company after a week with this many copies on the shelf.
  function afterWeek(stock, change = () => {}) {
    const { s, p } = company({ boxed: { ...newInventory(), stock }, customers: 0, mrr: 0, novelty: 1 });
    change(s, p);
    productsSystem(makeCtx(s));
    return { s, p };
  }

  it('costs a boxed product by the week, after the retailer\'s share, and an empty shelf by the sales it missed', () => {
    const { s, p } = afterWeek(0);
    expect(cause(s, p, 'age').cost).toMatchObject({ per: 'week', kind: 'upTo' });
    const { amount, ...missed } = cause(s, p, 'stock').cost;
    expect(missed).toEqual({ per: 'week', kind: 'missed' });
    // With copies to sell, the same week brings in that much.
    const { weeklyNet } = afterWeek(100000).p.boxed;
    expect(weeklyNet).toBeGreaterThan(0);
    expect(amount).toBe(Math.round(Number(weeklyNet.toPrecision(2))));
  });

  // What a week of the next year brings in on average, with the shelf always stocked and the product kept as it is.
  function yearOfSales(installed, over = {}) {
    const { s, p } = company({ boxed: { ...newInventory(), stock: 1e7, installed }, customers: 0, mrr: 0, score: 8, novelty: 1, ...over });
    const { health, novelty, uptime, hype } = p;
    let net = 0;
    for (let i = 0; i < 52; i++) {
      productsSystem(makeCtx(s));
      net += p.boxed.weeklyNet;
      s.week++;
      Object.assign(p, { health, novelty, uptime, hype });
    }
    return net / 52;
  }
  const oldBox = (installed, over = {}) => company({ boxed: { ...newInventory(), stock: 500, installed }, customers: 0, mrr: 0, score: 8, novelty: 1, ...over });

  it('costs a boxed product what the cause takes from an average week of the next year', () => {
    paceOffHere();
    let last = Infinity;
    for (const installed of [0, 200, 400]) {
      const { s, p } = oldBox(installed);
      const { amount } = cause(s, p, 'age').cost;
      const real = yearOfSales(installed, { novelty: Math.min(5.3, 1 + B.updateFreshness) }) - yearOfSales(installed);
      expect(real, `${installed} copies in use`).toBeGreaterThan(0);
      expect(Math.abs(amount - real) / real, `${installed} copies in use`).toBeLessThan(0.1);
      expect(amount).toBeLessThanOrEqual(last);
      last = amount;
    }
  });

  it('counts a boxed product\'s year the same with an empty shelf or a full one', () => {
    const costs = (stock) => {
      const { s, p } = oldBox(0);
      p.boxed.stock = stock;
      return productCauses(s, p.id).filter((c) => c.cost?.kind === 'upTo').map((c) => [c.key, c.cost]);
    };
    expect(costs(0).length).toBeGreaterThan(0);
    expect(costs(5000)).toEqual(expect.arrayContaining(costs(0)));
  });

  it('gives a boxed product\'s cause no cost when it takes nothing within the year, and still names it', () => {
    // More copies in use than the whole market would want, so nobody buys with or without the cause.
    const { s, p } = oldBox(1e7);
    const all = productCauses(s, p.id);
    expect(all.map((c) => c.key)).toContain('age');
    expect(all.map((c) => c.cost)).toEqual(all.map(() => null));
  });

  it('does not let a cause that costs nothing within the year cap the ones below it', () => {
    paceOffHere();
    let seen = 0;
    const { s, p } = oldBox(0);
    // Copycats a little worse for it than its age, held in second place by last week's order. With nearly enough
    // copies in use already, only the bigger of the two still brings in a buyer.
    for (let clones = 1; clones <= 2; clones += 0.05) for (let share = 0.3; share <= 0.5; share += 0.005) {
      s.market.categories[p.category].clones = clones;
      p.boxed.installed = share * marketSize(s, p.category);
      p.causeOrder = ['age', 'copies'];
      const [first, second] = productCauses(s, p.id);
      if (first?.key !== 'age' || first.cost || !second?.cost) continue;
      expect(second.cost.amount).toBeGreaterThan(0);
      expect(Number.isFinite(second.cost.amount)).toBe(true);
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('never shows a boxed cause costing more than one above it that has a cost', () => {
    const { s, p } = oldBox(0);
    const size = marketSize(s, p.category);
    for (let clones = 0; clones <= 12; clones++) for (const share of [0, 0.02, 0.05, 0.1, 0.3]) for (const order of [['age', 'copies'], ['copies', 'age'], []]) {
      s.market.categories[p.category].clones = clones;
      p.boxed.installed = size * share;
      p.causeOrder = order;
      const amounts = productCauses(s, p.id).filter((c) => c.cost).map((c) => c.cost.amount);
      expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
    }
  });

  it('counts only the buyers who found the shelf empty in the week it sold out', () => {
    const buyers = afterWeek(100000).p.boxed.unitsSold;
    expect(buyers).toBeGreaterThan(2);
    const one = B.preinternet.price * (1 - B.preinternet.retailerShare);
    const missed = (stock) => { const { s, p } = afterWeek(stock); return cause(s, p, 'stock').cost; };
    expect(missed(buyers - 1).amount).toBe(Math.round(Number(one.toPrecision(2))));
    expect(missed(buyers - 2).amount).toBe(Math.round(Number((2 * one).toPrecision(2))));
    // The last copy went to the last buyer, so nobody was turned away.
    expect(missed(buyers)).toBeNull();
  });

  it('gives an empty shelf no cost before its first week, or after one when nobody could buy', () => {
    const { s, p } = company({ boxed: newInventory(), customers: 0, mrr: 0 });
    expect(cause(s, p, 'stock').cost).toBeNull();
    const down = afterWeek(0, (st, x) => { st.outage = { productId: x.id, kind: 'ransomware', severity: 4, weeks: 1, responderIds: [], unrecoverable: false }; });
    expect(cause(down.s, down.p, 'stock').cost).toBeNull();
  });

  it('has no missed sales to show for an older save until its next week, and still knows it sold out', () => {
    const { s, p } = afterWeek(0);
    Object.assign(p.boxed, { delivered: 500, unmet: true });
    const back = reload(s);
    const q = back.products.find((x) => x.id === p.id);
    expect(cause(back, q, 'stock').cost).toBeNull();
    expect(outOfStock(back)).toEqual([p.id]);
    productsSystem(makeCtx(back));
    expect(cause(back, q, 'stock').cost.amount).toBeGreaterThan(0);
  });

  it('keeps last week\'s order until a cause is 20% bigger than the one above it', () => {
    paceOffHere();
    const { s, p } = company({ novelty: 2 });
    cover(s, { support: 0.5 });
    const natural = keys(s, p);
    expect(natural).toHaveLength(2);
    // Whichever is second, find a support level that puts it just ahead of the other.
    const worthOrder = (shortfall, order) => { cover(s, { support: 1 - shortfall }); p.causeOrder = order; return keys(s, p); };
    let tie = 0;
    for (let x = 0.01; x <= 1; x += 0.01) if (worthOrder(x, [])[0] === 'support') { tie = x; break; }
    expect(tie).toBeGreaterThan(0);
    expect(worthOrder(tie, ['age', 'support'])).toEqual(['age', 'support']);
    expect(worthOrder(tie, ['support', 'age'])).toEqual(['support', 'age']);
    expect(worthOrder(Math.min(1, tie * 2), ['age', 'support'])).toEqual(['support', 'age']);
  });

  // Stale, copied and up against bigger rivals, which an update all helps, with support a little thin.
  function crowded(support = 0.7) {
    const { s, p } = company({ novelty: 1 });
    Object.assign(s.market.categories[p.category], { clones: 3, incumbentStrength: 3 * s.market.categories[p.category].incumbentStrength });
    cover(s, { support });
    return { s, p };
  }

  it('gives the last place to something else to fix when an update is the answer to all three', () => {
    const { s, p } = crowded();
    expect(keys(s, p)).toEqual(['rivals', 'age', 'support']);
    const [, age, support] = productCauses(s, p.id);
    expect(support).toMatchObject({ fix: 'staff', detail: 'Support covers 70% of tickets' });
    expect(support.cost.amount).toBeLessThan(age.cost.amount);
    s.projects.push({ id: 'j1', kind: 'update', productId: p.id });
    expect(productCauses(s, p.id).map((c) => [c.key, c.fix])).toEqual([['rivals', null], ['age', null], ['support', 'staff']]);
  });

  it('keeps a weak fit in the last place when no update can make it better', () => {
    paceOffHere();
    const { enabled } = B.audience;
    B.audience.enabled = true;
    try {
      const listed = (strength, updating = false) => {
        const { s, p } = crowded(0.85);
        s.market.categories[p.category].clones = 0;
        p.audience = 'companies';
        p.audienceFit = { met: 1, asks: [{ key: 'kind', met: false }, { key: 'approach', met: !strength }, { key: 'strength', met: strength }] };
        if (updating) s.projects.push({ id: 'j1', kind: 'update', productId: p.id });
        return productCauses(s, p.id).map((c) => [c.key, c.fix]);
      };
      expect(listed(true)).toEqual([['rivals', 'update'], ['age', 'update'], ['audience', null]]);
      expect(listed(true, true)).toEqual([['rivals', null], ['age', null], ['audience', null]]);
      expect(listed(false)).toEqual([['rivals', 'update'], ['age', 'update'], ['support', 'staff']]);
      expect(listed(false, true)).toEqual([['rivals', null], ['age', null], ['support', 'staff']]);
    } finally { B.audience.enabled = enabled; }
  });

  it('keeps all three when nothing else is wrong, or nothing can be done about it', () => {
    const { s, p } = crowded(1.01);
    expect(keys(s, p)).toEqual(['rivals', 'age', 'copies']);
    p.model = 'deepsleep';
    const { shown } = B.causes;
    B.causes.shown = 9;
    try { expect(cause(s, p, 'trust')).toMatchObject({ fix: null }); } finally { B.causes.shown = shown; }
    expect(keys(s, p)).toEqual(['rivals', 'age', 'copies']);
  });

  it('leaves an outage\'s list alone, and shows the same list the week after', () => {
    const { s, p } = crowded();
    causesSystem({ state: s });
    expect(p.causeOrder).toEqual(['rivals', 'age', 'support']);
    expect(keys(s, p)).toEqual(p.causeOrder);
    causesSystem({ state: s });
    expect(p.causeOrder).toEqual(['rivals', 'age', 'support']);
    s.outage = { productId: p.id, kind: 'ransomware', severity: 4, weeks: 1, responderIds: [], unrecoverable: false };
    p.causeOrder = [];
    expect(keys(s, p)).toEqual(['outage', 'rivals', 'age']);
  });

  it('never says a product holds more than its whole market', () => {
    const { s, p } = company();
    s.market.categories.email.incumbentStrength = 5000;
    p.customers = Math.round(2.67 * marketSize(s, p.category));
    cover(s, {});
    expect(cause(s, p, 'rivals').detail).toBe('Holds 100% of its market');
  });

  it('saves the order each week, and a save without it loads with an empty one', () => {
    const s = game(1);
    const p = addProduct(s, { novelty: 0, releaseFreshness: 5, customers: 1000 });
    tick(s);
    expect(p.causeOrder.length).toBeGreaterThan(0);
    expect(p.causeOrder).toEqual(keys(s, p));
    delete p.causeOrder;
    expect(reload(s).products[0].causeOrder).toEqual([]);
  });
});

describe('customerChange', () => {
  // What the next week says will happen, and what the week then does.
  function week({ s, p }) {
    const before = snapshot(s);
    const said = customerChange(s, p.id);
    expect(snapshot(s)).toBe(before);
    assertFinite(said);
    expect(said.net).toBe(said.joins - said.leaves);
    expect(Math.min(said.joins, said.leaves)).toBeGreaterThanOrEqual(0);
    const had = installedCustomers(p);
    productsSystem(makeCtx(s));
    expect(installedCustomers(p) - had).toBe(said.net);
    return said;
  }

  it('says how many customers an online product gains and loses in the week ahead', () => {
    const { s, p } = company();
    expect(week({ s, p }).net).toBeGreaterThan(0);
    // Far more customers than it can keep: nobody joins, and some leave.
    p.customers = 1e6;
    cover(s, {});
    expect(week({ s, p })).toMatchObject({ joins: 0 });
    expect(week({ s, p }).net).toBeLessThan(0);
  });

  it('counts the customers an outage drives away', () => {
    const up = company({ customers: 1e6 });
    cover(up.s, {});
    const { leaves } = customerChange(up.s, up.p.id);
    up.s.outage = { productId: up.p.id, kind: 'ransomware', severity: 4, weeks: 1, responderIds: [], unrecoverable: false };
    expect(week(up).leaves).toBeGreaterThan(leaves);
  });

  it('counts copies in use for a boxed product: sold less returned, and the ones that age out', () => {
    const boxed = (over = {}, inv = {}) => {
      const c = company({ boxed: { ...newInventory(), stock: 5000, installed: 1000, ...inv }, customers: 0, mrr: 0, ...over });
      cover(c.s, {});
      return c;
    };
    expect(week(boxed()).joins).toBeGreaterThan(0);
    expect(week(boxed({ score: 2 }, { returnUnits: B.preinternet.returnEvery - 1 })).leaves).toBeGreaterThan(0);
    // An empty shelf sells nothing, unless a batch lands this week.
    expect(week(boxed({}, { stock: 0 }))).toMatchObject({ joins: 0 });
    const landing = boxed({}, { stock: 0 });
    landing.p.boxed.deliveries.push({ units: 500, cost: 100, dueWeek: landing.s.week + 1 });
    expect(week(landing).joins).toBeGreaterThan(0);
  });

  it('reads today\'s assignments, and says nothing changes for a product that is gone', () => {
    const { s, p } = company({ customers: 1e6 });
    cover(s, { support: 0.99 });
    s.ops.supportShortfall = 1;
    const covered = customerChange(s, p.id).leaves;
    cover(s, { support: 0.2 });
    expect(customerChange(s, p.id).leaves).toBeGreaterThan(covered);
    const none = { joins: 0, leaves: 0, net: 0 };
    expect(customerChange(s, 'nope')).toEqual(none);
    p.killed = true;
    expect(customerChange(s, p.id)).toEqual(none);
  });
});

describe('who could help', () => {
  function team() {
    // Enough customers that one more person never covers the whole need.
    const { s, p } = company({ health: 30, customers: 1000000 });
    cover(s, { upkeep: 0.2 });
    const eng = (name, hiredWeek, reliability, assignment, over = {}) => {
      const x = addStaff(s, 'engineer', 'mid', { name, hiredWeek, mood: 'ok', remote: false, assignment, traits: [], ...over });
      x.skills.reliability = reliability;
      return x;
    };
    return { s, p, eng, helpers: () => cause(s, p, 'upkeep').helpers };
  }
  const idle = { type: 'idle', targetId: null };
  const project = (s, id) => { s.projects.push({ id, kind: 'refactor', name: id, size: 'small', pointsNeeded: 400, progress: 0, stats: {}, productId: null }); return { type: 'project', targetId: id }; };

  it('lists the freest first, then the longest-serving, never by skill', () => {
    const { s, eng, helpers } = team();
    const onProject = eng('Pat Project', 1, 90, project(s, 'j1'));
    const secured = eng('Sam Security', 2, 90, { type: 'security', targetId: null });
    const newer = eng('Nia New', 9, 95, idle);
    const older = eng('Ola Old', 3, 91, idle, { strain: 12.4 });
    eng('Lo Skill', 0, 5, idle);
    eng('Lo Two', 0, 5, idle);
    const out = helpers();
    expect(out.map((h) => h.staffId)).toEqual([older.id, newer.id, secured.id, onProject.id]);
    expect(out[0]).toEqual({ staffId: older.id, skill: 'reliability', value: 91, seniority: 'mid', energy: 88, leaves: null, delay: null, stops: false });
    expect(out[2].leaves).toEqual({ type: 'security', targetId: null });
  });

  it('leaves out people who are away, already on it, answering an incident or unable to do it', () => {
    const { s, eng, helpers } = team();
    eng('Al Away', 1, 90, { type: 'sabbatical', targetId: null }, { mood: 'away' });
    eng('Mo Already', 1, 90, { type: 'maintenance', targetId: null });
    const busy = eng('Bo Busy', 1, 90, idle);
    addStaff(s, 'designer', 'senior', { assignment: idle });
    const free = eng('Fay Free', 1, 90, idle);
    s.flags.postmortem = { untilWeek: s.week + 2, staffIds: [busy.id] };
    expect(helpers().map((h) => h.staffId)).toEqual([free.id]);
  });

  it('lists support helpers by the hours they would give, and shows no skill for them', () => {
    const { s, p } = company();
    cover(s, { support: 0.4 });
    const at = (name, seniority, over = {}) => addStaff(s, 'support', seniority, { name, traits: [], remote: false, assignment: idle, ...over });
    at('Jo One', 'junior', { hiredWeek: 1 });
    const senior = at('Sue Two', 'senior', { hiredWeek: 5 });
    const mid = at('Mia Three', 'mid', { hiredWeek: 9 });
    at('Jo Four', 'junior', { hiredWeek: 0 });
    for (const x of s.staff) x.skills.reliability = x.seniority === 'junior' ? 99 : 1;
    const out = cause(s, p, 'support').helpers;
    expect(out.map((h) => h.staffId)).toEqual([senior.id, mid.id]);
    expect(out[0]).toMatchObject({ skill: null, value: null, seniority: 'senior' });
  });

  it('fills up with people below the middle when fewer than two are at or above it', () => {
    const { s, eng, helpers } = team();
    eng('Hi On It', 1, 99, { type: 'maintenance', targetId: null });
    eng('Hi Too', 1, 99, { type: 'maintenance', targetId: null });
    const a = eng('Lo One', 1, 10, idle);
    const b = eng('Lo Two', 2, 20, idle);
    expect(helpers().map((h) => h.staffId)).toEqual([a.id, b.id]);
  });

  it('leaves burnt-out people off, unless nobody else can do the job', () => {
    const { eng, helpers } = team();
    const spent = eng('Bea Spent', 1, 99, idle, { mood: 'burnout' });
    eng('Bo Spent', 2, 99, idle, { mood: 'burnout' });
    const tired = eng('Cy Coasting', 3, 40, idle, { mood: 'coasting' });
    // One fit person is a list of one, and the burnt-out don't raise the bar they are held to.
    expect(helpers().map((h) => h.staffId)).toEqual([tired.id]);
    tired.mood = 'away';
    expect(helpers().map((h) => h.staffId)).toContain(spent.id);
    expect(helpers()).toHaveLength(2);
  });

  it('says how much later a project would ship without them, and when it would stop', () => {
    const { s, eng, helpers } = team();
    const two = project(s, 'j2');
    const alone = eng('Al One', 1, 90, project(s, 'j1'));
    const pair = eng('Pa Ir', 2, 90, two);
    eng('Mate On', 3, 90, two);
    const by = Object.fromEntries(helpers().map((h) => [h.staffId, h]));
    expect(by[alone.id]).toMatchObject({ stops: true, delay: null });
    expect(by[pair.id].stops).toBe(false);
    expect(by[pair.id].delay).toBeGreaterThan(0);
  });

  it('leaves the bots that take the offers standing when several causes need people and nobody can help', () => {
    for (const bot of ['follower', 'trusting']) {
      const { s, p } = team();
      p.health = 20;
      cover(s, { support: 0.1, upkeep: 0.2 });
      s.candidates = [];
      addStaff(s, 'designer', 'mid', { assignment: idle, founder: true });
      const alone = productCauses(s, p.id).filter((c) => c.fix === 'staff');
      expect(alone.map((c) => c.helpers.length)).toEqual([0, 0]);
      expect(() => botTurn(bot, s)).not.toThrow();
    }
  });

  it('stays valid through whole games of every kind of start', () => {
    for (const startEra of [undefined, 'preinternet', 'agents']) {
      runBot('recklessHumans', 3, 300, { founding: { startEra }, onWeek: (s) => {
        if (s.week % 13) return;
        for (const p of s.products) {
          const out = productCauses(s, p.id);
          assertFinite(out);
          expect(out.length).toBeLessThanOrEqual(3);
          if (!p.killed) expect(out.map((c) => c.key).sort()).toEqual([...new Set(out.map((c) => c.key))].sort());
          for (const h of out.flatMap((c) => c.helpers)) expect(s.staff.some((x) => x.id === h.staffId && x.mood !== 'away')).toBe(true);
        }
      } });
    }
  });
});
