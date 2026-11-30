import { describe, it, expect } from 'vitest';
import { queuedMs, spawnAsync } from './spawn-async.js';

// The probe queues for a render lock before it opens its page: the limit covers the queue and a 360 s run.
const MS = queuedMs(360);

// Browser test: needs a render slot, so it runs with the full suite only.
describe('harness UUID streams', () => {
  it('gives no two scene materials the same UUID after the game stream is reseeded', async () => {
    const r = await spawnAsync(process.execPath, ['tests/tools/harness-uuid-probe.mjs'], { timeout: MS });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(out.errors).toEqual([]);
    expect(out.total).toBeGreaterThan(10);
    expect(out.clashes).toEqual([]);
  }, MS + 20000);
});
