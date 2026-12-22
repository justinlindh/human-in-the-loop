import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { distance, rank, words } from '../../scripts/tools/rank-related.mjs';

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

  it('cuts to the cap and refuses bad arguments', () => {
    const run = (args, input) => spawnSync(process.execPath, ['scripts/tools/rank-related.mjs', ...args], { input, encoding: 'utf8', timeout: 15000 });
    const ok = run(['--cap', '1', '--changed', 'scripts/pace-browser.js'], 'tests/sim/x.test.js\ntests/tools/pace-browser.test.js\n');
    expect(ok.status).toBe(0);
    expect(ok.stdout.trim()).toBe('tests/tools/pace-browser.test.js');
    for (const bad of [['--cap', '0', '--changed', 'x'], ['--changed', 'x'], ['--cap', '2']]) {
      expect(run(bad, '').status).toBe(2);
    }
  });
});
