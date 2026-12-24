import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', timeout: 60_000 });
const temps = [];
const outDir = () => { temps.push(makeTemp('render-usage-')); return join(temps.at(-1), 'out'); };
afterAll(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

describe.each(['scripts/feature-media/render.mjs', 'scripts/capture.js'])('%s arguments', (script) => {
  it('prints usage for --help and renders nothing', () => {
    const out = outDir();
    const r = run(script, '--out', out, '--help');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^usage: /);
    expect(existsSync(out)).toBe(false);
  });

  it.each([['--halp'], ['stray'], ['--only']])('refuses %s before rendering', (bad) => {
    const out = outDir();
    const r = run(script, '--out', out, bad);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage: ');
    expect(existsSync(out)).toBe(false);
  });
});
