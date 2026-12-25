import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { draw } from './rand.js';

// Confetti spread comes from the seeded stream too, so a replayed state draws the same frames.
const spray = () => draw('fx');

const MAX_CONFETTI = 6;
const PIECES = 70;
const CONFETTI_COLORS = [P.role_engineer, P.role_designer, P.role_marketer, P.role_support, P.role_sales, P.gold, P.paper, P.screen_cyan];
const GRAVITY = -5.5;
const LIE_S = 24, FADE_S = 1;   // how long confetti lasts once it can land, and its shrink at the end
// The alarm light: half its cone (radians) and how far off the middle it sweeps (metres), for most
// incidents and for one that only a desk notices; the red light's strength, the most of it the alarm shows
// as it starts and people working on it see after that, and the green all-clear's strength.
const BEAM = { wide: Math.PI / 6, sweep: 1.2, small: Math.PI / 14, smallSweep: 0.3, red: 26, alarm: 0.8, alert: 0.9, green: 30 };
const BIGGER = 1.5;             // confetti that lies flat is seen at a slant, so its pieces are larger

// Effects that are not tied to one character: confetti, the incident alarm, item placement cues.
// loose: what is under a falling thing (loose.js).
export function createFx({ scene, overlayEl, loose = null }) {
  const group = new THREE.Group();
  group.name = 'fx';
  scene.add(group);

  // Confetti: pooled instanced quads, oldest system recycled when all are busy.
  const pieceGeo = new THREE.PlaneGeometry(0.07, 0.11);
  const pieceMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
  const systems = [];
  const dummy = new THREE.Object3D();
  const colors = CONFETTI_COLORS.map((c) => new THREE.Color(c));

  function makeSystem() {
    const mesh = new THREE.InstancedMesh(pieceGeo, pieceMat, PIECES);
    mesh.frustumCulled = false;
    mesh.userData.noAO = true;
    mesh.visible = false;
    for (let i = 0; i < PIECES; i++) mesh.setColorAt(i, colors[i % colors.length]);
    group.add(mesh);
    return { mesh, t: 0, life: 0, p: new Float32Array(PIECES * 3), v: new Float32Array(PIECES * 3), r: new Float32Array(PIECES * 3), rest: new Uint8Array(PIECES), down: 0, room: null, active: false };
  }

  // The first is drawn once at no size while the office loads, so the first cheer compiles no shader.
  {
    const s = makeSystem(), { mesh } = s;
    systems.push(s);
    mesh.instanceMatrix.array.fill(0);
    mesh.visible = true;
    mesh.onAfterRender = () => { mesh.onAfterRender = () => {}; mesh.visible = s.active; };
  }

  // Paper falls slowly, swaying, and lies flat on the first thing under it: a desk, a sofa, the floor.
  function flutter(s, dt, size) {
    for (let i = 0; i < PIECES; i++) {
      const j = i * 3, p = s.p, v = s.v;
      if (!s.rest[i]) {
        const sway = Math.sin(s.t * (4 + (s.r[j] % 3)) + i * 1.7), way = i * 2.4;
        v[j + 1] += GRAVITY * dt;
        if (v[j + 1] < 0) v[j + 1] += (Math.max(v[j + 1], -0.8 - 0.35 * Math.abs(sway)) - v[j + 1]) * Math.min(1, dt * 7);
        v[j] *= 1 - dt * 1.6; v[j + 2] *= 1 - dt * 1.6;
        const drift = v[j + 1] < 0 ? 0.55 * sway : 0, was = p[j + 1];
        p[j] += (v[j] + drift * Math.cos(way)) * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += (v[j + 2] + drift * Math.sin(way)) * dt;
        // A hair apart, so pieces that land on each other don't flicker. Past the open edge there is nothing to land on.
        const top = loose.heightAt(p[j], p[j + 2]), flat = 0.012 + (i % 7) * 0.0012;
        const at = top === null ? -3 : was >= top + flat ? top + flat : flat;
        if (v[j + 1] < 0 && p[j + 1] <= at) { p[j + 1] = at; s.rest[i] = 1; s.down++; }
        dummy.rotation.set(s.r[j] + s.t * s.r[j + 2] * (v[j + 1] > 0 ? 1 : 0.45), s.r[j + 1] + s.t * 2, sway * 0.6);
      }
      if (s.rest[i]) dummy.rotation.set(-Math.PI / 2, 0, s.r[j]);
      dummy.position.set(p[j], p[j + 1], p[j + 2]);
      dummy.scale.setScalar(size * BIGGER);
      dummy.updateMatrix();
      s.mesh.setMatrixAt(i, dummy.matrix);
    }
    s.mesh.instanceMatrix.needsUpdate = true;
  }

  // The furniture changed: whatever was lying on something that is gone falls on.
  function unrest(s) {
    for (let i = 0; i < PIECES; i++) {
      const j = i * 3, top = loose.heightAt(s.p[j], s.p[j + 2]);
      if (!s.rest[i] || top === null || s.p[j + 1] < top + 0.05) continue;
      s.rest[i] = 0; s.down--;
      s.v[j] = s.v[j + 1] = s.v[j + 2] = 0;
    }
  }

  function confetti(x, y, z, { spread = 1, power = 1 } = {}) {
    let s = systems.find((q) => !q.active);
    if (!s && systems.length < MAX_CONFETTI) { s = makeSystem(); systems.push(s); }
    if (!s) s = systems.reduce((a, b) => (a.t > b.t ? a : b));
    // With somewhere to land it lies about a while; on Low, or with reduced motion, it vanishes as it reaches the floor.
    s.room = loose?.ready() ? loose.room : null;
    s.active = true; s.t = 0; s.life = s.room ? LIE_S : 2.6;
    s.rest.fill(0); s.down = 0; s.rev = loose?.rev;
    s.mesh.visible = true;
    for (let i = 0; i < PIECES; i++) {
      const a = spray() * Math.PI * 2, r = spray() * 0.25 * spread;
      s.p[i * 3] = x + Math.cos(a) * r; s.p[i * 3 + 1] = y; s.p[i * 3 + 2] = z + Math.sin(a) * r;
      const up = (3.2 + spray() * 2.2) * power;
      const out = (0.6 + spray() * 1.6) * spread;
      s.v[i * 3] = Math.cos(a) * out; s.v[i * 3 + 1] = up; s.v[i * 3 + 2] = Math.sin(a) * out;
      s.r[i * 3] = spray() * 6; s.r[i * 3 + 1] = spray() * 6; s.r[i * 3 + 2] = 4 + spray() * 8;
    }
    if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
  }

  function updateConfetti(dt) {
    for (const s of systems) {
      if (!s.active) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1 || (s.room && s.room !== loose.room)) { s.active = false; s.mesh.visible = false; continue; }
      if (s.room) {
        const left = s.life - s.t;
        loose.ready();
        if (s.rev !== loose.rev) { s.rev = loose.rev; unrest(s); }
        if (s.down < PIECES || left < FADE_S) flutter(s, dt, Math.max(0.001, Math.min(1, left / FADE_S)));
        continue;
      }
      for (let i = 0; i < PIECES; i++) {
        const j = i * 3;
        s.v[j + 1] += GRAVITY * dt;
        // Flutter: once falling, drag pulls toward a slow drift.
        if (s.v[j + 1] < 0) { s.v[j + 1] *= 1 - dt * 2.2; s.v[j] *= 1 - dt * 1.2; s.v[j + 2] *= 1 - dt * 1.2; }
        s.p[j] += s.v[j] * dt; s.p[j + 1] += s.v[j + 1] * dt; s.p[j + 2] += s.v[j + 2] * dt;
        if (s.p[j + 1] < 0.02) { s.p[j + 1] = 0.02; s.v[j] = s.v[j + 1] = s.v[j + 2] = 0; }
        dummy.position.set(s.p[j], s.p[j + 1], s.p[j + 2]);
        dummy.rotation.set(s.r[j] + s.t * s.r[j + 2], s.r[j + 1] + s.t * 3, 0);
        const sc = k < 0.8 ? 1 : 1 - (k - 0.8) / 0.2;
        dummy.scale.setScalar(Math.max(0.001, sc));
        dummy.updateMatrix();
        s.mesh.setMatrixAt(i, dummy.matrix);
      }
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // Alarm: a red spotlight sweeping the floor plus a red edge pulse over the scene.
  // Its edge is soft all the way in: seen from far out, a harder one lies on the floor as a disc.
  const spot = new THREE.SpotLight(new THREE.Color(P.alarm_red), 0, 30, BEAM.wide, 1, 1.2);
  spot.position.set(0, 7, 0);
  scene.add(spot, spot.target);
  let alarmT = 0;
  let alarmDur = 0;
  let alarmCenter = new THREE.Vector3();
  let alarmR = 3;
  let small = false;       // the light of an incident only one desk notices
  const vignette = document.createElement('div');
  vignette.style.cssText = `position:absolute;inset:0;pointer-events:none;opacity:0;
    background:radial-gradient(ellipse at center, rgba(0,0,0,0) 68%, ${P.alarm_red}70 100%);`;
  overlayEl?.appendChild(vignette);

  function alarm(center, radius = 3, seconds = 3.2, { little = false } = {}) {
    alarmCenter.copy(center);
    alarmR = radius;
    small = little;
    alarmT = 0;
    alarmDur = seconds;
  }

  // A held red wash (the bridge loan's takeover) shows through the same edge, under any alarm pulse.
  let washK = 0, shown = '0';
  const showVignette = (k) => { const v = k.toFixed(2); if (v !== shown) vignette.style.opacity = shown = v; };
  function setWash(k) { washK = k; }

  // While people work on an incident a slower red light goes round them, `k` strong (0 to 1), and at the
  // all-clear a green one comes up over them and fades.
  // The red takes a little green and blue out of what it falls on, so wood and mats go deeper, not pinker.
  const RED = new THREE.Color(1, -0.1, -0.08), GREEN = new THREE.Color(P.screen_green), CLEAR_S = 1.8;
  const alertAt = new THREE.Vector3();
  let alertK = 0, alertWant = 0, alertT = 0, clearT = CLEAR_S;
  let placed = false;      // people have a place to run to: the alarm's light goes round it too
  function setAlert(k, at = null) { alertWant = Math.min(k, BEAM.alert); placed = !!at; if (at) alertAt.set(at.x, 0, at.z); }
  function allClear(at) { alertWant = alertK = 0; alarmDur = 0; clearT = 0; alertAt.set(at.x, 0, at.z); }

  let alarmLevel = 0;
  function updateAlarm(dt) {
    alertK += Math.max(-dt * 2.5, Math.min(dt * 1.5, alertWant - alertK));
    clearT = Math.min(CLEAR_S, clearT + dt);
    spot.color.copy(clearT < CLEAR_S ? GREEN : RED);
    spot.angle = small ? BEAM.small : BEAM.wide;
    const sweep = small ? BEAM.smallSweep : BEAM.sweep;
    if (alarmT >= alarmDur) {
      alarmLevel = 0;
      if (clearT < CLEAR_S) {
        spot.position.set(alertAt.x, 6.5, alertAt.z);
        spot.target.position.copy(alertAt);
        spot.intensity = BEAM.green * Math.sin(Math.PI * Math.sqrt(clearT / CLEAR_S));
        showVignette(washK);
      } else if (alertK > 0.01) {
        alertT += dt;
        const a = alertT * 1.9, beat = Math.sin(alertT * 3.8);
        spot.position.set(alertAt.x, 6.5, alertAt.z);
        spot.target.position.set(alertAt.x + Math.cos(a) * sweep, 0, alertAt.z + Math.sin(a) * sweep);
        spot.intensity = BEAM.red * alertK;
        alarmLevel = alertK * (0.4 + 0.2 * beat);
        showVignette(Math.max(washK, small ? 0 : (0.22 + 0.14 * beat) * alertK));
      } else { spot.intensity = 0; showVignette(washK); }
      return;
    }
    alarmT += dt;
    const env = Math.min(1, alarmT / 0.2) * Math.min(1, (alarmDur - alarmT) / 0.5);
    const a = alarmT * 4.5, c = placed ? alertAt : alarmCenter, r = placed ? sweep : alarmR;
    spot.position.set(c.x, 6.5, c.z);
    spot.target.position.set(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
    // Before people have a place to run to it sweeps bare floor: too much of it there, at any strength.
    spot.intensity = BEAM.red * BEAM.alarm * env * (placed ? 1 : 0.4);
    alarmLevel = env * (0.55 + 0.45 * Math.max(0, Math.sin(alarmT * 9)));
    showVignette(Math.max(washK, (0.3 + 0.25 * Math.sin(alarmT * 9)) * env));
  }

  // Item placement: the model drops in from a little above with a small settle bounce, and a soft
  // ring of dust puffs out from its base. Quiet on purpose; confetti is for real celebrations.
  const pops = [];
  const DROP_M = 0.18, POP_S = 0.34;
  function pop(obj) {
    if (pops.some((q) => q.obj === obj)) return;
    const b = new THREE.Box3().setFromObject(obj);
    const p = obj.getWorldPosition(new THREE.Vector3());
    const y = obj.position.y;
    obj.scale.setScalar(0.001);
    pops.push({ obj, t: 0, y });
    puff(p.x, p.z, Math.max(0.5, Math.min(1.4, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * 0.6)));
  }
  function updatePops(dt) {
    for (let i = pops.length - 1; i >= 0; i--) {
      const q = pops[i];
      q.t += dt;
      const p = Math.min(1, q.t / POP_S);
      // Scale in quickly, fall the last few centimetres, a small squash on landing, then settle.
      const grow = Math.min(1, p / 0.35);
      const fall = p < 0.6 ? (1 - (p / 0.6) ** 2) * DROP_M : 0;
      const land = p >= 0.6 ? Math.sin(((p - 0.6) / 0.4) * Math.PI) * 0.06 : 0;
      q.obj.scale.set(grow * (1 + land * 0.5), grow * (1 - land), grow * (1 + land * 0.5));
      q.obj.position.y = q.y + fall;
      if (p >= 1) { q.obj.scale.setScalar(1); q.obj.position.y = q.y; pops.splice(i, 1); }
    }
  }

  // Dust puffs: a pool of rings of soft discs on the floor that spread and fade in half a second.
  // A puff is one plain mesh of all its discs, moved vertex by vertex: it draws with a shader the
  // office has already compiled, so the first piece bought stops for none.
  const PUFF_N = 9, PUFF_S = 0.5, MAX_PUFFS = 4;
  const disc = new THREE.CircleGeometry(0.09, 12).rotateX(-Math.PI / 2);
  const discAt = disc.attributes.position;
  const puffGeometry = () => {
    const g = new THREE.BufferGeometry(), index = [];
    for (let i = 0; i < PUFF_N; i++) for (const v of disc.index.array) index.push(i * discAt.count + v);
    g.setIndex(index);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFF_N * discAt.count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    // Unlit, but the shader it shares is built for geometry that has normals.
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(PUFF_N * discAt.count * 3).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    return g;
  };
  const puffs = [];
  function puff(x, z, size) {
    let q = puffs.find((u) => !u.active);
    if (!q && puffs.length < MAX_PUFFS) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(P.wall_warm), transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(puffGeometry(), mat);
      mesh.frustumCulled = false;
      mesh.userData.noAO = true;
      mesh.renderOrder = 2;
      group.add(mesh);
      q = { mesh, mat, t: 0, active: false, x: 0, z: 0, size: 1 };
      puffs.push(q);
    }
    if (!q) q = puffs.reduce((a, b) => (a.t > b.t ? a : b));
    Object.assign(q, { active: true, t: 0, x, z, size });
    q.mesh.visible = true;
  }
  function updatePuffs(dt) {
    for (const q of puffs) {
      if (!q.active) continue;
      q.t += dt;
      const k = q.t / PUFF_S;
      if (k >= 1) { q.active = false; q.mesh.visible = false; continue; }
      const e = 1 - (1 - k) ** 3;
      q.mat.opacity = 0.55 * (1 - k);
      const at = q.mesh.geometry.attributes.position, wide = 0.6 + e * 0.9;
      for (let i = 0; i < PUFF_N; i++) {
        const a = (i / PUFF_N) * Math.PI * 2 + 0.3;
        const r = q.size * (0.35 + 0.35 * e);
        const x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r;
        for (let v = 0; v < discAt.count; v++) at.setXYZ(i * discAt.count + v, x + discAt.getX(v) * wide, 0.03 + e * 0.05, z + discAt.getZ(v) * wide);
      }
      at.needsUpdate = true;
    }
  }

  // dt is game time (stops while paused); frameDt is wall-clock, so placing furniture while paused
  // still drops the item in and settles its dust.
  function update(dt, frameDt = dt) {
    updateConfetti(dt);
    updateAlarm(dt);
    updatePops(frameDt);
    updatePuffs(frameDt);
  }

  return {
    group, confetti, alarm, setAlert, allClear, pop, puff, update, setWash,
    get alarmLevel() { return alarmLevel; },
    get liveConfetti() { return systems.filter((s) => s.active).length; },
  };
}
