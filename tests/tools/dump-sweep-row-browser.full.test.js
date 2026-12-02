import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toolTmp } from '../../scripts/tools/tmp.mjs';
import { queuedMs, spawnAsync } from './spawn-async.js';

const DUMP = resolve(__dirname, '../../blender/checks/dump.mjs');
const tmp = mkdtempSync(join(toolTmp(), 'dump-sweep-row-browser-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const report = join(tmp, 'report.json');
writeFileSync(report, JSON.stringify({ mode: 'fast', violations: [] }));
const read = (dir) => JSON.parse(readFileSync(join(dir, 'dump.json'), 'utf8'));
// A browser dump queues for the render lock before its own --timeout starts, so its limit here covers both: the
// queue gives up by itself (exit 75), and so does the run (exit 124).
const RUN_S = 300;
const BROWSER_MS = queuedMs(RUN_S);
const browser = (args) => spawnAsync(process.execPath, [DUMP, ...args, '--browser', '--timeout', String(RUN_S)], { timeout: BROWSER_MS });

// The same sweep window, dumped on the engine and in a browser: the same office and the same people.
describe('dump.mjs --sweep-row --browser', () => {
  it('dumps the window in a browser page, as the engine does', async () => {
    const [b, e] = [join(tmp, 'b'), join(tmp, 'e')];
    const args = ['--sweep-row', report, 'seed:1:w0', '--frames', '0,30'];
    const [rb, re] = await Promise.all([browser(['--out', b, ...args]), spawnAsync(process.execPath, [DUMP, '--out', e, ...args], { timeout: 300000 })]);
    expect(rb.status, rb.stderr).toBe(0);
    expect(re.status, re.stderr).toBe(0);
    expect(rb.stdout).toMatch(/-> .*dump\.json \(browser, /);
    const [db, de] = [read(b), read(e)];
    expect(db.scene).toMatchObject({ sweepRow: 'seed:1:w0', engine: 'browser' });
    expect(de.scene.engine).toBe('studio');
    const ids = (d) => d.frames[0].people.map((p) => p.id).sort();
    expect(ids(db).length).toBeGreaterThan(0);
    expect(ids(db)).toEqual(ids(de));
    expect(db.frames[0].items.map((i) => i.id).sort()).toEqual(de.frames[0].items.map((i) => i.id).sort());
    // The engine's viewport is the browser page's: the same person's screen box is the same, to the pixel's drawing noise.
    for (const p of db.frames[0].people) {
      const q = de.frames[0].people.find((x) => x.id === p.id);
      p.screen.forEach((v, i) => expect(Math.abs(v - q.screen[i]), `${p.id} screen[${i}]`).toBeLessThan(3));
    }
    // Frame 0 is measured from the placed camera, not the origin: every person's box is on the 1600x1000 canvas.
    for (const d of [db, de]) {
      expect(Math.hypot(...[].concat(d.frames[0].camera?.pos ?? d.frames[0].camera))).toBeGreaterThan(1);
      for (const p of d.frames[0].people) {
        const [x, y, w, h] = p.screen;
        expect(Math.min(x, y), p.id).toBeGreaterThanOrEqual(0);
        expect(Math.max(x + w - 1600, y + h - 1000), p.id).toBeLessThanOrEqual(0);
      }
    }
  }, BROWSER_MS + 20000);

  // A page that logged an error may have stopped part way: no dump.json (an old one goes), exit 1, unless --page-errors-ok.
  it('fails a browser dump whose page logged an error, unless --page-errors-ok', async () => {
    const out = join(tmp, 'err');
    const args = ['--out', out, '--mock', 'floor', '--patch-js', 'console.error("dump-test boom")'];
    const ok = await browser([...args, '--page-errors-ok']);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stderr).toContain('dump: warning: 1 page error(s): dump-test boom (kept going: --page-errors-ok)');
    expect(read(out).frames.length).toBe(1);
    const bad = await browser(args);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('dump: 1 page error(s): dump-test boom; no dump.json written');
    expect(() => read(out)).toThrow();
  }, 2 * BROWSER_MS + 20000);

  it('writes the frame and the annotated frame of each dumped frame with --images', async () => {
    const out = join(tmp, 'img');
    const r = await spawnAsync(process.execPath, [DUMP, '--out', out, '--sweep-row', report, 'seed:1:w0', '--frames', '0,30', '--images', '--timeout', String(RUN_S)], { timeout: BROWSER_MS });
    expect(r.status, r.stderr).toBe(0);
    expect(read(out).scene.engine).toBe('browser');
    expect(readdirSync(out).sort()).toEqual(['0000-annotated.png', '0000.png', '0030-annotated.png', '0030.png', 'dump.json']);
    for (const f of readdirSync(out).filter((x) => x.endsWith('.png'))) expect(readFileSync(join(out, f)).subarray(1, 4).toString()).toBe('PNG');
    // The first frame is drawn too: an undrawn canvas is the page's flat background and its interface, far smaller.
    expect(statSync(join(out, '0000.png')).size).toBeGreaterThan(200000);
  }, BROWSER_MS + 20000);
});
