import { execFileSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { loopEntries, measure } from './loop-seams.mjs';
import { loopSamples, smoothSeam } from './seam.js';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

const buffer = (data, sampleRate = 48000) => ({ length: data.length, sampleRate, numberOfChannels: 1, getChannelData: () => data });

describe('smoothSeam', () => {
  it('runs the end of a loop into its first sample', () => {
    const x = new Float32Array(48000).fill(0.2);
    x[0] = -0.1; x[1] = -0.09;
    smoothSeam(buffer(x), 0, x.length);
    expect(x[x.length - 1]).toBeCloseTo(-0.11, 5);
  });

  it('touches only the last few milliseconds', () => {
    const x = new Float32Array(48000).fill(0.2);
    x[0] = 0; x[1] = 0;
    smoothSeam(buffer(x), 0, x.length);
    expect(x[x.length - 145]).toBeCloseTo(0.2, 5);
    expect(x[x.length - 72]).toBeCloseTo(0.1, 2);
  });

  it('counts the loop points at the rate the browser decoded', () => {
    expect(loopSamples({ loopEnd: 48000 }, { sampleRate: 44100, length: 44100 }, 48000)).toEqual([0, 44100]);
  });
});

describe.skipIf(!hasFfmpeg)('every looping asset', () => {
  it('wraps without a step in both delivery formats', async () => {
    const jobs = loopEntries().flatMap((entry) => [['ogg', entry], ['m4a', entry]]);
    const fails = [];
    const worker = async () => {
      for (let job = jobs.pop(); job; job = jobs.pop()) {
        const r = await measure(job[1], job[0]);
        if (r.fails.length) fails.push(`${r.file}: ${r.fails.join('; ')}`);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    expect(fails).toEqual([]);
  }, 600000);
});
