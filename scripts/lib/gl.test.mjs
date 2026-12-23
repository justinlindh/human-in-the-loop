// Cases for scripts/lib/gl.js. Exit 0 when all pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { netnsCommand } from '../tools/netns.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { glMode, glArgs, holdIgpu, rendererMatches, SOFTWARE_GL_ARGS, GPU_GL_ARGS } from './gl.js';

const cases = [
  ['defaults to the GPU', () => assert.equal(glMode({ argv: [], env: {} }), 'gpu')],
  ['defaults to software under CI', () => assert.equal(glMode({ argv: [], env: { CI: 'true' } }), 'software')],
  ['HITL_GL=gpu beats CI', () => assert.equal(glMode({ argv: [], env: { CI: 'true', HITL_GL: 'gpu' } }), 'gpu')],
  ['HITL_GL=software picks software', () => assert.equal(glMode({ argv: [], env: { HITL_GL: 'software' } }), 'software')],
  ['--software beats HITL_GL=gpu', () => assert.equal(glMode({ argv: ['--software'], env: { HITL_GL: 'gpu' } }), 'software')],
  ['--gpu beats HITL_GL=software', () => assert.equal(glMode({ argv: ['--gpu'], env: { HITL_GL: 'software' } }), 'gpu')],
  ['an unknown HITL_GL falls back', () => assert.equal(glMode({ argv: [], env: { HITL_GL: 'fast' }, fallback: 'software' }), 'software')],
  ['each mode has its launch flags', () => { assert.equal(glArgs('software'), SOFTWARE_GL_ARGS); assert.equal(glArgs('gpu'), GPU_GL_ARGS); }],
  ['a hardware renderer satisfies the GPU', () => assert.ok(rendererMatches('gpu', 'ANGLE (NVIDIA, Vulkan 1.4 (NVIDIA GeForce RTX 5090), NVIDIA)'))],
  ['SwiftShader does not satisfy the GPU', () => assert.ok(!rendererMatches('gpu', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'))],
  ['llvmpipe does not satisfy the GPU', () => assert.ok(!rendererMatches('gpu', 'llvmpipe (LLVM 19.1.7, 256 bits)'))],
  ['no WebGL2 does not satisfy the GPU', () => { assert.ok(!rendererMatches('gpu', null)); assert.ok(!rendererMatches('gpu', '')); }],
  ['software accepts any renderer', () => assert.ok(rendererMatches('software', 'SwiftShader'))],
  ['the built-in graphics is AMD or Intel, never software or NVIDIA', () => {
    assert.ok(rendererMatches('igpu', 'ANGLE (AMD, AMD Ryzen 9 (radeonsi raphael_mendocino ACO), OpenGL ES 3.2)'));
    assert.ok(rendererMatches('igpu', 'ANGLE (Intel, Mesa Intel(R) UHD Graphics, OpenGL ES 3.2)'));
    assert.ok(!rendererMatches('igpu', 'ANGLE (NVIDIA, Vulkan 1.4 (NVIDIA GeForce RTX 5090), NVIDIA)'));
    assert.ok(!rendererMatches('igpu', 'llvmpipe (LLVM 19.1.7, 256 bits), AMD'));
    assert.ok(!rendererMatches('igpu', null));
  }],
];
// The built-in graphics guard, against a made-up busy figure in a temporary lock directory.
const igpuDir = mkdtempSync(join(tmpdir(), 'hitl-igpu-'));
const busyFile = join(igpuDir, 'busy');
const free = () => spawnSync('flock', ['-n', join(igpuDir, 'igpu.lock'), 'true']).status === 0;
const settled = async (want) => { for (let i = 0; i < 100 && free() !== want; i++) await new Promise((ok) => setTimeout(ok, 50)); return free(); };
writeFileSync(busyFile, '4\n');
const first = await holdIgpu({ dir: igpuDir, busyFile });
const heldWhileUp = !free();
let secondIn = false;
const said = [];
const second = holdIgpu({ dir: igpuDir, busyFile, say: (l) => said.push(l) }).then((r) => { secondIn = true; return r; });
await new Promise((ok) => setTimeout(ok, 1500));
const secondWaited = !secondIn && said.some((l) => l.includes('waiting'));
first();
(await second)();
const freedAfter = await settled(true);
writeFileSync(busyFile, '88\n');
const refused = await holdIgpu({ dir: igpuDir, busyFile }).then((r) => { r(); return ''; }, (e) => e.message);
const freedOnRefusal = await settled(true);
rmSync(igpuDir, { recursive: true, force: true });
cases.push(
  ['a built-in graphics run holds the lock', () => assert.ok(heldWhileUp)],
  ['a second run waits for the first and says so', () => assert.ok(secondWaited && secondIn)],
  ['releasing frees the lock', () => assert.ok(freedAfter)],
  ['a chip busy with something else refuses the run and frees the lock', () => { assert.match(refused, /88% busy/); assert.ok(freedOnRefusal); }],
);
// holdRenderLock, end to end: a probe script takes the lock for a mode and reports which lock
// files are busy while it runs (a lock this process holds reads as busy to a separate flock).
const lib = fileURLToPath(new URL('./gl.js', import.meta.url));
const wrl = fileURLToPath(new URL('../with-render-lock.sh', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'hitl-gl-'));
const probe = join(tmp, 'probe.mjs');
writeFileSync(probe, `import { holdRenderLock } from ${JSON.stringify(lib)};
import { spawnSync } from 'node:child_process';
holdRenderLock(process.argv[2]);
const busy = (f) => spawnSync('flock', ['-n', f, 'true']).status !== 0;
console.log(JSON.stringify({ soft: busy(${JSON.stringify(join(tmp, 'render-checks.lock'))}), gpu: busy(${JSON.stringify(join(tmp, 'gpu-render-1.lock'))}), holder: process.env.HITL_RENDER_LOCK_HELD === String(process.env.HITL_NETNS === '1' ? process.ppid : process.pid) }));
if (process.argv[4] === 'net') {
  const links = spawnSync('ip', ['-o', 'link'], { encoding: 'utf8' }).stdout.trim().split('\\n').length;
  console.log(JSON.stringify({ inside: process.env.HITL_NETNS === '1', links, uid: process.getuid(), secondSlot: busy(${JSON.stringify(join(tmp, 'gpu-render-2.lock'))}) }));
}
if (process.argv[3] === 'hang') { console.log('pid ' + process.pid); setInterval(() => {}, 1000); }
else process.exit(Number(process.argv[3] ?? 0));
`);
// Kills the probe's top process alone with \`signal\` once the locked command runs, then reports whether
// the GPU lock frees and the locked command is gone within 5 s.
const killTop = (signal, path = process.env.PATH) => spawnSync('bash', ['-c', `
  out=${JSON.stringify(join(tmp, 'hang.out'))}; : > "$out"
  ${JSON.stringify(process.execPath)} ${JSON.stringify(probe)} gpu hang > "$out" 2>/dev/null & p=$!
  for i in $(seq 100); do grep -q '^pid ' "$out" && break; sleep 0.1; done
  child=$(sed -n 's/^pid //p' "$out"); [ -n "$child" ] || { echo "no child"; exit 2; }
  kill -${signal} $p; wait $p 2>/dev/null
  for i in $(seq 50); do
    if flock -n ${JSON.stringify(join(tmp, 'gpu-render-1.lock'))} true && ! kill -0 "$child" 2>/dev/null; then echo freed; exit 0; fi
    sleep 0.1
  done
  kill -9 "$child" 2>/dev/null; echo held; exit 1`], { env: { ...env, PATH: path }, encoding: 'utf8' }).stdout.trim();
const env = { ...process.env, HITL_LOCK_DIR: tmp, HITL_GPU_SLOTS: '1', RENDER_LOCK_WAIT: '5', HITL_TIMINGS: 'off' };
delete env.CI; delete env.HITL_RENDER_LOCK_HELD; delete env.HITL_NETNS;
const runProbe = (args, extra = {}, pre = []) => {
  const r = spawnSync(pre.length ? 'bash' : process.execPath, pre.length ? [...pre, process.execPath, probe, ...args] : [probe, ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
  const line = r.stdout.trim().split('\n').pop();
  return { status: r.status, out: line ? JSON.parse(line) : null, err: r.stderr };
};
cases.push(
  ['holdRenderLock takes a GPU slot', () => assert.deepEqual(runProbe(['gpu']).out, { soft: false, gpu: true, holder: true })],
  ['holdRenderLock takes the software lock', () => assert.deepEqual(runProbe(['software']).out, { soft: true, gpu: false, holder: true })],
  ['holdRenderLock says how long it waited', () => assert.match(runProbe(['gpu']).err, /waited \d+s for GPU render slot 1/)],
  ['a GPU run inside a software holder takes nothing more', () => assert.deepEqual(runProbe(['gpu'], {}, [wrl, '--software']).out, { soft: true, gpu: false, holder: true })],
  ['a software run inside a GPU slot still takes the software lock', () => assert.deepEqual(runProbe(['software'], {}, [wrl, '--gpu']).out, { soft: true, gpu: true, holder: true })],
  ['a GPU run inside a GPU slot does not wait for a second one', () => assert.equal(runProbe(['gpu'], {}, [wrl, '--gpu']).status, 0)],
  ['under CI nothing is locked', () => assert.deepEqual(runProbe(['gpu'], { CI: 'true' }).out, { soft: false, gpu: false, holder: false })],
  ['the exit status passes through', () => assert.equal(runProbe(['gpu', '3']).status, 3)],
  ['TERM to the top process alone stops the locked command and frees the lock', () => assert.equal(killTop('TERM'), 'freed')],
  ['KILL to the top process alone stops the locked command and frees the lock', () => assert.equal(killTop('KILL'), 'freed')],
);

// The loopback-only network. Some machines (GitHub's runners) refuse the namespace; there the tool
// must stay where it is and say so.
const [ns, nsArgs] = netnsCommand(['true']);
const canIsolate = spawnSync(ns, nsArgs, { stdio: 'ignore' }).status === 0;
const netProbe = (extra = {}, more = []) => runProbe(['gpu', '0', 'net', ...more], { HITL_GPU_SLOTS: '2', ...extra });
const refusing = join(tmp, 'bin');
mkdirSync(refusing);
writeFileSync(join(refusing, 'unshare'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
if (canIsolate) cases.push(
  ['holdRenderLock moves to loopback only, as the same user, on one slot', () => {
    const r = netProbe();
    assert.deepEqual(r.out, { inside: true, links: 1, uid: process.getuid(), secondSlot: false });
    assert.match(r.err, /net: loopback only/);
  }],
  ['the exit status passes through both re-runs', () => assert.equal(runProbe(['gpu', '7']).status, 7)],
);
cases.push(
  ['a refused namespace leaves the tool on the host network, and says so', () => {
    const r = netProbe({ PATH: `${refusing}:${process.env.PATH}` });
    assert.equal(r.status, 0);
    assert.equal(r.out.inside, false);
    assert.match(r.err, /net: the machine's network \(network namespaces are not available/);
  }],
  ['--url stays on the host network', () => assert.equal(netProbe({}, ['--url', 'http://localhost:5173']).out.inside, false)],
  ['--update stays on the host network', () => assert.equal(netProbe({}, ['--update']).out.inside, false)],
  ['HITL_NETNS=0 turns it off', () => assert.equal(netProbe({ HITL_NETNS: '0' }).out.inside, false)],
);

let fails = 0;
for (const [name, fn] of cases) {
  try { fn(); } catch (e) { fails++; console.log(`FAIL ${name}: ${e.message}`); }
}

// webgl_lost: a real (software GL) browser whose page loses its context logs one line; a clean one none.
const lossRun = (lose) => {
  const log = join(tmp, `timings-${lose ? 'lost' : 'clean'}.jsonl`);
  const probe = join(tmp, 'lose.mjs');
  // Local CI runs this file from a checkout of main without node_modules, in the tree under test:
  // resolve playwright from the working directory first.
  const resolvePw = (from) => { try { return createRequire(from).resolve('playwright'); } catch { return ''; } };
  const pw = pathToFileURL(resolvePw(pathToFileURL(join(process.cwd(), 'x.js'))) || createRequire(import.meta.url).resolve('playwright')).href;
  writeFileSync(probe, `import playwright from ${JSON.stringify(pw)};
const { chromium } = playwright;
import { launchChromium } from ${JSON.stringify(lib)};
const { browser } = await launchChromium(chromium, { mode: 'software', label: 'gl-test' });
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.goto('data:text/html,<canvas id=c></canvas>');
if (${lose}) await page.evaluate(() => document.getElementById('c').getContext('webgl').getExtension('WEBGL_lose_context').loseContext());
await page.waitForTimeout(300);
await browser.close();
`);
  const r = spawnSync(process.execPath, [probe], { cwd: fileURLToPath(new URL('../..', import.meta.url)), env: { ...env, HITL_TIMINGS: log }, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error(`probe exited ${r.status}: ${r.stderr.slice(0, 300)}`);
  let text = ''; try { text = readFileSync(log, 'utf8'); } catch { /* no line */ }
  return text.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.webgl_lost);
};
for (const [name, fn] of [
  ['a lost WebGL context logs webgl_lost', () => { const l = lossRun(true); assert.equal(l.length, 1); assert.equal(l[0].tool, 'gl-test'); assert.ok(l[0].lost_events >= 1); }],
  ['a page that keeps its context logs nothing', () => assert.equal(lossRun(false).length, 0)],
]) {
  try { fn(); } catch (e) { fails++; console.log(`FAIL ${name}: ${e.message}`); }
}
console.log(fails ? `gl: ${fails} failing` : 'gl: all cases pass');
rmSync(tmp, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
