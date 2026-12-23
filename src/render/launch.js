// Launches filmed from close by. The company's first: over a founder's shoulder the build finishes on
// their screen, a hand comes down on the button, the screen goes live, and up go the arms. A later
// one is the same press and cheer in one short shot.
//
// createLaunches({ office, recs, spotlights, fx, low, speed, parent }) -> { start(state, e, after), update(dt), finish(), deskId, active, debug }
//   start   a launch event: true when it is filmed (a new product only, never a later version of one);
//           `after` runs once it is over, however it ended.
//   update  every frame: draws the screen and moves the cast on.
//   deskId  the desk whose screen this scene draws, or null.
// Event hitl:launchScene { active: true, productId, first, press, cheer, seconds } as one starts: when
// the hand lands, when the arms go up and how long it all takes, in seconds from now; and
// { active: false, productId, first } once it is over, however it ended.

import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mat as paint } from './materials.js';
import { mesh, roundedCylinder } from './prims.js';
import { PUSH } from './character.js';
import { askSwoop, LAUNCH, AGAIN } from './swoop.js';

const W = 512, H = 320;
const HEAD_Y = 1.02;            // metres: a seated person's eyes
const DESK_Y = 0.57;
const BUTTON = { side: 0.3, ahead: 0.27, dip: 0.018, pop: 0.25 };   // metres from the seat; pop: seconds
const SWIVEL = 0.8;             // radians a chair turns for the cheer
const announce = (detail) => { if (typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent('hitl:launchScene', { detail })); };
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createLaunches({ office, recs, spotlights, fx, low = () => false, speed = () => 1, parent }) {
  let run = null, ctx = null, tex = null, mat = null, button = null;

  function build() {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    ctx = c.getContext('2d');
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color().setScalar(1.15) });
    button = new THREE.Group();
    button.name = 'launch_button';
    const cap = mesh(roundedCylinder(0.05, 0.054, 0.042, 0.014, 20), paint('alarm_red'), 0, 0.022, 0);
    button.add(mesh(roundedCylinder(0.068, 0.076, 0.03, 0.01, 20), paint('plastic_charcoal')), cap);
    button.userData.cap = cap;
  }
  const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
  function box(x, y, w, h, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
  function draw() {
    const { t, T } = run, live = t - T.press;
    ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (live < 0) {
      const p = 0.9 + 0.1 * ease(t / T.ready), ready = t >= T.ready;
      ctx.fillStyle = P.paper; ctx.font = '700 40px Fredoka, sans-serif';
      ctx.fillText(run.name, W / 2, 62, W - 60);
      box(56, 112, W - 112, 40, 20, '#2b3147');
      box(62, 118, (W - 124) * p, 28, 14, ready ? P.screen_green : P.screen_cyan);
      const pulse = ready ? 1 + 0.05 * Math.sin((t - T.ready) * 12) : 1;
      const w = 210 * pulse, h = 74 * pulse;
      box(W / 2 - w / 2, 232 - h / 2, w, h, 24, ready ? P.screen_amber : '#384062');
      ctx.fillStyle = ready ? P.screen_bg : '#7c86a8'; ctx.font = '700 38px Fredoka, sans-serif';
      ctx.fillText('LAUNCH', W / 2, 234);
    } else {
      // A green flash from the button outward, then the tick.
      ctx.fillStyle = P.screen_green;
      ctx.beginPath(); ctx.arc(W / 2, 232, 40 + 560 * ease(live / 0.28), 0, Math.PI * 2); ctx.fill();
      const k = ease((live - 0.12) / 0.3);
      if (k > 0) {
        ctx.strokeStyle = P.screen_bg; ctx.lineWidth = 26; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(196, 118); ctx.lineTo(236, 158);
        if (k > 0.35) ctx.lineTo(236 + 84 * ((k - 0.35) / 0.65), 158 - 88 * ((k - 0.35) / 0.65));
        ctx.stroke();
        ctx.fillStyle = P.screen_bg; ctx.font = '700 64px Fredoka, sans-serif';
        ctx.globalAlpha = k; ctx.fillText('LIVE!', W / 2, 246); ctx.globalAlpha = 1;
      }
    }
    tex.needsUpdate = true;
  }

  // Someone at their own desk, awake, with nothing else on: a founder, or for a later launch anyone
  // who worked on it.
  function star(state, first) {
    const crew = state.staff.filter((q) => q.founder);
    if (!first) crew.push(...state.staff.filter((q) => !q.founder));
    for (const s of crew) {
      const r = recs.get(s.id), d = r && office.current.desks.find((q) => Math.hypot(q.seat.x - r.pos.x, q.seat.z - r.pos.z) < 0.4);
      if (!d?.screen || !r.char.seated || r.hidden || r.temp || r.path.length) continue;
      const screen = new THREE.Box3().setFromObject(d.screen).getCenter(new THREE.Vector3());
      const heads = [...recs.values()].filter((o) => o !== r && !o.hidden).map((o) => o.char.head.getWorldPosition(new THREE.Vector3()));
      const shot = askSwoop(first ? 'launch' : 'launch_again', { seat: { x: r.pos.x, z: r.pos.z }, screen, head: HEAD_Y, heads });
      if (shot) return { r, d, screen, side: shot.side, end: shot.end };
      if (first) return null;
    }
    return null;
  }

  function start(state, e, after) {
    if (run || spotlights.current()) return false;
    const p = state.products.find((q) => q.id === e.productId);
    if (!p || p.version > 1) return false;
    const first = state.products.length === 1;
    // Top speed is for getting on with it.
    if (!first && speed() >= 4) return false;
    const cast = star(state, first);
    if (!cast) return false;
    const { r, d, screen, side, end } = cast;
    if (!mat) build();
    const T = first ? LAUNCH : AGAIN;
    run = { r, d, side, productId: p.id, end: new THREE.Vector3(...end), yaw: r.yaw, first, T, name: p.name, t: 0, after, old: d.screenKind ?? 'work', back: new THREE.Vector3(r.pos.x - screen.x, 0, r.pos.z - screen.z).normalize() };
    office.setDeskScreen(d.id, mat);
    draw();
    // To the arm's side, along the way they face.
    const { x, z } = run.back, k = side * BUTTON.side;
    button.position.set(r.pos.x - x * BUTTON.ahead + z * k, DESK_Y, r.pos.z - z * BUTTON.ahead - x * k);
    button.scale.setScalar(0.001);
    parent.add(button);
    r.temp = { anim: 'typing', t: 60, keepPos: true, moment: 'launch', stage: { beat: 'press', role: 'founder', target: button } };
    run.key = spotlights.begin(first ? 'launch' : 'launch_again', finish, T.seconds, () => r.pos, () => !!run);
    announce({ active: true, productId: p.id, first, press: T.press, cheer: T.cheer, seconds: T.seconds });
    return true;
  }

  function cheer() {
    run.cheered = true;
    const { r } = run;
    r.temp = { anim: 'growthpumpsit', t: 60, keepPos: true, moment: 'launch', stage: { beat: 'cheer', role: 'founder' } };
    // The short shot stays beside the desk: the chair and the head come round to it.
    if (!run.first) {
      const off = turn(run.yaw, Math.atan2(run.end.x - r.pos.x, run.end.z - r.pos.z));
      const yaw = run.yaw + Math.max(-SWIVEL, Math.min(SWIVEL, off));
      r.temp.tick = (o, dt) => { o.yaw += turn(o.yaw, yaw) * (1 - Math.exp(-dt * 9)); return false; };
      r.char.lookAt(run.end, { hold: run.T.seconds - run.T.cheer });
    }
    r.char.express('delighted', { hold: run.T.seconds - run.T.cheer + 2 });
    for (const o of recs.values()) {
      if (o === r || o.hidden || o.temp || o.path.length) continue;
      if (!run.first && o.pos.distanceTo(r.pos) > 3) continue;
      const yaw = Math.atan2(r.pos.x - o.pos.x, r.pos.z - o.pos.z);
      const d = o.goal ? Math.atan2(Math.sin(yaw - o.goal.yaw), Math.cos(yaw - o.goal.yaw)) : 0;
      if (o.char.seated && o.goal) o.face = { yaw: o.goal.yaw + Math.max(-0.7, Math.min(0.7, d)), t: 4 };
      o.temp = { anim: o.char.seated ? 'growthclapsit' : 'celebrate', t: 60, delay: 0.25, keepPos: true, moment: 'launch', stage: { beat: 'cheer', role: 'coworker', target: r.char.head } };
      o.char.express('delighted', { hold: 5 });
    }
  }

  function finish() {
    if (!run) return;
    const { d, old, key, after, productId, first } = run;
    for (const o of recs.values()) if (o.temp?.moment === 'launch') o.temp = null;
    if (d.screenKind === mat) office.setDeskScreen(d.id, old);
    button.removeFromParent();
    run = null;
    spotlights.end(key);
    announce({ active: false, productId, first });
    after?.();
  }

  function update(dt) {
    if (!run) return;
    run.t += dt;
    const { t, T, r, side } = run;
    if (t > T.seconds + 1) { finish(); return; }
    draw();
    button.scale.setScalar(Math.max(0.001, ease(t / BUTTON.pop) * ease((T.seconds - t) / BUTTON.pop)));
    button.userData.cap.position.y = 0.022 - BUTTON.dip * (t >= T.press && !run.cheered ? 1 : 0);
    if (!run.pushing && t >= T.press - PUSH.hit) { run.pushing = true; r.char.gesture('push', PUSH.hit + T.cheer - T.press, side); }
    if (!run.cheered && t >= T.cheer) cheer();
    // The first shot comes round to them, and they look up at it.
    if (run.first && !run.looked && t >= T.round - 0.6) { run.looked = true; r.char.lookAt(run.end, { hold: T.hold + 0.6 }); }
    // As the camera reaches their face, and from behind the chair, so it frames them rather than covering them.
    if (run.first && !run.confetti && t >= T.round - 0.35) {
      run.confetti = true;
      const { back } = run;
      if (!low()) fx.confetti(r.pos.x + back.x * 0.45, 1.3, r.pos.z + back.z * 0.45, { spread: 0.55, power: 0.75 });
    }
  }

  return { start, update, finish, get deskId() { return run?.d.id ?? null; }, get active() { return !!run; }, get debug() { return run ? { t: run.t, who: run.r.id, side: run.side, first: run.first, cheered: !!run.cheered } : null; } };
}
