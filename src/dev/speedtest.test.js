import { describe, expect, it } from 'vitest';
import { keepTiming, reportText, runs, summarize, timed } from './speedtest.js';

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

  it('times a slow device for longer, up to a limit', () => {
    expect(keepTiming(5000, 300)).toBe(true);
    expect(keepTiming(6000, 300)).toBe(false);
    expect(keepTiming(6000, 2)).toBe(true);
    expect(keepTiming(30000, 2)).toBe(false);
  });

  it('gives no figures from a handful of frames', () => {
    expect(timed([23499], '390x700')).toEqual({ error: 'too few frames to time (1)' });
    expect(timed(Array(10).fill(3000), '390x700').stats.frames).toBe(10);
  });

  it('writes a report with timings and a note for a run that failed', () => {
    const text = reportText({
      version: 'v1', chip: 'Some GPU', screen: '390x844', window: '390x700', ratio: 3, refresh: 60,
      results: [
        { scene: 'garage', quality: 'low', stats: { typical: 16.7, slow: 33.4, fps: 55, frames: 330 }, drawnAt: '780x1400' },
        { scene: 'hq', quality: 'high', error: 'did not start' },
      ],
    });
    expect(text).toContain('Graphics: Some GPU');
    expect(text).toContain('Garage, Low:');
    expect(text).toContain('55 frames a second; frame 16.7 ms, slow 33.4 ms; 330 frames drawn at 780x1400');
    expect(text).toContain('HQ, High:');
    expect(text).toContain('did not start');
  });
});
