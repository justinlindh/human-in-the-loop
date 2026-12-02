import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';

const DUMP = resolve(__dirname, '../../blender/checks/dump.mjs');
const tmp = mkdtempSync(join(toolTmp(), 'dump-sweep-row-full-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// A moment the replay never reaches is found only by playing the whole mock through, which is slow
// on a loaded machine: it runs with the full suite, not the fast one, under an explicit 300 s limit.
describe('dump.mjs --sweep-row, a moment the replay never reaches', () => {
  it('exits 1 for a moment this checkout never plays, as a report from other code can name', async () => {
    const report = join(tmp, 'older.json');
    writeFileSync(report, JSON.stringify({
      mode: 'fast',
      windows: [{ state: 'mock:floor', why: 'mock' }, { state: 'mock:floor', why: 'moments', played: ['resignation_letter', 'no_such_moment'] }],
      violations: [],
    }));
    const r = await spawnAsync(process.execPath, [DUMP, '--out', join(tmp, 'out'), '--sweep-row', report, 'moment:no_such_moment'], { timeout: 300000 });
    expect(r.status, r.stderr).toBe(1);
    expect(r.stderr).toContain('played through without reaching moment:no_such_moment');
  }, 300000);
});
