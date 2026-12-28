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

// How a 1990 company does in the dot-com chapter: points is how many points less often it reaches Web 2.0 than a
// dot-com founding (below 0, more often), medianLowest the median of each company's lowest cash in the chapter.
// Pooled over 600 seeds, since one 200-seed set swings the gap too widely to pin it.
function handoff(bot) {
  const SEEDS = 600;
  let survivors = 0;
  let dotcomSurvivors = 0;
  const lowest = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    let cash = Infinity;
    const run = runBot(bot, seed, B.preinternet.weeks + B.dotcom.weeks + 1, {
      founding: { startEra: 'preinternet' },
      onWeek: (s) => { if (s.week >= B.preinternet.weeks) cash = Math.min(cash, s.cash); },
    });
    // A company that failed before the chapter had nothing left.
    lowest.push(Number.isFinite(cash) ? cash : 0);
    const dotcom = runBot(bot, seed, B.dotcom.weeks + 1, { founding: { startEra: 'dotcom' } });
    assertFinite(run.state);
    assertFinite(dotcom.state);
    if (run.eras.web2 && !run.state.gameOver) survivors++;
    if (dotcom.eras.web2 && !dotcom.state.gameOver) dotcomSurvivors++;
  }
  return { points: ((dotcomSurvivors - survivors) / SEEDS) * 100, medianLowest: lowest.sort((a, b) => a - b)[SEEDS / 2] };
}

describe('pre-internet handoff through the dot-com chapter', () => {
  // A 1990 company brings its cash and its larger payroll into the dot-com chapter. The 1990 start must get no easier
  // than this, and the handoff must be no dead end. Nearly every 1990 company survives, so survival alone can't show the
  // start getting easier: maxLowest also limits the median of each company's lowest cash in the chapter.
  // scripts/release-remote.sh picks each case by the text "dot-com handoff, for <bot>".
  it.each([
    ['balanced', 'reaches Web 2.0 about as often as a dot-com founding: at most 3 points more often, at most 15 less', -3, 2300000],
    ['sensible', 'reaches Web 2.0 about as often as a dot-com founding: at most 1.5 points more often, at most 15 less', -1.5, null],
  ])('the dot-com handoff, for %s, %s', (bot, _why, low, maxLowest) => {
    const { points, medianLowest } = handoff(bot);
    expect(points).toBeGreaterThanOrEqual(low);
    expect(points).toBeLessThanOrEqual(15);
    if (maxLowest !== null) expect(medianLowest).toBeLessThanOrEqual(maxLowest);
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
    const { points, medianLowest } = handoff(bot);
    console.log(`calmer pace, ${bot}: ${points.toFixed(1)} points less often than a dot-com founding, median lowest cash ${Math.round(medianLowest)}`);
    expect(points).toBeGreaterThanOrEqual(low);
    expect(points).toBeLessThanOrEqual(high);
  }, 2400000);
});
