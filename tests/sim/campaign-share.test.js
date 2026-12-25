import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { campaignBrandShare, dispatch, tick } from '../../src/sim/index.js';
import { campaignWeek } from '../../src/sim/audience.js';
import { game, addStaff, snapshot } from './helpers.js';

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
