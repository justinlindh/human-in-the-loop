import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { distance, pick, rank, words } from '../../scripts/tools/rank-related.mjs';
import { scannersOf } from '../../scripts/tools/spawned-tests.mjs';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

describe('rank-related', () => {
  it('measures import distance to the nearest changed file', () => {
    expect(distance('tests/tools/pace-browser.test.js', new Set(['tests/tools/pace-browser.test.js']))).toBe(0);
    expect(distance('tests/tools/pace-browser.test.js', new Set(['scripts/pace-browser.js']))).toBe(1);
    expect(distance('tests/tools/pace-browser.test.js', new Set(['no/such/file.js']))).toBe(Infinity);
  });

  it('puts the nearest first, then the shorter', () => {
    const durations = { 'tests/b.test.js': 5 };
    const order = rank(['tests/b.test.js', 'tests/c.test.js', 'tests/tools/pace-browser.test.js'],
      ['scripts/pace-browser.js'], { durations });
    // None of the others reaches the change; an unknown duration counts as 1 s.
    expect(order).toEqual(['tests/tools/pace-browser.test.js', 'tests/c.test.js', 'tests/b.test.js']);
  });

  it('puts the changed lane first, whichever folder it is', () => {
    const tests = ['src/ui/a.test.js', 'tests/sim/z.test.js', 'src/render/b.test.js', 'tests/tools/c.test.js'];
    const first = (file) => rank(tests, [file], { durations: {} })[0];
    for (const f of ['src/sim/balance.js', 'src/data/items.js', 'src/save/save.js']) expect(first(f)).toBe('tests/sim/z.test.js');
    expect(first('src/ui/hud.js')).toBe('src/ui/a.test.js');
    expect(first('src/render/office.js')).toBe('src/render/b.test.js');
    expect(first('blender/checks/sweep.mjs')).toBe('tests/tools/c.test.js');
  });

  it('takes the names to look for from the module and the keys on changed lines', () => {
    const diff = '--- a/src/sim/balance.js\n+++ b/src/sim/balance.js\n@@ -1 +1 @@\n-  incidentChance: 0.2,\n+  incidentChance: 0.3, // was: oldName = 1\n+const weeklyRent = a === b;';
    expect(words(['src/sim/balance.js', 'tests/sim/x.test.js'], diff)).toEqual(['balance', 'incidentChance', 'weeklyRent']);
  });

  it('prefers a test that names what changed', () => {
    const tests = ['tests/sim/actions.test.js', 'tests/sim/advisors.test.js', 'tests/sim/incidents.test.js'];
    expect(rank(tests, ['src/sim/incidents.js'], { durations: {} })[0]).toBe('tests/sim/incidents.test.js');
  });

  it('spreads equal tests rather than taking them by name', () => {
    const tests = Array.from({ length: 26 }, (_, i) => `tests/sim/${String.fromCharCode(97 + i)}.test.js`);
    const picked = rank(tests, ['src/sim/none.js'], { durations: {} }).slice(0, 8);
    expect(picked.sort()).not.toEqual(tests.slice(0, 8));
    expect(rank([...tests].reverse(), ['src/sim/none.js'], { durations: {} })).toEqual(rank(tests, ['src/sim/none.js'], { durations: {} }));
  });

  it('shares the places between the changed lanes', () => {
    const names = (dir) => Array.from({ length: 5 }, (_, i) => `${dir}/${i}.test.js`);
    const tests = [...names('tests/sim'), ...names('src/ui'), ...names('tests/tools')];
    const count = (list, dir) => list.filter((t) => t.startsWith(dir)).length;
    // Equal in everything but the lane, so only the sharing decides.
    const mixed = pick(tests, ['src/sim/none.js', 'src/ui/none.js'], { cap: 6, durations: {} });
    expect([count(mixed, 'tests/sim'), count(mixed, 'src/ui'), mixed.length]).toEqual([3, 3, 6]);
  });

  it('gives the extra places to other folders that reach the change, nearest first in each', () => {
    const root = makeTemp('rank-');
    const put = (path, text) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text); };
    put('src/sim/a.js', '');
    put('src/sim/b.js', "import './a.js';");
    for (const i of [1, 2, 3]) put(`tests/sim/${i}.test.js`, "import '../../src/sim/a.js';");
    put('src/ui/near.test.js', "import '../sim/a.js';");
    put('src/ui/far.test.js', "import '../sim/b.js';");
    put('src/render/far.test.js', "import '../sim/b.js';");
    put('src/audio/none.test.js', '');
    const tests = ['tests/sim/1.test.js', 'tests/sim/2.test.js', 'tests/sim/3.test.js', 'src/ui/far.test.js',
      'src/ui/near.test.js', 'src/render/far.test.js', 'src/audio/none.test.js'];
    const picked = pick(tests, ['src/sim/a.js'], { cap: 2, extra: 2, root, durations: {} });
    rmSync(root, { recursive: true });
    expect(picked.length).toBe(4);
    expect(picked.filter((t) => t.startsWith('tests/sim/')).length).toBe(2);
    expect(picked.slice(2).sort()).toEqual(['src/render/far.test.js', 'src/ui/near.test.js']);
  });

  it('keeps a test that scans the changed files in the pick, though it imports none of them', () => {
    const scan = 'tests/tools/tool-tmp.test.js';
    for (const f of ['tests/tools/x.test.js', 'scripts/tools/x.mjs', 'blender/checks/x.mjs']) expect(scannersOf([f])).toEqual([scan]);
    for (const f of ['src/sim/x.js', 'scripts/x.sh']) expect(scannersOf([f])).toEqual([]);
    const tests = [...Array.from({ length: 9 }, (_, i) => `tests/tools/${i}.test.js`), scan];
    expect(pick(tests, ['scripts/tools/none.mjs'], { cap: 2, durations: {} })[0]).toBe(scan);
  });

  it('cuts to the cap and refuses bad arguments', () => {
    const run = (args, input) => spawnSync(process.execPath, ['scripts/tools/rank-related.mjs', ...args], { input, encoding: 'utf8', timeout: 15000 });
    const ok = run(['--cap', '1', '--changed', 'scripts/pace-browser.js'], 'tests/sim/x.test.js\ntests/tools/pace-browser.test.js\n');
    expect(ok.status).toBe(0);
    expect(ok.stdout.trim()).toBe('tests/tools/pace-browser.test.js');
    for (const bad of [['--cap', '0', '--changed', 'x'], ['--changed', 'x'], ['--cap', '2'], ['--cap', '2', '--extra', '--changed', 'x']]) {
      expect(run(bad, '').status).toBe(2);
    }
  });
});
