// Which GL a headless Chromium renders with, and a launcher that proves it got it.
//
// Local runs default to the GPU. SwiftShader (software GL) is for work that compares exact pixels
// (the golden images), for machines without a GPU (the GitHub runners set HITL_GL=software), and
// for runs that stand in for a weak device. A run that asked for the GPU and got software GL fails
// instead of quietly taking minutes of CPU.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { isSoftwareRenderer } from '../../src/quality.js';
import { logTiming } from './timing.js';
import { trackRun } from './timing.js';
import { isolateNetwork } from '../tools/netns.mjs';

const WITH_RENDER_LOCK = fileURLToPath(new URL('../with-render-lock.sh', import.meta.url));

export const SOFTWARE_GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
export const GPU_GL_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu'];

// 'gpu' or 'software': --software or --gpu on the command line, else HITL_GL, else software under
// CI (the cloud runners have no GPU), else the fallback.
export function glMode({ argv = process.argv, env = process.env, fallback = env.CI ? 'software' : 'gpu' } = {}) {
  if (argv.includes('--software')) return 'software';
  if (argv.includes('--gpu')) return 'gpu';
  if (env.HITL_GL === 'software' || env.HITL_GL === 'gpu') return env.HITL_GL;
  return fallback;
}

// 'igpu' is the processor's built-in AMD or Intel graphics, standing for an ordinary computer. It
// draws through Mesa's EGL, so it needs that driver's vendor file and the card's own render node.
const MESA_EGL = '/usr/share/glvnd/egl_vendor.d/50_mesa.json';

export function findIgpu(sys = '/sys/class/drm') {
  for (const node of readdirSync(sys).filter((n) => n.startsWith('renderD')).sort()) {
    const vendor = readFileSync(join(sys, node, 'device/vendor'), 'utf8').trim();
    if (vendor === '0x1002' || vendor === '0x8086') {
      return { node: `/dev/dri/${node}`, pci: basename(realpathSync(join(sys, node, 'device'))) };
    }
  }
  throw new Error('igpu: no AMD or Intel render node on this machine');
}

export function glArgs(mode) {
  if (mode === 'igpu') return ['--use-angle=gl-egl', '--use-gl=angle', '--ignore-gpu-blocklist', '--enable-gpu', `--render-node-override=${findIgpu().node}`];
  return mode === 'software' ? SOFTWARE_GL_ARGS : GPU_GL_ARGS;
}

// Two runs on the built-in chip spoil each other's timings, so each holds igpu.lock while its browser
// is up, waiting for the one before. A tool that draws there without this lock shows up as the chip
// being busy, and the run is refused. Resolves to the function that lets the lock go.
const IGPU_BUSY_MAX = 30; // percent; a desktop's own drawing stays under it

export async function holdIgpu({
  dir = process.env.HITL_LOCK_DIR || join(homedir(), '.cache/hitl-ci'),
  busyFile = join('/sys/class/drm', basename(findIgpu().node), 'device/gpu_busy_percent'),
  say = (line) => console.error(line),
} = {}) {
  mkdirSync(dir, { recursive: true });
  const p = spawn('flock', [join(dir, 'igpu.lock'), 'sh', '-c', 'echo locked; read _'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const release = () => { p.stdin.end(); };
  const slow = setTimeout(() => say('igpu: waiting for another run to finish with the built-in graphics'), 1000);
  try {
    await new Promise((ok, fail) => {
      p.stdout.once('data', ok);
      p.once('error', fail);
      p.once('exit', (code) => fail(new Error(`igpu: flock exited ${code}`)));
    });
  } finally {
    clearTimeout(slow);
  }
  // Only the AMD driver publishes how busy the chip is.
  if (existsSync(busyFile)) {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      samples.push(Number(readFileSync(busyFile, 'utf8')));
      await new Promise((ok) => setTimeout(ok, 200));
    }
    const busy = samples.sort((a, b) => a - b)[2];
    if (busy > IGPU_BUSY_MAX) {
      release();
      throw new Error(`igpu: the built-in graphics is ${busy}% busy with something that does not hold igpu.lock; try again when it is done`);
    }
  }
  return release;
}

// The environment a browser in `mode` starts with, or undefined to inherit this process's.
export function glEnv(mode, env = process.env) {
  if (mode !== 'igpu') return undefined;
  return { ...env, __EGL_VENDOR_LIBRARY_FILENAMES: MESA_EGL, DRI_PRIME: `pci-${findIgpu().pci.replace(/[:.]/g, '_')}` };
}

// The WebGL2 renderer string a browser reports, or null without WebGL2.
export async function rendererOf(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    });
  } finally {
    await page.close();
  }
}

// Whether a renderer string satisfies a mode: the GPU needs a hardware renderer.
export function rendererMatches(mode, renderer) {
  if (mode === 'igpu') return typeof renderer === 'string' && /\b(amd|radeon|intel)\b/i.test(renderer) && !isSoftwareRenderer(renderer);
  if (mode !== 'gpu') return true;
  return typeof renderer === 'string' && renderer !== '' && !isSoftwareRenderer(renderer);
}

// A browser's profile and the caches its GPU process writes go under TMPDIR. The shared /tmp is a
// size-limited, per-user-quota tmpfs, and when it runs near its limit those writes fail
// ("Disk quota exceeded"): pages then lose resources (net::ERR_INSUFFICIENT_RESOURCES) and shader
// programs fail to compile, with no GPU fault involved. Browsers start with TMPDIR on disk instead
// (HITL_BROWSER_TMP, default ~/.cache/hitl-ci/browser-tmp); concurrent launches share one switch.
let tmpHolders = 0, tmpBefore;
async function withBrowserTmp(launch) {
  const dir = process.env.HITL_BROWSER_TMP || join(homedir(), '.cache/hitl-ci/browser-tmp');
  mkdirSync(dir, { recursive: true });
  if (tmpHolders++ === 0) { tmpBefore = process.env.TMPDIR; process.env.TMPDIR = dir; }
  try {
    return await launch();
  } finally {
    if (--tmpHolders === 0) { if (tmpBefore === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = tmpBefore; }
  }
}

// How long a page may take to load: on a busy machine a load outlasts Playwright's 30 s.
export const PAGE_LOAD_TIMEOUT = 90000;

// Makes page.goto say what was still unanswered when a load times out, then load once more. A
// second timeout is reported the same way and thrown.
export function retryStuckLoad(page, log = console.error) {
  if (!page.goto || !page.on) return page;
  const open = new Map();
  let dropped = [];
  page.on('request', (r) => open.set(r, Date.now()));
  page.on('requestfinished', (r) => open.delete(r));
  page.on('requestfailed', (r) => { open.delete(r); dropped.push(`${r.url()} (${r.failure()?.errorText})`); });
  const goto = page.goto.bind(page);
  const report = (url) => {
    const now = Date.now();
    const lines = [...open].sort((a, b) => a[1] - b[1]).map(([r, at]) => `  open ${Math.round((now - at) / 1000)} s: ${r.url()}`);
    log([`page load timed out: ${url}; ${lines.length} request(s) still open, ${dropped.length} failed`,
      ...lines.slice(0, 20), ...dropped.slice(0, 10).map((d) => `  failed: ${d}`)].join('\n'));
  };
  const load = async (url, opts) => {
    open.clear();
    dropped = [];
    try {
      return await goto(url, opts);
    } catch (e) {
      if (e.name === 'TimeoutError') report(url);
      throw e;
    }
  };
  page.goto = async (url, opts) => {
    try {
      return await load(url, opts);
    } catch (e) {
      if (e.name !== 'TimeoutError') throw e;
      log(`loading ${url} once more`);
      return load(url, opts);
    }
  };
  return page;
}

// Gives every page of `browser`, from newPage or a new context, PAGE_LOAD_TIMEOUT to load, with
// retryStuckLoad on its goto. A tool that calls page.setDefaultTimeout overrides the limit, and
// sets the navigation timeout again after.
export function allowSlowLoads(browser) {
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => {
    const page = await newPage(...a);
    page.setDefaultNavigationTimeout(PAGE_LOAD_TIMEOUT);
    return retryStuckLoad(page);
  };
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => {
    const ctx = await newContext(...a);
    ctx.setDefaultNavigationTimeout(PAGE_LOAD_TIMEOUT);
    if (ctx.newPage) {
      const inContext = ctx.newPage.bind(ctx);
      ctx.newPage = async (...b) => retryStuckLoad(await inContext(...b));
    }
    return ctx;
  };
}

// Launches Chromium in `mode`, prints "<label>: GL <mode> (<renderer>)", and throws when the GPU was
// asked for but the browser fell back to software GL (a missing Vulkan driver, a blocked GPU).
// Every tool that launches here also logs its run (wall and CPU time, GL mode, exit code) to the
// team's timing log (scripts/lib/timing.js).
export async function launchChromium(chromium, { mode = glMode(), label = 'browser', args = [], ...opts } = {}) {
  trackRun(basename(process.argv[1] ?? label).replace(/\.m?js$/, ''), { gl: mode, args: process.argv.slice(2).join(' ').slice(0, 120) });
  const release = mode === 'igpu' ? await holdIgpu() : null;
  const env = glEnv(mode);
  let browser;
  try {
    browser = await withBrowserTmp(() => chromium.launch({ ...opts, ...(env && { env: { ...env, TMPDIR: process.env.TMPDIR } }), args: [...glArgs(mode), ...args] }));
  } catch (e) {
    release?.();
    throw e;
  }
  if (release) browser.on('disconnected', release);
  const renderer = await rendererOf(browser);
  console.log(`${label}: GL ${mode} (${renderer ?? 'no WebGL2'})`);
  watchWebglLoss(browser, { label, mode });
  allowSlowLoads(browser);
  if (!rendererMatches(mode, renderer)) {
    await browser.close();
    throw new Error(mode === 'igpu' ? `${label}: asked for the built-in GPU but got ${renderer ?? 'no WebGL2'}`
      : `${label}: asked for the GPU but got ${renderer ?? 'no WebGL2'}; set HITL_GL=software to run on SwiftShader`);
  }
  return { browser, renderer, mode };
}

// Makes sure this process renders under the render lock for `mode`: the exclusive software-GL lock,
// or a GPU slot. Returns at once when it already holds a lock that covers the request (it is the
// holder, or an ancestor is). Otherwise it runs this same command again under
// scripts/with-render-lock.sh, waits for it, and exits with its status, so nothing after the call
// runs twice. Call it before starting servers or browsers. Under CI (no shared machine) it does nothing.
// The command runs with a parent-death signal (setpriv --pdeathsig, kept across with-render-lock's
// exec), so when this process dies, by any signal, the kernel sends the command TERM and its lock
// frees. Without setpriv the command runs plainly and outlives a killed parent.
// Once covered, the tool moves to a loopback-only network (scripts/tools/netns.mjs), so its dev
// server and browser are untouched by the machine's address changes.
export function holdRenderLock(mode, { env = process.env, argv = process.argv } = {}) {
  if (env.CI) return;
  const flag = mode === 'software' ? '--software' : '--gpu';
  if (spawnSync('bash', [WITH_RENDER_LOCK, flag, '--held'], { stdio: 'inherit' }).status === 0) return isolateNetwork({ env, argv });
  const cmd = ['bash', WITH_RENDER_LOCK, flag, process.execPath, ...process.execArgv, ...argv.slice(1)];
  const tied = spawnSync('setpriv', ['--pdeathsig', 'TERM', 'true'], { stdio: 'ignore' }).status === 0;
  const r = tied ? spawnSync('setpriv', ['--pdeathsig', 'TERM', ...cmd], { stdio: 'inherit' }) : spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

// Counts pages that lose their WebGL context (or never get one) in this browser, and logs one
// timing line (webgl_lost=1) when the browser closes, so GPU failures can be told apart from a
// check's own failures and set against how many GPU runs overlapped. Every page, from newPage or a
// new context, gets a listener; watching never fails the run.
const LOST_MARK = '[hitl] webglcontextlost';
const LOST_RE = /\[hitl\] webglcontextlost|could not be created|Error creating WebGL context|CONTEXT_LOST_WEBGL/;
function watchWebglLoss(browser, { label, mode }) {
  let lost = 0;
  const script = `document.addEventListener('webglcontextlost', () => console.warn(${JSON.stringify(LOST_MARK)}), true);`;
  const watch = (page) => {
    try {
      page.on('console', (m) => { if (LOST_RE.test(m.text())) lost++; });
    } catch { /* never fail the run */ }
  };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => {
    const page = await newPage(...a);
    try { await page.addInitScript(script); } catch { /* never fail the run */ }
    watch(page);
    return page;
  };
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => {
    const ctx = await newContext(...a);
    try { await ctx.addInitScript(script); ctx.on('page', watch); } catch { /* never fail the run */ }
    return ctx;
  };
  browser.on('disconnected', () => { if (lost) logTiming({ kind: 'gpu', tool: label, gl: mode, webgl_lost: 1, lost_events: lost }); });
}
