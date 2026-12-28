import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runBot, STRATEGIES, assertFinite } from '../../src/sim/bots.js';
import { B } from '../../src/sim/balance.js';
import { FUNDING_IDS } from '../../src/data/funding.js';

describe.each(FUNDING_IDS)('pre-internet opening with %s funding', (funding) => {
  it.each(STRATEGIES)('%s survives the physical chapter in most seeds unless it automates everything', (bot) => {
    let survivors = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const run = runBot(bot, seed, B.preinternet.weeks + 1, { founding: { startEra: 'preinternet', funding } });
      assertFinite(run.state);
      if (run.weeks > B.preinternet.weeks && !run.state.gameOver) survivors++;
    }
    if (bot !== 'automateAll') expect(survivors).toBeGreaterThan(100);
  }, 300000);
});

// How many points less often a 1990 company reaches Web 2.0 than a dot-com founding. Pooled over 600 seeds, since
// one 200-seed set swings this shortfall too widely to pin it.
function shortfall(bot) {
  const SEEDS = 600;
  let survivors = 0;
  let dotcomSurvivors = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const run = runBot(bot, seed, B.preinternet.weeks + B.dotcom.weeks + 1, { founding: { startEra: 'preinternet' } });
    const dotcom = runBot(bot, seed, B.dotcom.weeks + 1, { founding: { startEra: 'dotcom' } });
    assertFinite(run.state);
    assertFinite(dotcom.state);
    if (run.eras.web2 && !run.state.gameOver) survivors++;
    if (dotcom.eras.web2 && !dotcom.state.gameOver) dotcomSurvivors++;
  }
  return ((dotcomSurvivors - survivors) / SEEDS) * 100;
}

describe('pre-internet handoff through the dot-com chapter', () => {
  // The harder dot-com chapter a 1990 company inherits costs average play some runway; careful play absorbs it, so
  // sensible only has to reach Web 2.0 no more often than a dot-com founding beyond seed noise (the paired
  // standard error is about 0.7 points).
  it.each([
    ['balanced', 'costs average play runway: reaches Web 2.0 1 to 15 points less often than a dot-com founding', 1],
    ['sensible', 'is absorbed by careful play: reaches Web 2.0 no more often than a dot-com founding beyond noise', -1.5],
  ])('the harder dot-com handoff, for %s, %s', (bot, _why, low) => {
    // A larger payroll makes the inherited dot-com chapter harder without making it a dead end.
    const points = shortfall(bot);
    expect(points).toBeGreaterThanOrEqual(low);
    expect(points).toBeLessThanOrEqual(15);
  }, 2400000);
});

describe('pre-internet handoff at the calmer pace', () => {
  beforeEach(() => { B.pace.enabled = true; });
  afterEach(() => { B.pace.enabled = false; });

  // The limits sit four standard errors either side of the shortfall over these seeds.
  it.each([
    ['balanced', 'costs average play some runway', 2, 10.5],
    ['sensible', 'leaves careful play close to even', -0.5, 3.5],
  ])('the harder dot-com handoff with %s: %s', (bot, _why, low, high) => {
    const points = shortfall(bot);
    console.log(`calmer pace, ${bot}: ${points.toFixed(1)} points less often than a dot-com founding`);
    expect(points).toBeGreaterThanOrEqual(low);
    expect(points).toBeLessThanOrEqual(high);
  }, 2400000);
});
