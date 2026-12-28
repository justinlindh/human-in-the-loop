import * as THREE from 'three';
import { withoutLeastLight } from './bake.js';
import { createCharacter } from './character.js';
import { EXPRESSIONS } from './face.js';
import { ROLE_COLORS, PALETTE } from './palette.js';

// Menu portraits rendered from the same chibi builder the office uses: head and shoulders from a
// three-quarter angle on a transparent background.
//
// portrait(person, { size }) -> image URL | null   cached; null until rendered (a few per frame),
//                                                     then window 'hitl:portraits' fires as each lands
// person.expression (optional, an EXPRESSIONS name such as R.face(id).name) shows that face
// instead of the mood's own; listen for 'hitl:faceChange' to know when it changes.
// portraitLive(person, { size }) -> { el, dispose }  a canvas redrawn each frame (idle, blinks)
//
// One small offscreen WebGL renderer serves both; no post chain.

const BUCKETS = [64, 128, 176];
const MAX_CACHE = 320;
const PER_FRAME = 1;             // portraits rendered per frame (each is a few ms of GPU work)
const MAX_LIVE = 3;
const IDEA_T = 0.45;            // seconds into the wave for the "has an idea" frame: the hand is up
export const IDEA_YAW = -0.3;         // radians the body turns for that frame
const FIT = 0.95;               // how far to each side of the frame a raised hand and big hair may reach
const LOOK_AT = new THREE.Vector3(0, 0.86, 0);   // the point the camera looks at
const PORTRAIT_YAW = 0.5;      // radians the camera stands round from the front
const PORTRAIT_TILT = 0.16 / 2.1; // camera rise per metre of distance: a little above eye level
const CARI_SHOULDERS = 0.3;     // caricature: shoulder band below the chin, in head heights
const CARI_HEADROOM = 0.06;     // and space above the head
const CARI_DEPTH = 0.15;        // metres from the head's middle to its front, so the face fits too

const bucketFor = (px) => BUCKETS.find((b) => b >= px) ?? BUCKETS[BUCKETS.length - 1];

function keyOf(p, px) {
  return `${p.id}|${p.role}|${p.mood ?? 'ok'}|${p.expression ?? ''}|${p.legend ? 1 : 0}|${p.roleColor ?? ''}|${p.pose ?? ''}${p.poseT ?? ''}|${JSON.stringify(p.appearance ?? {})}|${px}`;
}

// Three-quarter view, a little above eye level, framing head and shoulders: eyes a little above the
// middle, shoulders and the role garment in view, room for hats.
export function portraitCamera() {
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 20), d = 2.1;
  camera.position.set(Math.sin(PORTRAIT_YAW) * d, LOOK_AT.y + d * PORTRAIT_TILT, Math.cos(PORTRAIT_YAW) * d);
  camera.lookAt(LOOK_AT);
  return camera;
}

// How far a character's head and hands reach across the camera's frame, -1 to 1 being its edges.
export function reachAcross(c, camera) {
  camera.updateMatrixWorld();
  c.root.updateMatrixWorld(true);
  let lo = Infinity, hi = -Infinity;
  const v = new THREE.Vector3();
  c.root.traverse((o) => {
    if (!o.isMesh || !['head', 'armL', 'armR'].includes(o.userData.part)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).project(camera);
      if (Math.abs(v.y) < 1) { lo = Math.min(lo, v.x); hi = Math.max(hi, v.x); }
    }
  });
  return [lo, hi];
}
// Moves and shrinks a character until their head and raised hand both fit the frame from side to side.
export function fitAcross(c, camera) {
  const [lo, hi] = reachAcross(c, camera);
  if (lo > -FIT && hi < FIT) return;
  const k = Math.min(1, (2 * FIT) / (hi - lo)), mid = Math.max(hi * k - FIT, Math.min(0, lo * k + FIT));
  const metres = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(LOOK_AT);
  c.root.scale.multiplyScalar(k);
  c.root.position.copy(LOOK_AT).multiplyScalar(1 - k)
    .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), -mid * metres);
}

export function createPortraits({ ready, lowQuality = () => false, wardrobe = () => null, dressed = (person) => person }) {
  let gl = null;
  let compiled = false;
  let scene, camera, probe;
  const cache = new Map();     // key -> url (insertion order doubles as LRU)
  const queue = new Map();     // key -> { person, px }
  const pending = new Set();   // keys rendered and being encoded
  const live = new Set();

  function init() {
    if (gl) return true;
    const canvas = document.createElement('canvas');
    try {
      gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    } catch {
      gl = null;
      return false;
    }
    // Shader status checks are synchronous GPU round trips; programs compile in parallel instead.
    gl.debug.checkShaderErrors = false;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.toneMapping = THREE.NeutralToneMapping;     // as the office (index.js), so a face matches its owner
    gl.toneMappingExposure = 1.15;
    gl.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(new THREE.Color(PALETTE.hemi_sky_day), new THREE.Color(PALETTE.paper), 2.1));
    const key = new THREE.DirectionalLight(new THREE.Color(PALETTE.room_sun), 2.5);
    key.position.set(1.2, 2.2, 2.0);
    scene.add(key);
    const rim = new THREE.DirectionalLight(new THREE.Color(PALETTE.screen_cyan), 1.1);
    rim.position.set(-1.5, 1.4, -1.6);
    scene.add(rim);
    camera = portraitCamera();
    // Warm the programs up asynchronously with a sample character; portraits wait until ready.
    // The probe is kept (out of the scene) so its programs stay cached: disposing the last user of
    // a program frees it, and every portrait would then compile it again synchronously. Its own id
    // keeps it off the renderer's shared 'timing' stream, which only pages with a UI would draw from.
    probe = build({ id: 'portrait-probe', appearance: {}, role: 'engineer', mood: 'ok' });
    gl.compileAsync(scene, camera).then(() => { compiled = true; }, () => { compiled = true; }).finally(() => scene.remove(probe.root));
    return true;
  }

  function build(person, caricature = false) {
    const c = createCharacter(person.appearance ?? {}, person.roleColor ?? ROLE_COLORS[person.role], { role: person.role, seed: person.id, voice: person.voice?.set,
      wardrobe: Object.hasOwn(person, 'wardrobe') ? person.wardrobe : wardrobe() });
    if (caricature) {
      // Big head, small body: the party-favour caricature look.
      c.head.scale.setScalar(1.45);
      c.root.scale.set(0.92, 0.82, 0.92);
    }
    c.setRingScale(0.0001);
    c.pickProxy.visible = false;
    c.setMood(person.mood && person.mood !== 'away' ? person.mood : 'ok');
    c.setLegend(!!person.legend);
    // person.expression (an EXPRESSIONS name, as R.face(id).name gives it): the face the scene shows.
    // An extra short step lets the face blend all the way in before the frame is drawn.
    if (person.expression && EXPRESSIONS[person.expression] && person.expression !== c.expression) { c.express(person.expression, { hold: Infinity, blend: 0.01 }); c.update(0.1); }
    // 'idea': a hand up, for someone who has something to say (the UI adds its own badge).
    c.setAnim(person.pose === 'idea' ? 'wave' : 'idle');
    // The body turns a little so the raised hand sits beside the face, inside the frame.
    if (person.pose === 'idea') c.root.rotation.y = IDEA_YAW;
    c.update(person.pose === 'idea' ? person.poseT ?? IDEA_T : 0.016);
    scene.add(c.root);
    if (person.pose === 'idea') fitAcross(c, camera);
    return c;
  }
  function draw(px) {
    gl.setPixelRatio(1);
    gl.setSize(px, px, false);
    withoutLeastLight(() => gl.render(scene, camera));
  }

  // Encoding happens in a worker: the main thread only renders (a few ms) and reads the pixels
  // back. Without worker support it falls back to toBlob, which may encode on the main thread.
  let worker = null;
  const waiting = new Map();
  let nextId = 0;
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      worker = new Worker(new URL('./portraitEncoder.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const cb = waiting.get(e.data.id); waiting.delete(e.data.id); cb?.(e.data.blob ? URL.createObjectURL(e.data.blob) : null); };
      worker.onerror = () => { worker = null; for (const cb of waiting.values()) cb(null); waiting.clear(); };
    }
  } catch { worker = null; }

  function renderStatic(person, px, done) {
    const c = build(person);
    draw(px);
    c.dispose();
    const ctx = gl.getContext();
    if (worker && typeof WebGL2RenderingContext !== 'undefined' && ctx instanceof WebGL2RenderingContext) {
      // Asynchronous readback: copy into a pixel buffer and wait on a fence, polled each frame, so
      // the main thread never stalls for the GPU (shader compiles, a software renderer).
      const buf = ctx.createBuffer();
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, buf);
      ctx.bufferData(ctx.PIXEL_PACK_BUFFER, px * px * 4, ctx.STREAM_READ);
      ctx.readPixels(0, 0, px, px, ctx.RGBA, ctx.UNSIGNED_BYTE, 0);
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, null);
      const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
      ctx.flush();
      reads.push({ ctx, buf, sync, px, done });
      return;
    }
    const copy = document.createElement('canvas');
    copy.width = copy.height = px;
    copy.getContext('2d').drawImage(gl.domElement, 0, 0, px, px);
    copy.toBlob((blob) => done(blob ? URL.createObjectURL(blob) : null), 'image/png');
  }

  function portrait(person, { size = 64 } = {}) {
    if (!person) return null;
    person = dressed(person);
    const px = bucketFor(Math.round(size * Math.min(2, devicePixelRatio || 1)));
    const era = wardrobe();
    const k = `${keyOf(person, px)}|${era ?? ''}`;
    const hit = cache.get(k);
    if (hit) { cache.delete(k); cache.set(k, hit); return hit; }
    if (!queue.has(k) && !pending.has(k)) queue.set(k, { person: { ...person, wardrobe: era, appearance: { ...(person.appearance ?? {}) } }, px });
    return null;
  }

  function portraitLive(person, { size = 88 } = {}) {
    const px = bucketFor(Math.round(size * Math.min(2, devicePixelRatio || 1)));
    const el = document.createElement('canvas');
    el.width = el.height = px;
    el.style.width = el.style.height = `${size}px`;
    const entry = { el, ctx: el.getContext('2d'), person: { ...dressed(person) }, px, char: null, dead: false };
    // Low quality keeps a single live portrait and redraws it at half rate.
    if (live.size >= (lowQuality() ? 1 : MAX_LIVE)) {
      // Over the cap: a static image drawn once it exists.
      entry.staticOnly = true;
    }
    live.add(entry);
    return {
      el,
      dispose() {
        entry.dead = true;
        entry.char?.dispose();
        entry.char = null;
        live.delete(entry);
      },
    };
  }

  const reads = [];
  function pollReads() {
    for (let i = reads.length - 1; i >= 0; i--) {
      const r = reads[i];
      const st = r.ctx.clientWaitSync(r.sync, 0, 0);
      if (st !== r.ctx.ALREADY_SIGNALED && st !== r.ctx.CONDITION_SATISFIED) continue;
      reads.splice(i, 1);
      r.ctx.deleteSync(r.sync);
      const pixels = new Uint8Array(r.px * r.px * 4);
      r.ctx.bindBuffer(r.ctx.PIXEL_PACK_BUFFER, r.buf);
      r.ctx.getBufferSubData(r.ctx.PIXEL_PACK_BUFFER, 0, pixels);
      r.ctx.bindBuffer(r.ctx.PIXEL_PACK_BUFFER, null);
      r.ctx.deleteBuffer(r.buf);
      const id = nextId++;
      waiting.set(id, r.done);
      worker.postMessage({ id, w: r.px, h: r.px, pixels: pixels.buffer }, [pixels.buffer]);
    }
  }

  function update(dt) {
    if (reads.length) pollReads();
    if (!ready() || (!queue.size && !live.size)) return;
    if (!init()) return;
    if (!compiled) return;
    let n = 0;
    for (const [k, job] of queue) {
      if (n++ >= PER_FRAME || reads.length) break;
      queue.delete(k);
      pending.add(k);
      renderStatic(job.person, job.px, (url) => {
        pending.delete(k);
        if (!url) return;
        cache.set(k, url);
        while (cache.size > MAX_CACHE) {
          const old = cache.keys().next().value;
          const u = cache.get(old);
          if (u?.startsWith('blob:')) URL.revokeObjectURL(u);
          cache.delete(old);
        }
        dispatchEvent(new Event('hitl:portraits'));
      });
    }
    for (const e of live) {
      const era = wardrobe();
      if (e.wardrobe !== era) { e.wardrobe = era; e.drawn = false; }
      if (e.staticOnly) {
        const url = portrait(e.person, { size: e.px });
        if (url && !e.drawn) {
          const img = new Image();
          img.onload = () => { if (!e.dead) e.ctx.drawImage(img, 0, 0, e.px, e.px); };
          img.src = url;
          e.drawn = true;
        }
        continue;
      }
      e.acc = (e.acc ?? 0) + dt;
      if (lowQuality() && e.char && (e.skip = !e.skip)) continue;
      if (!e.char) e.char = build(e.person);
      else scene.add(e.char.root);
      e.char.setWardrobe(era);
      e.char.update(e.acc);
      e.acc = 0;
      draw(e.px);
      e.ctx.clearRect(0, 0, e.px, e.px);
      e.ctx.drawImage(gl.domElement, 0, 0, e.px, e.px);
      scene.remove(e.char.root);
    }
  }

  // A one-off caricature canvas (big head, beaming) for a framed picture in the office. The big
  // head on a short body sits lower and larger than the menu framing expects, so the camera frames
  // the head itself: hat or hair to chin, then a band of shoulder below.
  function caricature(person, px = 256) {
    if (!ready() || !init()) return null;
    const c = build({ ...dressed(person), mood: 'ok' }, true);
    c.setAnim('celebrate');
    c.update(0.25);
    c.root.updateMatrixWorld(true);
    // Per vertex: the face's morph targets and the pose's head tilt would inflate a bounds box.
    const head = new THREE.Box3().setFromObject(c.head, true);
    const h = head.max.y - head.min.y;
    const bottom = head.min.y - h * CARI_SHOULDERS, top = head.max.y + h * CARI_HEADROOM;
    const mid = head.getCenter(new THREE.Vector3());
    mid.y = (bottom + top) / 2;
    const d = (top - bottom) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + CARI_DEPTH;
    const was = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
    camera.position.set(mid.x + Math.sin(PORTRAIT_YAW) * d, mid.y + d * PORTRAIT_TILT, mid.z + Math.cos(PORTRAIT_YAW) * d);
    camera.lookAt(mid);
    const out = document.createElement('canvas');
    out.width = out.height = px;
    // A caricature can't wait for the warm-up like update() does, so the probe sits this draw out.
    const probeShown = probe.root.visible;
    probe.root.visible = false;
    draw(px);
    probe.root.visible = probeShown;
    camera.position.copy(was.pos);
    camera.quaternion.copy(was.quat);
    out.getContext('2d').drawImage(gl.domElement, 0, 0, px, px);
    c.dispose();
    return out;
  }

  return {
    portrait, portraitLive, update, caricature,
    get stats() { return { cached: cache.size, queued: queue.size, live: live.size }; },
  };
}
