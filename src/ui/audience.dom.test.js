// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, dispatch, audienceFit } from '../sim/index.js';
import { B } from '../sim/balance.js';
import { buildPanel } from './panels/build.js';
import { marketingPanel } from './panels/marketing.js';
import { askLabel, campaignLine, fitCard, verdictLine } from './audience.js';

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
    expect(campaignLine({ name: 'Paid Ads', campaign: 'noCash', cost: 5000 })).toMatch(/didn\u2019t run: it costs \$5/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'update', cost: 0 })).toMatch(/smaller and free/);
    expect(campaignLine({ name: 'Paid Ads', campaign: 'ran', cost: 0 })).toMatch(/running, free/);
  });
  it('shows no card for a product nobody has counted', () => {
    expect(fitCard({ audience: 'fans', audienceFit: null })).toBeNull();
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

  it('shows none of it while the rule is off', () => {
    B.audience.enabled = false;
    const el = open(buildPanel, ctxFor(game()));
    expect(el.querySelector('.hud-slot-who, .whotiles')).toBeNull();
    expect(text(el)).not.toContain('Ads at launch');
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
});
