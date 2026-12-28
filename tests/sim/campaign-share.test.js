import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { campaignBrandShare, dispatch, tick } from '../../src/sim/index.js';
import { campaignWeek, releaseToAudience } from '../../src/sim/audience.js';
import { marketingSystem } from '../../src/sim/marketing.js';
import { makeCtx } from '../../src/sim/registry.js';
import { game, addProduct, addStaff, snapshot } from './helpers.js';

const { enabled } = B.audience;
beforeEach(() => { B.audience.enabled = true; });
afterEach(() => { B.audience.enabled = enabled; });

const week = (s) => { s.pendingDecision = null; s.cash = 1e8; const was = s.week; tick(s); expect(s.week).toBe(was + 1); };

// Starts a project the way a player does and plays the week in which it is finished.
function release(s, action) {
  expect(dispatch(s, { type: 'startProject', ...action }).ok).toBe(true);
  const j = s.projects.at(-1);
  Object.assign(j.stats, { features: 40, polish: 40, reliability: 10, novelty: 10 });
  j.progress = j.pointsNeeded;
  week(s);
  expect(s.projects).not.toContain(j);
}

// A company in the week after it launched its first product.
function launched(health) {
  const s = game(1);
  s.cash = 1e8;
  addStaff(s, 'engineer', 'mid');
  release(s, { kind: 'new', name: 'Jotly', category: 'notes', angle: 'web', model: null, size: 'small' });
  const p = s.products.at(-1);
  p.health = health;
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

  it('is null without a campaign, and for one bought by hand', () => {
    const { s, p } = launched(40);
    s.campaigns = s.campaigns.map((c) => ({ ...c, channel: 'documentary', audience: null }));
    expect(campaignBrandShare(s, p)).toBe(null);
    s.campaigns = [];
    expect(campaignBrandShare(s, p)).toBe(null);
  });

  it('is there in every week the launch campaign brings brand, and in no other', () => {
    const { s, p } = launched(90);
    const [launch] = s.campaigns;
    let weeks = 0;
    for (let i = 0; i < 40; i++) {
      const brings = s.campaigns.some((c) => c.id === launch.id && campaignWeek(c, p).brand > 0);
      expect(campaignBrandShare(s, p) !== null, `week ${i + 1} after the launch`).toBe(brings);
      weeks += brings;
      week(s);
    }
    expect(weeks).toBe(B.audience.brandWeeks - 1);
  });

  it('goes by the launch campaign when an update brings another, and is null for the update\'s alone', () => {
    const { s, p } = launched(90);
    week(s);
    release(s, { kind: 'update', productId: p.id });
    expect(s.campaigns.filter((c) => c.audience)).toHaveLength(2);
    p.health = 40;
    expect(campaignBrandShare(s, p)).toBe(0.5);
    s.campaigns = s.campaigns.slice(-1);
    expect(campaignBrandShare(s, p)).toBe(null);
  });
});

describe('what a launch campaign has brought', () => {
  // The brand and hype a game has more of after this week than the same game without these campaigns, before they fade.
  const worth = (s, p, ids) => {
    const without = structuredClone(s);
    without.campaigns = without.campaigns.filter((c) => !ids.includes(c.id));
    const now = structuredClone(s);
    for (const x of [without, now]) marketingSystem(makeCtx(x));
    const hype = (x) => x.products.find((q) => q.id === p.id).hype / (1 - B.hypeDecay);
    return { brand: (now.brand - without.brand) / (1 - B.brandDecayRate), hype: hype(now) - hype(without) };
  };

  it('adds up what the company really gained, by the product\'s health, and stays when it ends', () => {
    const { s, p } = launched(90);
    expect(p.audienceFit.brought).toEqual({ brand: expect.any(Number), hype: expect.any(Number) });
    const [{ id }] = s.campaigns;
    for (const [health, share] of [[90, 1], [40, 0.5], [10, 0]]) {
      p.health = health;
      const before = { ...p.audienceFit.brought };
      const real = worth(s, p, [id]);
      marketingSystem(makeCtx(s));
      expect(p.audienceFit.brought.brand - before.brand).toBeCloseTo(real.brand, 6);
      expect(p.audienceFit.brought.hype - before.hype).toBeCloseTo(real.hype, 6);
      expect(real.brand > 0.01).toBe(share > 0);
    }
    for (let i = 0; i < 40; i++) week(s);
    expect(s.campaigns).toEqual([]);
    const { brought } = p.audienceFit;
    const kept = { ...brought };
    expect(kept.brand).toBeGreaterThan(0);
    week(s);
    expect(p.audienceFit.brought).toEqual(kept);
  });

  it('counts nothing that didn\'t fit under 100', () => {
    const { s, p } = launched(90);
    const before = { ...p.audienceFit.brought };
    Object.assign(s, { brand: 100 });
    p.hype = 100;
    marketingSystem(makeCtx(s));
    expect(p.audienceFit.brought).toEqual(before);
  });

  it('starts again with an update\'s own campaign, and the one before stays in the record', () => {
    const { s, p } = launched(90);
    week(s);
    const launch = { ...p.audienceFit.brought };
    release(s, { kind: 'update', productId: p.id });
    const { brought } = p.audienceFit;
    expect(brought.hype).toBeGreaterThan(0);
    expect(brought.hype).toBeLessThan(launch.hype);
    expect(p.release.before.audienceFit.brought.hype).toBeGreaterThanOrEqual(launch.hype);
    const old = p.release.before.audienceFit.brought.hype;
    week(s);
    expect(p.release.before.audienceFit.brought.hype).toBe(old);
  });

  it('is null when the cash was short and no campaign ran', () => {
    const s = game(1);
    const p = addProduct(s, { audience: 'fans', launchedWeek: s.week });
    s.cash = 10;
    releaseToAudience(s, p, { first: true, price: 5000 });
    expect(p.audienceFit).toMatchObject({ campaign: 'noCash', brought: null });
    marketingSystem(makeCtx(s));
    expect(p.audienceFit.brought).toBe(null);
  });
});
