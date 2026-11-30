import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { queuedMs, spawnAsync } from './spawn-async.js';

const ROOT = resolve(__dirname, '../..');
const tmp = mkdtempSync(join(toolTmp(), 'week-gate-browser-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const RUN_S = 240;
const MS = queuedMs(RUN_S);
const run = (tool, ...args) => spawnAsync(process.execPath, [`blender/checks/${tool}`, ...args, '--software'], { cwd: ROOT, timeout: MS });

// The rule of week-gate.mjs on the paths that need a page. No game lasts to week 5000 on first choices.
describe('a week past the end of a seeded game, in a browser page', () => {
  it('scene.mjs refuses it with exit 2 and writes no still; --accept-last-week shows the end', async () => {
    const out = join(tmp, 'still.png');
    const args = ['--out', out, '--seed', '62', '--week', '5000', '--size', '320x200', '--report', 'window.__HITL.state.week', '--timeout', String(RUN_S)];
    const refused = await run('scene.mjs', ...args);
    expect(refused.status, refused.stderr.slice(-400)).toBe(2);
    expect(refused.stderr).toMatch(/scene: seed 62 ends at week \d+ \(\w+\), before week 5000; --accept-last-week/);
    expect(existsSync(out)).toBe(false);
    const taken = await run('scene.mjs', ...args, '--accept-last-week');
    expect(taken.status, taken.stderr.slice(-400)).toBe(0);
    const end = /scene: warning: seed 62 ends at week (\d+)/.exec(taken.stderr)?.[1];
    expect(taken.stdout).toContain(`scene: report ${end}`);
    expect(existsSync(out)).toBe(true);
  }, MS * 2 + 20000);

  it('dump.mjs --browser refuses it with exit 2 and writes no dump.json', async () => {
    const out = join(tmp, 'dump');
    const r = await run('dump.mjs', '--browser', '--out', out, '--seed', '62', '--week', '5000', '--bot', 'none', '--timeout', String(RUN_S));
    expect(r.status, r.stderr.slice(-400)).toBe(2);
    expect(r.stderr).toContain('before week 5000; --accept-last-week');
    expect(existsSync(join(out, 'dump.json'))).toBe(false);
  }, MS + 20000);

  it('pose --serve answers code=2 for such a request, and takes it with acceptLastWeek', async () => {
    const asked = { seed: 62, week: 5000, warm: 0, frames: '1' };
    const r = await new Promise((done) => {
      const p = spawn(process.execPath, ['blender/checks/pose.mjs', '--scene', '--serve', '--software'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      p.stdout.on('data', (d) => { stdout += d; });
      p.stderr.on('data', (d) => { stderr += d; });
      const kill = setTimeout(() => p.kill('SIGKILL'), MS);
      p.on('close', (status) => { clearTimeout(kill); done({ status, stdout, stderr }); });
      p.stdin.end([asked, { ...asked, acceptLastWeek: true }, { quit: true }].map((q) => `${JSON.stringify(q)}\n`).join(''));
    });
    expect(r.stdout, r.stderr.slice(-400)).toMatch(/POSE serve 1 code=2 error: pose: seed 62 ends at week \d+/);
    expect(r.stdout).toMatch(/POSE serve 2 code=0 /);
    expect(r.stderr).toContain('pose: warning: seed 62 ends at week');
    expect(r.status).toBe(2);
  }, MS + 20000);
});
