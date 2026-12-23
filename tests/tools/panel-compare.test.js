import { describe, it, expect, beforeEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const TOOL = resolve(__dirname, '../../scripts/tools/panel-compare.mjs');
const MODULES = resolve(__dirname, '../../node_modules');
let root, repo, probes;

const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (label) => {
  writeFileSync(join(repo, 'src/ui/text.js'), `export const label = '${label}';\n`);
  git('add', '-A', 'src');
  git('commit', '-qm', label, '--allow-empty');
  return git('rev-parse', 'HEAD');
};
const run = (...args) => spawnSync(process.execPath, [TOOL, '--repo', repo, '--probes', probes, ...args], { encoding: 'utf8', env: { ...process.env, HOME: join(root, 'home') } });

beforeEach(() => {
  root = makeTemp('panel-compare-test-');
  repo = join(root, 'repo');
  probes = join(root, 'probes');
  mkdirSync(join(repo, 'src/ui'), { recursive: true });
  mkdirSync(probes);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  symlinkSync(MODULES, join(repo, 'node_modules'));
  writeFileSync(join(probes, 'panels.probe.js'), `import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { label } from './text.js';
it('dumps', () => writeFileSync(process.env.PROBE_OUT, JSON.stringify({ week1: { 'panel.a': label, same: 1 }, _missing: [], _notes: ['2 question cards drawn, 1 of them as company questions'] })));
`);
  writeFileSync(join(probes, 'retire.probe.js'), `import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { label } from './text.js';
it('dumps', () => writeFileSync(process.env.PROBE_OUT, JSON.stringify(['auto ' + process.env.PART, { text: label }]) + '\\n' + JSON.stringify(['_missing', []]) + '\\n'));
`);
});

describe('panel-compare', () => {
  it('says nothing differs for two commits that show the same, and exits 0', () => {
    const base = commit('Hire');
    const r = run('--base', base, '--head', base);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain('5 cases, 0 differ');
    expect(r.stdout).toContain('2 question cards drawn, 1 of them as company questions');
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
  }, 120000);

  it('names the part that differs, with both texts, and exits 1', () => {
    const base = commit('Hire');
    const head = commit('Recruit');
    const r = run('--base', base, '--head', head);
    expect(r.status, r.stderr + r.stdout).toBe(1);
    expect(r.stdout).toContain('panel.a x1, first in "week1"');
    expect(r.stdout).toContain('auto.text x4');
    expect(r.stdout).toContain('- "Hire"');
    expect(r.stdout).toContain('+ "Recruit"');
  }, 120000);

  it('names a call that throws on both commits, and exits 1', () => {
    const base = commit('Hire');
    writeFileSync(join(probes, 'panels.probe.js'), `import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
it('dumps', () => writeFileSync(process.env.PROBE_OUT, JSON.stringify({ week1: { retireModal: 'THREW openRetire is not a function', same: 1 } })));
`);
    const r = run('--base', base, '--head', base, '--only', 'panels');
    expect(r.status, r.stderr + r.stdout).toBe(1);
    expect(r.stdout).toContain('a call threw, so this was not compared: base: retireModal');
    expect(r.stdout).toContain('head: retireModal');
    expect(r.stdout).toContain('0 differ');
  }, 120000);

  it('exits 2 on a commit that does not exist, a bad argument, and a run that fails', () => {
    const base = commit('Hire');
    expect(run('--base', 'nowhere').status).toBe(2);
    expect(run('--only', 'menus').status).toBe(2);
    writeFileSync(join(probes, 'panels.probe.js'), "import { it } from 'vitest';\nit('fails', () => { throw new Error('broken probe'); });\n");
    const r = run('--base', base, '--head', base, '--only', 'panels');
    expect(r.status, r.stdout).toBe(2);
    expect(r.stderr).toContain('broken probe');
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
  }, 120000);
});
