import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { unknownMocks } from '../../blender/checks/sweep-plan.js';
import { MOCK_SCENARIOS } from '../../src/dev/mockSim.js';
import { ERA_IDS } from '../../src/data/eras.js';
import { EARLY_ORDER } from '../../src/data/early-eras.js';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const sweep = new URL('../../blender/checks/sweep.mjs', import.meta.url).pathname;
const dir = makeTemp('sweep-mocks-');
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const run = (mocks) => spawnSync(process.execPath, [sweep, '--mocks', mocks, '--seeds', 'none', '--no-screen', '--out', join(dir, 'out')], { encoding: 'utf8', timeout: 60000 });

describe('sweep --mocks', () => {
  it('names only the entries that are no scenario, or no scenario and era', () => {
    const names = ['floor', 'floor@web2', 'flor', 'floor@web3', 'floor@', 'floor@web2@agents', '@agents'];
    expect(unknownMocks(names, ['floor'], ['web2', 'agents'])).toEqual(['flor', 'floor@web3', 'floor@', 'floor@web2@agents', '@agents']);
  });

  it('knows every mock the sweep plays by default', () => {
    const names = ['garage', 'floor', 'hq', 'incident', 'night', 'ending', 'garage@preinternet', 'floor@dotcom', 'floor@web2', 'floor@agents'];
    expect(unknownMocks(names, MOCK_SCENARIOS, [...EARLY_ORDER, ...ERA_IDS])).toEqual([]);
  });

  it('refuses an unknown mock or era with exit 2 and the valid names, before any scene is played', () => {
    const r = run('floor,nosuchmock,floor@nosuchera');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--mocks has no "nosuchmock", "floor@nosuchera"');
    expect(r.stderr).toContain(`scenarios: ${MOCK_SCENARIOS.join(', ')}`);
    expect(r.stderr).toContain(`eras: ${[...EARLY_ORDER, ...ERA_IDS].join(', ')}`);
    expect(r.stdout).toBe('');
    expect(existsSync(join(dir, 'out'))).toBe(false);
  });
});
