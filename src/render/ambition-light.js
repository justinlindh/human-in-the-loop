// The company customers trust: the star claps the lights off and looks out over the dark office for what the
// lighthouse will find. Its beam goes round the others' faces, slips over the star, stops, and comes back: there
// is a thank-you note stuck to the back of their own head.
//
// createLightScene({ parent, setDim, setBeam, compile }) -> { id, beats, places, hits, prepare(run), waiting(run, dt), start(run), step(run), posed(run), settle(run), end(run), dispose }
//   setDim(k)                            how dark the room is (lighting.js setSkeleton)
//   setBeam(from, to, intensity, angle)  the light of the beam; null puts it out
//   compile(mesh)                        its shader, in the background; a promise for when it is ready (post.js)

import * as THREE from 'three';
import { createBeam, createNote, pop } from './ambition-pieces.js';
import { TRUST_BEATS as BEATS } from './ambition-beats.js';

const { sin, cos, abs, min, max, PI, atan2, hypot, exp } = Math;
// The star stands beside the tower and faces the camera; back is kept free beside them, for the room they need to turn right round.
export const TRUST_PLACES = { star: { side: 1.3, deep: 0.3 }, look: { side: 0, deep: 3 }, back: { side: 0.2, deep: 0.2 }, room: 0.27, air: 0.88, least: 2, most: 4 };
const LAMP_Y = 1.8;                             // metres: the middle of the lamp
const DARK = 1.9, HALF = 0.55;                 // how dark it gets (a party's is a little less), and the share that goes with the first clap
const CLAP_S = 0.07, LIT_S = 0.35;              // how fast the light goes with a clap, and comes back
const CLAPS = 0.3;                              // seconds into its pose that the first clap lands (character.js 'clapoff')
const BEAM = { light: 13, angle: 0.24, start: -150, past: 42, low: 0.3, far: 2.1 };   // degrees from the camera's side: where it starts, and how far past the star it goes; where it lands between people
const FACE_Y = 0.72, HIT = 0.2;                 // the height of a face, and how near the beam's middle is to be on it, in radians
const AWAY = 126, AWAY_OVER = 152, ROUND = 86;                 // degrees the star turns from the camera to look out, so that the beam and the camera both have the back of their head, and the hand over the eyes shows; and to look round
const SOFT = 0.45;                              // how much of the beam's light is left once they do, as the note then faces the lamp
const NOTE = { head: 1, held: 1.55, up: 0.03, air: 0.012, over: 0.055, reach: 0.14, most: 0.5 };   // up: metres over the eyes; reach: half its size, for the hair under it
const SHORT_M = 0.3;                            // the cone of light ends this far before what it lands on, so it doesn't lie over the note
const FIRST = { note: 0.6, beam: 1.2 };         // seconds after they are compiled that each is first drawn
const clamp = (x) => min(1, max(0, x));
const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const wrap = (a) => atan2(sin(a), cos(a));
const rad = (d) => (d * PI) / 180;
const mix = (a, b, k) => a + (b - a) * k;

// How dark the room is, 0..1.
export const darkAt = (t) => (HALF * clamp((t - BEATS.clap) / CLAP_S) + (1 - HALF) * clamp((t - BEATS.dark) / CLAP_S)) * (1 - ease((t - BEATS.lights) / LIT_S));
// Where the beam goes, in time order: [{ t, a, r, y }], a the way it points (radians from the camera's side, the
// star's side positive), r and y where it lands. faces: [{ a, r }] of the others; star: the same of the note.
export function sweepOf(faces, star, note = { r: star.r, y: FACE_Y }) {
  const from = rad(BEAM.start), on = star.a, past = on + rad(BEAM.past), { sweep, pass, over, turn, back } = BEATS;
  const way = [{ t: sweep, a: from, r: BEAM.far, y: BEAM.low }];
  const at = (a) => sweep + ((pass - sweep) * (a - from)) / (on - from);
  for (const f of faces.filter((f) => f.a > from + 0.1 && f.a < on - 0.25).sort((a, b) => a.a - b.a)) way.push({ t: at(f.a), a: f.a, r: f.r, y: FACE_Y });
  way.push({ t: pass, a: on, ...note }, { t: over, a: past, r: BEAM.far, y: BEAM.low }, { t: turn, a: past, r: BEAM.far, y: BEAM.low }, { t: back, a: on, ...note });
  return way;
}
export function beamAt(way, t) {
  let i = 1;
  while (i < way.length - 1 && way[i].t < t) i++;
  const p = way[i - 1], q = way[i], u = clamp((t - p.t) / (q.t - p.t || 1)), k = q.t === BEATS.back ? ease(u) : u;
  return { a: mix(p.a, q.a, k), r: mix(p.r, q.r, ease(u)), y: mix(p.y, q.y, ease(u)) };
}

export function createLightScene({ parent, setDim = () => {}, setBeam = () => {}, compile = () => null }) {
  let beam = null, note = null, lamp = null, way = [], back = null, unseen = null;
  const from = new THREE.Vector3(), to = new THREE.Vector3(), v = new THREE.Vector3(), m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(), side = new THREE.Vector3(), top = new THREE.Vector3(), mid = new THREE.Vector3(), q = new THREE.Quaternion();

  // Where something stands round the tower, for the beam.
  const round = (run, p) => { const x = p.x - run.at.x, z = p.z - run.at.z; return { a: wrap(atan2(x, z) - run.yaw) * run.flip, r: hypot(x, z) }; };
  function place(run) {
    beam ??= createBeam();
    note ??= createNote();
    beam.root.name = 'ambition_beam'; note.root.name = 'ambition_note';
    for (const o of [beam.root, note.root]) { o.visible = o.frustumCulled = false; o.position.set(run.at.x, 0, run.at.z); o.scale.setScalar(0.001); }
    parent.add(beam.root, note.root);
  }
  // While they walk over, the shaders are compiled in the background. Then first the note and later the beam is
  // drawn, too small to see: the first draw of both at once, or right after compiling, holds up a frame.
  function prepare(run) {
    place(run);
    const mine = unseen = { ready: false, t: 0 };
    Promise.all([beam.root, note.root].map(compile)).then(() => { mine.ready = true; });
  }
  function waiting(run, dt) {
    if (!unseen?.ready) return;
    unseen.t += dt;
    note.root.visible = unseen.t >= FIRST.note;
    beam.root.visible = unseen.t >= FIRST.beam;
  }
  function start(run) {
    place(run);
    unseen = null;
    beam.root.scale.setScalar(1);
    lamp = run.parts.lamp ?? null;
    back = null;
    const star = round(run, run.star.pos);
    way = sweepOf(run.watchers.map((r) => ({ ...round(run, r.pos), id: r.id })), star, { r: star.r, y: run.star.char.probe().eyes.y });
  }
  // How far out from `mid`, the middle of the head, the hair or the hat ends under a note that faces `fwd`.
  function backOf(char, mid) {
    let far = 0.2;
    char.root.traverseVisible((o) => {
      const p = o.isMesh && o !== char.pickProxy && o.geometry.attributes.position;
      if (p) for (let i = 0; i < p.count; i++) {
        o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).sub(mid);
        if (abs(v.dot(side)) < NOTE.reach && abs(v.dot(top)) < NOTE.reach) far = max(far, v.dot(fwd));
      }
    });
    return min(far, NOTE.most);
  }

  function light(run) {
    const { t, at, yaw, flip } = run, b = BEATS, on = t >= b.lamp && t < b.lights + LIT_S;
    setDim(DARK * darkAt(t));
    const a = beamAt(way, t), k = clamp((t - b.lamp) / 0.12) * (1 - ease((t - b.lights) / LIT_S)), dir = yaw + a.a * flip;
    from.set(at.x, at.y ?? 0, at.z); from.y += LAMP_Y;
    to.set(at.x + sin(dir) * a.r, a.y, at.z + cos(dir) * a.r);
    if (lamp && on) lamp.rotation.y = dir - (lamp.parent?.getWorldQuaternion(q) ? new THREE.Euler().setFromQuaternion(q, 'YXZ').y : 0);
    beam.root.visible = on && k > 0;
    if (on) { beam.aim(from, to, k, SHORT_M); setBeam(from, to, BEAM.light * k * mix(1, SOFT, ease((t - b.round + 0.15) / 0.3)), BEAM.angle); } else setBeam(null);
    return on ? a.a : null;
  }

  const once = (run, key, fn, at = BEATS[key]) => { if (!run.done[key] && run.t >= at) { run.done[key] = true; fn(); } };
  const REACTS = ['ready', 'clap', 'dark', 'lamp', 'look', 'over', 'gasp', 'round', 'lights'];
  function step(run) {
    const { star, watchers, t, yaw, flip } = run, all = [star, ...watchers], b = BEATS, anim = (r, name) => { r.temp.anim = name; };
    once(run, 'ready', () => { run.say(star, 'smug', 1.4); for (const r of watchers) run.turnTo(r, star.pos.x, star.pos.z); }, 0);
    once(run, 'clap', () => anim(star, 'clapoff'), b.clap - CLAPS);
    once(run, 'dark', () => { run.beat('dark'); for (const r of watchers) run.say(r, 'gasp', 0.6); });
    once(run, 'lamp', () => { for (const r of watchers) { run.turnTo(r, run.at.x, run.at.z); run.say(r, 'awed', 3); } });
    once(run, 'look', () => { anim(star, flip > 0 ? 'lookoutl' : 'lookoutr'); star.temp.faces = run.front + rad(run.filmed ? AWAY : AWAY_OVER) * flip; run.say(star, 'awed', 3); });
    const a = light(run);
    // Right in the eyes.
    if (a !== null && t < b.pass) for (const r of watchers) if (!run.done[`hit${r.id}`] && abs(wrap(a - round(run, r.pos).a)) < HIT) { run.done[`hit${r.id}`] = true; run.say(r, 'relieved', 0.45); }
    once(run, 'gasp', () => {
      run.beat('note');
      for (const r of watchers) { run.turnTo(r, star.pos.x, star.pos.z); run.say(r, 'delighted', 2); r.temp.stage.target = new THREE.Vector3(star.pos.x, FACE_Y, star.pos.z); }
      if (watchers[0]) anim(watchers[0], 'point');
    });
    once(run, 'round', () => { star.temp.faces = run.front + rad(ROUND) * flip; run.say(star, 'questioning', 0.8); });
    once(run, 'lights', () => { run.beat('lights'); anim(star, 'holdcheck'); run.turnTo(star, null); run.say(star, 'shocked', 0.5); for (const r of watchers) anim(r, 'idle'); });
    once(run, 'cheer', () => {
      run.beat('cheer');
      anim(star, 'holdcheck'); run.say(star, 'beaming', 60);
      for (const r of watchers) { anim(r, 'celebrate'); run.say(r, 'beaming', 60); run.openUp(r, 0.6); }
      run.cheer();
      for (const s of [-1.1, 1.1]) run.burst(run.point({ side: s, deep: -0.3 }));
    });
  }
  // The note, once the people have moved: on the back of the star's head, and then in their hands.
  function posed(run) {
    const { star, t } = run, b = BEATS, held = t >= b.show;
    // Not before the beam has been there.
    note.root.visible = t > b.pass - 0.12;
    if (!note.root.visible) return;
    const { head, eyes, forward, hands: [l, r] } = star.char.probe();
    if (held) fwd.set(sin(star.yaw), 0, cos(star.yaw)); else fwd.copy(forward).negate();
    side.crossVectors(up, fwd).normalize(); top.crossVectors(fwd, side);
    if (held) {
      mid.addVectors(l, r).multiplyScalar(0.5).addScaledVector(fwd, 0.03);
      mid.y -= note.high * NOTE.held * 0.5 - NOTE.over;
    } else {
      mid.set(head.x, eyes.y + NOTE.up, head.z);
      back ??= backOf(star.char, mid);
      mid.addScaledVector(fwd, back + NOTE.air);
    }
    note.root.quaternion.setFromRotationMatrix(m.makeBasis(side, top, fwd));
    note.root.position.copy(parent.worldToLocal(mid));
    note.root.scale.setScalar(held ? NOTE.held * max(0.001, pop(clamp((t - b.show) / 0.25))) : NOTE.head);
    // It shows by the beam and by the room's light, and not in the dark before that.
    note.glow(held ? 0 : 0.5 * (1 - ease((t - b.round + 0.15) / 0.3)) * clamp(1 - abs(wrap(beamAt(way, t).a - way.at(-1).a)) / 0.3) * darkAt(t));
  }
  // The last picture: pressed away before it, the room is lit again and the note in their hands.
  function settle(run) {
    for (const key of REACTS) run.done[key] = true;
    if (run.t < BEATS.settled) { run.t = BEATS.settled; run.turnTo(run.star, null); step(run); }
  }
  function end() {
    setDim(0); setBeam(null);
    unseen = null;
    beam?.root.removeFromParent(); note?.root.removeFromParent();
    lamp = null;
  }
  return {
    id: 'trust', beats: BEATS, places: TRUST_PLACES, prepare, waiting, start, step, posed, settle, end,
    dispose() { end(); beam?.dispose(); note?.dispose(); beam = note = null; },
    hits: [],
    // Checks: the whole piece, and the note.
    get parts() { return { piece: lamp?.parent ?? null }; },
    get note() { return note?.root.visible && !unseen ? note.root : null; },
  };
}
