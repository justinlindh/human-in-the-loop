// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, dispatch, audienceFit, tick } from '../sim/index.js';
import { B } from '../sim/balance.js';
import { buildPanel } from './panels/build.js';
import { marketingPanel } from './panels/marketing.js';
import { askLabel, brandHeld, buildLine, campaignLine, campaignNow, fitCard, missLine, toldLines, verdictLine } from './audience.js';

const was = B.audience.enabled;
beforeEach(() => { B.audience.enabled = true; });
afterEach(() => { B.audience.enabled = was; document.body.replaceChildren(); });

const game = () => createGame({ seed: 3 });
function ctxFor(s) {
  return {
    getState: () => s, act: vi.fn((a) => dispatch(s, a)), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), close: vi.fn(),
  };
}
const text = (el) => el.textContent;
function open(build, ctx) {
  const panel = build(ctx);
  document.body.append(panel.el);
  panel.update(ctx.getState(), true);
  return panel.el;
}

describe('the words', () => {
  it('says how each audience took it', () => {
    expect(verdictLine('fans', 3)).toBe('Fans love it: 3 of 3');
    expect(verdictLine('everybody', 2)).toBe('Everybody likes it: 2 of 3');
    expect(verdictLine('everybody', 0)).toBe('Everybody shrugs it off: 0 of 3');
    expect(verdictLine('companies', 1)).toBe('Companies shrug: 1 of 3');
  });
  it('names each ask', () => {
    expect(askLabel({ key: 'kind', want: 'everyday' })).toBe('Everyday app');
    expect(askLabel({ key: 'strength', stat: 'novelty', need: 14 })).toBe('New ideas 14%');
    expect(askLabel({ key: 'approach' }, undefined)).toBe('Approach');
  });
  it('says what became of the campaign', () => {
    expect(campaignLine({ name: 'Paid Ads', campaign: 'noCash', cost: 5000 })).toMatch(/^Paid Ads \(\$5,000\) didn\u2019t run: not enough cash\. Nothing charged\.$/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3 }, false)).toBe('Paid Ads ran at launch, free. All 3 asks met, so it brought all it can.');
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 1 })).toBe('Paid Ads is bringing hype (sign-ups) and brand (your name), free. 1 of 3 asks met, so it brings 50% of what it could.');
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 5000, met: 2, brought: { hype: 12.2, brand: 3.6 } })).toMatch(/brings 79% of what it could\. So far \+12 hype, \+4 brand\.$/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3, brought: { brand: 30.6 } }, false)).toMatch(/It brought \+31 brand\.$/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3, brought: { brand: 0.4 } }, false, 40)).toMatch(/It brought no brand\.$/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3, brought: { brand: 0.2, hype: 12.4 } }, false, 99)).toMatch(/It brought \+12 hype\. Your brand was already full\.$/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3, brought: { brand: 0, hype: 0 } }, false, 100)).toMatch(/all it can\. Your brand was already full\.$/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3, brought: { brand: 22.2, hype: 19 } }, false, 40)).toMatch(/It brought \+19 hype, \+22 brand\.$/);
    // It names only what the campaign is bringing that week: hype stops early, and poor health holds the brand back.
    const at = (weeks, health) => {
      const s = { campaigns: [{ audience: 'fans', productId: 'p1', strength: 1, weeksLeft: B.audience.brandWeeks - weeks }] };
      return campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0, met: 3 }, campaignNow(s, { id: 'p1', health }));
    };
    expect(at(B.audience.hypeWeeks - 1, 90)).toMatch(/^Paid Ads is bringing hype \(sign-ups\) and brand \(your name\), free\./);
    expect(at(B.audience.hypeWeeks + 4, 90)).toMatch(/^Paid Ads is bringing brand \(your name\), free\./);
    expect(at(B.audience.hypeWeeks + 4, 10)).toBe('Paid Ads is still running, free. 3 of 3 asks met, but poor health stops it bringing anything.');
    expect(campaignLine({ name: 'Paid Ads', campaign: 'update', cost: 0 })).toMatch(/smaller and free/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0 })).toMatch(/is bringing hype .* and brand .*, free\./);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 5000 }, false)).toMatch(/^Paid Ads ran at launch\. Paid \$5/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'update', cost: 0 }, false)).toMatch(/ran again after the update/);
  });
  it('says whether a missed ask can still change, and what the product has', () => {
    const asks = [{ key: 'kind', want: 'everyday', met: false }, { key: 'approach', met: true }, { key: 'strength', stat: 'polish', need: 27, have: 22, met: false }];
    expect(missLine(asks)).toBe('More polish in the next update raises it.');
    expect(missLine([asks[0], asks[1]])).toBe('Everyday app can\u2019t change.');
    expect(missLine([asks[0], { key: 'approach', met: false }], null, 'freemium')).toBe('Everyday app and Freemium can\u2019t change.');
    const first = [{ key: 'kind', want: 'first', met: false }];
    expect(missLine(first, 'Inboxify')).toBe('Not the only one of its kind while you also sell Inboxify.');
    expect(missLine(first)).toBe('The next update counts it as the only one of its kind you sell.');
    expect(missLine(asks.map((a) => ({ ...a, met: true })))).toBe('');
    const card = fitCard({ audience: 'everybody', angle: 'freemium', audienceFit: { met: 1, asks, name: 'Paid Ads', campaign: 'ran', cost: 5000 } });
    expect(card.querySelector('.asks').textContent).toContain('Polish 22%, needs 27%');
    expect(card.textContent.match(/27%/g)).toHaveLength(1);
  });
  it('tells how an update went', () => {
    const asks = (kind, polish, have) => [{ key: 'kind', want: 'first', met: kind }, { key: 'approach', met: true }, { key: 'strength', stat: 'polish', need: 27, have, met: polish }];
    const fit = (met, a) => ({ met, asks: a, name: 'Paid Ads', campaign: 'update', cost: 0 });
    const s = { products: [{ id: 'p2', name: 'Inboxify', category: 'email', killed: false }] };
    const said = (now, prev) => toldLines(s, { id: 'p1', category: 'email', audience: 'everybody', audienceFit: now }, prev);
    expect(said(fit(3, asks(true, true, 28)), fit(2, asks(true, false, 22))))
      .toEqual({ changed: true, lines: ['Everybody loves it now: 3 of 3, was 2', 'Polish made it: 28%, needs 27%'] });
    expect(said(fit(2, asks(true, false, 24)), fit(3, asks(true, true, 28))).lines)
      .toEqual(['Everybody likes it now: 2 of 3, was 3', 'Polish fell to 24%, needs 27%']);
    expect(said(fit(2, asks(false, true, 28)), fit(3, asks(true, true, 28))).lines[1]).toBe('You also sell Inboxify now');
    expect(said(fit(2, asks(true, false, 22)), fit(2, asks(true, false, 21))))
      .toEqual({ changed: false, lines: ['Everybody likes it: 2 of 3', 'Still short: Polish 22%, needs 27%'] });
    expect(said(fit(2, asks(false, true, 28)), fit(2, asks(true, false, 22))))
      .toEqual({ changed: true, lines: ['Everybody likes it: 2 of 3', 'Won Polish, lost only one of its kind'] });
    expect(said(fit(3, asks(true, true, 28)), null).lines).toEqual(['Everybody loves it: 3 of 3', 'Paid Ads runs again, free']);
  });
  it('puts the third ask on one line for the build card', () => {
    const fit = (have, met) => ({ asks: [{}, {}, { stat: 'polish', need: 27, have, met }] });
    expect(buildLine('everybody', fit(21, false))).toBe('For Everybody: 0 of 3, Polish 21%, needs 27%');
    expect(buildLine('everybody', fit(null, null))).toBe('For Everybody: 0 of 3, needs Polish 27%');
    expect(buildLine('everybody', fit(30, true))).toBe('For Everybody: 1 of 3, Polish met');
  });
  it('shows no card for a product nobody has counted', () => {
    expect(fitCard({ audience: 'fans', audienceFit: null })).toBeNull();
  });
});

describe('a launch campaign for a product that keeps breaking', () => {
  // A real launch, a week into its campaign: the form's own starter pick, then the game's weeks.
  const running = (health) => {
    const s = game();
    s.products.length = 0;
    const el = open(buildPanel, ctxFor(s));
    [...el.querySelectorAll('.whotiles button')].find((b) => /Fans/.test(b.textContent)).click();
    [...el.querySelectorAll('button')].find((b) => /Start building/.test(b.textContent)).click();
    for (let week = 0; week < 60 && !s.products.length; week++) {
      if (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 });
      tick(s);
    }
    tick(s);
    const product = s.products[0];
    product.health = health;
    document.body.replaceChildren();
    return { s, product };
  };
  it('says so only while it holds the name back', () => {
    const fine = running(90);
    expect(brandHeld(fine.s, fine.product)).toBe('');
    const half = running(40);
    expect(brandHeld(half.s, half.product)).toMatch(/^[A-Z].* builds your name at only 50%\. (Biggest problem: .+|Too many problems)\.$/);
    expect(brandHeld(half.s, { ...half.product, health: 59.9 })).toContain('at only 99%');
    expect(brandHeld(half.s, { ...half.product, health: 20.1 })).toContain('at only 1%');
    const none = running(10);
    expect(brandHeld(none.s, none.product)).toContain('isn\u2019t building your name');
    expect(text(open(marketingPanel, ctxFor(none.s)))).toContain('isn\u2019t building your name');
  });
});

describe('the new product form', () => {
  const start = (el) => [...el.querySelectorAll('button')].find((b) => /Start building/.test(b.textContent));

  it('holds Start until somebody is picked, and sends the pick', () => {
    const s = game();
    s.products.length = 0;
    const ctx = ctxFor(s);
    const el = open(buildPanel, ctx);
    // The starter pair comes with everybody picked; a pick of the player's own replaces it.
    const fans = [...el.querySelectorAll('.whotiles button')].find((b) => /Fans/.test(b.textContent));
    fans.click();
    start(el).click();
    expect(ctx.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'startProject', audience: 'fans' }));
    expect(s.projects.at(-1).audience).toBe('fans');
    const card = el.querySelector('.card.proj .fitbuild');
    expect(card.dataset.audience).toBe('fans');
    expect(text(card)).toContain(`needs ${audienceFit(s, s.projects.at(-1), 'fans').asks[2].need}%`);
  });

  it('pictures on each kind and approach tile who likes it, and says when a kind is in nobody\u2019s list', () => {
    const s = game();
    s.products.length = 0;
    s.market.unlockedCategories = ['notes', 'crm', 'analytics'];
    s.market.unlockedAngles = ['boxed', 'freemium'];
    const el = open(buildPanel, ctxFor(s));
    const tiles = (group) => Object.fromEntries([...el.querySelectorAll(`[data-options="${group}"] .hud-tile`)]
      .map((b) => [b.querySelector('b').textContent, [...b.querySelectorAll('[data-liked]')].map((m) => m.dataset.liked)]));
    // With nothing on sale, fans like every kind: it would be the only one of its kind.
    expect(tiles('category')).toEqual({ Notes: ['everybody', 'fans'], CRM: ['fans', 'companies'], Analytics: ['fans'] });
    expect(Object.values(tiles('angle'))).toEqual([['everybody', 'fans', 'companies'], ['everybody']]);
    const analytics = () => [...el.querySelectorAll('[data-options="category"] .hud-tile')].find((b) => /Analytics/.test(b.textContent));
    expect(analytics().getAttribute('aria-label')).toMatch(/, liked by Fans$/);
    analytics().click();
    expect(el.querySelector('.hud-nolist').textContent).toBe('Analytics is neither an everyday app nor one for work.');
  });

  it('takes the campaign out of the cash left, and warns before the start when it is short', () => {
    const s = game();
    const el = open(buildPanel, ctxFor(s));
    [...el.querySelectorAll('.whotiles button')].find((b) => /Fans/.test(b.textContent)).click();
    const warning = () => [...el.querySelectorAll('.hud-warning')].find((w) => /^Not enough cash yet for /.test(w.textContent));
    expect(warning()).toBeUndefined();
    const short = open(buildPanel, ctxFor({ ...game(), cash: 1 }));
    [...short.querySelectorAll('.whotiles button')].find((b) => /Fans/.test(b.textContent)).click();
    const said = [...short.querySelectorAll('.hud-warning')].find((w) => /^Not enough cash yet for /.test(w.textContent));
    expect(said.hidden).toBe(false);
    const after = [...short.querySelectorAll('.hud-figures > span')].find((f) => /^Cash after/.test(f.textContent)).querySelector('b');
    expect(after.textContent).toMatch(/^-/);
    expect(after.className).toContain('bad-t');
  });

  it('repeats the agreed price on the project card, and says when the cash is short of it', () => {
    const s = game();
    const ctx = ctxFor(s);
    s.projects.push({ id: 'j9', kind: 'new', name: 'Inboxer', category: s.products[0]?.category ?? 'email', angle: 'freemium', audience: 'fans', audienceCost: 11100, progress: 1, pointsNeeded: 100, stats: {} });
    s.cash = 500000;
    const el = open((c) => buildPanel(c, { projectId: 'j9' }), ctx);
    const line = el.querySelector('.card.proj .fitads');
    expect(line.textContent).toMatch(/^.+ at launch: \$11\.1K$/);
    expect(line.textContent).not.toContain('Ads at launch');
  });

  it('shows none of it while the rule is off', () => {
    B.audience.enabled = false;
    const el = open(buildPanel, ctxFor(game()));
    expect(el.querySelector('.hud-slot-who, .whotiles')).toBeNull();
    expect(el.querySelector('.hud-adlabel, .fitads')).toBeNull();
  });
});

describe('the marketing panel', () => {
  it('keeps the brand and what is running, and no small campaigns', () => {
    const s = game();
    s.campaigns.push({ id: 'c1', channel: null, audience: 'companies', name: 'Trade Show Booth', productId: null, projectId: null, weeksLeft: 4, strength: 1 });
    const el = open(marketingPanel, ctxFor(s));
    expect(text(el)).toContain('for Companies');
    expect(text(el)).toContain('4 weeks left');
    expect(text(el)).not.toContain('Paid Ads');
    expect(el.querySelector('.card.chan')).toBeNull();
  });
  it('shows one line a product, the newest three, and the rest behind a button', () => {
    const s = game();
    const run = (id, productId, weeksLeft) => s.campaigns.push({ id, channel: null, audience: 'fans', name: 'Trade Show Booth', productId, projectId: null, weeksLeft, strength: 1 });
    for (let i = 1; i <= 5; i++) s.products.push({ id: `p${i}`, name: `App ${i}`, version: 1, score: 5, hype: 0, killed: false });
    for (let i = 1; i <= 5; i++) run(`c${i}`, `p${i}`, 4);
    run('c6', 'p5', 7);
    const el = open(marketingPanel, ctxFor(s));
    const lines = () => [...el.querySelectorAll('.fitrunning')].map((r) => text(r));
    expect(lines()).toHaveLength(3);
    expect(lines()[0]).toContain('App 5 \u00b7 Trade Show Booth for Fans, and 1 more');
    expect(lines()[0]).toContain('7 weeks left');
    const more = el.querySelector('.fitall');
    expect(text(more)).toBe('Show 2 more');
    more.click();
    expect(lines()).toHaveLength(5);
    expect(text(el.querySelector('.fitall'))).toBe('Show fewer');
  });
});
