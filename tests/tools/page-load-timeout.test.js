import { describe, expect, it } from 'vitest';
import { PAGE_LOAD_TIMEOUT, allowSlowLoads, retryStuckLoad } from '../../scripts/lib/gl.js';

const timeout = () => Object.assign(new Error('page.goto: Timeout 90000ms exceeded.'), { name: 'TimeoutError' });
const request = (url, errorText) => ({ url: () => url, failure: () => errorText && { errorText } });
// A page whose goto plays `loads` in turn, each with the page's event listeners to emit on.
const stubPage = (...loads) => {
  const on = {};
  const page = { calls: 0, on: (name, f) => { on[name] = f; }, goto: async () => loads[page.calls++](on) };
  return page;
};

describe('retryStuckLoad', () => {
  it('names the open and failed requests, then loads once more', async () => {
    const said = [];
    const page = retryStuckLoad(stubPage((on) => {
      for (const url of ['/done', '/stuck']) { on.done = request(url); on.request(on.done); if (url === '/done') on.requestfinished(on.done); }
      const gone = request('/gone', 'net::ERR_ABORTED');
      on.request(gone);
      on.requestfailed(gone);
      throw timeout();
    }, () => 'loaded'), (s) => said.push(s));
    expect(await page.goto('/game')).toBe('loaded');
    expect(said[0]).toContain('page load timed out: /game; 1 request(s) still open, 1 failed');
    expect(said[0]).toMatch(/open \d+ s: \/stuck/);
    expect(said[0]).toContain('failed: /gone (net::ERR_ABORTED)');
    expect(said[0]).not.toContain('/done');
    expect(said[1]).toBe('loading /game once more');
  });

  it('fails on a second timeout, reporting that load alone', async () => {
    const said = [];
    const page = retryStuckLoad(stubPage((on) => { on.request(request('/first')); throw timeout(); }, () => { throw timeout(); }), (s) => said.push(s));
    await expect(page.goto('/game')).rejects.toThrow('Timeout');
    expect(page.calls).toBe(2);
    expect(said.at(-1)).toContain('0 request(s) still open');
  });

  it('leaves any other failure alone', async () => {
    const said = [];
    const page = retryStuckLoad(stubPage(() => { throw new Error('net::ERR_CONNECTION_REFUSED'); }), (s) => said.push(s));
    await expect(page.goto('/game')).rejects.toThrow('REFUSED');
    expect(page.calls).toBe(1);
    expect(said).toEqual([]);
  });
});

const target = () => ({ limit: null, setDefaultNavigationTimeout(ms) { this.limit = ms; } });

describe('allowSlowLoads', () => {
  it('gives pages and contexts the longer load limit, passing their options on', async () => {
    const seen = [];
    const browser = {
      newPage: async (o) => { seen.push(o); return target(); },
      newContext: async (o) => { seen.push(o); return target(); },
    };
    allowSlowLoads(browser);
    expect((await browser.newPage({ a: 1 })).limit).toBe(PAGE_LOAD_TIMEOUT);
    expect((await browser.newContext({ b: 2 })).limit).toBe(PAGE_LOAD_TIMEOUT);
    expect(seen).toEqual([{ a: 1 }, { b: 2 }]);
    expect(PAGE_LOAD_TIMEOUT).toBeGreaterThan(30000);
  });
});
