// The office fridge: one look for each stretch of the timeline (blender/props/fridge.py), a door on a hinge,
// the sign on it that keeps growing, and what somebody does in front of it.
//
// fridgeModel(era)        which model an era has.
// dressFridge(g)          a built piece (office.js buildPlacedModel): what moves stays out of the merge,
//                         and the sign, the sheet under it and the smart one's screen are written on.
// fridgeSpot(e)           where somebody stands to open a placed one: { x, z, yaw }.
// besideHinge(e, off)     the middle of the tile beside its hinge, `off` tiles in front: { x, z }.
// swingsWide(office, e)    whether a placed one's door has room to open all the way.
// createFridges({ office, lamp }) ->
//   tick(r, dt, tp, e)    one frame of a visit (perks.js), from arriving in front of it. gone: whether
//                         their lunch is. Returns true: it sets the pose itself.
//   update(dt, state)     doors swing, the lamp comes on, the sign follows Yak's joke. A door nobody holds
//                         falls shut. Tells the window `hitl:fridge` { open } as one starts to open and as it
//                         starts to shut: always one false for each true, even if the fridge goes meanwhile.
//   setSign(stage)        how far the sign has got, 0 to 3, or -1 for a bare door.
// signStage(state)        how far a game's sign has got.
import * as THREE from 'three';
import { mat, color } from './materials.js';
import { PALETTE } from './palette.js';
import { ownBox } from './see-through.js';

const LOOK = { preinternet: 'fridge_old', dotcom: 'fridge_old', 'dotcom-bust': 'fridge_old', agents: 'fridge_smart', consolidation: 'fridge_smart', plateau: 'fridge_smart' };
export const fridgeModel = (era) => LOOK[era] ?? 'fridge_white';
export const FRIDGE_MODELS = ['fridge_old', 'fridge_white', 'fridge_smart'];

// ---- what is written on it --------------------------------------------------------------------

const PAPERS = new Map();
const HAND = '"Comic Neue", "Chalkboard SE", "Comic Sans MS", cursive', TYPE = 'system-ui, sans-serif';
function page(name, w, h, paint, { lit = false } = {}) {
  if (PAPERS.has(name)) return PAPERS.get(name);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  paint(x, w, h);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  const m = lit ? new THREE.MeshBasicMaterial({ map }) : new THREE.MeshStandardMaterial({ map, roughness: 0.9, alphaTest: 0.5 });
  m.name = `fridge_${name}`;
  PAPERS.set(name, m);
  return m;
}
const hex = (name) => `#${color(name).getHexString()}`;
function text(x, s, px, py, size, fill, { font = TYPE, weight = 800, turn = 0, align = 'center' } = {}) {
  x.save(); x.translate(px, py); x.rotate(turn);
  x.font = `${weight} ${size}px ${font}`; x.fillStyle = fill; x.textAlign = align; x.textBaseline = 'middle';
  x.fillText(s, 0, 0); x.restore();
}
function strike(x, x0, y0, x1, y1, fill, wide = 12) { x.strokeStyle = fill; x.lineWidth = wide; x.lineCap = 'round'; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); }
function sheet(x, w, h, band) {
  x.fillStyle = hex('whiteboard'); x.fillRect(0, 0, w, h);
  x.fillStyle = hex(band); x.fillRect(0, 0, w, 14); x.fillRect(0, h - 14, w, 14); x.fillRect(0, 0, 14, h); x.fillRect(w - 14, 0, 14, h);
}
function tape(x, w, h) {
  x.clearRect(0, 0, w, h);
  x.fillStyle = hex('fabric_mustard');
  for (const [px, py, a] of [[26, 26, -0.7], [w - 26, 26, 0.7], [26, h - 26, 0.7], [w - 26, h - 26, -0.7]]) { x.save(); x.translate(px, py); x.rotate(a); x.fillRect(-30, -11, 60, 22); x.restore(); }
}
// The sign, as far as Yak has got with it (joke_fridge_sign): put up; its "please" crossed out and a
// footnote nobody admits to; a changelog taped under it; and taken down, which leaves the tape. In a game
// without the joke the first sign stays up.
export function signStage(state) {
  const joke = state?.flags?.talk?.jokes?.joke_fridge_sign;
  return joke ? Math.min(3, joke.step - 1) : 0;
}
const sign = (stage) => page(`sign${stage}`, 384, 288, (x, w, h) => {
  if (stage < 0) { x.clearRect(0, 0, w, h); return; }
  if (stage >= 3) { tape(x, w, h); return; }
  sheet(x, w, h, 'fabric_teal');
  const ink = hex('ink');
  text(x, 'PLEASE', w / 2, 72, 62, ink);
  text(x, 'LABEL', w / 2, 136, 76, ink);
  text(x, 'YOUR FOOD', w / 2, 202, 54, ink);
  if (!stage) return;
  strike(x, 62, 82, 318, 60, hex('alarm_red'));
  text(x, 'or else ¹', w / 2 + 40, 247, 40, hex('marker_blue'), { font: HAND, turn: -0.06 });
});
const log = (stage) => page(`log${stage}`, 384, 480, (x, w, h) => {
  if (stage < 2) { x.clearRect(0, 0, w, h); return; }
  if (stage >= 3) { tape(x, w, h); return; }
  sheet(x, w, h, 'fabric_mustard');
  const ink = hex('ink');
  text(x, 'CHANGELOG', w / 2, 58, 50, ink);
  ['v1.0  the sign', 'v1.1  a footnote', "v2.0  no 'please'", 'v3.0  contents, p. 1'].forEach((s, i) => text(x, s, 38, 128 + i * 58, 35, ink, { align: 'left', weight: 600 }));
  text(x, 'who approved this?', w / 2, 374, 36, hex('marker_blue'), { font: HAND, turn: -0.05 });
  text(x, 'the yogurt', w / 2 + 50, 426, 36, hex('marker_green'), { font: HAND, turn: 0.04 });
});
const panel = () => page('panel', 512, 384, (x, w, h) => {
  x.fillStyle = hex('screen_bg'); x.fillRect(0, 0, w, h);
  text(x, 'Fridge needs to restart', w / 2, 84, 42, hex('paper'));
  text(x, 'Installing update 3 of 47', w / 2, 146, 33, hex('screen_cyan'), { weight: 600 });
  x.fillStyle = hex('metal_dark'); x.beginPath(); x.roundRect(56, 190, w - 112, 34, 17); x.fill();
  x.fillStyle = hex('screen_cyan'); x.beginPath(); x.roundRect(56, 190, 96, 34, 17); x.fill();
  for (const [i, s] of ['Remind me', 'Ask the milk'].entries()) {
    x.fillStyle = i ? hex('screen_blue') : hex('metal_dark'); x.beginPath(); x.roundRect(56 + i * 206, 276, 194, 62, 16); x.fill();
    text(x, s, 153 + i * 206, 308, 30, hex('paper'), { weight: 700 });
  }
}, { lit: true });

// ---- the piece --------------------------------------------------------------------------------

const LEAF = ['fridge_door', 'fridge_handle', 'fridge_magnets', 'fridge_sign_screen', 'fridge_log_screen', 'fridge_panel_screen'];
const HINGE = new THREE.Vector3(0.38, 0, 0.252);   // either side of the front, in the model's own metres
const OPEN = 2.5;                                  // radians: wide, so that whoever looks in can stand at the hinge
const NARROW = 1.5;                                // with something beside it: straight out, over its own front tile
let stage = 0;
export function dressFridge(g) {
  for (const name of [...LEAF, 'fridge_lunch', 'fridge_iou']) {
    const o = g.getObjectByName(name);
    if (o) { o.userData.dynamic = true; if (name.endsWith('_screen')) { o.castShadow = false; o.userData.noAO = true; } }
  }
  write(g);
  const iou = g.getObjectByName('fridge_iou');
  if (iou) iou.visible = false;
}
function write(g) {
  const put = (name, m) => { const o = g.getObjectByName(name); if (o) o.material = m; };
  put('fridge_sign_screen', sign(stage));
  put('fridge_log_screen', log(stage));
  put('fridge_panel_screen', panel());
}

// The door hangs on the side away from the default camera, so that an open one never stands between
// the player and the food: -1 for the left as you face it, 1 for the right.
const hangs = (rotY) => (Math.cos(rotY) - Math.sin(rotY) >= -1e-6 ? -1 : 1);
const inRoom = (t, x, z) => ({ x: t.x + Math.cos(t.rotY) * x + Math.sin(t.rotY) * z, z: t.z - Math.sin(t.rotY) * x + Math.cos(t.rotY) * z });
// Where they stand, [metres toward the hinge, metres in front]: at the handle; out of the door's way; and
// looking in from beside the hinge, side-on to the player, whose view of the shelves they leave free.
const AT = { handle: [-0.08, 0.52], clear: [-0.1, 1.02], look: [0.34, 0.56], narrow: [-0.06, 0.6] };
const INTO = 1.15, STRAIGHT = 0.3;                // radians they face from straight on, across into the shelves
// How far the door can come before it meets somebody standing at `at` in front of it, in radians.
const BODY = 0.34;                                // metres round them: a head of hair
function comesTo(e, [aside, off]) {
  const s = e.obj.userData.fit.getMaxScaleOnAxis(), x = HINGE.x * s - aside, far = Math.hypot(x, off);
  return far - BODY > 2 * HINGE.x * s ? Infinity : Math.max(0, Math.atan2(off, x) - Math.asin(Math.min(1, BODY / far)));
}
export const besideHinge = (e, off = 0) => inRoom(e.target, hangs(e.target.rotY), off);
// Whether the door has room to swing wide: nothing on the tiles beside its hinge, nor a wall or a pillar.
export function swingsWide(office, e) {
  const L = office.current?.L;
  const inIt = (r, p) => Math.abs(p.x - r.x) < r.w / 2 - 0.05 && Math.abs(p.z - r.z) < r.h / 2 - 0.05;
  return [0, 1].every((off) => {
    const p = besideHinge(e, off);
    if (L && (Math.abs(p.x) > L.W / 2 || Math.abs(p.z) > L.D / 2)) return false;
    if ((office.current?.columns ?? []).some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 0.7)) return false;
    return ![...office.placed.values()].some((o) => o !== e && o.target && inIt(o.target, p));
  });
}
const frontOf = (e) => HINGE.clone().setX(0).applyMatrix4(e.obj.userData.fit).z;
const stand = (e, [aside, off]) => inRoom(e.target, hangs(e.target.rotY) * aside, frontOf(e) + off);
const between = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
export function fridgeSpot(e) {
  return { ...stand(e, AT.handle), yaw: e.target.rotY + Math.PI, anim: 'idle', item: e.id };
}

// ---- a visit ----------------------------------------------------------------------------------

// Seconds from arriving. grab: a hand on the handle; back: it opens as far as they have stepped back out of
// its way by then; pull: it is past them; look: back in, and staring; take: a hand goes in; shut: pushed to;
// end.
const T = { grab: 0.45, back: 0.95, pull: 1.35, look: 1.85, take: 7.6, got: 8.2, push: 8.8, shut: 9.3, end: 12.2 };
// When their lunch is gone: reach: a hand goes to where it was; froze: it finds a note; room: a slow look
// round at everybody; again: one more look, in case; push, shut, end.
const G = { grab: 0.45, back: 0.95, pull: 1.35, look: 1.85, reach: 3.1, froze: 3.9, room: 5.5, again: 8.4, push: 10.0, shut: 10.6, end: 11.4 };
export const FRIDGE_S = { visit: T.end, gone: G.end };
const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

// lamp(p, intensity, colour, reach): the light it borrows, which is there from the start (lighting.js), so
// the first door to open builds no shaders. p null gives it back.
const LIT = { intensity: 1.25, reach: 2.2 };
export function createFridges({ office, lamp = () => {} }) {
  const doors = new Map();      // placed id -> { by, want, ajar, most, wide, obj, base }; most: radians, for whoever is in its way
  let lit = false, told = false, carton = null;

  const doorOf = (id) => { let d = doors.get(id); if (!d) doors.set(id, (d = { by: null, want: 0, ajar: 0, most: Infinity, wide: true, gone: false, obj: null, base: null })); return d; };
  // How far it opens is settled as it starts to.
  function pull(e, d, want) {
    if (want && !d.want && d.ajar < 0.02) d.wide = swingsWide(office, e);
    d.want = want;
  }
  function hang(e, d) {
    d.obj = e.obj;
    d.swung = false;           // a new one is built with its door shut
    d.side = hangs(e.target.rotY);
    const fit = e.obj.userData.fit, mid = new THREE.Vector3(0, 0, 0).applyMatrix4(fit).x;
    d.at = HINGE.clone().setX(HINGE.x * d.side).applyMatrix4(fit);
    d.base = LEAF.map((name) => e.obj.getObjectByName(name)).filter(Boolean).map((o) => {
      if (o.name === 'fridge_handle' && d.side > 0) { o.position.x = 2 * mid - o.position.x; o.scale.x *= -1; }
      return { o, p: o.position.clone(), q: o.quaternion.clone() };
    });
  }
  const turn = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  function swing(d) {
    turn.setFromAxisAngle(UP, d.side * d.ajar * (d.wide ? OPEN : NARROW));
    for (const { o, p, q } of d.base) {
      o.position.copy(p).sub(d.at).applyQuaternion(turn).add(d.at);
      o.quaternion.copy(turn).multiply(q);
      o.updateMatrix();
    }
  }

  // The door as something to look past (see-through.js hidesSomeone): its size, and how it stands now.
  function leafOf(e, d) {
    const door = e.obj.getObjectByName('fridge_door');
    if (d.leaf?.door !== door) {
      const size = door.getWorldScale(new THREE.Vector3()), box = ownBox(door);
      box.min.multiply(size); box.max.multiply(size);
      d.leaf = { door, box, position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    }
    door.getWorldPosition(d.leaf.position);
    door.getWorldQuaternion(d.leaf.quaternion);
    return d.leaf;
  }

  function drink() {
    if (!carton) {
      carton = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.075), mat('marker_orange'));
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.053, 0.04, 4).rotateY(Math.PI / 4), mat('paper_sheet'));
      roof.position.y = 0.08;
      carton.add(box, roof);
      carton.position.y = -0.03;
    }
    return carton;
  }

  function tick(r, dt, tp, e) {
    const d = doorOf(e.id), c = r.char, S = tp.gone ? G : T;
    tp.at = (tp.at ?? 0) + dt;
    const t = tp.at, home = e.target.rotY + Math.PI, side = hangs(e.target.rotY);
    if (d.by && d.by !== r.id) return false;
    if (t >= S.end) { d.by = null; if (tp.has) { tp.has = false; c.setHeld(null); } c.express(null); tp.t = 0; return false; }
    tp.t = 1;                  // it says itself when it is over
    d.by = r.id;
    d.gone = !!tp.gone;
    pull(e, d, t > S.grab && t < S.push ? 1 : 0);
    // Back out of the door's way as it comes, in beside the hinge once it is past, and out again to push it.
    // A door that only opens straight out stands where the hinge is, so they look in from the middle.
    const look = d.wide ? AT.look : AT.narrow, into = d.wide ? INTO : STRAIGHT;
    const leg = [[S.grab, S.back, AT.handle, AT.clear], [S.pull, S.look, AT.clear, look], [S.push - 0.45, S.push, look, AT.clear]].findLast(([from]) => t >= from);
    const at = leg ? between(leg[2], leg[3], smooth((t - leg[0]) / (leg[1] - leg[0]))) : AT.handle, p = stand(e, at);
    d.most = t < S.pull ? comesTo(e, at) : Infinity;
    r.pos.set(p.x, 0, p.z);
    tp.goal.x = p.x; tp.goal.z = p.z;
    const face = (name) => { if (tp.face !== name) { tp.face = name; c.express(name, { hold: name ? Infinity : 0, blend: 0.25 }); } };
    // A turn away from the hinge looks across into the shelves; the other way is round to the room.
    let yaw = t >= S.pull && t < S.push - 0.45 ? home + side * into : home;
    let beat = 'stare';
    if (t < S.pull) { beat = 'open'; c.setAnim('fridgepull'); face(null); }
    else if (t >= S.push - 0.3 && t < S.shut) { beat = 'shut'; c.setAnim('fridgepush'); if (!tp.gone) face(null); }
    else if (tp.gone) {
      if (t < G.reach) { c.setAnim('fridgestare'); face('ok'); }
      else if (t < G.froze) { beat = 'take'; c.setAnim('fridgetake'); }
      else if (t < G.room) { beat = 'missing'; c.setAnim('fridgestare'); face('shocked'); }
      else if (t < G.again) { beat = 'suspect'; c.setAnim('suspect'); face('sideeye'); yaw = home + side * 2.3; }   // round to the room, and so to the player
      else if (t < G.push) { beat = 'mourn'; c.setAnim('fridgestare'); face('sad'); }
      else { beat = 'leave'; c.setAnim('slump'); face('sad'); }
    } else if (t < T.take) {
      c.setAnim('fridgestare');
      face(t < T.look + 2.2 ? 'ok' : t < T.look + 4.2 ? 'questioning' : 'flat');
    } else if (t < T.push) {
      beat = 'take'; c.setAnim('fridgetake'); face('ok');
      if (t > T.got && !tp.has) { tp.has = true; c.setHeld(drink()); }
    } else { beat = 'drink'; c.setAnim('sip'); face('relieved'); yaw = home + side * 2.1; }
    tp.goal.yaw = yaw;
    tp.stage = { moment: 'fridge', beat, target: e.obj.getObjectByName('fridge_lunch') ?? e.obj, held: tp.has ? carton : null };
    return true;
  }

  function setSign(n) {
    const next = Math.max(-1, Math.min(3, n | 0));
    if (next === stage) return;
    stage = next;
    for (const e of office.placed.values()) if (e.itemId === 'fridge') write(e.obj);
  }
  function update(dt, state) {
    let open = null;
    if (state) setSign(signStage(state));
    for (const [id, d] of doors) {
      const e = office.placed.get(id);
      if (!e) { doors.delete(id); continue; }
      if (d.obj !== e.obj) hang(e, d);
      const was = d.ajar;
      const to = d.want ? Math.max(d.ajar, Math.min(1, d.most / (d.wide ? OPEN : NARROW))) : 0;
      d.ajar += (to - d.ajar) * (1 - Math.exp(-dt * (d.want ? 7 : 9)));
      if (Math.abs(d.want - d.ajar) < 0.004) d.ajar = d.want;
      if (was !== d.ajar || !d.swung) { swing(d); d.swung = true; }
      const lunch = e.obj.getObjectByName('fridge_lunch'), iou = e.obj.getObjectByName('fridge_iou');
      if (d.ajar < 0.02) d.note = d.gone;
      const whole = e.panel?.whole ?? true;      // see-through (see-through.js), it has nothing in it
      if (lunch) { lunch.visible = whole && !d.note; iou.visible = whole && !!d.note; }
      if (e.panel) e.panel.leaf = d.ajar > 0.5 ? leafOf(e, d) : null;
      if (d.ajar > 0.02) open = { e, d };
    }
    if (open) {
      const p = inRoom(open.e.target, -0.12 * open.d.side, frontOf(open.e) + 0.16);
      lamp({ x: p.x, y: 0.8, z: p.z }, LIT.intensity * smooth(open.d.ajar * 1.4), PALETTE.window_day, LIT.reach);   // cold, against the warm room
    } else if (lit) lamp(null);
    lit = !!open;
    const held = [...doors.values()].some((d) => d.want);
    if (held !== told) { told = held; if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:fridge', { detail: { open: held } })); }
  }
  // Whoever had a door and went off (a visit cut short) lets go of it.
  function release(holds) { for (const d of doors.values()) if (d.by && !holds(d.by)) { d.by = null; d.want = 0; } }

  return {
    tick, update, release, setSign,
    // Checks: holds a placed one's door open, or lets it fall shut.
    open(id, on = true, gone = false) { const e = office.placed.get(id), d = doorOf(id); if (e) pull(e, d, on ? 1 : 0); d.gone = gone; },
    get debug() { return [...doors].map(([id, d]) => ({ id, by: d.by, ajar: +d.ajar.toFixed(2), wide: d.wide, gone: d.gone, side: d.side })); },
  };
}

// ---- how it puts itself together (assemble.js) ------------------------------------------------

const inside = (o, name) => { for (let p = o; p; p = p.parent) if (p.name === name) return true; return false; };
export const FRIDGE_KIT = {
  steps: {
    box: { at: 0, s: 0.26, from: [0, 0.6, 0] },
    shelves: { at: 0.26, s: 0.22, from: [0, 0, 0.55], rolls: true },
    food: { at: 0.44, s: 0.24, from: [0, 0.03, 0.5], rolls: true },
    door: { at: 0.62, s: 0.3, from: [-0.25, 0, 0.35], turn: -1.5, rolls: true },
    top: { at: 0.8, s: 0.2, from: [0, 0.5, 0] },
    sign: { at: 0.9, s: 0.18, from: [0, 0.05, 0.4], rolls: true },
    magnets: { at: 1.06, s: 0.16, from: [0, 0, 0.4] },
  },
  part(o, box) {
    if (inside(o, 'fridge_door') || inside(o, 'fridge_handle') || inside(o, 'fridge_panel_screen')) return 'door';
    if (inside(o, 'fridge_magnets')) return 'magnets';
    if (inside(o, 'fridge_sign_screen') || inside(o, 'fridge_log_screen')) return 'sign';
    const w = box.max.x - box.min.x, h = box.max.y - box.min.y;
    if (box.min.y > 1.55) return 'top';
    if ((w > 0.6 && h > 0.2) || box.min.y < 0.05 || box.max.z > 0.3) return 'box';
    return w > 0.55 ? 'shelves' : 'food';
  },
  lands: 'box', dust: 0.6,
};
