// The tools that read the whole process list, with one longer than Node's default 1 MB buffer.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';

const ROOT = resolve(__dirname, '../..');
let dir, env;
beforeAll(() => {
  dir = mkdtempSync(join(toolTmp(), 'long-ps-'));
  const real = execFileSync('sh', ['-c', 'command -v ps'], { encoding: 'utf8' }).trim();
  // The real list, then 2 MB of processes that do not exist.
  writeFileSync(join(dir, 'ps'), `#!/bin/sh
${real} "$@"
awk 'BEGIN { s = sprintf("%2000s", ""); gsub(/ /, "x", s); for (i = 0; i < 1000; i++) print 999999999, 999999999, 999999999, s }'
`);
  chmodSync(join(dir, 'ps'), 0o755);
  env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('a process list over 1 MB', () => {
  it('is read by interrupt-test', () => {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/tools/interrupt-test.mjs'), '--after', '0.5', '--', 'sleep', '100'], { encoding: 'utf8', env, timeout: 60000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('survivors: none');
  });

  it('is read by the reaper, which ends a process that names a listed temp directory', async () => {
    const tmp = join(dir, 'tree');
    mkdirSync(tmp);
    // Only its command line ties it to the directory: it works elsewhere.
    const stray = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', join(tmp, 'named')], { cwd: ROOT, stdio: 'ignore' });
    const gone = new Promise((done) => stray.on('exit', (code, signal) => done(signal)));
    const reaper = spawn(process.execPath, [join(ROOT, 'scripts/tools/reaper.mjs')], { env, stdio: ['pipe', 'ignore', 'ignore'] });
    reaper.stdin.end(`${JSON.stringify({ tree: { repo: ROOT, tmp } })}\n`);
    const timer = setTimeout(() => stray.kill('SIGKILL'), 20000);
    expect(await gone).toBe('SIGTERM');
    clearTimeout(timer);
  });
});
