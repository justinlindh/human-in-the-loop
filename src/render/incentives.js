import * as THREE from 'three';
import { getModel, hasModel, loadModels } from './models.js';
import { mat, color } from './materials.js';
import { roundedBox, roundedCylinder, mesh } from './prims.js';
import { PALETTE as P } from './palette.js';
import { loadRig } from './rig.js';
import { between, draw, shuffled } from './rand.js';
import { pickSpot, spotDebug } from './spots.js';
import { askSwoop } from './swoop.js';
import { cartFits, cartReach, cartWay, planCartWay } from './cart-way.js';
import { cartFloor, rollIn } from './roll-in.js';
import { createGuests, guestSpot, wayIn, CAST as GUEST_CAST, MODEL as GUESTS, SHARE as GUEST_SHARE } from './mascots.js';

// Incentive rewards. { type: 'incentive', staffId, reward } where reward is 'balloons' (on the
// winner's desk until the next award), 'caricature' (a framed big-head portrait on the wall), or
// 'waffle_party' (a staged scene: the cart rolls in, the room goes dark around one warm pool of
// light, the winner eats a towering stack alone under bunting, and colleagues crowd in on the camera
// side to watch, now and then with a waffle, a syrup bottle and a pat of butter among them (mascots.js);
// the caricature goes up afterwards).

const FRAME_W = 1.0;            // the caricature's gold frame, wide
const FRAME_GAP = 0.1;          // kept clear on each side of it

// Where the caricature hangs: the middle of the widest stretch of a back wall, wall z first, clear
// of windows, doors, the era's wall pieces, tall furniture and the blocked tiles against the wall
// (the garage's water heater, pillars). Failing that, hung high over tall furniture but clear of
// the wall pieces and fixtures; failing that, clear of the openings alone.
// busy is office.wallBusy ({ wall, a, b, decor }). Returns { wall, at } along the wall, or null.
function frameSpot(L, busy) {
  const openings = L.openings.filter((o) => o.wall === 'x' || o.wall === 'z').map((o) => ({ wall: o.wall, a: o.at - o.width / 2, b: o.at + o.width / 2 }));
  // Blocked tiles are whole 1 m tiles; one in the first row or column stands against that wall.
  const fixtures = (L.blocked ?? []).flatMap(([tx, ty]) => [
    ...(ty === 0 ? [{ wall: 'z', a: -L.W / 2 + tx, b: -L.W / 2 + tx + 1 }] : []),
    ...(tx === 0 ? [{ wall: 'x', a: -L.D / 2 + ty, b: -L.D / 2 + ty + 1 }] : []),
  ]);
  const passes = [busy.concat(fixtures), openings.concat(fixtures, busy.filter((b) => b.decor)), openings];
  for (const spans of passes) {
    for (const wall of ['z', 'x']) {
      const len = wall === 'x' ? L.D : L.W;
      const on = spans.filter((b) => b.wall === wall).map((b) => [b.a - FRAME_GAP, b.b + FRAME_GAP]).sort((p, q) => p[0] - q[0]);
      let best = null, cursor = -len / 2 + 0.4;
      for (const [a, b] of [...on, [len / 2 - 0.4, len / 2]]) {
        if (a - cursor >= FRAME_W && (!best || a - cursor > best.len)) best = { wall, at: (a + cursor) / 2, len: a - cursor };
        cursor = Math.max(cursor, b);
      }
      if (best) return { wall, at: best.at };
    }
  }
  return null;
}

// A Waffle Party with no meeting table: the cart stands in the open, its front to the camera, with the
// winner beside it and the others in an arc before them. Metres right of the cart and toward the camera,
// for a winner on the cart's right (side 1); side -1 is the mirror image.
const BESIDE = [0.9, -0.1], ARC = [[-1.9, 1.1], [-1.25, 1.75], [1.8, 1.25]];
const CART = [[-0.45, 0], [0, 0], [0.45, 0]], CART_R = 0.3;   // the floor the cart covers, as circles
const STAND_R = 0.25;
const QUICK_STEPS = 2000;      // how far it looks for the cart's way to the usual place before it searches the whole floor
const FLOOR_STEPS = 2500, WAY_STEPS = 1200;   // and how much of that search, and of the way it takes, is done in one frame
const PILLAR_M = 0.6;           // a column this near the winner on screen, before them, would lie over them
const SIGHT_M = 20;             // how far toward the overhead camera the view of the winner has to be free
const VEIL_COST = 4;
const MOVE_COST = 3;           // a metre away from the place it should be close to
const CROWD_COST = 0.4;        // for each of the others whose place is taken, in metres of open floor
const fromCart = (c, yaw, side, [u, v]) => ({ x: c.x + Math.cos(yaw) * u * side + Math.sin(yaw) * v, z: c.z - Math.sin(yaw) * u * side + Math.cos(yaw) * v });

// Where such a party goes, { x, z, side }: the cart and the winner on free floor, the winner in view of
// the camera, with as much open floor round them as there is. null when no place has all of that.
//   L       the office's { W, D }; yaw: the camera's
//   blocked (x, z, radius) -> whether furniture or a wall is there; sees(from, to) -> a free sight line
//   columns the office's see-through columns, [{ x, z, h }]
//   fits    (place) -> whether the cart itself has room there; near: a place it should be close to
export function partySpot({ L, yaw, blocked, fits = null, near = null, sees = null, columns = [], debug = undefined }) {
  const cam = [Math.sin(yaw), Math.cos(yaw)], candidates = [];
  for (let x = -L.W / 2 + 0.8; x <= L.W / 2 - 0.8; x += 0.3) for (let z = -L.D / 2 + 0.8; z <= L.D / 2 - 0.8; z += 0.3) for (const side of [1, -1]) candidates.push({ x, z, side });
  // How far round the cart the floor is clear, in steps of 0.3 m up to 2.1 m.
  const open = (c) => {
    for (let r = 0.6; r <= 2.1; r += 0.3) for (let a = 0; a < 12; a++) if (blocked(c.x + Math.cos(a * Math.PI / 6) * r, c.z + Math.sin(a * Math.PI / 6) * r, 0)) return r;
    return 2.4;
  };
  const cost = (c) => {
    const taken = ARC.filter((p) => { const q = fromCart(c, yaw, c.side, p); return blocked(q.x, q.z, STAND_R); }).length;
    // Anything on the floor just before the winner hides part of them, small props the sight line misses too.
    const veiled = [0.4, 0.7, 1, 1.3].some((d) => { const q = fromCart(c, yaw, c.side, [BESIDE[0], BESIDE[1] + d]); return blocked(q.x, q.z, 0.15); });
    return (near ? MOVE_COST * Math.hypot(c.x - near.x, c.z - near.z) : 0) + (veiled ? VEIL_COST : 0) + taken * CROWD_COST - open(c) + Math.hypot(c.x, c.z) * 0.02 + (c.side < 0 ? 0.01 : 0);
  };
  // Sight lines cost far more than everything else here, so only a place that beats the best so far gets them.
  // Going from the middle of the office outward, a good one comes early.
  candidates.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  let least = Infinity;
  return pickSpot({ x: 0, z: 0 }, {
    candidates,
    needs: ['cart', 'winner', 'column', 'better', 'seen'],
    checks: {
      cart: (c) => CART.every((p) => { const q = fromCart(c, yaw, 1, p); return !blocked(q.x, q.z, CART_R); }) && (!fits || fits(c)),
      winner: (c) => { const q = fromCart(c, yaw, c.side, BESIDE); return !blocked(q.x, q.z, STAND_R); },
      column: (c) => {
        const q = fromCart(c, yaw, c.side, BESIDE);
        return !columns.some((p) => {
          const x = p.x - q.x, z = p.z - q.z, deep = x * cam[0] + z * cam[1];
          return deep > 0 && deep < p.h * Math.SQRT2 + 1 && Math.abs(x * cam[1] - z * cam[0]) < PILLAR_M;
        });
      },
      better: (c) => { c.cost = cost(c); return c.cost < least; },
      seen: (c) => {
        const q = fromCart(c, yaw, c.side, BESIDE);
        const free = !sees || [-0.15, 0.15].every((u) => [0.3, 0.6, 0.95].every((y) => {
          const x = q.x + cam[1] * u, z = q.z - cam[0] * u;
          return sees([x, y, z], [x + cam[0] * SIGHT_M, y + SIGHT_M / Math.SQRT2, z + cam[1] * SIGHT_M]);
        }));
        if (free) least = c.cost;
        return free;
      },
    },
    score: (c) => c.cost,
    debug, moment: 'waffle_party', search: 'party',
  });
}

const PARTY_S = 15;
// Music night: a dance break. The winner fully commits to the genre's dance, the next two bob along,
// the fourth shuffles stiffly (then bob and shuffle alternate); a speaker cart rolls in and the room
// dims under a pool of the genre's colour that pulses on the beat. bar is the seconds per four beats.
const DANCE_S = 15;             // without a track length from audio (hitl:musicTrack)
const GENRES = {
  motivational_polka: { lead: 'dance_polka', bar: 1.6, light: P.gold },
  corporate_synthwave: { lead: 'dance_robot', bar: 2.0, light: P.role_designer },
  aggressive_bossa_nova: { lead: 'dance_bossa', bar: 2.4, light: P.marker_orange },
  sad_lofi: { lead: 'dance_lofi', bar: 2.8, light: P.marker_blue },
};
const BOB_BAR = 2.0;            // dance_bob's authored bar (chibi_rig.py)
const STIFF_BAR = 4.0;          // dance_stiff covers two bars
const DANCE_POOL = 7;
const CROWD_REACTIONS = ['point', 'whisper', 'wave', 'shake'];
// Where the speaker cart may stand behind the dancers, best first: metres to the camera's right and toward it.
const CART_SPOTS = [[0, -1.7], [0, -1.5], [0.4, -1.6], [-0.4, -1.6], [0.8, -1.6], [-0.8, -1.6], [1.2, -1.4], [-1.2, -1.4]];
// And where else, when it can't stand in the first of those that has room or can't be rolled there.
const MORE_SPOTS = [[0, -2.1], [0.6, -2], [-0.6, -2], [1.6, -1.1], [-1.6, -1.1], [1.7, -0.6], [-1.7, -0.6], [1.8, 0], [-1.8, 0], [2.2, -0.4], [-2.2, -0.4], [0, -1.1], [0.5, -1.1], [-0.5, -1.1], [1.7, 0.6], [-1.7, 0.6]];
const OFF_DANCER_M = 0.3;       // and at least this far from a dancer's place
// Music night onlookers: degrees round the dance floor from the camera's side (0 faces the camera),
// in the order they fill, and the arc's radius in metres.
// The back of the arc stays free for the speaker cart and the robot's DJ post.
const ONLOOKER_ARC = [-80, 80, -125, 125];
const ONLOOKER_R = 2.2;
const ONLOOKER_CHEAT_M = 1.5;   // onlookers face this far in front of the winner, toward the camera
const ONLOOKER_CLEAR_M = 0.55;  // an onlooker's spot keeps this far from furniture
const ROBOT_CLEAR_M = 0.65;    // an onlooker's spot keeps this far off the robot's way to its post
// Distance from p to the segment ab, on the floor.
function segDist(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}
const REACTIONS = ['whisper', 'point', 'wave', 'shake'];
const ROLL_S = 2.2;             // a cart's way in, with nobody in front of it
const SOON_S = 0.25;            // how far ahead of people it looks
const DANCER_HOLD_M = 0.3;      // half-width of the square of floor a dancer on their spot blocks
export const HOLD_NEAR_M = 0.9; // from this far out on their way to it
const DIM = 1.9;           // how far the room lights drop (see lighting.setSkeleton)
const POOL = 5.5;             // warm light over the table

const rnd = (a, b) => between(a, b, 'incentives');
const TAU = Math.PI * 2;

// Chibi-sized waffles: a tall stack with a grid on top, syrup running down, cream and berries.
function waffleStack() {
  const g = new THREE.Group();
  const syrup = new THREE.MeshStandardMaterial({ color: color('wood_walnut'), roughness: 0.12, metalness: 0.05 });
  g.add(mesh(roundedCylinder(0.24, 0.22, 0.03, 0.01, 24), mat('paper'), 0, 0, 0));
  const n = 5, S = 0.3, T = 0.055;
  for (let k = 0; k < n; k++) {
    const w = mesh(roundedBox(S, T, S, 0.018), mat('wood_honey'), 0, 0.03 + T / 2 + k * T, 0);
    w.rotation.y = (k % 2 ? 1 : -1) * 0.12;
    g.add(w);
  }
  const top = 0.03 + n * T;
  // The waffle grid: raised ridges across the top face.
  for (let i = -2; i <= 2; i++) {
    g.add(mesh(roundedBox(S - 0.03, 0.012, 0.018, 0.004, 1), mat('wood_light'), 0, top + 0.004, i * 0.055, { cast: false }));
    g.add(mesh(roundedBox(0.018, 0.012, S - 0.03, 0.004, 1), mat('wood_light'), i * 0.055, top + 0.005, 0, { cast: false }));
  }
  // A glossy puddle of syrup and drips running down the sides.
  g.add(mesh(roundedCylinder(0.11, 0.12, 0.02, 0.008, 18), syrup, 0.02, top + 0.012, 0.01, { cast: false }));
  for (const [x, z, h] of [[0.15, 0.04, 0.12], [-0.06, 0.15, 0.17], [0.07, -0.15, 0.09], [-0.15, -0.05, 0.14]]) {
    g.add(mesh(roundedCylinder(0.018, 0.022, h, 0.008, 8), syrup, x, top - h + 0.01, z, { cast: false }));
  }
  const cream = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), mat('paper'));
  cream.scale.set(1, 0.75, 1);
  cream.position.set(0, top + 0.07, 0);
  g.add(cream);
  g.add(mesh(new THREE.SphereGeometry(0.03, 10, 8), mat('fabric_terracotta'), 0.01, top + 0.14, 0));
  for (const [x, z, m] of [[0.1, 0.08, 'role_engineer'], [-0.09, -0.07, 'fabric_terracotta'], [0.05, -0.1, 'role_engineer']]) {
    g.add(mesh(new THREE.SphereGeometry(0.022, 8, 6), mat(m), x, top + 0.03, z));
  }
  return g;
}

// Pennant bunting spelling a word, strung between two poles.
function bunting(word, len) {
  const g = new THREE.Group();
  const H = 1.95;
  for (const sx of [-1, 1]) g.add(mesh(roundedCylinder(0.02, 0.025, H + 0.1, 0.006, 8), mat('metal_dark'), sx * len / 2, 0, 0));
  const letters = [...word];
  const n = letters.length;
  const cols = [P.role_designer, P.fabric_mustard, P.fabric_teal, P.marker_orange];
  for (let i = 0; i < n; i++) {
    if (letters[i] === ' ') continue;
    const t = (i + 0.5) / n;
    const x = -len / 2 + t * len;
    const sag = Math.sin(t * Math.PI) * 0.14;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 80;
    const ctx = c.getContext('2d');
    ctx.fillStyle = cols[i % cols.length];
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(64, 0); ctx.lineTo(32, 80); ctx.closePath(); ctx.fill();
    ctx.fillStyle = P.paper;
    ctx.font = '700 40px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(letters[i], 32, 36);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.32), new THREE.MeshStandardMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, roughness: 0.9 }));
    flag.position.set(x, H - sag - 0.16, 0);
    g.add(flag);
  }
  // The string, as short segments following the sag.
  for (let i = 0; i < 16; i++) {
    const t0 = i / 16, t1 = (i + 1) / 16;
    const a = new THREE.Vector3(-len / 2 + t0 * len, H - Math.sin(t0 * Math.PI) * 0.14, 0);
    const b = new THREE.Vector3(-len / 2 + t1 * len, H - Math.sin(t1 * Math.PI) * 0.14, 0);
    const seg = mesh(new THREE.CylinderGeometry(0.006, 0.006, a.distanceTo(b), 5), mat('paper'), 0, 0, 0, { cast: false });
    seg.position.copy(a).add(b).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(seg);
  }
  return g;
}

// A square floor box of half-width h round a point, for the robot to keep clear of.
const around = (p, h) => ({ min: { x: p.x - h, z: p.z - h }, max: { x: p.x + h, z: p.z + h } });

export function createIncentives({ office, recs, walkTo, emote, parent, caricature, setDim, setAccent, setPictureLight, getYaw, rig = null, fx = null, spotlights = null, robot = null, low = () => false }) {
  let balloons = null;          // { obj, deskId }
  let frame = null;
  let party = null;
  let guests = null;            // the waffle, the syrup and the butter: they walk home after the party ends
  let guestsCome = null;        // a check's own answer to whether they come, instead of luck

  function deskOf(r) {
    return r?.seat ? office.deskById(r.seat) : null;
  }

  function putBalloons(r) {
    if (balloons) balloons.obj.removeFromParent();
    const d = deskOf(r);
    if (!d) { balloons = null; return; }
    const obj = getModel('balloons');
    // Back corner of the desk top, in the desk set's own frame.
    obj.position.set(0.34, 0.57, -0.5);
    d.obj.add(obj);
    balloons = { obj, deskId: d.id };
  }

  function hangCaricature(r) {
    const canvas = caricature(r.staff);
    const cur = office.current;
    if (!canvas || !cur) return;
    if (frame) frame.removeFromParent();
    const L = cur.L;
    const spot = frameSpot(L, (office.wallBusy ?? []).concat(office.hungSpans?.() ?? []));
    if (!spot) { office.settleWalls?.(); return; }
    const y = 1.78;           // high enough to clear boards and shelves in front of the wall
    // Built against wall z at the origin, then moved (and turned onto wall x) as a whole.
    const g = new THREE.Group(), h = new THREE.Group();
    g.add(h);
    h.add(mesh(roundedBox(FRAME_W, 1.12, 0.05, 0.015), mat('gold'), 0, y, 0.03));
    h.add(mesh(roundedBox(0.88, 1.0, 0.01, 0.004), mat('paper'), 0, y, 0.058, { cast: false }));
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9 }));
    pic.position.set(0, y + 0.05, 0.066);
    h.add(pic);
    h.add(mesh(roundedBox(0.34, 0.06, 0.014, 0.004), mat('gold'), 0, y - 0.46, 0.064, { cast: false }));
    const onX = spot.wall === 'x';
    const at = onX ? { x: -L.W / 2, y, z: spot.at } : { x: spot.at, y, z: -L.D / 2 };
    h.position.set(at.x, 0, at.z);
    if (onX) h.rotation.y = Math.PI / 2;
    cur.root.add(g);
    frame = g;
    // Where the picture hangs, in the office's own frame, and on which wall.
    frame.userData.at = { ...at, wall: spot.wall };
    frame.userData.hangs = spot.wall;
    frame.userData.span = { wall: spot.wall, a: spot.at - FRAME_W / 2, b: spot.at + FRAME_W / 2 };
    office.settleWalls?.();
    setPictureLight(onX ? { x: at.x + 1.4, y: 2.5, z: at.z } : { x: at.x, y: 2.5, z: at.z + 1.4 }, at, 2.2);
  }

  // The most open patch of floor (farthest from anything blocked), for a party with no table.
  function openSpot(L) {
    const nav = office.nav();
    const { nx, nz, cell, blocked } = nav;
    let best = null, bestScore = -1;
    const R = Math.ceil(2.6 / cell);
    for (let i = R; i < nx - R; i += 2) {
      for (let k = R; k < nz - R; k += 2) {
        if (blocked[i + k * nx]) continue;
        let clear = R;
        for (let di = -R; di <= R && clear > 0; di++) {
          for (let dk = -R; dk <= R; dk++) {
            if (blocked[i + di + (k + dk) * nx]) { clear = Math.min(clear, Math.hypot(di, dk)); }
          }
        }
        const x = -L.W / 2 + (i + 0.5) * cell, z = -L.D / 2 + (k + 0.5) * cell;
        const score = clear - Math.hypot(x, z) * 0.02;
        if (score > bestScore) { bestScore = score; best = { x, z }; }
      }
    }
    return best ?? { x: 0, z: 0 };
  }

  // Party layout around the meeting table (or an open spot): the winner sits on the far side of the
  // table facing the camera, the cart is at one end, the bunting hangs behind the winner, and the
  // watchers crowd in on the camera side, clear of the camera's line to the winner.
  // half: the cart's half sizes. It yields where the next frame should go on with it (begin).
  function* venue(half) {
    const Z = office.current.zones;
    const L = office.current.L, floor = cartGround(half);
    const yaw = getYaw();
    const cam = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    let center, rotY, tl, td, side = 1;
    if (Z.meeting) { center = { x: Z.meeting.x, z: Z.meeting.z }; rotY = Z.meeting.rotY; tl = Z.meeting.L; td = Z.meeting.D; }
    else {
      // No meeting table: the cart is the table. It parks with its front to the camera and the
      // winner stands beside it, eating off the top.
      const nav = office.nav();
      const search = (more) => partySpot({ L, yaw, blocked: (x, z, r) => nav.isBlocked(x, z, r), sees: askSwoop('sight'), columns: office.current.columns, debug: spotDebug(office), ...more });
      const best = search(), fits = (c) => floor.fits(c, yaw);
      let spot = best;
      // Where the cart can't stand there or can't be rolled there, the party moves, no further than it has to.
      if (best && !(fits(best) && (yield* floor.reached(best, yaw)))) {
        const gets = yield* floor.reach(yaw);
        yield;
        spot = search({ near: best, fits: (c) => gets(c) && fits(c) });
        if (!spot && !fits(best)) { yield; spot = search({ near: best, fits }); }
        spot ??= best;
        yield;
      }
      if (spot) side = spot.side;
      center = spot ? { x: spot.x, z: spot.z } : openSpot(L); rotY = 0; tl = 1.2; td = 0.8;
    }
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const w = (lx, lz) => ({ x: center.x + c * lx + s * lz, z: center.z - s * lx + c * lz });
    // Far side: the long side whose outward normal points away from the camera.
    const nz = (s * cam.x + c * cam.z) > 0 ? -1 : 1;
    const seatL = w(0, nz * (td / 2 + 0.33));
    const seat = { ...seatL, yaw: Math.atan2(center.x - seatL.x, center.z - seatL.z) };
    const plate = w(0, nz * (td / 2 - 0.22));
    // The bunting and cart use the far side of the table (away from the camera), or a screen side
    // when the far side has no room.
    const inside = (p) => Math.abs(p.x) < L.W / 2 - 0.5 && Math.abs(p.z) < L.D / 2 - 0.5;
    const at = (dir, d) => ({ x: center.x + dir.x * d, z: center.z + dir.z * d });
    const back = { x: -cam.x, z: -cam.z };
    let dir = back;
    if (!inside(at(back, 2.5))) dir = inside(at(right, 3)) ? right : { x: -right.x, z: -right.z };
    const cartDir = dir === back ? right : { x: -dir.x, z: -dir.z };
    // Watchers crowd in on the camera side, in an arc that leaves the camera's line to the winner
    // open: two on the side away from the winner, one on theirs, a step closer to the camera than the table.
    const frontArc = (i) => {
      const spot = ARC[i % ARC.length], p = fromCart(center, yaw, side, spot);
      return inside(p) ? p : fromCart(center, yaw, side, spot.map((n) => n * 0.7));
    };
    if (!Z.meeting) {
      // The winner stands beside the cart, turned a little toward it, facing us.
      return {
        center, seat: { ...fromCart(center, yaw, side, BESIDE), yaw: yaw - 0.5 * side }, plate: { x: center.x - cam.x * 0.08, z: center.z - cam.z * 0.08 }, plateY: 0.82 * 1.3 + 0.02,
        sit: false, tableLen: 1.4, rotY, yaw, bannerAt: at(dir, 1.05),
        cart: center, cartYaw: yaw, ground: floor,
        watch: frontArc,
      };
    }
    // The cart stands off one end of the table: the first of these places with the floor for it, or one close
    // to that, a step to the side too, where the cart can't stand there or can't be rolled there.
    const cartYaw = seat.yaw + Math.PI / 2, walk = office.nav(), other = { x: -cartDir.x, z: -cartDir.z }, places = [];
    const ends = [0.9, 1.2, 1.5, 1.8].flatMap((d) => [at(cartDir, tl / 2 + d), at(other, tl / 2 + d)]);
    const usual = ends.find((p) => CART.every(([u]) => !walk.isBlocked(p.x + Math.cos(cartYaw) * u, p.z - Math.sin(cartYaw) * u, 0.2))) ?? ends[0];
    for (const v of [0, -0.6, 0.6, -1.2, 1.2]) for (const d of [0.9, 1.2, 1.5, 1.8, 2.2]) for (const s of [1, -1]) places.push({ x: center.x + (cartDir.x * d + cartDir.x * tl / 2) * s + back.x * v, z: center.z + (cartDir.z * d + cartDir.z * tl / 2) * s + back.z * v });
    return {
      center, seat, plate, plateY: 0.69, sit: true, tableLen: tl, rotY, yaw, bannerAt: at(dir, 0.95),
      cart: yield* floor.place(usual, places, cartYaw), cartYaw, ground: floor,
      watch: frontArc,
    };
  }

  // The floor as a cart of this size finds it. fits: whether it can stand there clear of furniture;
  // reached: whether it gets there from the door without rolling through any; place: the usual place when it
  // has both, or else the closest to it of `others` that has; reach: the test for every place at once. All but
  // fits are for yield*, since looking over the whole floor takes several frames.
  function cartGround(half) {
    const L = office.current.L, solid = solidFloor(), from = office.current.zones.door;
    const fits = (to, yaw) => cartFits(to, yaw, half, L, solid), floors = new Map();
    let quick = null;
    function* reach(yaw) {
      if (!floors.has(yaw)) {
        const floor = cartReach({ from, yaw, half, L, solid });
        while (!floor.look(FLOOR_STEPS)) yield;
        floors.set(yaw, floor.gets);
      }
      return floors.get(yaw);
    }
    // The first place is nearly always one it gets to, which a short look at the way tells; the whole floor is
    // only searched when that doesn't find one.
    function* reached(to, yaw) {
      if (!quick) {
        quick = planCartWay({ from, to, yaw, half, L, solid, steps: QUICK_STEPS }) ? { to, yaw } : {};
        if (!quick.to) yield;
      }
      if (quick.yaw === yaw && quick.to.x === to.x && quick.to.z === to.z) return true;
      return (yield* reach(yaw))(to);
    }
    function* place(usual, others, yaw) {
      const off = (p) => Math.hypot(p.x - usual.x, p.z - usual.z), room = [usual, ...others].filter((p) => fits(p, yaw)).sort((a, b) => off(a) - off(b));
      for (const p of room) if (yield* reached(p, yaw)) return p;
      return room[0] ?? usual;
    }
    return { fits, reach, reached, place };
  }
  const solidFloor = () => office.obstacles().filter((r) => r.by !== 'floor');
  const halfOf = (obj) => { const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()); return { x: size.x / 2, z: size.z / 2 }; };

  // The camera eases toward the party and back (momentcam.js: not while the player steers it, and
  // not with the moment camera setting off).

  // Everyone gets into place within a few seconds (weeks are short); far walkers jog.
  function hurry(r, seconds) {
    let len = 0, px = r.pos.x, pz = r.pos.z;
    for (const q of r.path) { len += Math.hypot(q.x - px, q.z - pz); px = q.x; pz = q.z; }
    const need = len / seconds;
    if (need > r.speed) { r.speed = need; r.walkAnim = need > 2 ? 'run' : 'walk'; }
  }

  // A cart for a scene, which will stand at `at`: from now on everyone's way goes round that floor. Call
  // the answer with the places people are sent to, and it sets off (roll-in.js). ground: cartGround of its size.
  // Both are for yield*, as its way may take more than a frame to find.
  function* expectCart(obj, at, yaw, ground) {
    const half = halfOf(obj), solid = solidFloor(), { L, zones: { door } } = office.current;
    const reached = ground.fits(at, yaw) && (yield* ground.reached(at, yaw)), full = obj.scale.x;
    holdFloor(cartFloor(at, yaw, half));
    obj.position.set(door.x, 0, door.z);
    if (!reached) obj.scale.setScalar(0.001);
    return function* (places) {
      let way = null;
      if (reached) {
        // The office robot stays where it is until the scene has settled.
        const plan = cartWay({ from: door, to: at, yaw, half, L, solid, standing: [...afoot().filter((o) => !o.path.length).map((o) => o.pos), ...[robot?.blocker()].filter(Boolean), ...places] });
        while (!plan.look(WAY_STEPS)) yield;
        ({ way } = plan);
      }
      const on = [...recs.values()].filter((o) => !o.hidden && o.mode === 'placed' && o.path.length);
      return Object.assign(rollIn({ to: at, yaw, half, way, seconds: ROLL_S, walkers: on.map((o) => ({ x: o.pos.x, z: o.pos.z, path: o.path, speed: o.speed })) }), { full });
    };
  }

  // A party or a dance is begun a frame at a time, as long as it takes to find where its cart can stand and how
  // it gets there: in most offices that is the first frame, in a crowded one many. scene: the generator that does
  // it, for whoever it is about. It has the spotlight from its first frame on, so nothing else is staged meanwhile.
  let soon = null;
  function begin(kind, scene, r, ...args) {
    if (!office.current || party || dance || soon) return;
    soon = { kind, scene, r, args, undo: null, spot: null, at: null, seconds: null, stop: null };
    goOn();
  }
  function goOn() {
    const s = soon;
    // Until people are sent to it (undo), it starts over when the furniture changes, and is off when they are gone.
    if (!s.undo) {
      if (recs.get(s.r.id) !== s.r || s.r.hidden) { callOff(); return; }
      if (s.office !== office.current || s.rev !== office.navVersion) Object.assign(s, { office: office.current, rev: office.navVersion, steps: s.scene(s.r, ...s.args) });
    }
    if (s.steps.next().done) soon = null; else { s.late = true; light(s); }
  }
  // Its spotlight. at() is where it is, once that is known, and seconds() how long it takes; stop() ends it once
  // it has begun, for the Skip control.
  function light(s) {
    s.spot ??= spotlights?.begin(s.kind, () => { if (soon === s) callOff(); else s.stop(); }, () => s.seconds?.(), () => s.at?.() ?? null);
    return s.spot;
  }
  // A scene that is still starting doesn't happen, and leaves nothing behind.
  function callOff() {
    const s = soon;
    soon = null;
    if (!s) return;
    if (s.undo) { s.undo(); sendBack(); }
    holdFloor([]);
    spotlights?.end(s.spot);
  }
  // Between two pieces of work: a scene that didn't make it in its first frame leaves the rest to the next one.
  function* rest() { if (soon.late) yield; }
  const afoot = () => [...recs.values()].filter((o) => !o.hidden && o.mode === 'placed' && !o.char.seated);
  function rollCart(obj, roll, dt) {
    // Where everyone on their way is, and where they will be in a moment, save whoever is letting it by.
    roll.update(dt, afoot().filter((o) => o.path.length && !o.cartWait).flatMap((o) => {
      const q = o.path[0], d = Math.hypot(q.x - o.pos.x, q.z - o.pos.z), k = d ? Math.min(1, o.speed * SOON_S / d) : 0;
      return [o.pos, { x: o.pos.x + (q.x - o.pos.x) * k, z: o.pos.z + (q.z - o.pos.z) * k }];
    }));
    obj.position.set(roll.x, 0, roll.z);
    obj.rotation.y = roll.yaw;
    obj.scale.setScalar(Math.max(0.001, roll.size) * roll.full);
  }
  const holdFloor = (rects) => office.setFloorObstacles?.(rects);

  function* startParty(r, withGuests) {
    const cart = getModel('waffle_station');
    cart.scale.setScalar(1.3);
    const v = yield* venue(halfOf(cart));
    Object.assign(soon, { at: () => v.center, seconds: () => PARTY_S, stop: () => { endParty(); sendBack(); } });
    yield* rest();
    const props = new THREE.Group();
    const sent = { robot: false };
    soon.undo = () => { props.removeFromParent(); if (sent.robot) robot.leave(); };
    parent.add(props);
    props.add(cart);
    const stack = waffleStack();
    stack.position.set(v.plate.x, v.plateY, v.plate.z);
    stack.scale.setScalar(0.001);
    props.add(stack);
    const banner = bunting('WAFFLE PARTY', Math.max(2.6, v.tableLen + 1.2));
    // The bunting hangs square to the camera behind the winner, so it reads.
    banner.position.set(v.bannerAt.x, 0, v.bannerAt.z);
    banner.rotation.y = v.yaw;
    props.add(banner);
    const chairBalloons = getModel('balloons');
    const back = { x: v.seat.x - Math.sin(v.seat.yaw) * 0.35, z: v.seat.z - Math.cos(v.seat.yaw) * 0.35 };
    chairBalloons.position.set(back.x + 0.2, 0, back.z);
    props.add(chairBalloons);
    const grow = [[banner, 1], [chairBalloons, 1.6]];
    for (const [o] of grow) o.scale.setScalar(0.001);
    yield* rest();
    const wayFor = yield* expectCart(cart, v.cart, v.cartYaw, v.ground);
    yield* rest();
    // The winner walks to the lone seat; three colleagues gather to watch. Beside the cart they stand
    // closer to it than a walker keeps.
    const seat = { x: v.seat.x, z: v.seat.z, yaw: v.seat.yaw, anim: 'idle', ...(v.sit ? {} : { onItem: true }) };
    r.temp = { anim: v.sit ? 'sit' : 'sip', t: PARTY_S, goal: seat, back: true, party: true, holdsFloor: !v.sit };
    walkTo(r, seat);
    hurry(r, 3);
    yield* rest();
    const others = shuffled([...recs.values()].filter((o) => o !== r && !o.hidden && o.mode === 'placed' && !o.temp), 'incentives').slice(0, 3);
    const watchers = [];
    for (const o of others) {
      const spot = v.watch(watchers.length);
      spot.yaw = Math.atan2(v.center.x - spot.x, v.center.z - spot.z);
      spot.anim = 'idle';
      o.temp = { anim: 'idle', t: PARTY_S - 1, goal: spot, back: true, party: true };
      walkTo(o, spot);
      hurry(o, 3.5);
      watchers.push(o);
      yield* rest();
    }
    // The office robot, when there is one, comes to serve: beside or behind the cart, turned to the
    // winner. On the camera's side of the cart it would hide the winner and show only its back.
    yield* rest();
    const cb = new THREE.Box3().setFromObject(cart);
    const cartHalf = Math.max(cb.max.x - cb.min.x, cb.max.z - cb.min.z) / 2;
    const cam = { x: Math.sin(v.yaw), z: Math.cos(v.yaw) };
    const served = sent.robot = robot?.join({
      role: 'serve', near: v.cart, face: seat, settle: 3.6, hurry: 3,
      score: (q) => Math.hypot(q.x - v.cart.x, q.z - v.cart.z) + 3 * Math.max(0, (q.x - v.cart.x) * cam.x + (q.z - v.cart.z) * cam.z),
      avoid: [around(v.cart, cartHalf), around({ x: back.x + 0.2, z: back.z }, 0.2)], crowd: [seat, ...watchers.map((o) => o.temp?.goal).filter(Boolean)],
    }) ?? false;
    yield* rest();
    const roll = yield* wayFor([seat, ...watchers.map((o) => o.temp?.goal).filter(Boolean)]);
    dropGuests();
    if (withGuests ?? draw('guests', r.id) < GUEST_SHARE) askGuests(v, seat, r, watchers, { x: back.x + 0.2, z: back.z, r: 0.2 }, served ? robot.partyWay().slice(-1) : []);
    party = { r, v, props, cart, roll, stack, grow, watchers, t: 0, robot: served };
    party.spot = light(soon);
  }

  // The three of them come too: places in the crowd that nobody else has taken, as many as there are.
  function askGuests(v, seat, winner, watchers, balloon, serving) {
    const right = { x: Math.cos(v.yaw), z: -Math.sin(v.yaw) }, half = Math.max(2.6, v.tableLen + 1.2) / 2;
    const alongCart = { x: Math.cos(v.cartYaw), z: -Math.sin(v.cartYaw) }, posts = (o, dir, d, r) => d.map((s) => ({ x: o.x + dir.x * s, z: o.z + dir.z * s, r }));
    const props = [...posts(v.cart, alongCart, [-0.4, 0, 0.4], 0.35), ...posts(v.bannerAt, right, [-half, half], 0.05), balloon];
    // Where everyone else at the party will stand, and where anyone not at it is.
    const people = () => [...watchers.map((o) => o.temp?.goal ?? o.pos), ...serving, ...[...recs.values()].filter((o) => o !== winner && !watchers.includes(o) && !o.hidden && o.mode === 'placed')
      .map((o) => { const q = o.temp?.goal ?? o.pos; return { x: q.x, z: q.z, seated: o.char.seated }; })];
    const door = wayIn(office.current.zones.door, office.nav(), people());
    const place = (who, taken) => guestSpot(who, { center: v.center, seat, plate: v.plate, yaw: v.yaw, door, nav: office.nav(), sees: askSwoop('sight'), debug: spotDebug(office), people: [...people(), ...taken], props });
    loadModels([GUESTS]);
    guests = { asked: [...GUEST_CAST], place, spots: [], watchers, door, t: 0, crew: null };
  }
  function updateGuests(dt) {
    const g = guests;
    g.t += dt;
    // One place a frame, so that a big office doesn't stop for the search.
    if (g.asked.length) {
      const spot = g.place(g.asked.shift(), g.spots);
      if (spot) g.spots.push(spot);
      return;
    }
    if (!g.crew) {
      if (!g.spots.length || !party) { guests = null; return; }
      // They come in by the same door, after the cart.
      if (!hasModel(GUESTS) || !party.roll.parked) return;
      const others = () => [...recs.values()].filter((r) => !r.hidden && r.mode === 'placed' && !r.char.seated).map((r) => r.pos).concat(robot?.root?.position ?? []);
      g.crew = createGuests({ spots: g.spots, door: g.door, nav: () => office.nav(), others, low: low() });
      parent.add(g.crew.group);
    }
    // They go when the first of the watchers does.
    if (!g.left && (g.watchers.length ? g.watchers.some((w) => !w.temp?.party) : !party)) {
      g.left = true;
      g.crew.leave();
    }
    g.crew.update(dt, g.t);
    if (g.crew.done) dropGuests();
  }
  function dropGuests() {
    guests?.crew?.dispose();
    guests = null;
  }

  function endParty() {
    const p = party;
    party = null;
    setDim(0);
    setAccent(null);
    holdFloor([]);
    p.props.removeFromParent();
    if (p.robot) robot.leave();
    spotlights?.end(p.spot);
    if (recs.has(p.r.id)) hangCaricature(p.r);
  }
  // A party or dance cut short (the Skip control): everyone in it heads back now.
  function sendBack() { for (const r of recs.values()) if (r.temp?.party) r.temp.t = 0.01; }

  function update(dt) {
    if (track) track.age += dt;
    if (soon) goOn();
    if (dance) updateDance(dt);
    if (guests) updateGuests(dt);
    if (!party) return;
    const p = party;
    p.t += dt;
    rollCart(p.cart, p.roll, dt);
    if (p.roll.parked) p.parkedT = (p.parkedT ?? 0) + dt;
    // Props pop in as the cart comes, and the waffles rise once it stands there. The lights drop to one
    // warm pool, then come back at the end.
    const pop = Math.min(1, Math.max(0, (p.t - ROLL_S * 0.5) / 0.35));
    for (const [o, s] of p.grow) o.scale.setScalar(s * Math.max(0.001, pop));
    const fade = Math.min(1, p.t / 1.5) * Math.min(1, (PARTY_S + 1 - p.t) / 1.5);
    setDim(DIM * fade);
    setAccent({ x: p.v.plate.x, y: 1.8, z: p.v.plate.z }, POOL * fade);
    if (p.t > ROLL_S + 0.8 && p.parkedT > 0.3) p.stack.scale.setScalar(Math.min(1, Math.min(p.t - ROLL_S - 0.8, p.parkedT - 0.3) / 0.3));
    // Watchers react while they look on, taking turns: a whisper to a neighbour, a point, a wave,
    // a slow shake of the head.
    if (p.t > ROLL_S + 1) {
      const slot = Math.floor((p.t - ROLL_S - 1) / 2.4);
      p.watchers.forEach((w, i) => {
        if (!recs.has(w.id) || w.path.length || !w.temp?.party) return;
        // Every other beat is idle; the reaction beats cycle through the whole list.
        const kind = REACTIONS[Math.floor((slot + i) / 2) % REACTIONS.length];
        w.temp.anim = (slot + i) % 2 ? 'idle' : kind;
        if (w.temp.anim === 'whisper') {
          const n = p.watchers[i + 1] ?? p.watchers[i - 1];
          if (n) w.face = { yaw: Math.atan2(n.pos.x - w.pos.x, n.pos.z - w.pos.z), t: 1.2 };
        }
      });
    }
    if (p.t > ROLL_S + 2 && !p.cheered) {
      p.cheered = true;
      emote(p.r, 'sparkle', 3);
      for (const w of p.watchers) if (recs.has(w.id)) emote(w, draw('incentives', w.id) < 0.5 ? 'sweat' : 'storm', rnd(2.5, 4));
    }
    if (p.t >= PARTY_S + 1) endParty();
  }

  // A trolley with two speakers and a little lamp on top; the lamp glows in the genre's colour.
  function speakerCart(hex) {
    const g = new THREE.Group();
    g.add(mesh(roundedBox(0.72, 0.06, 0.46, 0.02), mat('metal_dark'), 0, 0.2, 0));
    g.add(mesh(roundedBox(0.72, 0.04, 0.46, 0.015), mat('metal_dark'), 0, 0.05, 0));
    for (const [x, z] of [[-0.3, -0.18], [0.3, -0.18], [-0.3, 0.18], [0.3, 0.18]]) {
      g.add(mesh(roundedBox(0.03, 0.2, 0.03, 0.01), mat('metal_soft'), x, 0.12, z));
      g.add(mesh(roundedCylinder(0.035, 0.035, 0.03, 0.01, 10), mat('plastic_charcoal'), x, 0.0, z).rotateZ(Math.PI / 2));
    }
    for (const x of [-0.19, 0.19]) {
      g.add(mesh(roundedBox(0.28, 0.44, 0.26, 0.03), mat('wood_dark'), x, 0.45, 0));
      for (const [y, r] of [[0.53, 0.08], [0.34, 0.05]]) {
        const cone = mesh(roundedCylinder(r, r * 0.8, 0.03, 0.01, 16), mat('plastic_charcoal'), x, y, 0.13);
        cone.rotation.x = Math.PI / 2;
        g.add(cone);
      }
    }
    const lampMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), emissive: new THREE.Color(hex), emissiveIntensity: 1.2, roughness: 0.4 });
    const lamp = mesh(new THREE.SphereGeometry(0.07, 16, 12), lampMat, 0, 0.74, 0);
    g.add(mesh(roundedCylinder(0.05, 0.06, 0.04, 0.01, 12), mat('metal_dark'), 0, 0.69, 0));
    g.add(lamp);
    return { group: g, lampMat };
  }

  // Audio announces the track it plays for a music night: { genre, seconds, startsIn }. The dance
  // then lasts until the track ends (startsIn + seconds from the announcement). The announcement
  // may come just before or after the dance starts, so it is kept for a moment when early.
  let track = null;
  if (typeof addEventListener === 'function') {
    addEventListener('hitl:musicTrack', (ev) => {
      const t = ev.detail ?? {};
      if (!(t.seconds > 0)) return;
      track = { seconds: t.seconds, startsIn: Math.max(0, t.startsIn ?? 0), genre: t.genre, age: 0 };
      if (dance) fitToTrack(dance);
    });
  }
  // A dance with a track ends when the music does: its length is the time already danced plus
  // what is left of the track.
  function fitToTrack(d) {
    if (!track || d.fitted || (track.genre && d.genreId && track.genre !== d.genreId)) return;
    d.fitted = true;
    d.dur = d.t + track.startsIn + track.seconds - track.age;
    track = null;
    const left = d.dur - d.t;
    for (const r of d.dancers) if (r.temp?.party) r.temp.t = left;
    for (const r of d.crowd) if (r.temp?.party) r.temp.t = Math.max(0.5, left - 1);
  }

  let dance = null;
  function* startDance(winner, ev) {
    const genre = GENRES[ev.genre] ?? GENRES.corporate_synthwave;
    loadRig();
    const L = office.current.L;
    const center = openSpot(L);
    const yaw = getYaw();
    const cam = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const at = (u, v) => ({ x: center.x + right.x * u + cam.x * v, z: center.z + right.z * u + cam.z * v });
    const faceCam = Math.atan2(cam.x, cam.z);
    const SPOTS = [[0, 0.35], [-0.85, 0], [0.85, 0], [-0.45, -0.75], [0.45, -0.75], [0, -0.95], [-1.3, -0.5], [1.3, -0.5]];
    const lineup = () => [winner, ...(ev.dancers ?? []).map((id) => recs.get(id)).filter((o) => o && o !== winner && !o.hidden && o.mode === 'placed' && !o.temp?.moment)].slice(0, SPOTS.length);
    let seconds = () => DANCE_S;
    Object.assign(soon, { at: () => center, seconds: () => seconds(), stop: () => { endDance(); sendBack(); } });
    const spots = SPOTS.slice(0, lineup().length);
    // The speakers stand behind the dancers, a step aside or nearer where furniture is in the way, or beside
    // them where they can't stand there or can't be rolled there.
    const cart = speakerCart(genre.light), half = halfOf(cart.group), clearFloor = office.nav(), spotAt = (s) => ({ ...at(...s), s });
    const usual = CART_SPOTS.find(([u, v]) => [-0.25, 0, 0.25].every((s) => { const p = at(u + s, v); return !clearFloor.isBlocked(p.x, p.z, 0.2); })) ?? CART_SPOTS[0];
    const offDancers = ([u, v]) => spots.every((s) => Math.hypot(Math.max(0, Math.abs(s[0] - u) - half.x), Math.max(0, Math.abs(s[1] - v) - half.z)) > OFF_DANCER_M);
    const aside = [...CART_SPOTS, ...MORE_SPOTS].filter(offDancers).map(spotAt), ground = cartGround(half), back = (yield* ground.place(spotAt(usual), aside, faceCam)).s;
    yield* rest();
    const props = new THREE.Group(), sent = { robot: false };
    soon.undo = () => { props.removeFromParent(); for (const r of dancers) r.char.setAnimRate(1); if (sent.robot) robot.leave(); };
    // Whoever is still free by now, on no more spots than the speakers keep off.
    const dancers = lineup().slice(0, spots.length);
    const moves = dancers.map((r, i) => {
      if (i === 0) return { anim: genre.lead, rate: 1 };
      return (i % 3 === 0) ? { anim: 'dance_stiff', rate: STIFF_BAR / (2 * genre.bar) } : { anim: 'dance_bob', rate: BOB_BAR / genre.bar };
    });
    const cartAt = at(...back), wayFor = yield* expectCart(cart.group, cartAt, faceCam, ground);
    dancers.forEach((r, i) => {
      const p = at(...SPOTS[i]);
      const spot = { x: p.x, z: p.z, yaw: faceCam, anim: 'idle' };
      r.temp = { anim: moves[i].anim, t: DANCE_S, goal: spot, back: true, party: true, holdsFloor: true };
      r.char.setAnimRate(moves[i].rate);
      walkTo(r, spot);
      hurry(r, 3);
    });
    const taken = new Set(dancers);
    const lead = at(...SPOTS[0]);
    const cheat = at(SPOTS[0][0], SPOTS[0][1] + ONLOOKER_CHEAT_M);
    const focus = new THREE.Vector3(lead.x, 0.9, lead.z);
    dancers.forEach((r, i) => { r.temp.stage = { moment: 'music', beat: 'dance', role: i === 0 ? 'dancer' : 'backup', target: focus }; });
    yield* rest();
    // Onlookers stand on an arc round the floor that is open toward the camera: the sides first, then
    // further round behind, never between the camera and the dancers.
    const nav = office.nav();
    const arc = ONLOOKER_ARC.map((deg) => {
      const a = deg * Math.PI / 180;
      for (const rad of [ONLOOKER_R, ONLOOKER_R + 0.4]) {
        const p = at(Math.sin(a) * rad, Math.cos(a) * rad);
        // Clear of furniture by a step, so an onlooker never stands where a coffee or shelf visit ends.
        if (!nav.isBlocked(p.x, p.z, ONLOOKER_CLEAR_M)) return p;
      }
      return null;
    }).filter(Boolean);
    parent.add(props);
    props.add(cart.group);
    // A dance fitted to its track (fitToTrack) plays as long as the music.
    const d0 = { genre, genreId: ev.genre, dancers, crowd: [], props, cart, cartAt, center, yaw: faceCam, t: 0, dur: DANCE_S };
    // The office robot, when there is one, plays DJ: behind the speaker cart, facing the floor,
    // nodding on the beat. Off to one side reads worse than a step further back. It picks its post
    // before the onlookers do, and they keep off its way there.
    const dj = at(back[0], back[1] - 0.8);
    d0.robot = sent.robot = robot?.join({
      role: 'dj', near: dj, face: at(0, 2), settle: 3.6, hurry: 3, beat: genre.bar / 4, clock: () => d0.t, color: genre.light,
      score: (q) => 2 * Math.abs((q.x - dj.x) * right.x + (q.z - dj.z) * right.z) + Math.abs((q.x - dj.x) * cam.x + (q.z - dj.z) * cam.z),
      avoid: [around(cartAt, 0.42)], crowd: dancers.map((o) => o.temp?.goal).filter(Boolean),
    }) ?? false;
    yield* rest();
    const way = d0.robot ? robot.partyWay() : [];
    const offWay = (p) => way.every((a, i) => i === 0 || segDist(p, way[i - 1], a) >= ROBOT_CLEAR_M);
    const slots = arc.filter(offWay);
    // Each spot goes to the nearest one free, so nobody walks across the floor the dancers are taking.
    const free = shuffled([...recs.values()].filter((o) => !taken.has(o) && !o.hidden && o.mode === 'placed' && !o.temp), 'incentives');
    const near = slots.map((p) => {
      let best = -1;
      free.forEach((o, k) => { if (o && (best < 0 || Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < Math.hypot(free[best].pos.x - p.x, free[best].pos.z - p.z))) best = k; });
      if (best < 0) return null;
      const o = free[best];
      free[best] = null;
      return [o, p];
    }).filter(Boolean);
    d0.crowd = near.map(([o, p]) => {
      // Turned a little out toward the camera, as on a stage: faces read while they still watch.
      const spot = { x: p.x, z: p.z, yaw: Math.atan2(cheat.x - p.x, cheat.z - p.z), anim: 'idle' };
      o.temp = { anim: 'idle', t: DANCE_S - 1, goal: spot, back: true, party: true, stage: { moment: 'music', beat: 'watch', role: 'onlooker', target: focus } };
      walkTo(o, spot);
      hurry(o, 3.5);
      return o;
    });
    yield* rest();
    d0.roll = yield* wayFor([...dancers, ...d0.crowd].map((o) => o.temp?.goal).filter(Boolean));
    dance = d0;
    seconds = () => d0.dur;
    dance.spot = light(soon);
    if (track && track.age < 5) fitToTrack(dance);
  }

  function endDance() {
    const d = dance;
    dance = null;
    setDim(0);
    setAccent(null);
    d.props.removeFromParent();
    holdFloor([]);
    for (const r of d.dancers) r.char.setAnimRate(1);
    if (d.robot) robot.leave();
    spotlights?.end(d.spot);
  }

  function updateDance(dt) {
    const d = dance;
    d.t += dt;
    rollCart(d.cart.group, d.roll, dt);
    const beat = d.genre.bar / 4;
    const pulse = Math.max(0, Math.cos((TAU * d.t) / beat)) ** 4;
    const fade = Math.min(1, d.t / 1.5) * Math.min(1, (d.dur + 1 - d.t) / 1.5);
    setDim(DIM * fade);
    setAccent({ x: d.center.x, y: 2.1, z: d.center.z }, DANCE_POOL * fade * (0.75 + 0.25 * pulse), d.genre.light);
    d.cart.lampMat.emissiveIntensity = 0.8 + 1.4 * pulse;
    // A dancer on their spot, or on the last stretch to it, holds the floor there: walkers route
    // round them, not through. The speakers hold theirs throughout.
    holdFloor(d.roll.floor.concat(d.dancers.filter((r) => recs.has(r.id) && r.temp?.holdsFloor && Math.hypot(r.pos.x - r.temp.goal.x, r.pos.z - r.temp.goal.z) < HOLD_NEAR_M)
      .map((r) => ({ x0: r.temp.goal.x - DANCER_HOLD_M, x1: r.temp.goal.x + DANCER_HOLD_M, z0: r.temp.goal.z - DANCER_HOLD_M, z1: r.temp.goal.z + DANCER_HOLD_M }))));
    // Onlookers take turns reacting, as at the waffle party.
    if (d.t > ROLL_S + 1) {
      const slot = Math.floor((d.t - ROLL_S - 1) / 2.4);
      d.crowd.forEach((w, i) => {
        if (!recs.has(w.id) || w.path.length || !w.temp?.party) return;
        w.temp.anim = (slot + i) % 2 ? 'idle' : CROWD_REACTIONS[Math.floor((slot + i) / 2) % CROWD_REACTIONS.length];
      });
    }
    if (d.t > ROLL_S + 1.5 && !d.cheered) {
      d.cheered = true;
      emote(d.dancers[0], 'music', 3);
      for (const w of d.crowd) if (recs.has(w.id)) emote(w, draw('incentives', w.id) < 0.5 ? 'sparkle' : 'heart', rnd(2, 3.5));
    }
    if (d.t >= d.dur + 1) endDance();
  }

  // Minor rewards (finger traps, melon bar): a quick cheer, a sparkle, a puff of confetti.
  const SMALL_REWARDS = new Set(['finger_traps', 'melon_bar']);
  function smallBeat(r) {
    if (!r.temp) r.temp = { anim: 'celebrate', t: 1.4, keepPos: true };
    emote(r, 'sparkle', 1.8);
    fx?.confetti(r.pos.x, 1.2, r.pos.z, { spread: 0.35, power: 0.45 });
  }

  function handle(e) {
    const r = recs.get(e.staffId);
    if (!r || r.hidden) return;
    if (e.reward === 'balloons') putBalloons(r);
    else if (e.reward === 'caricature') hangCaricature(r);
    else if (e.reward === 'waffle_party') { putBalloons(r); begin('waffle_party', startParty, r, guestsCome); }
    else if (e.reward === 'music_night') begin('music_night', startDance, r, e);
    else if (SMALL_REWARDS.has(e.reward)) smallBeat(r);
  }

  function reset() {
    balloons?.obj.removeFromParent();
    frame?.removeFromParent();
    balloons = null;
    frame = null;
    setPictureLight(null);
    if (party?.robot || dance?.robot) robot.leave();
    callOff();
    dropGuests();
    if (party || dance) holdFloor([]);
    if (party) { party.props.removeFromParent(); spotlights?.end(party.spot); party = null; setDim(0); setAccent(null); }
    if (dance) { dance.props.removeFromParent(); for (const r of dance.dancers) r.char.setAnimRate(1); spotlights?.end(dance.spot); dance = null; setDim(0); setAccent(null); }
  }

  const goalsOf = (people) => people.map((r) => ({ id: r.id, goal: r.temp?.goal ?? null }));
  // on: whether a party or a dance has the floor, or is about to. rolling: the cart on its way in, for walkers to
  // keep off. party and dance: for checks.
  return { handle, update, reset, get on() { return !!(party || dance || soon); }, bringGuests(on = null) { guestsCome = on; }, get guests() { return guests && { t: guests.t, spots: guests.spots, cast: guests.crew?.cast ?? [], left: !!guests.left }; }, get rolling() { const s = party ?? dance; return s && !s.roll.parked ? s.roll : null; }, get party() { return party ? { cart: party.cart, roll: party.roll, goals: goalsOf([party.r, ...party.watchers]), t: party.t, center: party.v.center, plate: party.v.plate, yaw: party.v.yaw, watchers: party.watchers.map((w) => w.id), winner: party.r.id, robot: party.robot } : null; }, get dance() { return dance ? { cart: dance.cart.group, roll: dance.roll, goals: goalsOf([...dance.dancers, ...dance.crowd]), t: dance.t, dur: dance.dur, dancers: dance.dancers.map((r) => r.id), crowd: dance.crowd.map((r) => r.id), robot: dance.robot } : null; }, get frameAt() { return frame?.userData.at ?? null; } };
}
