// Making software people love: the pixel heart is done but for one pixel, and its gap is too high up. The star
// jumps for it twice and misses, a colleague lifts them, it clicks in, and the heart lights up and beats.
//
// createHeartScene({ parent }) -> { id, beats, places, hits, start(run), step(run), posed(run), settle(run), end(run), dispose }
//   run      ambition-scene.js's; run.partner is who does the lifting

import * as THREE from 'three';
import { createHeart, pop } from './ambition-pieces.js';
import { HEART_BEATS as BEATS, HEART_SPOTS as SPOTS } from './ambition-beats.js';

const { sin, cos, abs, min, max, PI, atan2, exp } = Math;
// Where the two wait, and stand again for the last picture, clear of the heart and of each other.
export const HEART_PLACES = {
  star: { side: 1.42, deep: -0.12 }, look: { side: -1, deep: 0.1 },
  prop: { side: 0.6, deep: -0.3 }, room: 0.24, partner: true, trod: [SPOTS.star, SPOTS.helper], wide: 1.05,
};
// How high the middle of the pixel gets in each jump: against the line under the gap, and nearly.
const KNOCK_Y = 0.9, NEAR_Y = 0.97;
const LOW = { ahead: 0.08, up: 0.02 }, HIGH = { out: 0.05, up: 0.1, ahead: 0.02 };   // metres from the hands to the pixel in them
const TOGETHER_M = 0.25;                        // metres between two hands that hold one thing
const EYES_TO_PALM = 0.1;                       // metres from the eyes down to a hand held up (character.js 'hoistl')
const TUCK = 0.16, TUCK_S = 0.14;               // how much narrower the piece gets while it turns, and how fast
const ARM_S = 0.1, TURN_S = 0.6, GOES_IN = 0.18, PULSE_S = 0.34, REST_S = 1.05;   // REST_S: seconds between two beats of a finished heart
const clamp = (x) => min(1, max(0, x));
const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const arc = (t, from, top) => { const u = (t - from) / (2 * (top - from)); return u > 0 && u < 1 ? 4 * u * (1 - u) : 0; };
const wrap = (a) => atan2(sin(a), cos(a));
const mix = (a, b, k) => ({ side: a.side + (b.side - a.side) * k, deep: a.deep + (b.deep - a.deep) * k });

// How far it has gone into a beat, 0..1: two together, then one after another for as long as it stands there.
export function pulseAt(t) {
  const { beat, again, cheer } = BEATS, since = t >= cheer ? (t - cheer) % REST_S : t >= again ? t - again : t - beat;
  return since > 0 && since < PULSE_S ? sin((since / PULSE_S) * PI) : 0;
}
// How far the star has been let down after it, 0..1.
const down = (t) => ease((t - BEATS.back + 0.3) / 0.28);
// How high the star is off the floor. reach: how high the pixel gets in their hand with both feet on it.
export function starAt(t, reach) {
  const { hop, bump, hop2, near, hold, up } = BEATS;
  if (t < hold) return max(0, KNOCK_Y - reach) * arc(t, hop, bump) + max(0, NEAR_Y - reach) * arc(t, hop2, near);
  // Not in one go: it gets heavy half way.
  const k = clamp((t - hold - 0.1) / (up - hold - 0.1)), heave = k + 0.1 * sin(k * 2 * PI);
  return max(0, SPOTS.gap.y - reach) * heave * (1 - down(t));
}
// Where the two of them are, in the layout.
export function whereAt(t, home) {
  const { step, there, hop, bump, hop2, near, come, hold, click, back, cheer } = BEATS;
  const off = ease((t - back) / (cheer - back - 0.1)), nearer = SPOTS.leanIn * ease((t - click + GOES_IN + 0.05) / GOES_IN) * (1 - down(t));
  const star = mix(home.star, SPOTS.star, ease((t - step) / (there - step)) - off);
  star.side -= nearer + 0.14 * arc(t, hop, bump) + 0.07 * arc(t, hop2, near);
  const helper = mix(home.prop, SPOTS.helper, ease((t - come) / (hold - come - 0.05)) - off);
  helper.side -= nearer;
  return { star, helper };
}

export function createHeartScene({ parent }) {
  let piece = null, turned = 0;
  const low = new THREE.Vector3(), high = new THREE.Vector3(), hole = new THREE.Vector3();

  function start(run) {
    piece = createHeart(run.parts);
    parent.add(piece.pixel);
    piece.pixel.scale.setScalar(0.001);
    piece.filled = false;
    // The side with the gap is the star's. It turns there the short way.
    turned = piece.heart.rotation.y;
    run.reach = run.star.char.probe().eyes.y - EYES_TO_PALM + HIGH.up;
    run.home = [run.star, run.partner].map((r) => ({ r, x: r.pos.x, z: r.pos.z }));
  }

  // Both of them stand where the scene has them, off the floor or on it.
  function place(run) {
    const { star, partner, t } = run, at = whereAt(t, run.layout), lift = starAt(t, run.reach);
    for (const [r, o, y] of [[star, at.star, lift], [partner, at.helper, 0]]) {
      const p = run.point(o);
      r.pos.x = p.x; r.pos.z = p.z;
      r.temp.lift = y;
      r.char.root.position.set(p.x, y, p.z);
    }
  }
  // The pixel in the star's hands: low in both, high on the one toward the heart, and then in its place.
  function carry(run) {
    if (!piece || piece.filled) return;
    const { star, flip, yaw, t } = run, { click } = BEATS, { pixel } = piece;
    const [left, right] = star.char.probe().hands, hand = flip > 0 ? left : right, fx = sin(star.yaw), fz = cos(star.yaw);
    low.addVectors(left, right).multiplyScalar(0.5);
    low.x += fx * LOW.ahead; low.y += LOW.up; low.z += fz * LOW.ahead;
    high.copy(hand);
    high.x += -cos(star.yaw) * flip * HIGH.out + fx * HIGH.ahead; high.y += HIGH.up; high.z += sin(star.yaw) * flip * HIGH.out + fz * HIGH.ahead;
    // In both hands for as long as they are together.
    pixel.position.lerpVectors(low, high, ease((left.distanceTo(right) - TOGETHER_M) / 0.15));
    pixel.rotation.set(0, star.yaw, 0);
    const go = ease((t - click + GOES_IN) / GOES_IN);
    if (go > 0) {
      piece.heart.localToWorld(hole.copy(piece.gap));
      pixel.position.lerp(hole, go);
      pixel.rotation.y = star.yaw + wrap(yaw - star.yaw) * go;
    }
    parent.worldToLocal(pixel.position);
    pixel.scale.setScalar(max(0.001, pop(clamp(t / 0.35))));
  }
  function show(run) {
    const { t, flip, at, yaw } = run, b = BEATS, { root, heart } = piece, k = ease(t / TURN_S);
    // Drawn in while it turns, so that its gifts swing past whoever stands nearest.
    const far = wrap(yaw - at.yaw), tuck = min(1, abs(far) * 2) * ease(t / TUCK_S) * (1 - ease((t - TURN_S + TUCK_S) / TUCK_S));
    root.rotation.y = far * k;
    root.scale.set(1 - TUCK * tuck, 1 + 0.4 * TUCK * tuck, 1 - TUCK * tuck);
    heart.rotation.y = turned + wrap((flip > 0 ? 0 : PI) - turned) * k;
    // It rocks when it is knocked, and gives a little as the pixel goes in.
    const since = t - b.bump, knock = since > 0 ? exp(-since * 6) * sin(since * 30) : 0, give = t > b.click ? exp(-(t - b.click) * 9) : 0;
    heart.rotation.z = (cos(heart.rotation.y) > 0 ? 1 : -1) * 0.07 * knock;
    heart.scale.setScalar(1 + 0.12 * pulseAt(t) - 0.03 * give);
    piece.filled = t >= b.click;
    const dull = 1 - ease(t / TURN_S);
    for (let i = 0; i < 5; i++) {
      const on = b.rows + ((b.lit - b.rows) * i) / 5, lit = clamp((t - on) / 0.08);
      piece.row(i, max(dull, lit), t > on ? lit * (1 + 1.5 * exp(-(t - on) * 6)) + 0.9 * pulseAt(t) : 0);
    }
    root.updateMatrixWorld(true);
  }

  const once = (run, key, fn, at = BEATS[key]) => { if (!run.done[key] && run.t >= at) { run.done[key] = true; fn(); } };
  const REACTS = ['take', 'walk', 'there', 'dip', 'hop', 'bump', 'land', 'dip2', 'hop2', 'near', 'sag', 'come', 'hold', 'click', 'rows', 'back'];
  function step(run) {
    const { star, partner, watchers, flip } = run, others = watchers.filter((r) => r !== partner), all = [star, ...watchers], { x, z } = run.at;
    const anim = (r, name) => { r.temp.anim = name; }, hoist = flip > 0 ? 'hoistl' : 'hoistr';
    // Toward where the heart's front looks, so the pixel goes in straight.
    const ahead = (r) => { r.temp.faces = run.yaw; };
    once(run, 'take', () => { anim(star, 'carryhold'); run.say(star, 'delighted', 1.4); }, 0);
    once(run, 'walk', () => anim(star, 'bring'), BEATS.step);
    once(run, 'there', () => { anim(star, 'carryhold'); ahead(star); run.say(star, 'questioning', 0.5); });
    once(run, 'dip', () => { anim(star, 'holddip'); run.say(star, 'gritted', 0.6); });
    // The arm goes up a little before they leave the floor.
    once(run, 'hop', () => { anim(star, hoist); run.beat('hop'); }, BEATS.hop - ARM_S);
    once(run, 'bump', () => { run.say(star, 'shocked', 0.5); for (const r of others) run.say(r, 'worried', 1.2); });
    once(run, 'land', () => anim(star, 'carryhold'), 2 * BEATS.bump - BEATS.hop);
    once(run, 'dip2', () => { anim(star, 'holddip'); run.say(star, 'gritted', 1); });
    once(run, 'hop2', () => { anim(star, hoist); run.beat('near'); }, BEATS.hop2 - ARM_S);
    once(run, 'near', () => { for (const r of others) run.say(r, 'gasp', 0.8); });
    once(run, 'come', () => { anim(partner, 'walk'); run.say(partner, 'smug', 1); });
    once(run, 'sag', () => { anim(star, 'carryhold'); run.say(star, 'sad', 0.8); });
    once(run, 'hold', () => {
      run.beat('lift');
      anim(partner, 'boost');
      run.turnTo(partner, star.pos.x, star.pos.z);
      if (partner.temp.stage) partner.temp.stage.target = new THREE.Vector3(star.pos.x, 0.85, star.pos.z);
      anim(star, hoist);
      run.say(star, 'shocked', 0.5); run.say(partner, 'gritted', 1.6);
      for (const r of others) run.say(r, 'awed', 1);
    });
    // Nobody says anything for half a second.
    once(run, 'click', () => { run.beat('hush'); for (const r of all) run.say(r, 'flat', 0.6); });
    once(run, 'rows', () => { run.beat('lights'); for (const r of all) run.say(r, 'awed', 1.4); });
    once(run, 'back', () => { for (const r of [star, partner]) { anim(r, 'idle'); run.turnTo(r, x, z); } });
    once(run, 'cheer', () => {
      run.beat('cheer');
      for (const r of all) { anim(r, 'celebrate'); run.say(r, 'beaming', 60); }
      for (const r of [star, partner]) run.turnTo(r, null);
      for (const r of others) run.openUp(r, 0.6);
      run.cheer();
      for (const side of [-1.1, 1.1]) run.burst(run.point({ side, deep: -0.3 }));
    });
    show(run);
    place(run);
  }
  // The last picture, in which the heart goes on beating for as long as the player looks at it.
  function settle(run) {
    for (const key of REACTS) run.done[key] = true;
    if (run.t < BEATS.settled) { run.t = BEATS.settled; step(run); }
  }
  // Stopped half way, the two of them are back where they could walk to.
  function end(run) {
    for (const { r, x, z } of run.home ?? []) { r.pos.x = x; r.pos.z = z; }
    piece?.dispose();
    piece = null;
  }
  return {
    id: 'craft', beats: BEATS, places: HEART_PLACES, start, step, posed: carry, settle, end, dispose() { piece?.dispose(); piece = null; },
    hits: [[BEATS.bump, 0.7], [BEATS.click, 0.8], [BEATS.beat, 0.6], [BEATS.again, 0.6]],
    // Checks: the pixel somebody carries, once it shows, and the gap it is for, in the room.
    get pixel() { return piece && !piece.filled && piece.pixel.scale.x > 0.01 ? piece.pixel.getWorldPosition(new THREE.Vector3()) : null; },
    get gap() { return piece ? piece.heart.localToWorld(piece.gap.clone()) : null; },
    get parts() { return { piece: piece?.root ?? null }; },
  };
}
