import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { spawnAsync } from './spawn-async.js';

const ROOT = resolve(__dirname, '../..');
const tmp = mkdtempSync(join(toolTmp(), 'week-gate-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const run = (tool, ...args) => spawnAsync(process.execPath, [`blender/checks/${tool}`, ...args], { cwd: ROOT, timeout: 240000 });
const pose = (...args) => run('pose.mjs', '--scene', '--seed', '62', '--warm', '0', '--frames', '1', ...args);
const dump = (out, ...args) => run('dump.mjs', '--out', out, ...args);
// The week the game really ends at is the balance's business: it is read from the refusal.
const endedAt = (stderr, seed, asked) => Number(new RegExp(`seed ${seed} ends at week (\\d+) \\(\\w+\\), before week ${asked}; --accept-last-week stages week \\1 instead`).exec(stderr)?.[1]);

// No game lasts to week 5000, played by a bot or on first choices.
describe.concurrent('a week past the end of a seeded game', () => {
  it('pose --scene refuses it with exit 2 and measures nothing; --accept-last-week measures the end', async () => {
    const refused = await pose('--week', '5000');
    expect(refused.status, refused.stderr).toBe(2);
    const end = endedAt(refused.stderr, 62, 5000);
    expect(end, refused.stderr).toBeGreaterThan(0);
    expect(refused.stdout).not.toContain('POSE');
    const [taken, exact] = await Promise.all([pose('--week', '5000', '--accept-last-week'), pose('--week', String(end))]);
    expect(taken.status, taken.stderr).toBe(0);
    expect(taken.stderr).toContain(`pose: warning: seed 62 ends at week ${end}`);
    expect(taken.stdout).toContain('pose: scene,');
    // A game that ends on the asked week reached it.
    expect(exact.status, exact.stderr).toBe(0);
    expect(exact.stderr).not.toContain('ends at week');
  }, 250000);

  it('dump --bot none refuses it, drops an old dump.json, and records the week it staged when accepted', async () => {
    const out = join(tmp, 'none');
    mkdirSync(out);
    writeFileSync(join(out, 'dump.json'), '{}');
    const args = ['--seed', '62', '--week', '5000', '--bot', 'none'];
    const refused = await dump(out, ...args);
    expect(refused.status, refused.stderr).toBe(2);
    const end = endedAt(refused.stderr, 62, 5000);
    expect(end, refused.stderr).toBeGreaterThan(0);
    expect(existsSync(join(out, 'dump.json'))).toBe(false);
    const taken = await dump(out, ...args, '--accept-last-week');
    expect(taken.status, taken.stderr).toBe(0);
    expect(taken.stderr).toContain('dump: warning:');
    expect(JSON.parse(readFileSync(join(out, 'dump.json'), 'utf8')).scene.stagedWeek).toBe(end);
  }, 250000);

  it('dump with a bot playing refuses it too', async () => {
    const out = join(tmp, 'bot');
    const r = await dump(out, '--seed', '6', '--week', '5000');
    expect(r.status, r.stderr).toBe(2);
    expect(endedAt(r.stderr, 6, 5000), r.stderr).toBeGreaterThan(0);
    expect(existsSync(join(out, 'dump.json'))).toBe(false);
  }, 250000);

  it.each(['abc', '1.5', '-3', ''])('every tool refuses --week "%s" with exit 2', async (week) => {
    const rs = await Promise.all([
      pose('--week', week),
      dump(join(tmp, 'bad'), '--seed', '62', '--week', week),
      run('scene.mjs', '--out', join(tmp, 'bad.png'), '--seed', '62', '--week', week),
    ]);
    for (const r of rs) {
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toContain('--week wants a whole number');
    }
  }, 250000);
});
