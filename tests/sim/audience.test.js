import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AUDIENCES, audienceFit, audienceCampaign, advice, dispatch, fillInProduct, productAppeal, productCauses, tick } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { makeCtx } from '../../src/sim/registry.js';
import { marketingSystem, weeklyHype } from '../../src/sim/marketing.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { launchMoonshot } from '../../src/sim/moonshot.js';
import { runBot } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { ANGLES } from '../../src/data/angles.js';
import { PATHS } from '../../src/data/paths.js';
import { UNLOCKS } from '../../src/data/unlocks.js';
import { game, classicGame, addProduct, addStaff, expectFail, paceOffHere, snapshot } from './helpers.js';

const A = B.audience;
const { enabled } = A;
beforeEach(() => { A.enabled = true; });
afterEach(() => { A.enabled = enabled; });

const start = (s, over = {}) => dispatch(s, { type: 'startProject', kind: 'new', name: 'Jotly', category: 'notes', angle: 'freemium', model: null, size: 'small', ...over });
// Finishes a project this week with the given work in it, and returns what was launched and the event.
function finish(s, project, stats = { features: 40, polish: 40, reliability: 10, novelty: 10 }) {
  Object.assign(project.stats, stats);
  project.progress = project.pointsNeeded;
  const ctx = makeCtx(s);
  projectsSystem(ctx);
  const event = ctx.events.find((e) => e.type === 'launch');
  return { event, product: s.products.find((p) => p.id === event?.productId), events: ctx.events };
}
const launch = (s, over, stats) => { expect(start(s, over).ok).toBe(true); return finish(s, s.projects.at(-1), stats); };
const update = (s, product, stats) => {
  expect(dispatch(s, { type: 'startProject', kind: 'update', productId: product.id }).ok).toBe(true);
  return finish(s, s.projects.at(-1), stats);
};
const market = (s, n = 1) => { const events = []; for (let i = 0; i < n; i++) { const c = makeCtx(s); marketingSystem(c); events.push(...c.events); s.week++; } return events; };
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};
const met = (fit) => Object.fromEntries(fit.asks.map((a) => [a.key, a.met]));

describe('issue #3131: what each audience asks for', () => {
  it('lists the three audiences in the order the form shows them', () => expect(AUDIENCES).toEqual(['everybody', 'fans', 'companies']));

  it('knows a kind and an approach for every audience', () => {
    const s = game();
    const kinds = (audience) => Object.keys(CATEGORIES).filter((category) => met(audienceFit(s, { category }, audience)).kind);
    const ways = (audience) => Object.keys(ANGLES).filter((angle) => met(audienceFit(s, { angle }, audience)).approach);
    expect(kinds('everybody')).toEqual(['notes', 'email', 'pm', 'design', 'video']);
    expect(kinds('companies')).toEqual(['support', 'crm', 'hr', 'recruiting', 'accounting', 'legal', 'security']);
    expect(ways('everybody').sort()).toEqual(['boxed', 'freemium', 'mobile', 'summarizer', 'voice']);
    expect(ways('fans').sort()).toEqual(['agent', 'api', 'boxed', 'copilot', 'native']);
    expect(ways('companies').sort()).toEqual(['boxed', 'onprem', 'vertical', 'web', 'workflow']);
  });

  it('returns the three asks in order, with the strength in whole percents rounded down', () => {
    const s = game();
    const fit = audienceFit(s, { category: 'notes', angle: 'web', stats: { features: 60, polish: 26.9, reliability: 13.1, novelty: 0 } }, 'everybody');
    expect(fit).toEqual({ met: 1, asks: [
      { key: 'kind', want: 'everyday', met: true }, { key: 'approach', met: false },
      { key: 'strength', stat: 'polish', have: 26, need: 27, met: false },
    ] });
    expect(audienceFit(s, { stats: { features: 73, polish: 27, reliability: 0, novelty: 0 } }, 'everybody').asks[2]).toMatchObject({ have: 27, met: true });
  });

  it('says null for what is not known yet', () => {
    const s = game();
    expect(audienceFit(s, {}, 'fans')).toEqual({ met: 0, asks: [
      { key: 'kind', want: 'first', met: null }, { key: 'approach', met: null }, { key: 'strength', stat: 'novelty', have: null, need: 14, met: null },
    ] });
    start(s, { audience: 'fans' });
    expect(audienceFit(s, s.projects.at(-1), 'fans').asks[2].met).toBe(null);
    expect(audienceFit(s, s.projects.at(-1), null)).toBe(null);
  });

  it('counts a kind as the first only while no other product of it is on sale', () => {
    const s = game();
    const first = (target) => met(audienceFit(s, target, 'fans')).kind;
    expect(first({ category: 'email' })).toBe(true);
    const p = addProduct(s, { category: 'email' });
    expect(first({ category: 'email' })).toBe(false);
    expect(first(p)).toBe(true);
    dispatch(s, { type: 'startProject', kind: 'update', productId: p.id });
    expect(first(s.projects.at(-1))).toBe(true);
    p.killed = true;
    expect(first({ category: 'email' })).toBe(true);
  });
});

describe('the campaign', () => {
  it('costs a week of income but never less than the minimum, under the period\'s own name', () => {
    const s = game();
    const p = addProduct(s);
    expect(audienceCampaign(s, 'everybody')).toEqual({ name: 'Paid Ads', cost: 5000, hypeWeeks: 6, brandWeeks: 26, hype: 50, brand: 19 });
    p.mrr = 520000;
    expect(audienceCampaign(s, 'fans')).toMatchObject({ name: 'Community Chat Server', cost: 120000, hype: 35, brand: 26 });
    expect(audienceCampaign(s, 'companies')).toMatchObject({ name: 'Conference Booth', hype: 20, brand: 31 });
    const names = (era) => { s.era.id = era; return AUDIENCES.map((a) => audienceCampaign(s, a).name); };
    expect(names('preinternet')).toEqual(['Magazine Adverts', 'User Group', 'Software Trade Show']);
    expect(names('dotcom')).toEqual(['Banner Ads', 'Message Board', 'Trade Show Booth']);
    expect(names('web2')).toEqual(['Search Ads', 'Community Forum', 'Web Conference']);
  });

  it('counts an update as its product with the update in it, and as it launches', () => {
    paceOffHere();
    const s = game();
    const p = addProduct(s, { stats: { features: 100, polish: 0, reliability: 0, novelty: 0 } });
    dispatch(s, { type: 'startProject', kind: 'update', productId: p.id });
    const j = s.projects[0];
    expect(j.audience).toBe(null);
    expect(audienceFit(s, j, 'everybody').asks[2]).toMatchObject({ have: 0, met: false });
    j.stats.polish = 20;
    const seen = audienceFit(s, j, 'everybody').asks;
    expect(seen[2].have).toBe(25);
    p.audience = 'everybody';
    finish(s, j, {});
    expect(p.audienceFit.asks).toEqual(seen);
  });

  it('is free at full strength for a new product nobody was asked about', () => {
    const s = game();
    s.cash = 1e6;
    start(s);
    const cash = s.cash;
    const { product } = finish(s, s.projects[0]);
    expect(product).toMatchObject({ audience: 'everybody', audienceFit: { met: 3, campaign: 'ran', cost: 0 } });
    expect(s.cash).toBe(cash);
    expect(s.campaigns[0].strength).toBe(1.4);
  });

  it('runs at launch, is paid then, and the product says how it went', () => {
    const s = classicGame();
    s.market.unlockedAngles.push('freemium');
    s.cash = 100000;
    expect(start(s, { audience: 'everybody' }).ok).toBe(true);
    const cash = s.cash;
    const { product } = finish(s, s.projects[0]);
    expect(product).toMatchObject({ audience: 'everybody', audienceFit: { met: 3, campaign: 'ran', name: 'Paid Ads', cost: 5000 } });
    expect(product.audienceFit.asks).toHaveLength(3);
    expect(s.cash).toBe(cash - 5000);
    expect(s.campaigns).toEqual([expect.objectContaining({ channel: null, audience: 'everybody', name: 'Paid Ads', productId: product.id, projectId: null, weeksLeft: 26 })]);
  });

  it('without the cash does not run, and the product still sells by its fit', () => {
    const s = game();
    start(s, { audience: 'everybody' });
    s.cash = 4999;
    const { product } = finish(s, s.projects[0]);
    expect(product.audienceFit).toMatchObject({ campaign: 'noCash', cost: 5000, met: 3 });
    expect(s.cash).toBe(4999);
    expect(s.campaigns).toEqual([]);
    expect(product.audienceFit.met).toBe(3);
  });

  it('brings its hype over 6 weeks and its brand over 26, times how well it fits', () => {
    const s = game();
    s.cash = 1e6;
    const { product } = launch(s, { audience: 'everybody' });
    const team = B.campaignTeam.base;
    const plain = structuredClone(s);
    plain.campaigns = [];
    const gain = () => { const [a, b] = [s, plain].map((x) => ({ hype: x.products[0].hype, brand: x.brand })); return { hype: a.hype - b.hype, brand: a.brand - b.brand }; };
    expect(weeklyHype(s)[product.id]).toBeCloseTo(50 / 6 * 1.4 * team, 6);
    market(s); market(plain);
    expect(gain().hype).toBeCloseTo(50 / 6 * 1.4 * team * (1 - B.hypeDecay), 6);
    expect(gain().brand).toBeCloseTo(19 / 26 * 1.4 * team * (1 - B.brandDecayRate), 6);
    market(s, 5);
    expect(weeklyHype(s)[product.id]).toBe(0);
    expect(s.campaigns).toHaveLength(1);
    market(s, 20);
    expect(s.campaigns).toEqual([]);
  });

  it('does not take the marketers off the product they push', () => {
    const s = game();
    s.cash = 1e6;
    const { product } = launch(s, { audience: 'everybody' });
    addStaff(s, 'marketer', 'mid', { traits: [], assignment: { type: 'marketing', targetId: null } });
    // Past its weeks of hype the campaign only builds brand, so what is left is the marketers' own push.
    s.campaigns[0].weeksLeft = 10;
    const withCampaign = weeklyHype(s)[product.id];
    s.campaigns = [];
    expect(withCampaign).toBeGreaterThan(0);
    expect(withCampaign).toBe(weeklyHype(s)[product.id]);
  });

  it('ends quietly when its product is sunset', () => {
    const s = game();
    s.cash = 1e6;
    const { product } = launch(s, { audience: 'fans' });
    dispatch(s, { type: 'killProduct', productId: product.id });
    expect(market(s).filter((e) => e.type === 'toast' && e.text.includes('stopped'))).toEqual([]);
    expect(s.campaigns).toEqual([]);
  });

  it('an update repeats it for free at a fifth and counts the asks again', () => {
    const s = game();
    s.cash = 1e6;
    const { product } = launch(s, { audience: 'everybody' }, { features: 90, polish: 0, reliability: 10, novelty: 0 });
    expect(product.audienceFit.met).toBe(2);
    s.campaigns = [];
    const cash = s.cash;
    update(s, product, { features: 0, polish: 90, reliability: 0, novelty: 0 });
    expect(product).toMatchObject({ audience: 'everybody', audienceFit: { met: 3, campaign: 'update', cost: 0 } });
    expect(s.cash).toBe(cash);
    expect(s.campaigns).toHaveLength(1);
    expect(weeklyHype(s)[product.id]).toBeCloseTo(0.2 * 50 / 6 * 1.4 * B.campaignTeam.base, 6);
  });
});

describe('the agreed price', () => {
  // Starts a product with the company earning one amount and launches it with the company earning another.
  const agreed = (before, after, cash = 1e6) => {
    const s = game();
    s.cash = 1e6;
    const other = addProduct(s, { category: 'email', mrr: before });
    const price = audienceCampaign(s, 'everybody').cost;
    expect(start(s, { audience: 'everybody' }).ok).toBe(true);
    const project = s.projects[0];
    expect(project.audienceCost).toBe(price);
    other.mrr = after;
    expect(audienceCampaign(s, 'everybody').cost).not.toBe(price);
    s.cash = cash;
    return { s, price, product: finish(s, project).product };
  };

  it('is what the launch charges, however much the company earns by then', () => {
    for (const [before, after, price] of [[0, 520000, 5000], [520000, 0, 120000]]) {
      const run = agreed(before, after);
      expect(run.price).toBe(price);
      expect(run.product.audienceFit).toMatchObject({ campaign: 'ran', cost: price });
      expect(run.s.cash).toBe(1e6 - price);
    }
  });

  it('decides whether the cash is there, and stands on the product when it is not', () => {
    expect(agreed(0, 520000, 5000).product.audienceFit).toMatchObject({ campaign: 'ran', cost: 5000 });
    const short = agreed(520000, 0, 119999);
    expect(short.product.audienceFit).toMatchObject({ campaign: 'noCash', cost: 120000 });
    expect(short.s.cash).toBe(119999);
  });

  it('is null without an audience, on other kinds of project and while the switch is off', () => {
    const s = game();
    s.cash = 1e6;
    const p = addProduct(s, { audience: 'fans' });
    start(s);
    for (const a of [{ kind: 'update', productId: p.id }, { kind: 'refactor' }]) expect(dispatch(s, { type: 'startProject', ...a }).ok).toBe(true);
    A.enabled = false;
    start(s, { audience: 'fans' });
    expect(s.projects.map((j) => j.audienceCost)).toEqual([null, null, null, null]);
  });

  it('survives a save, and is null, so free, in a save without it', () => {
    const s = game();
    s.cash = 1e6;
    start(s, { audience: 'fans' });
    const loaded = () => { const storage = memory(); saveGame(s, storage); return loadGame(storage).state; };
    expect(loaded().projects[0].audienceCost).toBe(5000);
    delete s.projects[0].audienceCost;
    const old = loaded();
    expect(old.projects[0].audienceCost).toBe(null);
    const { cash } = old;
    expect(finish(old, old.projects[0]).product.audienceFit).toMatchObject({ campaign: 'ran', cost: 0 });
    expect(old.cash).toBe(cash);
  });
});

describe('the launch event', () => {
  it('carries the fit from before an update, and null when no release had counted one', () => {
    const s = game();
    s.cash = 1e6;
    const first = launch(s, { audience: 'everybody' }, { features: 90, polish: 0, reliability: 10, novelty: 0 });
    expect(first.event.prevAudienceFit).toBe(null);
    const before = structuredClone(first.product.audienceFit);
    const { event, product } = update(s, first.product, { features: 0, polish: 90, reliability: 0, novelty: 0 });
    expect(event.prevAudienceFit).toEqual(before);
    expect([event.prevAudienceFit.met, product.audienceFit.met]).toEqual([2, 3]);
    const uncounted = addProduct(s, { category: 'crm' });
    expect(update(s, uncounted).event.prevAudienceFit).toBe(null);
  });
});

describe('starting a product and the big campaigns', () => {
  it('takes one of the three audiences, stores null without one, and refuses any other', () => {
    const s = game();
    s.cash = 1e6;
    expectFail(expect, dispatch, s, { type: 'startProject', kind: 'new', name: 'Jotly', category: 'notes', angle: 'web', size: 'small', audience: 'robots' }, 'No such audience');
    start(s, { audience: 'companies' });
    start(s);
    expect(s.projects.map((j) => j.audience)).toEqual(['companies', null]);
  });

  it('leaves only the three big campaigns, for a product', () => {
    const s = game();
    const p = addProduct(s);
    start(s, { audience: 'fans' });
    s.cash = 1e8;
    s.officeStage = 2;
    s.era = { id: 'consolidation', since: 0 };
    const run = (over) => ({ type: 'runCampaign', channel: 'documentary', ...over });
    expectFail(expect, dispatch, s, run({ channel: 'launch', productId: p.id }), 'That runs by itself at launch now');
    expectFail(expect, dispatch, s, run({ channel: 'skywriting', productId: p.id }), 'Unknown channel');
    expectFail(expect, dispatch, s, run({ projectId: s.projects[0].id }), 'Pick a product');
    expect(dispatch(s, run({ productId: p.id })).ok).toBe(true);
    expect(s.campaigns[0]).toMatchObject({ channel: 'documentary', audience: null, name: null, strength: null });
  });

  it('fills in everybody for a starter product and leaves the others to the player', () => {
    const s = classicGame();
    expect(fillInProduct(s)).toMatchObject({ why: 'starter', audience: 'everybody' });
    s.stats.launches = 1;
    s.discoveredCombos = { 'pm:web': 1 };
    expect(fillInProduct(s)).toMatchObject({ why: 'known', audience: null });
  });
});

describe('what the fit does to a product', () => {
  it('multiplies its appeal, and one without a fit sells as before', () => {
    const s = game();
    const p = addProduct(s);
    const plain = productAppeal(s, { ...p, audienceFit: null });
    expect([0, 1, 2, 3].map((n) => Number((productAppeal(s, { ...p, audienceFit: { met: n, asks: [] } }) / plain).toFixed(6)))).toEqual([0.8, 0.93, 1.05, 1.15]);
  });

  it('a weak fit is listed as a cause, with an update as the fix only when it can help', () => {
    const cause = (strength, otherGone = false) => {
      const s = game();
      Object.assign(s, { week: 60, cash: 500000, staff: [], rival: null });
      for (const fn of ['support', 'ops', 'engineering']) s.automation[fn] = { ...s.automation[fn], level: 1 };
      addProduct(s, { model: 'claudius' }).id = 'other';
      const p = addProduct(s, { model: 'claudius', customers: 200, audience: 'fans', angle: strength ? 'web' : 'copilot',
        stats: { features: 100, polish: 100, reliability: 100, novelty: strength ? 100 : 0 } });
      p.audienceFit = audienceFit(s, p, 'fans');
      expect(p.audienceFit.met).toBe(1);
      s.products[0].killed = otherGone;
      Object.assign(s.market.categories.email, { clones: 0, incumbentStrength: 200 });
      return productCauses(s, p.id).find((c) => c.key === 'audience');
    };
    expect(cause(false)).toMatchObject({ label: 'Not what fans want', detail: 'Meets 1 of their 3 asks', fix: 'update' });
    expect(cause(true)).toMatchObject({ label: 'Not what fans want', fix: null });
    expect(cause(true, true)).toMatchObject({ label: 'Not what fans want', fix: 'update' });
  });
});

describe('products without an audience', () => {
  it('get the one that fits best at their next release, the first of the three on a tie', () => {
    const s = game();
    s.cash = 1e6;
    const crm = addProduct(s, { category: 'crm', angle: 'web', model: null });
    expect(crm.audience ?? null).toBe(null);
    update(s, crm, { features: 0, polish: 0, reliability: 100, novelty: 0 });
    expect(crm).toMatchObject({ audience: 'companies', audienceFit: { met: 3 } });
    s.market.unlockedCategories.push('analytics');
    const tie = launch(s, { category: 'analytics', angle: 'web' }, { features: 100, polish: 0, reliability: 0, novelty: 0 }).product;
    expect(tie.audienceFit.met).toBe(1);
    expect(tie.audience).toBe('fans');
  });

  it('a won moonshot sells as before until its first update', () => {
    const s = game();
    launchMoonshot(makeCtx(s), { name: 'Moonbase' });
    expect(s.products.at(-1)).toMatchObject({ audience: null, audienceFit: null });
  });

  it('an older save loads with nobody picked, and its campaigns play out', () => {
    const s = game();
    s.cash = 1e6;
    const p = addProduct(s);
    A.enabled = false;
    dispatch(s, { type: 'runCampaign', channel: 'content', productId: p.id });
    start(s);
    dispatch(s, { type: 'runCampaign', channel: 'launch', projectId: s.projects[0].id });
    A.enabled = true;
    for (const x of [...s.products, ...s.projects, ...s.campaigns]) for (const k of ['audience', 'audienceFit', 'name', 'strength']) if (x !== p && !(k === 'name' && x.kind)) delete x[k];
    const storage = memory();
    saveGame(s, storage);
    const { state } = loadGame(storage);
    expect(state.products[0]).toMatchObject({ audience: null, audienceFit: null });
    expect(state.projects[0].audience).toBe(null);
    expect(state.campaigns).toEqual([expect.objectContaining({ channel: 'content', audience: null, name: null, strength: null }), expect.objectContaining({ channel: 'launch' })]);
    market(state, 2);
    expect(state.products[0].hype).toBeGreaterThan(0);
    const banked = state.projects[0].bankedHype;
    expect(banked).toBeGreaterThan(0);
    expect(finish(state, state.projects[0]).product.hype).toBeCloseTo(banked, 6);
  });
});

describe('words', () => {
  it('the advisors offer an update with its free campaign instead of a campaign', () => {
    const s = game();
    s.week = 60;
    const big = addProduct(s, { name: 'Bigly', mrr: 9000 });
    addProduct(s, { name: 'Smally', mrr: 100, category: 'notes' });
    const options = () => advice(s).flatMap((a) => a.options);
    const texts = () => options().map((o) => o.text);
    s.cash = 100;
    expect(texts().join('|')).not.toContain('Run a campaign');
    const offer = options().find((o) => o.text.startsWith('Ship an update for'));
    expect(offer).toMatchObject({ text: 'Ship an update for Bigly, its campaign is free', target: { panel: 'build', arg: big.id } });
    dispatch(s, { type: 'startProject', kind: 'update', productId: big.id });
    expect(texts().join('|')).not.toContain('Ship an update for Bigly');
  });

  it('Marketing and the two marketing paths say that campaigns come with a launch', () => {
    const texts = () => [UNLOCKS.find((u) => u.key === 'marketing').explainer, PATHS.growth_lead.desc, PATHS.brand_lead.desc];
    const on = texts();
    for (const t of on) expect(t.toLowerCase()).toContain('launch');
    A.enabled = false;
    expect(texts()).toEqual([expect.stringContaining('Campaigns build hype'), 'Campaigns and posts generate more hype.', 'Campaigns build more brand.']);
  });
});

describe('the switch', () => {
  it('off, a launch has no audience, starts no campaign and sells as before', () => {
    A.enabled = false;
    const s = game();
    s.cash = 1e6;
    const { product } = launch(s, { audience: 'fans' });
    expect(product).toMatchObject({ audience: null, audienceFit: null });
    expect(s.campaigns).toEqual([]);
  });

  it('on, whole games stay finite, repeat exactly, and the bots pick for every product', () => {
    for (const bot of ['balanced', 'sensible', 'follower']) {
      const a = runBot(bot, 5, 160), b = runBot(bot, 5, 160);
      expect(snapshot(a.state)).toBe(snapshot(b.state));
      const own = a.state.products.filter((p) => p.reviews?.length);
      expect(own.length).toBeGreaterThan(0);
      for (const p of own) { expect(AUDIENCES).toContain(p.audience); expect(p.audienceFit.met).toBeGreaterThanOrEqual(0); }
      expect(JSON.stringify(a.state)).not.toMatch(/:null,"strength":null,"weeksLeft":null/);
      expect(() => tick(a.state)).not.toThrow();
    }
  });
});
