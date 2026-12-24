import * as THREE from 'three';
import { B } from '../sim/balance.js';
import { PALETTE as P } from './palette.js';
import { y2kPrinterModel } from './props.js';
import { matchSpots } from './spots.js';
import { askSwoop, Y2K } from './swoop.js';

const TOP_UP_REACH = 2.5; // metres a watcher may walk to a partly hidden spot
// The row in front of the wall clock: metres between people and between the two rows, how many each
// holds, the fewest worth lining up, and how far out from the wall and along it the front one may stand.
const APART = 0.6, BEHIND = 0.62, IN_ROW = 6, FEWEST = 3;
const OUTS = [1.9, 2.1, 1.7, 2.4, 2.7, 1.5], SHIFTS = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9];
const LEGS = 0.3;         // metres behind somebody that have to be clear too: on their knees, their legs lie there
const DIAL_Y = 0.2, DIAL_OUT = 0.1, HEAD_Y = 0.95;   // metres: the clock's face from its foot and its back; a standing person's eyes
const FACES = ['worried', 'shocked', 'gritted', 'panicked', 'worried', 'questioning'];
const DOWN = ['gritted', 'panicked', 'gritted', 'shocked'];   // while they duck
const UP = ['relieved', 'questioning', 'awed', 'relieved'];   // when nothing has happened
const RAGGED = 0.7;       // seconds between the first and the last of the others to come back up
// Seconds from midnight to the invoice when they are lined up: the duck, and coming up from it.
const NOTHING = Y2K.seconds - Y2K.midnight;
const NIGHTFALL = 3;      // seconds for night to fall, and for the day to come back
const WORTH_IT = 4;       // seconds of the scene that must be left for anyone to move somewhere else
const HURRY = 2.8, JOG = 1.9;   // metres a second: the fastest anyone comes, and from where it is a run
// How far somebody still has to walk.
const wayLeft = (r) => { let n = 0, a = r.pos; for (const b of r.path) { n += Math.hypot(b.x - a.x, b.z - a.z); a = b; } return n; };

// The clock's lit face, drawn over the model's own, which always reads 23:59.
function dialFace() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.155), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.1, roughness: 0.6 }));
  mesh.name = 'y2k_dial';
  mesh.userData.noAO = true;
  let shown = null;
  return {
    mesh,
    show(text) {
      if (text === shown) return;
      shown = mesh.userData.says = text;
      ctx.fillStyle = P.plastic_charcoal; ctx.fillRect(0, 0, 512, 128);
      ctx.fillStyle = P.screen_amber; ctx.font = 'bold 124px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      [...text].forEach((c, i) => { if (c !== ' ') ctx.fillText(c, 256 + (i - 2) * 88, 68); });
      texture.needsUpdate = true;
    },
    dispose() { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); texture.dispose(); },
  };
}

// Where the team can line up facing the clock: { spots, row }, the front row's first, or null. clear(q)
// says whether somebody can stand there.
export function rowSpots(clock, n, clear) {
  const sin = Math.sin(clock.rotY), cos = Math.cos(clock.rotY);
  const at = (a, o) => ({ x: clock.x + cos * a + sin * o, z: clock.z - sin * a + cos * o, yaw: Math.atan2(-(cos * a + sin * o), sin * a - cos * o) });
  const room = (q) => clear(q) && clear({ x: q.x - Math.sin(q.yaw) * LEGS, z: q.z - Math.cos(q.yaw) * LEGS });
  let best = null;
  for (const out of OUTS) for (const shift of SHIFTS) for (let k = Math.min(n, IN_ROW); k >= FEWEST; k--) {
    if (best && best.front >= k) break;
    const half = ((k - 1) * APART) / 2;
    const row = Array.from({ length: k }, (_, i) => at(shift - half + i * APART, out));
    if (!row.every(room)) continue;
    const back = Array.from({ length: k - 1 }, (_, i) => at(shift - half + (i + 0.5) * APART, out + BEHIND)).filter(room).slice(0, n - k);
    best = { front: k, spots: [...row, ...back], row: { a: shift, half, out } };
  }
  return best;
}

// A saved rollover stages once per loaded company. Presentation never changes sim state.
// The team lines up at the wall clock where there is room, and the close camera films the last seconds
// of the countdown; anywhere else they gather round the equipment.
export function createY2kMoment({ recs, office, parent, getProps, ringSpots, clear, walkTo, low, spotlights, dispatch }) {
  let dial = null;   // on the clock from the scene's start, and left there after it
  let scene = null;
  let fall = 0;      // how far night has fallen for it, 0 to 1
  let dawn = false;  // it was night, so what comes after it is morning
  let seen = new WeakSet();
  const Y = B.y2k;
  const lasts = (m) => Y.gatherSeconds + Y.countdownSeconds + m.nothing + Y.invoiceSeconds;
  function end() {
    if (!scene) return;
    const m = scene; scene = null;
    for (const r of m.people) if (r.temp?.moment === 'y2k') {
      r.temp = null;
      if (m.row) { r.char.express(null); r.char.lookAt(null); }
      if (r.goal) walkTo(r, r.goal);
    }
    // Cut before it was night, the day goes back the way it came.
    dawn = fall >= 1;
    m.source.visible = true;
    m.obj.removeFromParent();
    m.paper.removeFromParent();
    m.paper.geometry.dispose(); m.paper.material.map.dispose(); m.paper.material.dispose();
    m.obj.traverse((o) => {
      if (o.geometry?.userData.own) o.geometry.dispose();
      if (o.material?.userData.own) o.material.dispose();
    });
    spotlights?.end(m.spot);
    dispatch('end', 'y2k_rollover', m.id);
  }
  function start(state, f) {
    if (spotlights?.current()) return;
    const source = getProps()?.objectOf(f.printerId);
    if (!source || !parent || !office.current) return;
    const obj = y2kPrinterModel();
    obj.position.copy(source.position); obj.rotation.copy(source.rotation); obj.scale.setScalar(1.2);
    source.visible = false; parent.add(obj);
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 320;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = P.metal_dark; ctx.textAlign = 'center'; ctx.font = 'bold 30px monospace';
    ctx.fillText('INVOICE', 128, 64); ctx.fillText('01/01/1900', 128, 126);
    ctx.font = '22px monospace'; ctx.fillText('Y2K SERVICES', 128, 196); ctx.fillText('PAID. WE THINK.', 128, 252);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.3), new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.9 }));
    paper.rotation.x = -Math.PI / 2; paper.position.set(-0.14, 0.32, 0.26); paper.visible = false; obj.add(paper);
    // With the clock's wall cut away in the player's view, only the close camera would see it.
    const clock = office.clock, line = !low() && clock && (clock.up || askSwoop('y2k', { plan: true })) ? rowSpots(clock, recs.size, clear) : null;
    const available = [...recs.values()].filter((r) => r.mode === 'placed' && !r.hidden && r.staff.mood !== 'away' && !r.staff.remote && !r.temp?.moment && !r.temp?.party);
    if (line && available.length >= FEWEST) gatherAtClock(f, { clock, line, available, obj, paper, source });
    else scene = { obj, paper, source, t: 0, lastCaption: '', f, nothing: Y.anticlimaxSeconds, ...gatherRound(obj, available) };
    scene.spot = spotlights?.begin('y2k_rollover', end, lasts(scene), () => scene?.at ?? obj.position);
    scene.id = dispatch('start', 'y2k_rollover');
    seen.add(f);
  }
  // Round the company's equipment: { people, at }, those of `available` who found room there.
  function gatherRound(obj, available) {
    // The rack when it has room for half the team, else each desk computer in turn: a desk hemmed in
    // by the bench can seat nobody, so the gathering goes to the first with room for everyone, or
    // the roomiest.
    const equipment = [...office.placed.values()];
    const racks = equipment.filter((e) => e.itemId === 'server_rack' || e.kind === 'rack');
    const targets = [...racks, ...equipment.filter((e) => e.desk)].map((e) => e.obj);
    if (!targets.length) targets.push(obj);
    let target = targets[0], at = null, spots = [];
    for (const t of low() ? targets.slice(0, 1) : targets) {
      const box = new THREE.Box3().setFromObject(t);
      const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      const found = low() ? [] : ringSpots(center, Math.max(size.x, size.z) / 2 + 0.7, available.length, { far: true, strict: true, moment: 'y2k' });
      if (!at || found.length > spots.length) { target = t; at = center; spots = found; }
      if (spots.length >= available.length || (racks.length && t === targets[0] && spots.length >= available.length / 2)) break;
    }
    // A crowded office tops up with spots a neighbour may partly hide, filled only by staff already
    // close by: a long walk through a packed bench brushes the desks.
    const strict = spots.length;
    if (!low() && spots.length < available.length) {
      const box = new THREE.Box3().setFromObject(target), size = box.getSize(new THREE.Vector3());
      const more = ringSpots(at, Math.max(size.x, size.z) / 2 + 0.7, available.length, { far: true, moment: 'y2k', search: 'more' });
      for (const q of more) {
        if (spots.length >= available.length) break;
        if (spots.every((s) => Math.hypot(s.x - q.x, s.z - q.z) >= 0.55)) spots.push(q);
      }
    }
    // Fill each viewing spot from nearby staff so a small gathering does not cross the office.
    const people = spots.map((spot, i) => {
      const dist = (r) => Math.hypot(r.pos.x - spot.x, r.pos.z - spot.z);
      available.sort((a, b) => dist(a) - dist(b));
      return i < strict || (available[0] && dist(available[0]) < TOP_UP_REACH) ? available.shift() : null;
    });
    for (let i = people.length - 1; i >= 0; i--) if (!people[i]) { people.splice(i, 1); spots.splice(i, 1); }
    people.forEach((r, i) => {
      r.temp = { anim: 'idle', t: Infinity, goal: spots[i], moment: 'y2k', stage: { beat: 'gather', role: 'watcher', target } };
      walkTo(r, spots[i]);
    });
    return { people, at };
  }
  // Out of the line in front of the clock and round the equipment.
  function leaveClock(m) {
    const who = m.people.filter((r) => r.temp?.moment === 'y2k');
    for (const r of who) { r.temp = null; r.char.express(null); r.char.lookAt(null); }
    // Nobody ducks there, so it is no longer than any other gathering.
    if (m.t < Y.gatherSeconds + Y.countdownSeconds) m.nothing = Y.anticlimaxSeconds;
    Object.assign(m, gatherRound(m.obj, [...who]), { row: null });
    for (const r of who) if (!r.temp && r.goal) walkTo(r, r.goal);
  }
  // What the clock says, once it is past what its model does.
  function read(text) {
    dial ??= dialFace();
    if (!dial.mesh.parent) { parent.add(dial.mesh); hangDial(); }
    dial.show(text);
  }
  // The dial goes where the clock is, and is out of sight with it: its wall cut away, or no clock up.
  function hangDial() {
    const clock = office.clock;
    dial.mesh.visible = !!clock?.up;
    if (!clock) return;
    dial.mesh.position.set(clock.x + Math.sin(clock.rotY) * DIAL_OUT, clock.y + DIAL_Y, clock.z + Math.cos(clock.rotY) * DIAL_OUT);
    dial.mesh.rotation.y = clock.rotY;
  }
  // The nearest of them, each to the spot that makes the walks shortest together.
  function gatherAtClock(f, { clock, line, available, obj, paper, source }) {
    const { row } = line, sin = Math.sin(clock.rotY), cos = Math.cos(clock.rotY);
    read('23:59');
    const at = new THREE.Vector3(clock.x + cos * row.a + sin * row.out * 0.7, 0.8, clock.z - sin * row.a + cos * row.out * 0.7);
    const far = (r) => Math.hypot(r.pos.x - at.x, r.pos.z - at.z);
    const people = available.sort((a, b) => far(a) - far(b)).slice(0, line.spots.length);
    // The front row to whoever is nearest, then the row behind it. Each at the pace that has them there
    // as the camera comes down.
    const match = (who, spots) => matchSpots(who.map((r) => r.pos), spots).map((k) => spots[k]);
    const spots = [...match(people.slice(0, line.front), line.spots.slice(0, line.front)), ...match(people.slice(line.front), line.spots.slice(line.front))];
    people.forEach((r, i) => {
      r.temp = { anim: 'idle', t: Infinity, goal: spots[i], moment: 'y2k', stage: { beat: 'gather', role: 'watcher', target: dial.mesh } };
      r.char.lookAt(dial.mesh, { hold: Y.gatherSeconds + Y.countdownSeconds + NOTHING + Y.invoiceSeconds });
      walkTo(r, spots[i]);
    });
    // The first to come up is whoever stands in the middle of the front row.
    const first = people.slice(0, line.front).sort((a, b) => Math.hypot(a.temp.goal.x - at.x, a.temp.goal.z - at.z) - Math.hypot(b.temp.goal.x - at.x, b.temp.goal.z - at.z))[0];
    const back = (at) => at - Y2K.midnight;
    const rises = new Map(people.map((r, i) => [r, r === first ? back(Y2K.peek) : back(Y2K.up) + RAGGED * ((i * 0.37) % 1)]));
    scene = { obj, paper, source, people, t: 0, lastCaption: '', f, at, row, clock, nothing: NOTHING, first, rises, ducked: false, up: new Set() };
  }
  // Where somebody's head is while the camera is down: in their place in the row, for those still on the way.
  const headOf = (r) => (r.temp?.moment === 'y2k' && r.temp.goal ? { x: r.temp.goal.x, y: HEAD_Y, z: r.temp.goal.z } : r.char.head.getWorldPosition(new THREE.Vector3()));
  // The close camera, so timed that the clock turns with it on the clock; then the faces and the ducking.
  function atClock(m, midnight) {
    // Getting up and going round each other takes time that they make up on the way.
    const due = midnight - Y2K.midnight + Y2K.in - 0.4 - m.t;
    if (due > 0) for (const r of m.people) if (r.temp?.moment === 'y2k' && r.path.length) {
      r.speed = Math.min(HURRY, Math.max(r.speed, wayLeft(r) / due));
      if (r.speed > JOG) r.walkAnim = 'run';
    }
    if (!m.asked && m.t >= midnight - Y2K.midnight) {
      m.asked = true;
      const c = m.clock, there = m.people.filter((r) => wayLeft(r) / r.speed < Y2K.in);
      if (there.length >= FEWEST) m.film = askSwoop('y2k', { clock: { x: c.x, y: c.y + DIAL_Y, z: c.z, wall: c.wall }, rotY: c.rotY, row: m.row, head: HEAD_Y, heads: [...recs.values()].filter((r) => !r.hidden).map(headOf) });
      m.people.forEach((r, i) => r.char.express(FACES[i % FACES.length], { hold: midnight - m.t }));
    }
    const left = midnight - m.t, ducking = left <= Y2K.midnight - Y2K.duck;
    if (ducking && !m.ducked) { m.ducked = true; m.people.forEach((r, i) => r.char.express(DOWN[i % DOWN.length], { hold: m.rises.get(r) - left })); }
    m.people.forEach((r, i) => {
      const up = -left >= m.rises.get(r);
      if (r.temp?.moment === 'y2k' && !r.path.length) r.temp.anim = ducking && !up ? 'cower' : 'idle';
      if (up && !m.up.has(r)) { m.up.add(r); r.char.express(r === m.first ? 'questioning' : UP[i % UP.length], { hold: 4 }); }
    });
    read(left <= 0 ? '00:00' : Math.ceil(left * 2) % 2 && left < 5 ? '23 59' : '23:59');
  }
  function update(dt, state) {
    const f = state.flags?.y2k;
    if (dial) hangDial();
    if (scene && (scene.f !== f || f?.stage !== 'rollover')) end();
    if (!scene && f?.stage === 'rollover' && !seen.has(f)) start(state, f);
    fall = THREE.MathUtils.clamp(fall + (scene ? dt : -dt) / NIGHTFALL, 0, 1);
    const m = scene;
    if (m) m.t += dt;
    const countdown = Y.gatherSeconds + Y.countdownSeconds;
    // Midnight has been, and the clock on the wall keeps to it, in a loaded game too.
    const past = m ? m.t >= countdown : f?.stage === 'after' || (f?.stage === 'rollover' && seen.has(f));
    if (past && parent && office.clock) read('00:00');
    if (!m) return;
    const invoice = countdown + m.nothing;
    const beat = m.t < Y.gatherSeconds ? 'gather' : m.t < countdown ? 'countdown' : m.t < invoice ? 'nothing' : 'invoice';
    const caption = beat === 'gather' ? 'New Year’s Eve, 1999. The team gathers. The champagne has a screw cap.'
      : beat === 'countdown' ? `31 DEC 1999 · 23:59:${String(60 - Math.ceil(countdown - m.t)).padStart(2, '0')}`
        : beat === 'nothing' ? '01 JAN 2000 · 00:00:00. Nothing happens. The servers keep humming.'
          : 'One printer wakes up. INVOICE · 01/01/1900. Happy new century, Accounts.';
    if (m.row) atClock(m, countdown);
    // The player's view cuts the clock's wall away and no close camera came for it, or the player ended it
    // before midnight: nobody stands looking at a wall that isn't there.
    if (m.row && m.asked && !office.clock?.up && !askSwoop('filming') && (m.t < countdown || !m.film) && lasts(m) - m.t > WORTH_IT) {
      if (!past) read('23:59');
      leaveClock(m);
    }
    for (const r of m.people) if (r.temp?.moment === 'y2k') r.temp.stage.beat = beat;
    m.paper.visible = beat === 'invoice';
    if (m.paper.visible) { m.paper.position.z = 0.26 + 0.2 * Math.min(1, m.t - invoice); m.at = m.obj.position; }
    if (caption !== m.lastCaption) { m.lastCaption = caption; dispatch('beat', 'y2k_rollover', m.id, { caption, beat }); }
    if (m.t >= lasts(m)) end();
  }
  return { update, reset() { end(); dial?.dispose(); dial = null; seen = new WeakSet(); fall = 0; dawn = false; },
    // The time of day to light the office by, from the day's own (0 and 1 are midnight): the scene is on
    // New Year's Eve, so night falls as they gather and it is day again after it.
    hour(t) {
      if (!fall) return t;
      const k = THREE.MathUtils.smoothstep(fall, 0, 1);
      return (scene || !dawn) && t > 0.25 ? t + (1 - t) * k : t * (1 - k);
    },
    // Checks: whether they lined up at the clock, and whether the close camera had it.
    get debug() { return scene ? { t: +scene.t.toFixed(2), row: scene.row ?? null, filmed: scene.film ?? null, people: scene.people.length } : null; } };
}
