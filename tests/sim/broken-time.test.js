import { describe, it, expect } from 'vitest';
import { brokenTime, choiceEffects, dispatch } from '../../src/sim/index.js';
import { newInventory } from '../../src/sim/boxed.js';
import { uptimeAt } from '../../src/sim/products.js';
import { adjacencyPreview, failingHours } from '../../src/sim/office.js';
import { PROMPTS } from '../../src/data/prompts.js';
import { MAIL_TEMPLATES } from '../../src/data/mail.js';
import { POSTS } from '../../src/data/posts.js';
import { RESEARCH } from '../../src/data/research.js';
import { PERIOD_COPY } from '../../src/data/period-content.js';
import { ITEMS } from '../../src/data/items.js';
import { game, addProduct, addStaff } from './helpers.js';

// The health at which a product is broken for this many hours a week.
const healthFor = (s, hours) => 100 * (1 - hours / 168 / (1 - uptimeAt(s, 0)));

describe('brokenTime: how often a product fails, in words (#2612)', () => {
  const s = game(1);
  const online = addProduct(s, { name: 'DealDesk' });
  const boxed = addProduct(s, { name: 'Ledgerly', boxed: newInventory() });
  const at = (p, hours) => brokenTime(s, p, healthFor(s, hours));

  it('counts whole days from one day a week up, and a half day rounds down', () => {
    expect(at(online, 72)).toEqual({ days: 3, amount: '3 days', often: '3 days a week', words: 'broken 3 days a week' });
    expect(at(online, 84).days).toBe(3);
    expect(at(online, 61).days).toBe(3);
    expect(at(online, 60).days).toBe(2);
    expect(at(online, 30).words).toBe('broken 1 day a week');
  });

  it('counts hours below one day, and 24 of them are a day', () => {
    expect(at(online, 8)).toEqual({ days: 0, amount: '8 hours', often: '8 hours a week', words: 'broken 8 hours a week' });
    expect(at(online, 1.2).words).toBe('broken 1 hour a week');
    expect(at(online, 23.6)).toMatchObject({ days: 1, words: 'broken 1 day a week' });
  });

  it('says never under an hour a week', () => {
    expect(at(online, 0.9)).toEqual({ days: 0, amount: 'never', often: 'never', words: 'never broken' });
    expect(at(online, 0).words).toBe('never broken');
  });

  it('says a boxed product crashes, and counts no hours', () => {
    expect(at(boxed, 72)).toEqual({ days: 3, amount: '3 days', often: '3 days a week', words: 'crashes 3 days a week' });
    expect(at(boxed, 8)).toEqual({ days: 0, amount: 'now and then', often: 'now and then', words: 'crashes now and then' });
    expect(at(boxed, 0)).toEqual({ days: 0, amount: 'never', often: 'never', words: 'never crashes' });
  });

  it('reads the product\'s own health unless given another', () => {
    online.health = healthFor(s, 72);
    expect(brokenTime(s, online).days).toBe(3);
    expect(brokenTime(s, online, 100).words).toBe('never broken');
  });
});

describe('the words around it', () => {
  it('a choice says a product breaks less often, with no number', () => {
    const s = game(1);
    const senior = addStaff(s, 'engineer', 'senior');
    const product = addProduct(s, { health: 60 });
    const t = PROMPTS.find((x) => x.options.some((o) => o.productEffects?.health));
    const i = t.options.findIndex((o) => o.productEffects?.health);
    const prompt = { id: 'cp1', kind: t.id, options: t.options, resolved: null };
    s.chatPrompts = [prompt];
    s.flags.promptCtx = { cp1: { kind: t.id, posterId: senior.id, productId: product.id } };
    const part = () => choiceEffects(s, prompt)[i].find((p) => p.key === 'health');
    expect(part()).toMatchObject({ label: 'Breaks less often', amount: null, unit: null, vague: false, direction: 'up', good: true, whoIds: [product.id] });
    product.health = 100;
    expect(part()).toMatchObject({ label: 'Already never breaks', amount: null, unit: null, vague: false, direction: 'up', good: null });
  });

  it('a mailed patch says it crashes less only when it does', () => {
    const s = game(1);
    s.cash = 100000;
    const p = addProduct(s, { name: 'Ledgerly', health: 30, baseHealth: 80, version: 1, boxed: { ...newInventory(), installed: 300, patchedVersion: 1 } });
    const toast = () => dispatch(s, { type: 'mailPatch', productId: p.id }).events.find((e) => e.type === 'toast').text;
    expect(toast()).toMatch(/^Ledgerly: patches mailed to 300 installations for \$\d+\. It crashes less now\.$/);
    p.version = 2;
    expect(toast()).toMatch(/ Installed copies are now on version 2\.$/);
  });

  it('server racks say how many more hours a failing product works', () => {
    expect([0.03, 0.06, 0.1, 0.01].map(failingHours)).toEqual([5, 10, 17, 2].map((n) => `A failing product works up to ${n} more hours a week`));
    expect(failingHours(-0.03)).toBe('A failing product works up to 5 fewer hours a week');
    expect(failingHours(0.004)).toBe('A failing product works up to 1 more hour a week');
    const s = game(1);
    s.office.placed = [];
    expect(adjacencyPreview(s, { itemId: 'server_rack', x: 0, y: 0 }).text).toContain(failingHours(ITEMS.server_rack.effects[0].uptimeFloor));
  });

  it('no choice, letter, post, research or period text says health or uptime', () => {
    const texts = [];
    const walk = (x, key) => {
      if (typeof x === 'string') { if (['hint', 'desc', 'label', 'name'].includes(key)) texts.push(x); }
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, Array.isArray(x) ? key : k);
    };
    for (const data of [PROMPTS, MAIL_TEMPLATES, POSTS, RESEARCH, PERIOD_COPY]) walk(data);
    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter((t) => /\bhealth\b|\buptime\b/i.test(t))).toEqual([]);
  });
});
