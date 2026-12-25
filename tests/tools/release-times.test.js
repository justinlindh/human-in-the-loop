import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const tool = new URL('../../scripts/tools/release-times.mjs', import.meta.url).pathname;
const run = (...args) => spawnSync('node', [tool, ...args], { encoding: 'utf8' });
const ledger = (name, at, steps) => Object.entries(steps)
  .flatMap(([step, secs]) => [`${at}\t${name}\te\t${step}\tstart`, `${at + secs}\t${name}\te\t${step}\tpass`]).join('\n') + '\n';
function state(...runs) {
  const dir = makeTemp('release-times-');
  runs.forEach((steps, i) => writeFileSync(join(dir, `s${i}.tsv`), ledger(`r${i}`, 1000 * (i + 1), steps)));
  return dir;
}
function remote(dir, parts, notes = '') {
  const to = join(dir, 'remote');
  mkdirSync(to);
  for (const [part, secs] of Object.entries(parts)) {
    writeFileSync(join(to, `${part}.rc`), '0\n');
    writeFileSync(join(to, `${part}.out`), `remote-balance: run 7, 2 shard(s); b abc\nremote-balance: slowest shard ${secs}s\n`);
  }
  if (notes) writeFileSync(join(to, 'notes'), notes);
  return to;
}

describe('release-times', () => {
  const usual = { golden: 100, stage: 300, 'test:full': 1000 };

  it('names a step over twice its usual time and two minutes more', () => {
    const dir = state(usual, usual, usual, { golden: 210, stage: 700, 'test:full': 9000 });
    const out = run('--run', 'r3', '--state', dir).stdout;
    expect(out).toBe('release: slower than usual: stage 700s (usually 300s)\n');
  });

  it('says so when nothing is slow, and when there are too few earlier runs', () => {
    expect(run('--run', 'r3', '--state', state(usual, usual, usual, usual)).stdout).toBe('release: none of 2 steps took much longer than usual\n');
    expect(run('--run', 'r2', '--state', state(usual, usual, usual)).stdout).toContain('not enough earlier runs');
  });

  it('compares GitHub parts with GitHub parts, and leaves out one that played here', () => {
    const dir = state(usual, usual, usual, { golden: 100 });
    writeFileSync(join(dir, 'old.times'), [1, 2, 3].map((i) => `${i}\to${i}\tgithub\texits/2\t600\n${i}\to${i}\tgithub\tfull/2\t600\n`).join(''));
    const to = remote(dir, { exits: 1500, full: 1500 }, 'release-remote: full lost shard(s) 1 on GitHub; running it here\n');
    const out = run('--run', 'r3', '--state', dir, '--remote', to, '--sha', 'new').stdout;
    expect(out).toBe('release: slower than usual: exits on GitHub, slowest of 2 shard(s) 1500s (usually 600s)\n');
    expect(readFileSync(join(dir, 'new.times'), 'utf8')).toMatch(/^\d+\tr3\tgithub\texits\/2\t1500\n$/);
  });

  it('keeps test:full as a time here only for a run with nothing on GitHub', () => {
    const dir = state(usual);
    run('--run', 'r0', '--state', dir, '--remote', 'none', '--sha', 's0');
    expect(readFileSync(join(dir, 's0.times'), 'utf8')).toBe('1000\tr0\there\ttest:full\t1000\n');
  });

  it('exits 2 on bad usage', () => {
    for (const args of [[], ['--run'], ['--nope', '1'], ['--run', 'r', '--remote', 'x'], ['--run', 'r', '--state', '/no/such']]) {
      expect(run(...args).status, args.join(' ')).toBe(2);
    }
  });
});
