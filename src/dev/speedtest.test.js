import { describe, expect, it } from 'vitest';
import { reportText, runs, summarize } from './speedtest.js';

describe('speed test', () => {
  it('runs every scene at Low before any at High', () => {
    expect(runs().map((r) => r.quality)).toEqual(['low', 'low', 'low', 'high', 'high', 'high']);
  });

  it('summarizes frame times', () => {
    const s = summarize([...Array(19).fill(20), 120]);
    expect(s).toMatchObject({ frames: 20, typical: 20, slow: 120 });
    expect(s.fps).toBeCloseTo(40);
    expect(summarize([])).toBeNull();
  });

  it('writes a report with timings and a note for a run that failed', () => {
    const text = reportText({
      version: 'v1', chip: 'Some GPU', screen: '390x844', window: '390x700', ratio: 3, refresh: 60,
      results: [
        { scene: 'garage', quality: 'low', stats: { typical: 16.7, slow: 33.4, fps: 55 }, drawnAt: '780x1400' },
        { scene: 'hq', quality: 'high', error: 'did not start' },
      ],
    });
    expect(text).toContain('Graphics: Some GPU');
    expect(text).toContain('Garage, Low:');
    expect(text).toContain('55 frames a second; frame 16.7 ms, slow 33.4 ms; drawn at 780x1400');
    expect(text).toContain('HQ, High:');
    expect(text).toContain('did not start');
  });
});
