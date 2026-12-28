// Headless frame-time benchmark of production builds. Run it under timeout
// (timeout 1800 node scripts/perf/bench.js ...), not under nice: builds run niced, and so does the
// browser unless it is pinned to a few cores, where nice would measure the scheduler instead of the
// game. It takes a render lock (a GPU slot, or the software lock) through with-render-lock.sh one
// office at a time, so CI render checks can run between them.
//
// node scripts/perf/bench.js [--gpu|--software|--igpu] [--scenes garage,floor,hq,music,late,move,printer,party]
//   [--quality low,high] [--runs 3] [--warmup 3] [--seconds 8] [--size 1280x720]
//   [--cores 2 | --cpus 30-31] [--refs <git-ref>,<git-ref>] [--json out.json] [--profile]
//   [--uncapped] [--quiet [minutes]] [--variants 'name:query;name:query'] [--counts]
// --counts measures no time: it reports the most calls, triangles, programs, textures, geometries
// and meshes over a fixed set of moments, one game second apart. Math.random is seeded, the clock is the frame count and
// no frame runs on its own, so the same build gives the same counts on a busy machine or an idle one.
// The count budget (budget.js --counts-only) reads this.
// --variants measures each build once per variant, adding the variant's query to the address (it may
// be empty), alternating them run by run like refs. After each scene, every variant gets a line with
// its render time over the first variant's: the ratio within each round, as median (min to max).
// --igpu draws on the processor's built-in graphics, which stands for an ordinary computer. It adds
// gpu, the graphics time per render from a timer query, which other load on the machine moves far
// less than render; the versus lines compare gpu, and refs get them as variants do. Two runs on that
// chip spoil each other: a run waits for the one holding igpu.lock, and is refused while something
// else keeps the chip busy.
// Frames are capped unless --uncapped: the browser keeps vsync and its frame rate limit and the game
// keeps its own cap, so the GPU idles between frames. render and cpu time each frame's work; p50 and
// p95, the interval between frames, sit at the display interval unless a frame overruns it.
// --uncapped lifts the browser's limits and the game's (?framecap=off) and runs the GPU flat out. It
// is for a person to ask for by hand: no CI step, gate or other tool passes it. --capped names the
// default and is accepted.
// <office>-walk and <office>-seeas (garage, floor, hq) draw the same office from inside, with its
// ceiling and clear window panes: walk mode turns full circle at the door, the middle and near each
// corner, See as rides up to six people, one tour per recording. Their calls and triangles are the
// tour's median (callsMax, trianglesMax in the JSON). With the office's overhead scene in the same
// run, the views alternate run by run and each inside view gets a line comparing it with overhead.
// --quiet holds a quiet window (scripts/lib/quiet.sh, at most two a day) from after the builds until
// the last scene, for a clean baseline: new local CI and other software renders wait for it. It
// fails with quiet.sh's reason when the window is refused or the machine doesn't drain. Results
// measured after the window's time ran out are marked.
// --profile samples the main thread with the CPU profiler while recording and prints the functions
// with the most self time per scene (module and line, from the unminified build).
// --phases drains the GPU at every framebuffer switch in a render and prints each pass's median time
// and draw count (shadow, scene, tone map, FXAA), numbered in render order. It adds a sync per pass, so
// read it as proportions, and take frame time from a run without it.
// --cores N pins the browser (not the build) to the last N cores, a weak-device proxy; --cpus names them.
// GL comes from scripts/lib/gl.js: the GPU unless --software or HITL_GL=software. SwiftShader pinned
// with --cores 2 stands in for a weak device. Without --refs it measures the working tree. With --refs it builds each
// ref in a temporary worktree and alternates between them run by run, so machine load hits every
// build alike; compare builds from the same invocation, not across invocations. A ref whose lockfile
// asks for other packages than the installed ones gets its own install.
// Each frame ends with a one-pixel readback that waits for the GPU, so render is the whole frame's
// cost. Per scene and quality, the median across runs:
//   p50/p95  interval between frames (ms)            cpu     main-thread rAF work per frame (ms)
//   render   renderer.render per frame, GPU included  best    the fastest run's render
//   calls/tris/meshes/geo/tex/prog  renderer.info
//   heap     JS heap after a forced GC (MB)           dom     DOM nodes
//   mut/s    DOM mutation records per second (UI churn)
import { chromium } from 'playwright';
import { preview } from 'vite';
import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cpus, loadavg } from 'node:os';
import { arg, median, quantile } from './stats.js';
import { glMode, launchChromium } from '../lib/gl.js';
import { waitForBoot } from '../lib/boot.js';

const ROOT = resolve(import.meta.dirname, '../..');
const GL = arg('igpu', false) ? 'igpu' : glMode();
const SCENES = String(arg('scenes', 'garage,floor,hq,music,late')).split(',');
const QUALITIES = String(arg('quality', 'low,high')).split(',');
const RUNS = Number(arg('runs', 3));
const WARMUP = Number(arg('warmup', 3));
const SECONDS = Number(arg('seconds', 8));
const [W, H] = String(arg('size', '1280x720')).split('x').map(Number);
const REFS = typeof arg('refs', null) === 'string' ? arg('refs').split(',') : null;
const REF_DIR = join(ROOT, '.vite/perf-refs');
const PROFILE = !!arg('profile', false);
const PHASES = !!arg('phases', false);
const COUNTS = !!arg('counts', false);
// The moments of a --counts scene, this many game frames (at 30 a second) apart.
const COUNT_MOMENTS = 10;
const SETTLE_MOMENTS = 2;
const FRAMES_PER_MOMENT = 30;
const VARIANTS = typeof arg('variants', null) === 'string' ? arg('variants').split(';').filter(Boolean).map((v) => {
  const i = v.indexOf(':');
  return i < 0 ? { name: v, query: '' } : { name: v.slice(0, i), query: v.slice(i + 1) };
}) : null;
if (arg('variants', null) !== null && !(VARIANTS?.length && VARIANTS.every((v) => v.name) && new Set(VARIANTS.map((v) => v.name)).size === VARIANTS.length)) {
  console.error("perf: --variants takes 'name:query;name:query' with distinct names");
  process.exit(2);
}
const UNCAPPED = !!arg('uncapped', false);
if (UNCAPPED && arg('capped', false)) { console.error('perf: --capped and --uncapped exclude each other'); process.exit(2); }
const QUIET = arg('quiet', null) === null ? null : arg('quiet') === true ? 20 : Number(arg('quiet'));
const CPUS = typeof arg('cpus', null) === 'string' ? arg('cpus')
  : arg('cores', null) ? `${cpus().length - Number(arg('cores'))}-${cpus().length - 1}` : null;

// Holds a render lock (a GPU slot, or the software lock for SwiftShader) until release() is called.
// Inside a caller that already holds a covering lock, with-render-lock.sh runs straight through.
async function takeRenderLock() {
  // The built-in graphics has its own lock, which launchChromium holds for the whole run.
  if (GL === 'igpu') return () => {};
  const p = spawn('bash', [join(ROOT, 'scripts/with-render-lock.sh'), `--${GL}`, 'sh', '-c', 'echo locked; read _'], { stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => {
    p.stdout.once('data', ok);
    p.once('exit', (code) => fail(new Error(`render lock: with-render-lock.sh exited ${code}`)));
  });
  return () => { p.stdin.end(); };
}

// Holds a quiet window until release() is called. quiet.sh's own PID names the window, so marking
// this process as its holder lets bench's own software render locks pass through it.
async function takeQuietWindow(minutes) {
  const p = spawn('bash', [join(ROOT, 'scripts/lib/quiet.sh'), 'run', '--minutes', String(minutes), '--', 'sh', '-c', 'echo held; read _'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const w = { ended: false };
  await new Promise((ok, fail) => {
    p.stdout.once('data', ok);
    p.once('exit', (code) => fail(new Error(`quiet window: quiet.sh exited ${code}`)));
  });
  p.removeAllListeners('exit');
  p.once('exit', () => { w.ended = true; });
  process.env.HITL_QUIET_HOLDER = String(p.pid);
  w.release = () => new Promise((ok) => {
    if (w.ended) return ok();
    p.once('exit', ok);
    p.stdin.end();
  });
  return w;
}

// A wrapper that starts the browser pinned to CPUS with taskset, or niced when it may use every core.
function browserExecutable() {
  const full = chromium.executablePath();
  const shell = full.replace('/chromium-', '/chromium_headless_shell-').replace(/chrome-linux64\/chrome$/, 'chrome-headless-shell-linux64/chrome-headless-shell');
  const file = join(ROOT, '.vite/perf-chrome.sh');
  mkdirSync(dirname(file), { recursive: true });
  const run = CPUS ? `taskset -c ${CPUS}` : GL === 'software' ? 'nice -n 10' : '';
  writeFileSync(file, `#!/bin/sh\nexec ${run} '${existsSync(shell) ? shell : full}' "$@"\n`, { mode: 0o755 });
  return file;
}

// A late-game company: the sensible bot plays seed 1 to this week, saved the way that build saves.
const LATE_WEEK = 400;
async function lateSave(root) {
  const { runBot } = await import(pathToFileURL(join(root, 'src/sim/bots.js')).href);
  const { saveGame } = await import(pathToFileURL(join(root, 'src/save/save.js')).href);
  const { state } = runBot('sensible', 1, LATE_WEEK);
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  if (!saveGame(state, storage)) throw new Error('late save failed');
  return { entries: [...mem.entries()], week: state.week, stage: state.officeStage, staff: state.staff.length, over: !!state.gameOver };
}

// Keeps a live game moving: resolves decisions and closes panels and cards, like a player would.
const KEEP_PLAYING = `(() => {
  const H = window.__HITL;
  if (H.state.pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 });
  for (let i = 0; i < 12; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => x.getClientRects().length && ['Got it', 'Onward'].includes(x.textContent.trim()));
    if (b) b.click();
    else if (H.clock.busy && (H.controls.renderer?.firstPerson?.mode() ?? 'off') === 'off') dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    else break;
  }
})()`;

const MUSIC_NIGHT = `(() => {
  const s = window.__HITL.state;
  const here = s.staff.filter((p) => p.mood !== 'away' && !p.remote);
  window.__HITL.emit([{ type: 'incentive', staffId: here[0].id, reward: 'music_night', genre: 'corporate_synthwave', dancers: here.slice(1, 5).map((p) => p.id) }]);
})()`;

// Puts a disk duplicator and a retail display on the first free tiles, so the pre-internet scenes draw
// both models. The page keeps the placed ids on window.__perfProps for the report.
const PREINTERNET_PROPS = `(() => {
  const H = window.__HITL;
  H.state.cash = Math.max(H.state.cash, 1e9);
  const got = {};
  for (const itemId of ['disk_duplicator', 'retail_shelf']) {
    outer: for (let y = 0; y < 16; y++) for (let x = 0; x < 21; x++) for (const rot of [0, 1]) {
      const r = H.dispatch({ type: 'placeItem', itemId, x, y, rot });
      if (r?.ok) { got[itemId] = [x, y, rot]; break outer; }
    }
  }
  window.__perfProps = got;
})()`;

// The big moments, each set off once in mid-recording from inside a frame. seen is true once the game
// really played it: a run that missed its moment would otherwise report a clean, quiet office.
const OFFICE_MOVE = {
  seconds: 8,
  // The mock company has no upgradeOffice action, so this makes the state change the action makes.
  trigger: `(() => {
    const H = window.__HITL;
    const s = H.state;
    s.officeStage++;
    s.office = { ...s.office, stage: s.officeStage, expansion: 0, props: [] };
    H.emit([{ type: 'officeUpgrade', stage: s.officeStage }]);
    const old = H.controls.renderer.office.current;
    window.__moment = { seen: () => H.controls.renderer.office.current !== old, why: 'the bigger office was never built' };
  })()`,
};
const PRINTER_HIT = {
  seconds: 25,
  trigger: `(() => {
    const H = window.__HITL;
    const who = H.state.staff.find((p) => p.mood !== 'away' && !p.remote);
    let hits = 0;
    addEventListener('hitl:moment', (e) => { if (e.detail?.phase === 'hit' && e.detail.key === 'printer_jam') hits++; });
    // The printer jams and waits to be decided on, then "Take it out back" leaves the wreck.
    const S = H.state;
    S.office.props = [...(S.office.props ?? []), { id: 'bench_jam', prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1, since: S.week, until: { weeks: 2 } }];
    setTimeout(() => {
      S.office.props = S.office.props.filter((p) => p.id !== 'bench_jam');
      S.office.props.push({ id: 'bench_wreck', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 2 } });
      H.emit([{ type: 'decisionResolved', eventId: 'printer_jam', choice: 0, subjectId: who.id }]);
    }, 4000);
    // Low quality drops the staged blows, so there the decision alone is the moment.
    const low = new URLSearchParams(location.search).get('quality') === 'low';
    window.__moment = { seen: () => (low ? S.office.props.some((p) => p.id === 'bench_wreck') : hits > 0), why: 'no blow landed on the printer' };
  })()`,
};
const PARTY = {
  seconds: 10,
  trigger: `(() => {
    const H = window.__HITL;
    const who = H.state.staff.find((p) => p.mood !== 'away' && !p.remote);
    let started = false;
    const look = () => { started ||= !!H.controls.renderer.incentives?.party; if (!started) requestAnimationFrame(look); };
    H.emit([{ type: 'incentive', staffId: who.id, reward: 'waffle_party' }]);
    look();
    window.__moment = { seen: () => started, why: 'no party started' };
  })()`,
};

const SCENE_DEFS = {
  garage: { query: 'mock=garage' },
  floor: { query: 'mock=floor' },
  hq: { query: 'mock=hq' },
  music: { query: 'mock=floor', setup: MUSIC_NIGHT },
  late: { query: '', late: true },
  // The same mock office with era art on: classic is the baseline for the period scenes.
  'floor-eras': { query: 'mock=floor&eras&eraArt=classic' },
  'floor-dotcom': { query: 'mock=floor&eras&eraArt=dotcom' },
  'floor-web2': { query: 'mock=floor&eras&eraArt=web2' },
  'hq-eras': { query: 'mock=hq&eras&eraArt=classic' },
  'hq-dotcom': { query: 'mock=hq&eras&eraArt=dotcom' },
  'hq-web2': { query: 'mock=hq&eras&eraArt=web2' },
  'floor-preinternet': { query: 'mock=floor&eras&eraArt=preinternet', setup: PREINTERNET_PROPS },
  'hq-preinternet': { query: 'mock=hq&eras&eraArt=preinternet', setup: PREINTERNET_PROPS },
  move: { query: 'mock=garage', moment: OFFICE_MOVE },
  printer: { query: 'mock=floor', moment: PRINTER_HIT },
  party: { query: 'mock=hq', moment: PARTY },
};
// The same office from inside: walk mode and See as.
for (const office of ['garage', 'floor', 'hq']) {
  SCENE_DEFS[`${office}-walk`] = { ...SCENE_DEFS[office], office, view: 'walk' };
  SCENE_DEFS[`${office}-seeas`] = { ...SCENE_DEFS[office], office, view: 'seeAs' };
}
{
  const unknown = SCENES.filter((s) => !SCENE_DEFS[s]);
  if (unknown.length) { console.error(`perf: unknown scene ${unknown.join(', ')}; known: ${Object.keys(SCENE_DEFS).join(', ')}`); process.exit(2); }
}

// Installed before page scripts: sums every rAF callback's work per frame, keyed by the frame's
// timestamp, and counts DOM mutations while recording.
function instrument() {
  const P = { on: false, frames: new Map(), mutations: 0, render: [], gpu: [] };
  window.__perf = P;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => {
    const t0 = performance.now();
    try { cb(t); } finally {
      if (P.on) P.frames.set(t, (P.frames.get(t) ?? 0) + performance.now() - t0);
    }
  });
  new MutationObserver((list) => { if (P.on) P.mutations += list.length; })
    .observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  // With --phases, every framebuffer switch inside a render drains the GPU (a one pixel read from a scratch
  // target, since gl.finish does not wait on every backend) and charges the time
  // since the last switch to the pass that was bound, so each pass's cost shows up per frame.
  P.phases = new Map();
  if (window.__PHASES) {
    const G = WebGL2RenderingContext.prototype;
    const bind = G.bindFramebuffer, vp = G.viewport, de = G.drawElements, da = G.drawArrays, dei = G.drawElementsInstanced;
    let seg = null, cur = null, scratch = null;
    const drain = (gl) => {
      if (!scratch) {
        const rb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
        scratch = gl.createFramebuffer();
        // Only the read binding is touched, so the draw framebuffer three.js caches stays as it was.
        bind.call(gl, gl.READ_FRAMEBUFFER, scratch);
        gl.framebufferRenderbuffer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        scratch.px = new Uint8Array(4);
      }
      bind.call(gl, gl.READ_FRAMEBUFFER, scratch);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, scratch.px);
      bind.call(gl, gl.READ_FRAMEBUFFER, cur);
    };
    const close = (gl) => {
      if (!seg) return;
      drain(gl);
      const key = seg.i + ':' + seg.vp;
      const e = P.phases.get(key) ?? { ms: [], draws: [] };
      e.ms.push(performance.now() - seg.t0); e.draws.push(seg.draws);
      P.phases.set(key, e);
      seg = null;
    };
    P.openSeg = () => { P.n = 0; seg = { i: P.n++, t0: performance.now(), draws: 0, vp: '' }; };
    P.closeSeg = (gl) => { if (P.on && P.inRender) close(gl); seg = null; P.inRender = false; };
    G.bindFramebuffer = function (t, fb) {
      if (P.inRender && P.on) { close(this); seg = { i: P.n++, t0: performance.now(), draws: 0, vp: '' }; }
      if (t === this.FRAMEBUFFER || t === this.READ_FRAMEBUFFER) cur = fb;
      return bind.call(this, t, fb);
    };
    G.viewport = function (x, y, w, h) { if (seg && !seg.vp) seg.vp = w + 'x' + h; return vp.call(this, x, y, w, h); };
    const cnt = (f) => function (...a) { if (seg) { seg.draws++; if (!seg.vp) { const v = this.getParameter(this.VIEWPORT); seg.vp = v[2] + 'x' + v[3]; } } return f.apply(this, a); };
    G.drawElements = cnt(de); G.drawArrays = cnt(da); G.drawElementsInstanced = cnt(dei);
  }
  P.wrapRender = () => {
    const r = window.__HITL?.controls?.renderer;
    if (!r || r.__perfWrapped) return;
    const orig = r.render.bind(r);
    const gl = document.getElementById('scene').getContext('webgl2');
    const px = new Uint8Array(4);
    const timer = window.__GPUTIME ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    if (window.__GPUTIME && !timer) throw new Error('perf: this GL has no timer queries');
    const pending = [];
    const collect = () => {
      while (pending.length && gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
        const { q, on } = pending.shift();
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        // Under half a millisecond the game held the picture and drew nothing.
        if (on && ms >= 0.5 && !gl.getParameter(timer.GPU_DISJOINT_EXT)) P.gpu.push(ms);
        gl.deleteQuery(q);
      }
    };
    r.render = (dt) => {
      P.tour?.step();
      const t0 = performance.now();
      let query = null;
      if (timer) { collect(); query = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
      if (window.__PHASES) { P.inRender = true; P.openSeg(); }
      orig(dt, P.skip ? { draw: false } : undefined);
      if (window.__PHASES) P.closeSeg(gl);
      if (query) { gl.endQuery(timer.TIME_ELAPSED_EXT); pending.push({ q: query, on: P.on }); }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (P.on) P.render.push(performance.now() - t0);
      if (P.on) P.tour?.check();
    };
    r.__perfWrapped = true;
  };
}

// Enters a first-person view and keeps it moving, one tour per recording: walk mode makes a full turn
// at the door, the middle of the room and near each corner; See as rides up to six people in turn.
// The ui's Walk button enters, so the HUD is hidden as it is for a player. Every stop is looked
// through before this returns, so the ceiling, glass and shaders exist before the recording, and
// each look's draw counts are read then: reading them walks the scene, which would cost frame time.
async function startTour({ view, seconds }) {
  const P = window.__perf;
  const R = window.__HITL.controls.renderer;
  const fp = R.firstPerson;
  if (!fp) throw new Error('first person: this build has no first-person view');
  const frame = () => new Promise((ok) => requestAnimationFrame(ok));
  const until = async (what, done) => {
    const t0 = performance.now();
    while (!done()) {
      if (performance.now() - t0 > 60000) throw new Error(`first person: ${what}`);
      await frame();
    }
  };
  await until('the Walk button never entered walk mode', () => {
    const b = document.querySelector('.fp-walk');
    if (b && !b.hidden) b.click();
    return fp.mode() === 'walk';
  });
  await until('no ceiling was built', () => !!R.scene.getObjectByName('ceiling'));
  let stops;
  if (view === 'walk') {
    const lo = { x: Infinity, z: Infinity }, hi = { x: -Infinity, z: -Infinity };
    R.scene.getObjectByName('ceiling').traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      for (const k of ['x', 'z']) { lo[k] = Math.min(lo[k], o.geometry.boundingBox.min[k]); hi[k] = Math.max(hi[k], o.geometry.boundingBox.max[k]); }
    });
    const at = (a, b) => ({ x: (lo.x + hi.x) / 2 + a * (hi.x - lo.x), z: (lo.z + hi.z) / 2 + b * (hi.z - lo.z) });
    const { x, z } = fp.walker;
    stops = [{ x, z }, at(0, 0), at(-0.35, -0.35), at(0.35, -0.35), at(0.35, 0.35), at(-0.35, 0.35)];
  } else {
    let ids = [];
    await until('nobody can be seen through', () => (ids = window.__HITL.state.staff.map((p) => p.id).filter((id) => fp.seeAs(id))).length > 0);
    const n = Math.min(6, ids.length);
    stops = Array.from({ length: n }, (_, i) => ids[Math.floor((i * ids.length) / n)]);
  }
  let stop = -1, turned = 0, held = 0;
  const T = {
    at: null, start: performance.now(), calls: [], tris: [], stray: 0, stops: stops.length,
    step() {
      const u = (T.at ?? (performance.now() - T.start) / (seconds * 1000)) % 1;
      const i = Math.floor(u * stops.length);
      if (view === 'walk') {
        if (i !== stop || fp.mode() !== 'walk') { fp.walk({ ...stops[i], yaw: 0 }); turned = 0; }
        const yaw = (u * stops.length - i) * Math.PI * 2;
        fp.input({ yaw: yaw - turned });
        turned = yaw;
      } else if (i !== stop || fp.mode() !== 'seeAs') {
        // Someone who has left the office hands their turn to the next one who is in.
        for (let k = 0; k < stops.length; k++) { held = (i + k) % stops.length; if (fp.seeAs(stops[held])) break; }
      }
      stop = i;
    },
    check() { if (fp.mode() !== view) T.stray++; },
  };
  P.tour = T;
  const looks = stops.length * 8;
  for (let i = 0; i < looks; i++) {
    T.at = (i + 0.5) / looks;
    await frame(); await frame();
    const { calls, triangles } = R.perf;
    T.calls.push(calls); T.tris.push(triangles);
  }
  T.at = null;
  T.start = performance.now();
}

// What a first-person recording drew: its draw counts over the tour, and whether the ceiling and
// the clear window panes were up.
function tourReport() {
  const T = window.__perf.tour;
  let ceiling = false, panes = 0, clearPanes = 0;
  window.__HITL.controls.renderer.scene.traverse((o) => {
    if (o.name === 'ceiling' && o.visible) ceiling = true;
    if (o.userData.painted) { panes++; if (o.material !== o.userData.painted) clearPanes++; }
  });
  return { calls: T.calls, tris: T.tris, stray: T.stray, stops: T.stops, ceiling, panes, clearPanes };
}

function bundleSizes(dir) {
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(join(dir, 'assets'));
  const sum = (re) => files.filter((f) => re.test(f)).reduce((a, f) => {
    const b = readFileSync(f);
    return { raw: a.raw + b.length, gz: a.gz + gzipSync(b).length };
  }, { raw: 0, gz: 0 });
  return { js: sum(/\.js$/), css: sum(/\.css$/) };
}

// Whether the installed packages are the ones this checkout's lockfile asks for. An optional package
// that is not installed (another platform's binary) does not count.
function installedFor(dir) {
  const packages = (file) => JSON.parse(readFileSync(file, 'utf8')).packages;
  const want = packages(join(dir, 'package-lock.json'));
  const have = packages(join(ROOT, 'node_modules/.package-lock.json'));
  return Object.entries(want).every(([name, p]) => !name || (have[name] ? have[name].version === p.version : p.optional));
}

// A checkout per ref under .vite, or the working tree itself. A ref shares this node_modules unless
// its lockfile asks for other packages; then it gets its own, installed without running their scripts.
function checkout(ref) {
  const sha = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', `${ref}^{commit}`]).toString().trim();
  const dir = join(REF_DIR, sha);
  if (!existsSync(dir)) {
    mkdirSync(REF_DIR, { recursive: true });
    execFileSync('git', ['-C', ROOT, 'worktree', 'add', '--detach', '--quiet', dir, sha]);
    rmSync(join(dir, 'node_modules'), { force: true, recursive: true }); // the post-checkout hook may have linked one already
    if (installedFor(dir)) symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    else {
      console.error(`perf: ${ref} wants other packages than the ones installed here; installing its own`);
      try {
        execFileSync('nice', ['-n', '10', 'npm', 'ci', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund', '--loglevel', 'error'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
      } catch {
        console.error(`perf: could not install the packages of ${ref}`);
        removeRefWorktrees();
        process.exit(1);
      }
    }
  }
  return { label: ref === sha ? sha : `${ref}(${sha})`, root: dir };
}

async function prepare({ label, root }) {
  const outDir = join(root, '.vite/perf-dist');
  execFileSync('nice', ['-n', '10', 'node', join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error', '--outDir', outDir, '--emptyOutDir', ...(PROFILE ? ['--minify', 'false'] : [])], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const server = await preview({ root, configFile: join(root, 'vite.config.js'), logLevel: 'error', build: { outDir }, preview: { port: 0, strictPort: false } });
  const late = SCENES.includes('late') ? await lateSave(root) : null;
  return { label, root, server, base: server.resolvedUrls.local[0], bundle: bundleSizes(outDir), late, scenes: {} };
}

const browserArgs = [...(UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), '--enable-precise-memory-info'];

// Installed before every other script under --counts: seeded Math.random, a clock that only
// __pump moves, and animation frames that wait for it. __reseed restarts the random stream once
// loading, whose draws depend on the order files arrive in, is done.
function holdClock() {
  let s = 2468013, t = 0, queue = [];
  Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  window.__reseed = () => { s = 1234567; };
  performance.now = () => t;
  Date.now = () => 1700000000000 + t;
  window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
  window.__pump = (ms) => {
    t += ms;
    const due = queue;
    queue = [];
    for (const cb of due) cb(t);
  };
}

// Installed under --counts: __programNames lists the shader programs alive now, each by its three.js
// name or material type and its feature defines, so a program over budget can be told from the rest.
function namePrograms() {
  const P = WebGL2RenderingContext.prototype, sources = new WeakMap(), attached = new WeakMap(), live = new Map();
  const watch = (method, see) => {
    const real = P[method];
    P[method] = function (...args) { see(...args); return real.apply(this, args); };
  };
  watch('shaderSource', (shader, source) => sources.set(shader, source));
  watch('attachShader', (program, shader) => attached.set(program, `${attached.get(program) ?? ''}\n${sources.get(shader) ?? ''}`));
  watch('linkProgram', (program) => {
    const all = attached.get(program) ?? '';
    const name = /#define SHADER_NAME (\S+)/.exec(all)?.[1] ?? /#define SHADER_TYPE (\S+)/.exec(all)?.[1] ?? 'unnamed';
    const defines = new Set([...all.matchAll(/^#define (USE_\w+|DOUBLE_SIDED|FLIP_SIDED|FLAT_SHADED|OPAQUE|TOON)\b/gm)].map((m) => m[1]));
    live.set(program, `${name} [${[...defines].sort().join(' ')}]`);
  });
  watch('deleteProgram', (program) => live.delete(program));
  window.__programNames = () => [...live.values()].sort();
}

// The most of each renderer count over COUNT_MOMENTS moments of the real game loop.
async function measureCounts(browser, b, scene, quality) {
  const def = SCENE_DEFS[scene];
  if (def.moment || def.view || def.late) throw new Error(`--counts does not take the ${scene} scene`);
  const q = new URLSearchParams(def.query);
  q.set('quality', quality);
  // The game's cap would hold back frames that come at no time at all, as they do while it boots.
  q.set('framecap', 'off');
  for (const [k, v] of new URLSearchParams(b.query)) q.set(k, v);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(holdClock);
    await page.addInitScript(instrument);
    await page.addInitScript(namePrograms);
    await page.goto(`${b.base}?${q}`, { waitUntil: 'load' });
    const t0 = Date.now();
    while (!(await page.evaluate(() => { window.__pump?.(0); return window.__HITL_READY === true; }))) {
      if (Date.now() - t0 > 120000) {
        const at = await page.evaluate(() => `HITL ${!!window.__HITL}, boot error ${window.__HITL_BOOT_ERROR ?? 'none'}`);
        throw new Error(`${b.label} ${scene}/${quality}: the game never booted (${at}): ${errors.join(' | ')}`);
      }
      await page.waitForTimeout(20);
    }
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => { window.__reseed(); window.__perf.wrapRender(); });
    if (def.setup) await page.evaluate(def.setup);
    if (def.setup === PREINTERNET_PROPS) {
      const got = await page.evaluate(() => window.__perfProps);
      if (!got?.disk_duplicator || !got?.retail_shelf) throw new Error(`could not place the pre-internet props: ${JSON.stringify(got)}`);
    }
    // Frames between moments only update the game. A frame drawn after such a gap redraws every cached
    // picture at once, so each moment draws one frame to catch up and counts the two after it. The
    // first moments after a scene is set up still compile shaders, so they are not counted.
    const most = {};
    // The programs alive at the moment with the most of them.
    let programNames;
    for (let m = -SETTLE_MOMENTS; m < COUNT_MOMENTS; m++) {
      await page.evaluate(KEEP_PLAYING);
      // The pause between moments lets anything still loading arrive.
      await page.waitForTimeout(10);
      const seen = await page.evaluate((frames) => {
        const out = {};
        for (let i = 0; i < frames; i++) {
          window.__perf.skip = i < frames - 3;
          window.__pump(1000 / 30);
          if (i < frames - 2) continue;
          const p = window.__HITL.controls.renderer.perf;
          for (const k of ['calls', 'triangles', 'programs', 'textures', 'geometries', 'meshes']) out[k] = Math.max(out[k] ?? 0, p[k]);
        }
        return out;
      }, FRAMES_PER_MOMENT);
      if (m < 0) continue;
      if (seen.programs > (most.programs ?? 0)) programNames = await page.evaluate(() => window.__programNames());
      for (const [k, v] of Object.entries(seen)) most[k] = Math.max(most[k] ?? 0, v);
    }
    if (errors.length) throw new Error(`${b.label} ${scene}/${quality}: page errors: ${errors.slice(0, 3).join(' | ')}`);
    return { p50: NaN, render: NaN, ...most, programNames };
  } finally {
    await ctx.close();
  }
}

async function measure(browser, b, scene, quality) {
  if (COUNTS) return measureCounts(browser, b, scene, quality);
  const def = SCENE_DEFS[scene];
  const q = new URLSearchParams(def.query);
  q.set('quality', quality);
  for (const [k, v] of new URLSearchParams(b.query)) q.set(k, v);
  // Under lifted browser limits the game's own cap would skip most callbacks, and each would count as a frame.
  if (UNCAPPED) q.set('framecap', 'off');
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (PHASES) await page.addInitScript(() => { window.__PHASES = true; });
  if (GL === 'igpu') await page.addInitScript(() => { window.__GPUTIME = true; });
  await page.addInitScript(instrument);
  if (def.late) await page.addInitScript((entries) => { for (const [k, v] of entries) localStorage.setItem(k, v); }, b.late.entries);
  const t0 = Date.now();
  await page.goto(`${b.base}?${q}`, { waitUntil: 'load' });
  await waitForBoot(page, { timeout: 120000 });
  const loadMs = Date.now() - t0;
  if (def.late) {
    const res = await page.evaluate(() => window.__HITL.controls.continueGame());
    if (!res?.ok) throw new Error(`late: continueGame failed: ${JSON.stringify(res)}`);
    await page.evaluate(() => window.__HITL.setSpeed(1));
  }
  await page.evaluate(() => window.__perf.wrapRender());
  if (def.setup) await page.evaluate(def.setup);
  if (def.setup === PREINTERNET_PROPS) {
    const got = await page.evaluate(() => window.__perfProps);
    if (!got?.disk_duplicator || !got?.retail_shelf) throw new Error(`could not place the pre-internet props: ${JSON.stringify(got)}`);
  }
  // A moment is left alone: the Escape that closes cards would also skip it.
  const keep = def.moment ? null : setInterval(() => { page.evaluate(KEEP_PLAYING).catch(() => {}); }, 1000);
  let before = null;
  const cdp = await ctx.newCDPSession(page);
  let profile = null;
  try {
    if (def.view) await page.evaluate(startTour, { view: def.view, seconds: SECONDS });
    await page.waitForTimeout(WARMUP * 1000);
    if (PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
    await page.evaluate(() => { const P = window.__perf; if (P.tour) P.tour.start = performance.now(); P.on = true; });
    if (def.moment) {
      await page.waitForTimeout(1000);
      before = await page.evaluate(() => ({ ...window.__HITL.controls.renderer.perf }));
      await page.evaluate((code) => new Promise((ok, fail) => requestAnimationFrame(() => { try { (0, eval)(code); ok(); } catch (e) { fail(e); } })), def.moment.trigger);
      await page.waitForTimeout(def.moment.seconds * 1000);
      const missed = await page.evaluate(() => (window.__moment.seen() ? null : window.__moment.why ?? 'it never happened'));
      if (missed) throw new Error(`${b.label} ${scene}/${quality}: the moment did not play: ${missed}`);
    } else await page.waitForTimeout(SECONDS * 1000);
    await page.evaluate(() => { window.__perf.on = false; });
    if (PROFILE) profile = (await cdp.send('Profiler.stop')).profile;
  } finally {
    clearInterval(keep);
  }
  const raw = await page.evaluate(() => {
    const P = window.__perf;
    const ts = [...P.frames.keys()].sort((a, c) => a - c);
    return {
      ts, cpu: ts.map((t) => P.frames.get(t)), render: P.render, gpu: P.gpu, mutations: P.mutations,
      info: window.__HITL.controls.renderer?.perf ?? null,
      phases: [...P.phases].map(([k, e]) => [k, e.ms, e.draws]),
    };
  });
  const tour = def.view ? await page.evaluate(tourReport) : null;
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const dom = await cdp.send('Memory.getDOMCounters');
  await ctx.close();
  const where = `${b.label} ${scene}/${quality}`;
  if (errors.length) throw new Error(`${where}: page errors: ${errors.slice(0, 3).join(' | ')}`);
  if (tour && (tour.stray || !tour.ceiling || tour.clearPanes < tour.panes)) {
    throw new Error(`${where}: not a first-person recording: ${tour.stray} frame(s) outside ${def.view}, ceiling ${tour.ceiling ? 'up' : 'missing'}, ${tour.clearPanes}/${tour.panes} panes clear`);
  }
  const gaps = raw.ts.slice(1).map((t, i) => t - raw.ts[i]);
  return {
    frames: raw.ts.length, p50: quantile(gaps, 0.5), p95: quantile(gaps, 0.95), cpu: median(raw.cpu), render: median(raw.render),
    render95: quantile(raw.render, 0.95),
    // The longest freeze of a moment, and what was built for the first time while it played.
    ...(def.moment && {
      stall: Math.max(...gaps),
      work: Math.max(...raw.cpu),
      newPrograms: raw.info.programs - before.programs,
      newTextures: raw.info.textures - before.textures,
      newGeometries: raw.info.geometries - before.geometries,
    }),
    ...(GL === 'igpu' && { gpu: median(raw.gpu), gpuFrames: raw.gpu.length }),
    calls: raw.info?.calls, triangles: raw.info?.triangles, geometries: raw.info?.geometries, textures: raw.info?.textures,
    programs: raw.info?.programs, meshes: raw.info?.meshes, heapMB: heap.usedSize / 2 ** 20, dom: dom.nodes,
    mutPerSec: raw.mutations / SECONDS, loadMs, profile: profile && selfTimes(profile),
    phases: PHASES ? raw.phases.map(([k, ms, d]) => ({ pass: k, ms: median(ms), draws: median(d), frames: ms.length })) : undefined,
    // A first-person view's counts change with every look, so they are the tour's median and maximum.
    ...(tour && {
      calls: median(tour.calls), callsMax: Math.max(...tour.calls), triangles: median(tour.tris), trianglesMax: Math.max(...tour.tris),
      stops: tour.stops, panes: tour.panes,
    }),
  };
}

// Self time per function from a CPU profile, as { 'name file:line': ms }.
function selfTimes(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const out = {};
  const dts = profile.timeDeltas;
  for (let i = 0; i < profile.samples.length; i++) {
    const f = byId.get(profile.samples[i]).callFrame;
    const file = f.url ? f.url.replace(/^.*\/(assets|src|node_modules)\//, '$1/') : '';
    const key = `${f.functionName || '(anon)'} ${file}${file ? `:${f.lineNumber + 1}` : ''}`;
    out[key] = (out[key] ?? 0) + (dts[i + 1] ?? 0) / 1000;
  }
  return out;
}

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-');
const pad = (x, n) => String(x ?? '-').padStart(n);
function formatRow(label, key, r) {
  const k = (x) => (Number.isFinite(x) ? `${Math.round(x / 1000)}k` : '-');
  const gpu = r.gpu === undefined ? '' : `gpu ${pad(f1(r.gpu), 6)} (${Math.round(r.gpuFrames)} frames)  `;
  return `${label.padEnd(12)} ${key.padEnd(11)} ${gpu}p50${pad(f1(r.p50), 6)}  p95 ${pad(f1(r.p95), 6)}  cpu ${pad(f1(r.cpu), 5)}  render ${pad(f1(r.render), 6)}  best ${pad(f1(r.best), 6)}`
    + `  calls ${pad(r.calls, 4)}  tris ${pad(k(r.triangles), 5)}  meshes ${pad(r.meshes, 4)}  geo ${pad(r.geometries, 4)}  tex ${pad(r.textures, 3)}`
    + `  prog ${pad(r.programs, 3)}  heap ${pad(f1(r.heapMB), 5)}MB  dom ${pad(r.dom, 5)}  mut/s ${pad(f1(r.mutPerSec), 6)}`;
}

// A first-person view beside the overhead view of the same office: each timing as inside/overhead.
function formatVersus(label, key, r, over) {
  const ms = (m) => `${m.replace('render95', 'render p95')} ${f1(r[m])}/${f1(over[m])}ms x${(r[m] / over[m]).toFixed(2)}`;
  const k = (x) => `${Math.round(x / 1000)}k`;
  return `${label.padEnd(12)} ${key.padEnd(17)} vs overhead: ${['render', 'render95', 'p50', 'p95', 'cpu'].map(ms).join('  ')}`
    + `  calls ${Math.round(r.calls)} (max ${Math.round(r.callsMax)})/${over.calls}  tris ${k(r.triangles)} (max ${k(r.trianglesMax)})/${k(over.triangles)}  clear pane meshes ${r.panes}`;
}

// Ref worktrees go away however the run ends, including timeout's SIGTERM and Ctrl-C.
function removeRefWorktrees() {
  if (!REFS || !existsSync(REF_DIR)) return;
  for (const d of readdirSync(REF_DIR)) {
    try { execFileSync('git', ['-C', ROOT, 'worktree', 'remove', '--force', join(REF_DIR, d)], { stdio: 'ignore' }); } catch { /* already gone */ }
  }
  rmSync(REF_DIR, { recursive: true, force: true });
  try { execFileSync('git', ['-C', ROOT, 'worktree', 'prune']); } catch { /* nothing to prune */ }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { removeRefWorktrees(); process.exit(130); });

const specs = REFS ? REFS.map(checkout) : [{ label: 'worktree', root: ROOT }];
const builds = [];
for (const s of specs) builds.push(await prepare(s));
// One entry per measured configuration: each build, once per variant.
const configs = VARIANTS ? builds.flatMap((b) => VARIANTS.map((v) => ({ ...b, label: REFS ? `${b.label}:${v.name}` : v.name, query: v.query, base0: b, scenes: {} }))) : builds;
let quiet = null;
if (QUIET !== null) {
  try {
    quiet = await takeQuietWindow(QUIET);
  } catch (e) {
    console.error(`perf: ${e.message}`);
    for (const b of builds) await b.server.close();
    removeRefWorktrees();
    process.exit(1);
  }
}
const { browser, renderer: glName } = await launchChromium(chromium, { mode: GL, label: 'perf', args: browserArgs, executablePath: browserExecutable() });

const affinity = CPUS ?? 'all';
const kb = (n) => `${Math.round(n / 1024)}KB`;
// Machine load next to every result: timings taken on a busy machine aren't a baseline.
const load = () => loadavg()[0].toFixed(1);
const loadAtStart = load();
console.log(`perf  gl=${GL} size=${W}x${H} runs=${RUNS} warmup=${WARMUP}s seconds=${SECONDS} cpus=${affinity ?? '?'}/${cpus().length} load=${loadAtStart}${UNCAPPED ? ' uncapped' : ' capped'}${quiet ? ` quiet=${QUIET}m` : ''}`);
for (const b of builds) {
  console.log(`build ${b.label.padEnd(12)}${PROFILE ? " (unminified)" : ""} js ${kb(b.bundle.js.raw)} (gz ${kb(b.bundle.js.gz)})  css ${kb(b.bundle.css.raw)} (gz ${kb(b.bundle.css.gz)})`
    + (b.late ? `  late: week ${b.late.week} stage ${b.late.stage} staff ${b.late.staff}${b.late.over ? ' (over)' : ''}` : ''));
}
// Scenes of one office (its overhead view and the views from inside) are measured together.
const groups = Map.groupBy(SCENES, (s) => SCENE_DEFS[s].office ?? s);
let exitCode = 0;
try {
  for (const [office, scenes] of groups) {
    for (const quality of QUALITIES) {
      const runs = new Map(scenes.map((s) => [s, new Map(configs.map((b) => [b, []]))]));
      const release = await takeRenderLock();
      // Alternate views and builds run by run (A B B A ...) so drift in machine load hits each alike.
      try {
        for (let i = 0; i < RUNS; i++) {
          const order = (xs) => (i % 2 ? [...xs].reverse() : xs);
          for (const scene of order(scenes)) for (const b of order(configs)) runs.get(scene).get(b).push(await measure(browser, b, scene, quality));
        }
      } finally {
        release();
      }
      for (const scene of scenes) {
        const key = `${scene}/${quality}`;
        for (const b of configs) {
          const rs = runs.get(scene).get(b);
          const keys = Object.keys(rs[0]).filter((k) => typeof rs[0][k] === 'number');
          const med = Object.fromEntries(keys.map((k) => [k, median(rs.map((r) => r[k]))]));
          // The fastest run: other jobs on shared cores only ever add time, so it is the steadiest figure.
          med.best = Math.min(...rs.map((r) => r.render));
          // A real freeze happens in every run, and load only lengthens one, so the least is the moment's own.
          if (rs[0].stall !== undefined) med.stall = Math.min(...rs.map((r) => r.stall));
          if (COUNTS) med.programNames = rs.reduce((a, r) => (r.programs > a.programs ? r : a)).programNames;
          med.load = +load();
          if (quiet?.ended) med.quietEnded = 1;
          b.scenes[key] = { ...med, spread: { p50: rs.map((r) => +r.p50.toFixed(2)), render: rs.map((r) => +r.render.toFixed(2)), ...(GL === 'igpu' && { gpu: rs.map((r) => +r.gpu.toFixed(2)) }) } };
          console.log(`${formatRow(b.label, key, med)}  load ${med.load}${med.quietEnded ? '  (after the quiet window)' : ''}`);
          if (med.stall !== undefined) {
            console.log(`${b.label.padEnd(12)} ${key.padEnd(11)} moment: longest freeze ${f1(med.stall)}ms (runs ${rs.map((r) => Math.round(r.stall)).join('/')})  longest frame work ${f1(med.work)}ms`
              + `  first built: ${med.newPrograms} shaders, ${med.newTextures} textures, ${med.newGeometries} geometries`);
          }
          if (PHASES) {
            for (const ph of rs[Math.floor(rs.length / 2)].phases) console.log(`  phase ${ph.pass.padEnd(14)} ${f1(ph.ms).padStart(8)}ms  draws ${String(ph.draws).padStart(4)}`);
          }
          if (PROFILE) {
            const total = {};
            for (const r of rs) for (const [k, ms] of Object.entries(r.profile)) total[k] = (total[k] ?? 0) + ms / rs.length;
            const all = Object.values(total).reduce((a, x) => a + x, 0);
            for (const [k, ms] of Object.entries(total).sort((a, c) => c[1] - a[1]).slice(0, 15)) {
              console.log(`  prof ${(ms / SECONDS).toFixed(1).padStart(6)}ms/s ${((100 * ms) / all).toFixed(1).padStart(5)}%  ${k}`);
            }
          }
        }
        const metric = GL === 'igpu' ? 'gpu' : 'render';
        const later = VARIANTS ? configs.filter((c, i) => i % VARIANTS.length) : GL === 'igpu' ? configs.slice(1) : [];
        for (const b of later) {
          const first = VARIANTS ? configs.find((x) => x.base0 === b.base0) : configs[0];
          const ratios = runs.get(scene).get(b).map((r, i) => r[metric] / runs.get(scene).get(first)[i][metric]);
          const x = (v) => `x${v.toFixed(2)}`;
          b.scenes[key].versus = { of: first.label, metric, median: median(ratios), min: Math.min(...ratios), max: Math.max(...ratios) };
          console.log(`${b.label.padEnd(12)} ${key.padEnd(11)} ${metric} vs ${first.label}: ${x(median(ratios))} (${x(Math.min(...ratios))} to ${x(Math.max(...ratios))})`);
        }
      }
      for (const scene of scenes.filter((s) => SCENE_DEFS[s].view && scenes.includes(office))) {
        for (const b of configs) console.log(formatVersus(b.label, `${scene}/${quality}`, b.scenes[`${scene}/${quality}`], b.scenes[`${office}/${quality}`]));
      }
    }
  }
} catch (e) {
  console.error(`perf: ${e.message}`);
  exitCode = 1;
} finally {
  await browser.close();
  await quiet?.release();
  for (const b of builds) await b.server.close();
  removeRefWorktrees();
}
const jsonOut = arg('json', null);
if (typeof jsonOut === 'string') {
  const out = {
    gl: GL, glName, size: `${W}x${H}`, runs: RUNS, warmup: WARMUP, seconds: SECONDS, cpus: affinity, hostCpus: cpus().length, loadAtStart: +loadAtStart, capped: !UNCAPPED, quiet: QUIET,
    builds: configs.map((b) => ({ label: b.label, query: b.query, bundle: b.bundle, late: b.late && { week: b.late.week, stage: b.late.stage, staff: b.late.staff }, scenes: b.scenes })),
  };
  mkdirSync(resolve(jsonOut, '..'), { recursive: true });
  writeFileSync(jsonOut, `${JSON.stringify(out, null, 2)}\n`);
}
process.exit(exitCode);
