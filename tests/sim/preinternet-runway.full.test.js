import { describe, it, expect } from 'vitest';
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

describe('pre-internet handoff through the dot-com chapter', () => {
  // A 1990 company brings its cash and its larger payroll into the dot-com chapter. That must leave it neither clearly
  // safer than a dot-com founding nor in a dead end. The lower bounds sit beyond seed noise. scripts/release-remote.sh
  // picks each case by the text "dot-com handoff, for <bot>".
  it.each([
    ['balanced', 'reaches Web 2.0 about as often as a dot-com founding: at most 3 points more often, at most 15 less', -3],
    ['sensible', 'reaches Web 2.0 about as often as a dot-com founding: at most 1.5 points more often, at most 15 less', -1.5],
  ])('the dot-com handoff, for %s, %s', (bot, _why, low) => {
    // Pooled over 600 seeds, since one 200-seed set swings this gap too widely to pin it.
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
    // Above 0, the 1990 companies fail more often; below 0, the dot-com foundings do.
    const points = ((dotcomSurvivors - survivors) / SEEDS) * 100;
    expect(points).toBeGreaterThanOrEqual(low);
    expect(points).toBeLessThanOrEqual(15);
  }, 2400000);
});
