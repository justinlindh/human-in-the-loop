import { describe, expect, it } from 'vitest';
import { PAGE_LOAD_TIMEOUT, allowSlowLoads } from '../../scripts/lib/gl.js';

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
