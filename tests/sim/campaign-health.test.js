import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { campaignBrandShare, tick } from '../../src/sim/index.js';
import { campaignBrand, marketingSystem } from '../../src/sim/marketing.js';
import { releaseToAudience } from '../../src/sim/audience.js';
import { makeCtx } from '../../src/sim/registry.js';
import { game, addProduct, snapshot } from './helpers.js';

// A company with one product launched this week, and its launch campaign.
function launched(health) {
  const s = game(1);
  s.week = 300;
  s.brand = 40;
  const p = addProduct(s, { model: null, angle: 'web', health, hype: 0, audience: 'fans', launchedWeek: s.week });
  releaseToAudience(s, p, { first: true });
  s.campaigns[0].weeksLeft--;   // the launch week's own marketing step
  return { s, p };
}
const brandWeek = (s, health) => {
  const c = structuredClone(s);
  c.products[0].health = health;
  marketingSystem(makeCtx(c));
  return { brand: c.brand, hype: c.products[0].hype };
};

describe('a launch campaign builds the company\'s name as far as the product works', () => {
  it('brings no brand at health 20 or below, all of it from 60, and a straight line between', () => {
    const { s } = launched(90);
    const none = brandWeek({ ...s, campaigns: [] }, 90).brand;
    const added = (health) => brandWeek(s, health).brand - none;
    const full = added(100);
    expect(full).toBeGreaterThan(0.2);
    expect(added(60)).toBeCloseTo(full, 6);
    expect(added(40)).toBeCloseTo(full / 2, 6);
    expect(added(30)).toBeCloseTo(full / 4, 6);
    expect(added(20)).toBeCloseTo(0, 6);
    expect(added(3)).toBeCloseTo(0, 6);
  });

  it('counts the same for what a marketer would bring', () => {
    const { s, p } = launched(90);
    const at = (health) => { p.health = health; return campaignBrand(s); };
    const full = at(100);
    expect(full).toBeGreaterThan(0.2);
    expect(at(40)).toBeCloseTo(full / 2, 9);
    expect(at(10)).toBe(0);
  });

  it('leaves the hype, and campaigns bought by hand, as they are', () => {
    const { s, p } = launched(90);
    expect(brandWeek(s, 0).hype).toBeCloseTo(brandWeek(s, 100).hype, 9);
    s.campaigns = [{ id: 'c9', channel: 'documentary', audience: null, name: null, strength: null, productId: p.id, projectId: null, weeksLeft: 5 }];
    expect(brandWeek(s, 0).brand).toBeCloseTo(brandWeek(s, 100).brand, 9);
  });

  it('tells the screens which share it is building, and changes nothing', () => {
    const { s, p } = launched(90);
    const before = snapshot(s);
    expect(campaignBrandShare(s, p)).toBe(1);
    expect(snapshot(s)).toBe(before);
    p.health = 40;
    expect(campaignBrandShare(s, p)).toBe(0.5);
    p.health = 5;
    expect(campaignBrandShare(s, p)).toBe(0);
  });

  it('has no share without a launch campaign: none, an update\'s, one bought by hand, or one that is over', () => {
    const { s, p } = launched(40);
    const [launch] = s.campaigns;
    s.campaigns = [];
    expect(campaignBrandShare(s, p)).toBe(null);
    s.campaigns = [{ ...launch, channel: 'documentary', audience: null }];
    expect(campaignBrandShare(s, p)).toBe(null);
    s.week += 10;
    s.campaigns = [];
    releaseToAudience(s, p, { first: false });
    s.campaigns[0].weeksLeft--;
    expect(campaignBrandShare(s, p)).toBe(null);
    s.campaigns.unshift({ ...launch, weeksLeft: launch.weeksLeft - 10 });
    expect(campaignBrandShare(s, p)).toBe(0.5);
  });

  it('lasts as long as the brand does in a played game', () => {
    const { s, p } = launched(90);
    s.cash = 1e8;
    let weeks = 0;
    for (; campaignBrandShare(s, p) !== null && weeks < 60; weeks++) { s.pendingDecision = null; tick(s); }
    expect(weeks).toBe(B.audience.brandWeeks - 1);
  });
});
