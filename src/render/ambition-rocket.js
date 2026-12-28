// Growing as fast as the tools allow: an agent holds the launch button out to a person, who presses it. The
// rocket shakes, smokes and rises 30 cm, which is as far as its cable reaches. The plug comes out, it drops
// back on its pad with its lights out, and everybody cheers all the same.
//
// createRocketScene({ parent, agent, low }) -> { id, beats, places, hits, prepare(run), start(run), step(run), settle(run), end(run), dispose }
//   run      ambition-scene.js's: { t, at, parts, yaw, front, flip, star, prop, watchers, turnTo(r, x, z), roomy(r), say(r, face, hold), beat(name), burst(p), cheer() }
//   agent()  the shapes of an agent's station, { body, trim }
//   hits     when the camera is knocked, and how hard

import * as THREE from 'three';
import { createRocket, createButtonAgent, pop, REACH } from './ambition-pieces.js';
import { ROCKET_BEATS as BEATS } from './ambition-beats.js';
import { PUSH } from './character.js';
import { mat } from './materials.js';

const { sin, cos, min, max, PI, atan2, exp, abs, hypot } = Math;
// Who stands where (ambition-scene.js `places`). The star and the agent face each other, both opened toward
// the camera, with the button where the star's hand on the camera's side comes down. Once that is done with,
// the agent goes straight back from the star, who needs the room to turn round and throw both arms up.
const STAR = { side: 0.8, deep: 1 }, OPEN = { star: (25 * PI) / 180, agent: (30 * PI) / 180 }, HAND = { ahead: 0.25, out: 0.29 }, BACK_M = 0.24;
const BUTTON = { side: cos(OPEN.star) * HAND.ahead - sin(OPEN.star) * HAND.out, deep: sin(OPEN.star) * HAND.ahead + cos(OPEN.star) * HAND.out };
const AGENT = { side: BUTTON.side + cos(OPEN.agent) * REACH, deep: BUTTON.deep - sin(OPEN.agent) * REACH }, AWAY = 1 + BACK_M / hypot(AGENT.side, AGENT.deep);
export const ROCKET_PLACES = {
  star: STAR, look: { side: cos(OPEN.star), deep: sin(OPEN.star) },
  prop: AGENT, back: { side: AGENT.side * AWAY, deep: AGENT.deep * AWAY }, button: BUTTON, room: 0.37,
};
export const RISE = 0.3;             // metres: as far as its cable lets it
const PUFFS = 110, LATE = 30, PUFF_S = [0.8, 1.4];
const clamp = (x) => min(1, max(0, x));
const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
// The same every time it plays.
const chance = (i, k) => { const x = sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// How high it is off the pad, `t` seconds in: up, tugging at its cable, and down with a bump.
export function heightAt(t) {
  const { lift, tight, out, land } = BEATS;
  if (t <= lift || t >= land + 0.24) return 0;
  if (t < tight) return RISE * ((t - lift) / (tight - lift)) ** 1.6;
  if (t < out) return RISE * (1 - 0.13 * abs(sin((t - tight) * 11)) * (1 - 0.5 * (t - tight) / (out - tight)));
  if (t < land) return RISE * (1 - ((t - out) / (land - out)) ** 2);
  return 0.035 * sin(((t - land) / 0.24) * PI);
}
// What the agent's screen says.
export function screenAt(t) {
  const { press, three, two, one, fire, lift, tight } = BEATS;
  if (t < press) return 'OK?';
  if (t < three) return 'OK!';
  if (t < two) return '3';
  if (t < one) return '2';
  if (t < fire) return '1';
  if (t < lift) return 'GO!';
  return `${Math.round(100 * (t < tight ? heightAt(t) : RISE))} cm`;
}

export function createRocketScene({ parent, agent, low = () => false }) {
  let piece = null, made = null, bot = null, smoke = null;
  const m = new THREE.Matrix4(), spot = new THREE.Vector3(), size = new THREE.Vector3(), flat = new THREE.Quaternion();

  // What takes a while to build and to draw for the first time, while they walk over: the agent is already in its
  // place, too small to see.
  function prepare(run) {
    bot ??= createButtonAgent(agent(), { low: low() });
    parent.add(bot.root);
    bot.root.position.set(run.prop.x, 0, run.prop.z);
    bot.root.scale.setScalar(0.001);
    if (!smoke) {
      // White twice over, on each corner and each puff, as the agents' stations are colored: it needs no shader
      // of its own then.
      const puff = new THREE.IcosahedronGeometry(1, low() ? 1 : 2), paper = mat('paper').clone(), white = new THREE.Color(1, 1, 1);
      puff.setAttribute('color', new THREE.BufferAttribute(new Float32Array(puff.attributes.position.count * 3).fill(1), 3));
      paper.vertexColors = true;
      smoke = new THREE.InstancedMesh(puff, paper, PUFFS);
      for (let i = 0; i < PUFFS; i++) smoke.setColorAt(i, white);
      smoke.name = 'ambition_smoke';
      smoke.frustumCulled = false; smoke.castShadow = false; smoke.receiveShadow = true;
    }
    smoke.count = 0;
    parent.add(smoke);
    if (run.parts.rocket) rocket(run.parts);
  }
  // Its cable, flame and lights, on this opened model: another one when the furniture was put up again meanwhile.
  function rocket(parts) {
    if (piece && made === parts) return;
    piece?.dispose();
    piece = createRocket(parts);
    made = parts;
  }
  function start(run) {
    prepare(run);
  }

  // Puffs roll out over the floor from under the engine, swell, and are gone.
  function puffs(run) {
    const { fire, out, land } = BEATS, base = run.at;
    let n = 0;
    for (let i = 0; i < PUFFS; i++) {
      // The last few are knocked out of the pad as it lands.
      const late = i >= PUFFS - LATE, from = late ? land + chance(i, 1) * 0.05 : fire + (i / (PUFFS - LATE)) * (out - fire);
      // Big ones at the start; then flat and short, so the gap under the hanging rocket shows.
      const thin = late ? 0.8 : 1 - 0.38 * clamp((from - fire) / 0.35);
      const life = thin * (PUFF_S[0] + chance(i, 2) * (PUFF_S[1] - PUFF_S[0])), k = (run.t - from) / life;
      if (k <= 0 || k >= 1) continue;
      // All the way round the pad in turn, so no gap opens in the cloud.
      const a = (i * 0.618 + 0.1 * chance(i, 3)) * 2 * PI, way = 0.2 + (0.35 + 0.5 * chance(i, 4)) * (1 - (1 - k) ** 2), r = thin * (0.13 + 0.12 * chance(i, 5)) * sin(PI * k ** 0.6);
      spot.set(base.x + sin(a) * way, 0.06 + r * 0.6 + 0.2 * thin * k * chance(i, 6), base.z + cos(a) * way);
      m.compose(spot, flat, size.setScalar(max(0.001, r)));
      smoke.setMatrixAt(n++, m);
    }
    smoke.count = n;
    smoke.instanceMatrix.needsUpdate = true;
  }

  function show(run) {
    const { t } = run, b = BEATS, { ship } = piece, up = heightAt(t);
    const shaking = t < b.press + 0.4 || t > b.out ? 0 : t < b.fire ? 0.35 + 0.65 * clamp((t - b.three) / (b.fire - b.three)) : 1;
    ship.position.set(sin(t * 71) * 0.008 * shaking, up, sin(t * 59) * 0.008 * shaking);
    // On its tight cable it leans over to the side that holds it.
    const lean = 0.06 * clamp((t - b.tight) / 0.12) * clamp(up / RISE) * (t < b.land ? 1 : 0);
    ship.rotation.set(lean * 0.6 + sin(t * 47) * 0.006 * shaking, 0, -lean + sin(t * 63) * 0.009 * shaking);
    // Squashed as it sits down.
    const sit = t > b.land ? sin(clamp((t - b.land) / 0.3) * PI) * 0.05 : 0;
    ship.scale.set(1 + sit * 0.6, 1 - sit, 1 + sit * 0.6);
    // The lights flicker as the plug works loose, and go out with it.
    piece.lights(t < b.tight ? 1 : t < b.out ? (sin(t * 60) > -0.2 ? 1 : 0.25) : 0);
    piece.flame(t < b.fire || t > b.out + 0.05 ? 0 : 0.8 + 0.2 * sin(t * 47));
    piece.cable(t - b.out);
    bot.root.scale.setScalar(max(0.001, pop(clamp(t / 0.4))));
    bot.press(clamp((t - b.press) / 0.05) * (1 - clamp((t - b.three - 0.25) / 0.15)));
    bot.say(screenAt(t));
    // Out comes the button, and in again once it is done with.
    bot.reach(ease((t - 0.35) / 0.45) * (1 - ease((t - b.two) / 0.5)));
    // It rolls back out of the star's way and turns to the camera then, and hops along with the cheer.
    const back = run.point(run.layout.back), off = ease((t - b.two + 0.2) / 0.45), away = ease((t - b.two) / 0.6);
    bot.root.position.x = run.prop.x + (back.x - run.prop.x) * off;
    bot.root.position.z = run.prop.z + (back.z - run.prop.z) * off;
    const to = run.point(run.layout.button), home = run.front - run.flip * 0.2, held = atan2(to.x - run.prop.x, to.z - run.prop.z);
    bot.root.rotation.y = held + atan2(sin(home - held), cos(home - held)) * away;
    bot.root.position.y = t > b.cheer ? 0.07 * max(0, sin((t - b.cheer) * 8)) * exp(-(t - b.cheer) * 0.25) : 0;
  }

  const once = (run, key, fn, at = BEATS[key]) => { if (!run.done[key] && run.t >= at) { run.done[key] = true; fn(); } };
  function step(run) {
    const { star, watchers } = run, all = [star, ...watchers], { x, z } = run.at;
    once(run, 'me', () => run.say(star, 'questioning', 1));
    // The hand on the camera's side; it lands PUSH.hit after it starts to go up.
    once(run, 'push', () => { star.char.gesture('push', PUSH.hit + 0.4, run.flip); run.beat('press'); }, BEATS.press - PUSH.hit - 0.06);
    once(run, 'press', () => run.say(star, 'gritted', 1.4));
    once(run, 'three', () => { for (const r of watchers) run.say(r, 'worried', 1.8); });
    once(run, 'two', () => { run.beat('count'); run.turnTo(star, x, z); run.say(star, 'worried', 1.2); });
    once(run, 'fire', () => { run.beat('lift'); all.forEach((r, i) => { r.temp.anim = !run.roomy(r) ? 'idle' : i % 3 === 2 ? 'cower' : 'flinch'; run.say(r, i % 2 ? 'panicked' : 'shocked', 1); }); });
    once(run, 'tight', () => all.forEach((r, i) => { r.temp.anim = i % 2 ? 'point' : 'idle'; run.say(r, 'awed', 0.8); }));
    once(run, 'out', () => all.forEach((r) => { r.temp.anim = run.roomy(r) ? 'flinch' : 'idle'; run.say(r, 'shocked', 0.6); }));
    // Nobody says anything for half a second.
    once(run, 'land', () => { run.beat('hush'); all.forEach((r) => { r.temp.anim = 'idle'; run.say(r, 'flat', 0.6); }); run.turnTo(star, run.prop.x, run.prop.z); });
    once(run, 'cheer', () => {
      run.beat('cheer');
      for (const r of all) { r.temp.anim = 'celebrate'; run.say(r, 'beaming', 60); }
      run.turnTo(star, null);
      for (const r of watchers) run.openUp(r, 0.6);
      run.cheer();
      for (const side of [-1.1, 1.1]) run.burst(run.point({ side, deep: -0.3 }));
    });
    show(run);
    puffs(run);
  }
  // The last picture, which goes on for as long as the player looks at it.
  function settle(run) {
    for (const key of ['me', 'push', 'press', 'three', 'two', 'fire', 'tight', 'out', 'land']) run.done[key] = true;
    if (run.t < BEATS.settled) { run.t = BEATS.settled; step(run); }
  }
  function end() {
    bot?.root.removeFromParent();
    smoke?.removeFromParent();
    piece?.dispose();
    piece = null;
  }
  function dispose() {
    end();
    bot?.dispose(); smoke?.geometry.dispose(); smoke?.material.dispose(); smoke?.dispose();
    bot = smoke = null;
  }
  return {
    id: 'growth', beats: BEATS, places: ROCKET_PLACES, prepare, start, step, settle, end, dispose,
    hits: [[BEATS.press, 0.5], [BEATS.fire, 1], [BEATS.fire + 0.28, 0.8], [BEATS.tight, 1], [BEATS.land, 1.4]],
    // Checks: the button a hand has to meet, in the office's space, and how high the rocket is.
    get button() { return bot ? bot.root.localToWorld(bot.button.clone()) : null; },
    get ship() { return piece?.ship ?? null; },
    get parts() { return { piece: piece?.root ?? null, agent: bot?.root ?? null }; },
  };
}
