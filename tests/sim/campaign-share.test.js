import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { campaignBrandShare, tick } from '../../src/sim/index.js';
import { releaseToAudience } from '../../src/sim/audience.js';
import { game, addProduct, snapshot } from './helpers.js';

const { enabled } = B.audience;
beforeEach(() => { B.audience.enabled = true; });
afterEach(() => { B.audience.enabled = enabled; });

// A company with one product launched this week, after the launch week's own marketing step.
function launched(health) {
  const s = game(1);
  s.week = 300;
  s.brand = 40;
  const p = addProduct(s, { model: null, angle: 'web', health, hype: 0, audience: 'fans', launchedWeek: s.week });
  releaseToAudience(s, p, { first: true });
  for (const c of s.campaigns) c.weeksLeft--;
  return { s, p };
}

describe('campaignBrandShare', () => {
  it('is 0 at health 20 or below, 1 from 60 and a straight line between, and changes nothing', () => {
    const { s, p } = launched(90);
    const before = snapshot(s);
    expect(campaignBrandShare(s, p)).toBe(1);
    expect(snapshot(s)).toBe(before);
    for (const [health, share] of [[100, 1], [60, 1], [40, 0.5], [30, 0.25], [20, 0], [5, 0]]) {
      p.health = health;
      expect(campaignBrandShare(s, p)).toBe(share);
    }
  });

  it('is null while campaigns are switched off', () => {
    B.audience.enabled = false;
    const { s, p } = launched(90);
    expect(campaignBrandShare(s, p)).toBe(null);
  });

  it('is null without a launch campaign: none, an update\'s, one bought by hand, or one that is over', () => {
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
