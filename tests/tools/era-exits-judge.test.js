import { spawnSync } from 'node:child_process';
import { rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { BOTS, CELLS, SEEDS, STARTS, partLine, partOf, total } from '../sim/era-exits-judge.mjs';

const N = 7;
const lines = (i, exits = () => 20) => CELLS.map((c) => partLine({ i, n: N }, c, exits(c, i), partOf(`${i}/${N}`).seeds.length));
const all = (exits) => Array.from({ length: N }, (_, k) => lines(k + 1, exits)).flat();

describe('the era exit test split over machines', () => {
  it('deals every seed to exactly one part', () => {
    const dealt = Array.from({ length: N }, (_, k) => partOf(`${k + 1}/${N}`).seeds);
    expect(dealt.flat().sort((a, b) => a - b)).toEqual(SEEDS);
    expect(Math.max(...dealt.map((s) => s.length)) - Math.min(...dealt.map((s) => s.length))).toBeLessThanOrEqual(1);
    expect(() => partOf('8/7')).toThrow('names no part');
  });

  it('adds every start and bot up from all the parts', () => {
    const { exits } = total(all((c, i) => i).join('\n'));
    expect(Object.keys(exits)).toHaveLength(STARTS.length * BOTS.length);
    expect(new Set(Object.values(exits))).toEqual(new Set([28]));
  });

  it('still judges when it is reached through a link', () => {
    const tmp = makeTemp('era-judge-');
    try {
      symlinkSync(resolve('tests/sim'), join(tmp, 'link'));
      writeFileSync(join(tmp, 'none.txt'), '');
      const run = spawnSync(process.execPath, [join(tmp, 'link', 'era-exits-judge.mjs'), join(tmp, 'none.txt')], { encoding: 'utf8' });
      expect(run.status).toBe(2);
      expect(run.stdout).toContain('NOT JUDGED');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it.each([
    ['a part that is missing', (l) => l.filter((x) => !x.includes('part 3/7 ')), 'part 3/7 is missing'],
    ['a part that is repeated', (l) => [...l, ...lines(2)], 'part 2/7 reported classic:balanced twice'],
    ['a part that is cut off', (l) => l.filter((x) => !x.includes('part 7/7 plateau')), 'part 7/7 is cut off: no plateau:balanced, plateau:sensible'],
    ['a part with too few games', (l) => l.map((x) => x.replace('part 1/7 dotcom:sensible 20 exits in 58', 'part 1/7 dotcom:sensible 20 exits in 40')), 'where it plays 58'],
    ['a line cut in two', (l) => [...l, 'era-exits: part 1/7 web2'], 'unreadable line'],
    ['no lines at all', () => [], 'no part reported anything'],
  ])('judges nothing with %s', (_, change, says) => {
    const got = total(change(all()).join('\n'));
    expect(got.exits).toBeUndefined();
    expect(got.missing.join('\n')).toContain(says);
  });
});
