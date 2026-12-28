import { describe, expect, it } from 'vitest';
import { releaseScore, scoreFell, statChanges } from './releaseStats.js';

const update = {
  score: 7.4, stats: { features: 101, polish: 175.6, reliability: 89, novelty: 40 },
  before: { score: 6.9, stats: { features: 100, polish: 136.4, reliability: 140, novelty: 40 } },
};

describe('what an update changed', () => {
  it('works the change out from the rounded points and bolds the biggest', () => {
    const rows = Object.fromEntries(statChanges(update).map((r) => [r.stat.id, r]));
    expect([rows.polish.was, rows.polish.now, rows.polish.diff, rows.polish.way]).toEqual([136, 176, 40, 'up']);
    expect([rows.reliability.diff, rows.reliability.way, rows.reliability.biggest]).toEqual([-51, 'down', true]);
    expect(rows.features.way).toBeNull();
    expect(rows.novelty.way).toBeNull();
  });
  it('writes the score before and after, and knows a fall', () => {
    expect(releaseScore(update)).toBe('6.9 \u2192 7.4');
    expect(scoreFell(update)).toBe(false);
    expect(scoreFell({ ...update, score: 6.2 })).toBe(true);
    expect(scoreFell({ ...update, score: 6.88 })).toBe(false);
  });
  it('shows a launch without a change', () => {
    const launch = { score: 8, stats: update.stats, before: null };
    expect(statChanges(launch).every((r) => r.was === null && !r.way && !r.biggest)).toBe(true);
    expect(scoreFell(launch)).toBe(false);
    expect(releaseScore(launch)).toBe('8.0');
  });
});
