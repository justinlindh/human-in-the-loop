import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { packsQuery, SEED_PLAY } from '../../blender/checks/sweep-plan.js';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const ROOT = resolve(__dirname, '../..');
const dir = makeTemp('sweep-packs-');
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const sweep = join(ROOT, 'blender/checks/sweep.mjs');
const run = (out, ...args) => spawnSync(process.execPath, [sweep, ...args, '--no-screen', '--out', join(dir, out)], { encoding: 'utf8', timeout: 90000, env: { ...process.env, HITL_NO_CHECK_CACHE: '1' } });
const report = (out) => JSON.parse(readFileSync(join(dir, out, 'report.json'), 'utf8'));

describe.concurrent('sweep --packs', () => {
  it('wants a list, and exits 2 before anything is played without one', () => {
    for (const [out, args] of [['bare', ['--packs']], ['flag', ['--packs', '--full']]]) {
      const r = run(out, '--mocks', 'none', '--seeds', 'none', ...args);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('--packs wants a comma list');
      expect(existsSync(join(dir, out))).toBe(false);
    }
  });

  // Only a checkout whose game code names its packs can tell a wrong one.
  it.skipIf(!existsSync(join(ROOT, 'src/render/packs.js')))('refuses a pack the game does not name, with exit 2 and the valid ones', () => {
    const r = run('bad', '--packs', 'incident_room,nosuchpack', '--mocks', 'none', '--seeds', 'none');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--packs has no "nosuchpack"');
    expect(r.stderr).toContain('incident_room');
    expect(existsSync(join(dir, 'bad'))).toBe(false);
  });

  it('writes the packs to the report, and a replay of that report plays them', () => {
    expect(run('first', '--packs', 'incident_room', '--mocks', 'none', '--seeds', 'none').status).toBe(0);
    expect(report('first').packs).toEqual(['incident_room']);
    const replay = join(dir, 'replay.json');
    writeFileSync(replay, JSON.stringify({ ...report('first'), violations: [{ key: 'overlap|a|b', check: 'overlap', a: 'a', b: 'b', value: 0, state: 'seed:1:w5', states: ['seed:1:w5'] }] }));
    const again = run('again', '--replay', replay);
    expect(again.status, again.stderr.slice(-400)).toBe(0);
    expect(report('again').packs).toEqual(['incident_room']);
    expect(report('again').windows.map((w) => w.state)).toEqual(['seed:1:w5']);
  }, 120000);

  // A browser scene is stepped without waiting, so its era models have to load with the rest (`eras`), or a
  // pack that wears them leaves the office unbuilt.
  it('asks a browser page for the packs and for the era models at the start', () => {
    expect(packsQuery(['throwback', 'incident_room'])).toBe('&packs=throwback,incident_room&eras');
    expect(packsQuery([])).toBe('&packs=&eras');
    expect(packsQuery(undefined)).toBe('');
  });

  it('leaves a run without it as it was', () => {
    expect(run('plain', '--mocks', 'none', '--seeds', 'none').status).toBe(0);
    expect(report('plain')).not.toHaveProperty('packs');
  });

  // In a process of its own, since the host keeps the game's modules for the life of one. The founding is read
  // as the scene opens, after the renderer's first sync and before the sampler runs.
  it('founds an engine scene with them as it opens, keeping the rest of the founding', () => {
    const script = join(dir, 'found.mjs');
    writeFileSync(script, `
const host = await import('${ROOT}/scripts/studio/sweep-host.mjs');
let game, opened;
Object.defineProperty(globalThis, '__HITL', { configurable: true, get: () => game, set: (g) => { game = g; opened = structuredClone(g.state.founding); } });
await host.hostSeed({ seed: 1, ...${JSON.stringify(SEED_PLAY.fast)}, only: [5], known: [], worst: {}, packs: ['incident_room', 'throwback'] });
console.log(JSON.stringify({ opened, after: game.state.founding }));
`);
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', cwd: ROOT, timeout: 90000 });
    expect(r.status, r.stderr.slice(-400)).toBe(0);
    const { opened, after } = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(opened.packs).toEqual(['incident_room', 'throwback']);
    expect(after).toEqual(opened);
    expect(opened.funding).toBeTruthy();
  }, 120000);
});
