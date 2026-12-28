import * as THREE from 'three';
import { PALETTE } from './palette.js';
import { setLeastLight } from './bake.js';

const C = (k) => new THREE.Color(PALETTE[k]);
const INTERIOR_COUNT = 6;
const REACH = 11, DECAY = 1.25;             // an interior lamp's range and falloff
const MERGED_REACH = 16, MERGED_DECAY = 0.6, MERGED_GAIN = 1.2; // a lamp standing in for several (Low)
const SUN_DAY = 3.7, SUN_NIGHT = 0.55;      // a strong key over a dim fill, so shade stays shade
const FILL_DAY = 0.48, FILL_NIGHT = 0.5;
const FILL_LOW = 1.8;                     // Low has no reflections (reflections.js), so its fill makes up their light
const LAMP_NIGHT = 9;
const LAMP_DIM = 0.48; // the share of the lamps' light lost for each step a scene dims the room (setSkeleton)
const BOUNCE_NIGHT = 0.9;               // lamplight off the floor, so the backs of walls and chairs aren't black
const LEAST_NIGHT = 0.85;                 // the least light people are seen by (bake.js)

// Key sun with soft shadows, hemisphere fill, and a fixed pool of warm interior lights
// (fixed count so materials never recompile when lamps turn on).
export function createLighting(scene, { shadowSize = 2048 } = {}) {
  const env = { daylight: 1, night: 0, dusk: 0, listeners: new Set() };

  const hemi = new THREE.HemisphereLight(C('room_sky'), C('room_bounce'), FILL_DAY);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(C('room_sun'), SUN_DAY);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 6;
  scene.add(sun, sun.target);

  const interior = [];
  for (let i = 0; i < INTERIOR_COUNT; i++) {
    const l = new THREE.PointLight(C('room_lamp'), 0, REACH, DECAY);
    l.position.set(0, -50, 0);
    scene.add(l);
    interior.push(l);
  }
  let interiorSpots = [];
  // One extra warm light that scenes can borrow (the waffle party lamp, an open fridge). It always
  // exists, so using it never changes the light count and never recompiles shaders.
  const ACCENT_REACH = 4.5;
  const accent = new THREE.PointLight(C('lamp_warm'), 0, ACCENT_REACH, 1.8);
  accent.position.set(0, -50, 0);
  scene.add(accent);
  const accentWarm = C('lamp_warm');
  function setAccent(p, intensity = 0, hex = null, reach = ACCENT_REACH) {
    accent.distance = reach;
    if (p) accent.position.set(p.x, p.y ?? 1.7, p.z);
    accent.intensity = p ? intensity : 0;
    accent.color.copy(hex ? new THREE.Color(hex) : accentWarm);
  }
  // A permanent picture spotlight (off until something is hung), for the same reason.
  const picture = new THREE.SpotLight(C('lamp_warm'), 0, 4, 0.45, 0.5, 1.2);
  picture.position.set(0, -50, 0);
  scene.add(picture, picture.target);
  let hung = null, beam = null;
  function aimPicture() {
    const l = beam ?? hung;
    if (!l) { picture.intensity = 0; return; }
    picture.position.set(l.from.x, l.from.y, l.from.z);
    picture.target.position.set(l.to.x, l.to.y, l.to.z);
    picture.target.updateMatrixWorld();
    picture.intensity = l.intensity;
    picture.angle = l.angle ?? 0.45; picture.distance = l.distance ?? 4;
  }
  function setPictureLight(from, to, intensity = 0) {
    hung = from ? { from: { ...from }, to: { ...to }, intensity } : null;
    aimPicture();
  }
  // The same light lent to a scene, for a beam that goes round the room; null gives it back to the picture.
  function setBeam(from, to, intensity = 0, angle = 0.25) {
    if (!from && !beam) return;
    beam = from ? { from, to, intensity, angle, distance: 6 } : null;
    aimPicture();
  }

  const center = new THREE.Vector3();
  const size = new THREE.Vector3(10, 3, 10);

  function fitShadow(box) {
    box.getCenter(center);
    box.getSize(size);
    const r = Math.hypot(size.x, size.z) * 0.5 + 1.5;
    const cam = sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 0.5; cam.far = 80;
    cam.updateProjectionMatrix();
  }

  // Every lamp costs every lit pixel, lit or not, so Low can run fewer lights: the spots merge into
  // `budget` lights, one per band along the office's long axis, each at its band's centre with a
  // longer, gentler falloff so the band stays evenly lit. Lights past the budget are hidden, which
  // recompiles materials once.
  let spots = [];
  let budget = INTERIOR_COUNT;
  let dimK = 0;                             // setSkeleton
  function mergeSpots(points, n) {
    if (points.length <= n) return points;
    const xs = points.map((p) => p.x), zs = points.map((p) => p.z);
    const alongX = Math.max(...xs) - Math.min(...xs) >= Math.max(...zs) - Math.min(...zs);
    const sorted = [...points].sort((a, b) => (alongX ? a.x - b.x : a.z - b.z));
    const out = [];
    for (let i = 0; i < n; i++) {
      const band = sorted.slice(Math.round((i * sorted.length) / n), Math.round(((i + 1) * sorted.length) / n));
      const avg = (k) => band.reduce((a, p) => a + (p[k] ?? 0), 0) / band.length;
      const power = band.reduce((a, p) => a + (p.power ?? 1), 0) / band.length;
      out.push({ x: avg('x'), y: band[0].y, z: avg('z'), power: power * MERGED_GAIN, merged: band.length });
    }
    return out;
  }
  function placeInterior() {
    interiorSpots = mergeSpots(spots, budget).slice(0, INTERIOR_COUNT);
    interior.forEach((l, i) => {
      const p = interiorSpots[i];
      l.visible = i < budget;
      const merged = (p?.merged ?? 1) > 1;
      l.distance = merged ? MERGED_REACH : REACH;
      l.decay = merged ? MERGED_DECAY : DECAY;
      if (p) l.position.set(p.x, p.y ?? 2.4, p.z);
      else l.position.set(0, -50, 0);
    });
  }
  function setLamps() {
    const lamp = THREE.MathUtils.lerp(0, LAMP_NIGHT, THREE.MathUtils.smoothstep(env.night, 0.2, 0.9)) * Math.max(0, 1 - LAMP_DIM * dimK);
    interior.forEach((l, i) => { l.intensity = interiorSpots[i] ? lamp * (interiorSpots[i].power ?? 1) : 0; });
  }
  function setInteriorLights(points) {
    spots = points;
    placeInterior();
    setTimeOfDay(lastT);
  }
  // Only the lamps change; the time of day (and the sky, which redraws on it) stays as it is.
  function setInteriorBudget(n) {
    const next = Math.max(1, Math.min(INTERIOR_COUNT, n));
    if (next === budget) return;
    budget = next;
    placeInterior();
    setLamps();
  }

  const skyDay = C('room_sky'), skyNight = C('hemi_sky_night');
  const gDay = C('room_bounce'), gNight = C('hemi_ground_night');
  const fillDusk = C('room_dusk');
  const sunDay = C('room_sun'), sunDusk = C('room_sun_dusk'), moon = C('moon');
  const tmpC = new THREE.Color();
  const bounce = C('room_night_bounce'), lampC = C('room_lamp'), leastC = new THREE.Color();

  let viewYaw = Math.PI / 4;
  let lastT = 0.45;

  // The same sun and sky as the world outside sees them (outdoors.js, surroundings.js), which has no
  // lamplit floor under it.
  const outside = { sun, hemi: { color: hemi.color, groundColor: new THREE.Color(), get intensity() { return hemi.intensity; } } };

  // The key follows camera rotation so it always comes from the viewer's upper left.
  function setViewYaw(y) {
    if (Math.abs(y - viewYaw) < 1e-4) return;
    viewYaw = y;
    setTimeOfDay(lastT);
  }

  // t: 0 midnight, 0.5 noon.
  function setTimeOfDay(t) {
    lastT = t;
    const elev = Math.sin((t - 0.25) * Math.PI * 2);
    const daylight = THREE.MathUtils.smoothstep(elev, -0.12, 0.3);
    const dusk = Math.max(0, 1 - Math.abs(elev - 0.05) / 0.3) * (daylight > 0.02 ? 1 : 0);
    env.daylight = daylight;
    env.night = 1 - daylight;
    env.dusk = dusk;

    // The sky's own blue on the way down would turn a warm floor mauve, so dusk fills with peach.
    hemi.color.copy(skyNight).lerp(skyDay, daylight).lerp(fillDusk, dusk * 0.7);
    hemi.groundColor.copy(gNight).lerp(gDay, daylight);
    hemi.intensity = THREE.MathUtils.lerp(FILL_NIGHT, FILL_DAY, daylight);

    tmpC.copy(sunDay).lerp(sunDusk, dusk * 0.8);
    sun.color.copy(moon).lerp(tmpC, Math.max(daylight, dusk));
    sun.intensity = THREE.MathUtils.lerp(SUN_NIGHT, SUN_DAY, daylight);

    // Sun swings a little across the day; the key stays upper left of the view for readability.
    const az = viewYaw - Math.PI / 4 + THREE.MathUtils.degToRad(THREE.MathUtils.lerp(12, 34, THREE.MathUtils.clamp(t * 2 - 0.5, 0, 1)));
    const el = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(35, 58, daylight));
    const d = 30;
    sun.position.set(center.x + Math.sin(az) * Math.cos(el) * d, center.y + Math.sin(el) * d, center.z + Math.cos(az) * Math.cos(el) * d);
    sun.target.position.copy(center);

    setLamps();

    baseHemi.copy(hemi.color);
    baseGround.copy(hemi.groundColor);
    baseSun = sun.intensity;
    baseHemiI = hemi.intensity;
    applyAlarm();
    for (const fn of env.listeners) fn(env);
  }

  // Incident alarm: pulls the fill toward red and dims the sun so it reads even in daylight.
  const baseHemi = new THREE.Color(), baseGround = new THREE.Color();
  const alarmRed = C('alarm_red');
  let baseSun = SUN_DAY;
  let baseHemiI = 1;
  let alarmK = 0;
  // Era tone: each era leans the fill toward its own colour; Plateau goes furthest (warm) and its
  // sun is a little softer.
  const eraWarm = C('lamp_warm');
  const ERA_TONE = { classic: null, chatgbt: ['screen_cyan', 0.45], agents: ['role_sales', 0.5], consolidation: ['fabric_slate', 0.8], plateau: ['lamp_warm', 1] };
  let warmK = 0;
  function setEraTone(id) {
    const tone = ERA_TONE[id];
    warmK = tone ? tone[1] : 0;
    if (tone) eraWarm.copy(C(tone[0]));
    applyAlarm();
  }
  // The room dimmed for a scene: 1 while the office is empty in a lockdown, nearly 2 at a party. The
  // lamps go down with the sun and the fill, since they are what lights the room after dark.
  function setSkeleton(k) {
    if (Math.abs(k - dimK) < 0.01) return;
    dimK = k;
    setLamps();
    applyAlarm();
  }
  let fillGain = 1;
  function setQuality(q) {
    fillGain = q === 'low' ? FILL_LOW : 1;
    applyAlarm();
  }
  function applyAlarm() {
    hemi.intensity = baseHemiI * fillGain * Math.max(0.15, 1 - 0.45 * dimK);
    hemi.color.copy(baseHemi).lerp(eraWarm, 0.16 * warmK).lerp(alarmRed, 0.55 * alarmK);
    outside.hemi.groundColor.copy(baseGround).lerp(eraWarm, 0.12 * warmK).lerp(alarmRed, 0.35 * alarmK);
    // Shared out by the fill's own strength, so the bounce is as bright on every quality.
    hemi.groundColor.copy(outside.hemi.groundColor).add(tmpC.copy(bounce).multiplyScalar((BOUNCE_NIGHT * env.night) / (baseHemiI * fillGain)));
    setLeastLight(leastC.copy(lampC).lerp(alarmRed, 0.35 * alarmK).multiplyScalar(LEAST_NIGHT * env.night * (1 - 0.35 * dimK)));
    sun.intensity = baseSun * (1 - 0.1 * warmK) * (1 - 0.45 * alarmK) * Math.max(0.12, 1 - 0.4 * dimK);
  }
  function setAlarm(k) {
    if (Math.abs(k - alarmK) < 0.005 && k !== 0) return;
    alarmK = k;
    applyAlarm();
  }

  function setShadowSize(n) {
    if (sun.shadow.mapSize.x === n) return;
    sun.shadow.mapSize.set(n, n);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }

  return { env, hemi, sun, outside, interior, fitShadow, setInteriorLights, setInteriorBudget, setTimeOfDay, setViewYaw, setShadowSize, setQuality, setAlarm, setEraTone, setSkeleton, setAccent, setPictureLight, setBeam };
}

export function createBackdrop() {
  // Vertical gradient plus a soft vignette, drawn to a small canvas used as scene.background.
  // Redrawn only when the quantized sky colors change.
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const dT = C('sky_day_top'), dB = C('sky_day_bottom');
  const kT = C('sky_dusk_top'), kB = C('sky_dusk_bottom');
  const nT = C('sky_night_top'), nB = C('sky_night_bottom');
  const top = new THREE.Color(), bottom = new THREE.Color();
  let lastKey = '';
  let lastDraw = -1e9;

  // Redrawn at most a few times per second. A change inside that window is not dropped: the latest
  // one is drawn when the window ends, so the sky always settles on the last time of day asked for,
  // even if time then stops.
  const SKY_MS = 250;
  let pending = null, timer = null;
  function update(env) {
    const now = performance.now();
    if (now - lastDraw < SKY_MS && lastKey) {
      pending = { daylight: env.daylight, dusk: env.dusk };
      timer ??= setTimeout(() => { timer = null; const p = pending; pending = null; if (p) draw(p); }, SKY_MS - (now - lastDraw));
      return;
    }
    pending = null;
    draw(env);
  }
  function draw(env) {
    const now = performance.now();
    top.copy(nT).lerp(dT, env.daylight).lerp(kT, env.dusk * 0.6);
    bottom.copy(nB).lerp(dB, env.daylight).lerp(kB, env.dusk * 0.6);
    const key = top.getHexString() + bottom.getHexString();
    if (key === lastKey) return;
    lastKey = key;
    lastDraw = now;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, `#${top.getHexString(THREE.SRGBColorSpace)}`);
    g.addColorStop(1, `#${bottom.getHexString(THREE.SRGBColorSpace)}`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const v = ctx.createRadialGradient(128, 118, 40, 128, 128, 190);
    v.addColorStop(0, 'rgba(255,248,235,0.10)');
    v.addColorStop(1, 'rgba(42,38,48,0.16)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 256, 256);
    texture.needsUpdate = true;
  }
  return { texture, update };
}
