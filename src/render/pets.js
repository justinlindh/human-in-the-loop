import * as THREE from 'three';
import { getTemplate } from './models.js';
import { mat } from './materials.js';
import { emoteMaterial, emotePop } from './emotes.js';
import { footprint } from './layout.js';
import { kindOf } from './office.js';
import { between, draw } from './rand.js';
import { pickSpot, spotDebug } from './spots.js';

// Office pets from state.pets. A dog makes rounds (hearts on the person it visits), naps in a sunny
// spot or on a beanbag or couch, and now and then chases the cat. A cat sleeps on a rack or a desk,
// knocks a pen off a desk, and only goes to its favourite person. Parts come from pets.glb and are
// animated with plain transforms like the chibi characters.

const COATS = {
  dog: [['wood_honey', 'paper'], ['plastic_charcoal', 'paper'], ['wood_walnut', 'wood_light']],
  cat: [['marker_orange', 'paper'], ['fabric_slate', 'paper_sheet']],
};
const SPEED = { dog: 1.4, cat: 1.1 };
const PET_SCALE = 1.45;
const EMOTE_SIZE = 0.42;
const RUN = 3.0;

const rnd = (a, b) => between(a, b, 'pets');
const chance = () => draw('pets');
function hash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
function angleLerp(a, b, k) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

// Pivots in the game's frame (y up, front +z), matching how pets.py models each part.
// The room a pet is given on the floor, a line along its body with `r` metres round it: how far ahead of
// its origin the middle is, and how far the line goes from there to either side, to its nose and its tail.
const PET_BODY = { dog: { r: 0.17, mid: 0.2, half: 0.34 }, cat: { r: 0.14, mid: 0.07, half: 0.3 } };
// How near someone standing its way may pass at the least, and how far off it goes round them.
// It looks this far ahead for somebody who has stopped there since.
const PET_NEAR_M = 0.12, PET_AVOID_M = 0.45, PET_SEEN_M = 2;
// A pet moved aside faster than this (metres a second) steps instead of sliding.
const STEP_V = 0.12;
const RIG = {
  dog: { hip: 0.19, legs: [[-0.07, -0.02], [0.07, -0.02], [-0.07, 0.2], [0.07, 0.2]], neck: [0, 0.27, 0.27], ears: [[-0.1, 0.16, 0.0], [0.1, 0.16, 0.0]], tail: [0, 0.25, -0.12], extra: ['dog_eyes', 'dog_nose'] },
  cat: { hip: 0.15, legs: [[-0.055, -0.01], [0.055, -0.01], [-0.055, 0.15], [0.055, 0.15]], neck: [0, 0.21, 0.19], ears: [[-0.065, 0.16, -0.02], [0.065, 0.16, -0.02]], tail: [0, 0.2, -0.1], extra: ['cat_eyes', 'cat_nose'] },
};

function buildPet(species, look) {
  const tpl = getTemplate('pets');
  const [c1, c2] = COATS[species][look % COATS[species].length];
  const skin = (o) => {
    o.traverse((m) => {
      if (!m.isMesh) return;
      const pick = (mm) => {
        const n = (mm?.name ?? '').toLowerCase();
        if (n.startsWith('pal_coat2')) return mat(c2);
        if (n.startsWith('pal_coat')) return mat(c1);
        return mm;
      };
      m.material = Array.isArray(m.material) ? m.material.map(pick) : pick(m.material);
      m.castShadow = true;
      m.receiveShadow = true;
    });
    return o;
  };
  const part = (name) => (tpl?.getObjectByName(name) ? skin(tpl.getObjectByName(name).clone(true)) : new THREE.Group());
  const R = RIG[species];
  const root = new THREE.Group();
  root.name = 'pet';
  // Chibi scale: a dog comes up to about seat height. Emotes stay outside it at people size.
  const model = new THREE.Group();
  model.scale.setScalar(PET_SCALE);
  root.add(model);
  const body = new THREE.Group();
  body.position.y = R.hip;
  model.add(body);
  body.add(part(`${species}_body`));
  const legs = R.legs.map(([x, z]) => {
    const p = new THREE.Group();
    p.position.set(x, 0, z);
    p.add(part(`${species}_leg`));
    body.add(p);
    return p;
  });
  const neck = new THREE.Group();
  neck.position.set(R.neck[0], R.neck[1] - R.hip, R.neck[2]);
  body.add(neck);
  const head = new THREE.Group();
  neck.add(head);
  head.add(part(`${species}_head`));
  for (const n of R.extra) head.add(part(n));
  if (species === 'dog') neck.add(part('dog_collar'));
  const ears = R.ears.map(([x, y, z], i) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    p.add(part(`${species}_ear`));
    p.rotation.z = (i ? -1 : 1) * (species === 'dog' ? 0.35 : -0.15);
    head.add(p);
    return p;
  });
  const tail = new THREE.Group();
  tail.position.set(R.tail[0], R.tail[1] - R.hip, R.tail[2]);
  tail.add(part(`${species}_tail`));
  body.add(tail);
  const emote = new THREE.Sprite(emoteMaterial('heart'));
  emote.position.y = (species === 'dog' ? 0.5 : 0.42) * PET_SCALE + 0.12;
  emote.center.set(0.5, 0.1);
  emote.scale.setScalar(EMOTE_SIZE);
  emote.visible = false;
  emote.renderOrder = 10;
  root.add(emote);
  return { root, body, legs, neck, head, ears, tail, emote };
}

// A passer stopping to pet an animal: seconds before the same pet is greeted again, the distance
// band (metres) a passer must be in, seconds before the same person stops again, and how often a
// pet looks for passers.
const PET_GREET = { petCooldownS: 18, minM: 0.56, maxM: 1.05, roomM: 0.7, staffCooldownS: 25, scanS: 0.15 };
// Getting up for somebody: how far it goes when it has nowhere to be, metres, and how long nobody stops to pet it.
const MAKE_WAY = { m: 1.6, quietS: 4 };
// Visiting somebody: the pet sits looking at them, `m` metres off, the nearest of these that has room; the first
// leaves its muzzle just short of them. sides: which way from where they face it looks for a place, radians, for the
// dog (the cat starts on their other side). Furniture has to leave `room` metres at its feet and halfway to its nose,
// `nose` metres ahead, and other people's bodies, `body` metres round them, at the nose too. Of the places left it takes
// the one where the camera sees most of it, `high` metres off the floor: past furniture, and past anybody within
// `hides` metres in front of it. off: somebody this much nearer or further than when it set off has moved; it goes to
// them again, at most `again` times.
const VISIT = { high: { dog: 0.4, cat: 0.3 }, hides: 1.1, m: { dog: [1, 1.1, 1.2], cat: [0.8, 0.9, 1, 1.1] }, sides: [1.2, 1.5, 0.9, 1.8, 2.1, -1.2, -1.5, -0.9, -1.8, -2.1, 2.5, -2.5], room: 0.18, nose: { dog: 0.7, cat: 0.5 }, body: 0.26, off: 0.12, again: 2 };

export function createPets({ office, recs, emote: staffEmote, parent, getProps = () => null, loose = null, resumeWalk, low = () => false, gone = () => {}, robotAt = () => null, alarmed = () => false, filming = () => false, coverTest = () => null, camYaw = () => 0 }) {
  const pets = new Map();       // pet id -> rec
  const pens = [];
  const staffCooldown = new Map();
  let scanIn = 0;
  const penGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.17, 8);
  let lastState = null;

  function present(state, p) {
    if (!p.ownerId) return true;
    const s = state.staff?.find((x) => x.id === p.ownerId);
    return !!s && s.mood !== 'away' && !s.remote && s.assignment?.type !== 'sabbatical';
  }

  function favourite(p) {
    if (p.ownerId && recs.get(p.ownerId)) return recs.get(p.ownerId);
    const list = [...recs.values()].filter((r) => !r.hidden).sort((a, b) => (a.id < b.id ? -1 : 1));
    return list[hash(p.id) % Math.max(1, list.length)] ?? null;
  }

  // New pets come in at the door, or step out of the pet carrier a decision just put down.
  function spawnAt(species) {
    const c = species === 'cat' || species === 'dog' ? getProps()?.goneAt('pet_carrier') : null;
    if (c) return new THREE.Vector3(c.x, 0, c.z);
    const d = office.current.zones.door;
    return new THREE.Vector3(d.x, 0, d.z);
  }

  function sync(state) {
    lastState = state;
    if (state.pendingDecision || state.outage) for (const r of pets.values()) releasePetter(r);
    for (const id of staffCooldown.keys()) if (!recs.has(id)) staffCooldown.delete(id);
    if (!office.current) return;
    const want = new Set();
    for (const p of state.pets ?? []) {
      if (!present(state, p)) continue;
      want.add(p.id);
      if (pets.has(p.id)) { pets.get(p.id).data = p; continue; }
      const look = hash(p.id);
      const rig = buildPet(p.species === 'cat' ? 'cat' : 'dog', look);
      parent.add(rig.root);
      const pos = spawnAt(p.species);
      pets.set(p.id, { id: p.id, data: p, species: p.species === 'cat' ? 'cat' : 'dog', rig, pos, yaw: 0, path: [], mode: 'idle', t: rnd(1, 3), y: 0, pose: 'stand', emoteT: 0, phase: chance() * 6 });
    }
    for (const [id, r] of pets) if (!want.has(id)) { releasePetter(r); r.rig.root.removeFromParent(); pets.delete(id); gone(r); }
  }

  // Whether it stays exactly where it is, for people to walk round: lying down or being petted.
  const staysPut = (r) => !!r.petter || (r.pose === 'lie' && !r.path.length);

  // Each pet's body for crowd.js. One that is up and about makes room for people.
  function bodies() {
    return [...pets.values()].map((r) => {
      const size = PET_BODY[r.species], b = r.body ??= { id: r, r: size.r, light: true };
      const sx = Math.sin(r.yaw), sz = Math.cos(r.yaw);
      b.x = r.pos.x + sx * size.mid; b.z = r.pos.z + sz * size.mid;
      b.hx = sx * size.half; b.hz = sz * size.half;
      b.up = !!r.hop || r.y > 0.2;
      b.give = b.up || staysPut(r) ? 0 : 1;
      b.path = r.petter || r.hop ? null : r.path; b.pace = r.speed;
      return b;
    });
  }

  // The bodies of those that have settled somewhere on the floor, for people to walk round.
  const settled = () => bodies().filter((b) => !b.up && (b.id.petter || !b.id.path.length));

  // Gets one of them up and off somewhere else, out of the way of somebody who is not stopping to pet it: a few
  // steps aside when it has no other plan.
  function makeWay(r) {
    if (r.petter || r.hop || r.path.length || !r.arrived) return;
    r.cooldown = Math.max(r.cooldown ?? 0, clock + MAKE_WAY.quietS);
    leave(r);
    if (r.path.length || r.hop) return;
    const nav = office.nav(), turn = chance() * Math.PI * 2;
    for (let i = 0; i < 8; i++) {
      const a = turn + i * Math.PI / 4, x = r.pos.x + Math.sin(a) * MAKE_WAY.m, z = r.pos.z + Math.cos(a) * MAKE_WAY.m;
      if (!nav.isBlocked(x, z, VISIT.room)) { walkTo(r, x, z); return; }
    }
  }

  // Draws a pet where crowd.js put it.
  function shift(b) {
    const r = b.id;
    r.rig.root.position.x = r.pos.x + b.ox; r.rig.root.position.z = r.pos.z + b.oz;
    r.slow = b.slow;
    r.pushed = Math.hypot(b.ox, b.oz);
    r.stepping = b.v > STEP_V;
  }

  // Pets resting on the floor, for the robot to keep off as it does people.
  function resting() {
    return bodies().filter((b) => !b.up && !b.id.path.length).map((b) => {
      const w = b.id.still ??= { path: [], pos: {}, petId: b.id.id };
      w.pos.x = b.x; w.pos.z = b.z;
      return w;
    });
  }

  function releasePetter(r) {
    const p = r.petter;
    if (!p) return;
    p.who.char.setPetTarget(null);
    if (p.who.temp === p.temp) {
      p.who.temp = null;
      if (!p.who.path.length && p.who.goal && recs.has(p.who.id)) resumeWalk(p.who, p.who.goal);
    }
    r.petter = null;
    r.path = [];
    r.cooldown = clock + PET_GREET.petCooldownS;
    r.mode = 'idle'; r.t = 2; r.arrived = false;
    petEmote(r, 'heart', 1.2);
  }

  function greetPasser(r) {
    if (lastState?.pendingDecision || lastState?.outage || low() || r.petter || r.hop || r.y > 0.01 || r.pose === 'lie' || r.cooldown > clock || ['chase', 'flee'].includes(r.mode)) return;
    for (const who of recs.values()) {
      if (who.hidden || who.goal?.hidden || who.mode !== 'placed' || who.temp || !who.path.length || who.exitFrom || who.char.seated || (staffCooldown.get(who.id) ?? 0) > clock) continue;
      const d = Math.hypot(who.pos.x - r.pos.x, who.pos.z - r.pos.z);
      if (d < PET_GREET.minM || d > PET_GREET.maxM) continue;
      // They stop where they are, so not on top of someone else.
      if ([...recs.values()].some((o) => o !== who && !o.hidden && Math.hypot(o.pos.x - who.pos.x, o.pos.z - who.pos.z) < PET_GREET.roomM)) continue;
      // Stop the passer with room for the pet to turn, then let the pet approach along
      // the clear segment. The person's feet stay planted throughout the greeting.
      const nav = office.nav();
      if (![0.25, 0.5, 0.75].every(k => !nav.isBlocked(who.pos.x + (r.pos.x - who.pos.x) * k, who.pos.z + (r.pos.z - who.pos.z) * k, 0.2))) continue;
      const target = new THREE.Vector3();
      const temp = { anim: 'idle', t: 3, back: true, moment: 'pet',
        goal: { x: who.pos.x, z: who.pos.z, yaw: Math.atan2(r.pos.x - who.pos.x, r.pos.z - who.pos.z) - 0.8 },
        stage: { beat: 'turn', role: r.species, target },
        tick(_who, _dt, tp) {
          if (tp.stage.beat !== 'stroke') tp.t = 3;
        },
      };
      who.path = [];
      who.face = null;
      who.temp = temp;
      r.path = []; r.mode = 'petted'; r.pose = 'sit'; r.arrived = true;
      const gap = Math.min(d, 0.65);
      const facing = Math.atan2(who.pos.x - r.pos.x, who.pos.z - r.pos.z);
      const relative = angleLerp(facing, r.yaw, 1) - facing;
      r.yaw = facing + relative;
      // At close range, turn the muzzle through the empty side of the circle.
      // Crossing the person-facing heading would sweep it through their legs.
      const turn = d < 0.85 && relative > 0 ? Math.PI * 2 - 0.65 : -0.65;
      r.petter = { who, temp, target, age: 0,
        at: { x: who.pos.x + (r.pos.x - who.pos.x) * gap / d, z: who.pos.z + (r.pos.z - who.pos.z) * gap / d },
        yaw: facing + turn };
      staffCooldown.set(who.id, clock + PET_GREET.staffCooldownS);
      r.emoteT = 0; r.rig.emote.visible = false;
      return;
    }
  }

  function walkTo(r, x, z, run = false) {
    const nav = office.nav();
    // Round anyone standing in the way, and the robot where it has stopped: by less when it starts or
    // ends close beside them.
    const bot = robotAt();
    const still = [...recs.values()].filter((w) => !w.hidden && !w.path.length && !w.char.seated).map((w) => w.pos);
    if (bot && !bot.way.length) still.push(bot);
    const circles = (list) => list.map((p) => ({ x: p.x, z: p.z, r: Math.min(PET_AVOID_M, Math.hypot(p.x - r.pos.x, p.z - r.pos.z) - 0.04, Math.hypot(p.x - x, p.z - z) - 0.04) })).filter((a) => a.r > PET_NEAR_M);
    // Behind somebody's chair only where there is no other way.
    const seated = circles([...recs.values()].filter((w) => !w.hidden && w.char.seated).map((w) => w.char.root.position));
    const from = { x: r.pos.x, z: r.pos.z }, avoid = circles(still);
    const round = (list) => (list.length ? nav.path(from, { x, z }, undefined, { avoid: list }) : null);
    const way = (seated.length ? round([...avoid, ...seated]) : null) ?? round(avoid);
    r.path = way ?? nav.path(from, { x, z });
    r.path.shift();
    r.speed = run ? RUN : SPEED[r.species];
    return !!way || !avoid.length;
  }

  // Somebody has stopped on its way since it set off: it goes round them, or gives up and sits down where
  // there is no way round. Looked for once per person and spot.
  function lookAhead(r) {
    for (const w of recs.values()) {
      if (w.hidden || w.path.length || w.char.seated || w === r.who) continue;
      const next = r.path[0], dx = next.x - r.pos.x, dz = next.z - r.pos.z, px = w.pos.x - r.pos.x, pz = w.pos.z - r.pos.z, far = Math.hypot(px, pz);
      if (far > PET_SEEN_M || far < PET_AVOID_M) continue;
      const k = Math.max(0, Math.min(1, (px * dx + pz * dz) / Math.max(1e-6, dx * dx + dz * dz)));
      if (Math.hypot(px - dx * k, pz - dz * k) >= PET_AVOID_M - 0.05) continue;
      const key = `${w.id},${w.pos.x.toFixed(1)},${w.pos.z.toFixed(1)}`;
      if (r.passed === key) continue;
      r.passed = key;
      const end = r.path.at(-1), speed = r.speed, open = walkTo(r, end.x, end.z);
      r.speed = speed;
      if (!open && !['chase', 'flee'].includes(r.mode)) { r.path = []; r.mode = 'idle'; r.t = rnd(1, 2); r.who = null; r.perch = null; r.spot = null; }
      return;
    }
  }

  function petEmote(r, kind, s = 2) {
    if (kind === 'heart' && alarmed()) return;
    r.rig.emote.material = emoteMaterial(kind);
    r.rig.emote.visible = true;
    r.emoteT = s;
    r.emoteAge = 0;
  }

  // Perches: tops of racks and desks, as a floor spot to hop from, a perch point, and its height.
  function perches(kind) {
    const out = [];
    for (const e of office.placed.values()) {
      const k = kindOf(e.itemId);
      const t = e.target;
      if (kind === 'rack' && (k === 'rack' || e.itemId === 'server_rack')) {
        const top = new THREE.Box3().setFromObject(e.obj).max.y;
        out.push({ x: t.x, z: t.z, y: top, fx: t.x + Math.sin(t.rotY) * 0.7, fz: t.z + Math.cos(t.rotY) * 0.7 });
      }
      if (kind === 'desk' && k === 'desk' && !getProps()?.leftOn(e.id)) {
        // The desk top, toward the side away from the chair. What somebody left there keeps it.
        const dz = -0.35;
        const x = t.x + Math.sin(t.rotY) * dz + Math.cos(t.rotY) * 0.28, z = t.z + Math.cos(t.rotY) * dz - Math.sin(t.rotY) * 0.28;
        out.push({ x, z, y: 0.59, fx: t.x + Math.cos(t.rotY) * 0.75, fz: t.z - Math.sin(t.rotY) * 0.75, desk: e });
      }
    }
    return out;
  }

  function restSpots() {
    const out = [];
    for (const e of office.placed.values()) {
      const k = kindOf(e.itemId);
      if (k === 'couch' || (e.itemId === 'nap_pod' && e.level <= 1)) {
        const f = footprint(e.itemId, 0);
        void f;
        out.push({ x: e.target.x + Math.cos(e.target.rotY) * 0.3, z: e.target.z - Math.sin(e.target.rotY) * 0.3, y: k === 'couch' ? 0.42 : 0.3 });
      }
    }
    return out;
  }

  // A sunny spot: floor just inside a window on a back wall.
  function sunSpot() {
    const L = office.current.L;
    const wins = L.openings.filter((o) => o.kind === 'window' && (o.wall === 'x' || o.wall === 'z'));
    if (!wins.length) return null;
    const o = wins[Math.floor(chance() * wins.length)];
    return o.wall === 'x' ? { x: -L.W / 2 + 0.6, z: o.at, y: 0 } : { x: o.at, z: -L.D / 2 + 0.6, y: 0 };
  }

  // Sets off to sit beside `who`. false when they are walking or there is no room beside them.
  function goSee(r, who) {
    if (who.hidden || who.path.length) return false;
    // Where they are drawn: somebody slumped in a chair is not quite where they sit.
    const { x, z } = who.char.root.position, nav = office.nav(), way = r.species === 'dog' ? 1 : -1;
    const others = [...[...recs.values()].filter((o) => o !== who && !o.hidden && !o.path.length), ...[...pets.values()].filter((o) => o !== r && !o.path.length && o.y < 0.2)].map((o) => o.pos);
    // From its feet to its nose: how far along the line to them.
    const body = [0, 0.5, 1].map((k) => k * VISIT.nose[r.species]);
    const along = (p, k) => [p.x + (x - p.x) * k / p.m, p.z + (z - p.z) * k / p.m];
    const covered = coverTest(), cx = Math.sin(camYaw()), cz = Math.cos(camYaw()), high = VISIT.high[r.species];
    const behind = (px, pz) => [...others, { x, z }].some((o) => {
      const dx = o.x - px, dz = o.z - pz, near = dx * cx + dz * cz;
      return near > 0 && near < VISIT.hides && Math.abs(dx * cz - dz * cx) < VISIT.body;
    });
    const spot = pickSpot({ x, z }, {
      candidates: VISIT.m[r.species].flatMap((m) => VISIT.sides.map((a) => ({ x: x + Math.sin(who.yaw + a * way) * m, z: z + Math.cos(who.yaw + a * way) * m, m }))),
      needs: ['free', 'apart'], debug: spotDebug(office), moment: 'pet_visit', search: r.id,
      checks: {
        free: (p) => body.slice(0, 2).every((k) => !nav.isBlocked(...along(p, k), VISIT.room)),
        apart: (p) => body.every((k) => { const [bx, bz] = along(p, k); return others.every((o) => Math.hypot(o.x - bx, o.z - bz) > VISIT.body + VISIT.room); }),
      },
      score: (p) => body.filter((k) => { const [bx, bz] = along(p, k); return behind(bx, bz) || covered?.({ x: bx, z: bz }, 0, high); }).length,
      minScore: 0,
    });
    if (!spot) return false;
    r.mode = 'visit'; r.who = who; r.near = spot.m;
    walkTo(r, spot.x, spot.z);
    return true;
  }
  // Whether the person it came to see is still where it sat down to look at them.
  const stillThere = (r) => {
    const { x, z } = r.who.char.root.position;
    return !r.who.hidden && !r.who.path.length && Math.abs(Math.hypot(x - r.pos.x, z - r.pos.z) - r.near) < VISIT.off;
  };

  function decide(r) {
    r.who = null; r.target = null; r.perch = null; r.spot = null; r.again = VISIT.again;
    const people = [...recs.values()].filter((p) => !p.hidden && p.mode === 'placed');
    if (r.species === 'dog') {
      const cat = [...pets.values()].find((x) => x.species === 'cat' && x.y === 0 && !x.hop && !x.petter);
      const roll = chance();
      if (cat && roll < 0.15) {
        r.mode = 'chase'; r.t = 5; r.target = cat;
        cat.mode = 'flee'; cat.t = 4; cat.who = null; cat.perch = null; cat.spot = null; cat.target = r;
        const off = new THREE.Vector3().subVectors(cat.pos, r.pos).setY(0);
        if (off.lengthSq() < 0.01) off.set(Math.cos(r.phase), 0, Math.sin(r.phase));
        const away = off.normalize().multiplyScalar(4.5).add(cat.pos);
        const L = office.current.L;
        away.x = Math.max(-L.W / 2 + 0.6, Math.min(L.W / 2 - 0.6, away.x));
        away.z = Math.max(-L.D / 2 + 0.6, Math.min(L.D / 2 - 0.6, away.z));
        walkTo(cat, away.x, away.z, true);
        cat.speed = 3.2;
        walkTo(r, cat.pos.x, cat.pos.z, true);
        r.speed = 2.3;
        return;
      }
      if (people.length && roll < 0.65) {
        // Whoever comes next in line when there is no room beside the first.
        const from = Math.floor(chance() * people.length);
        r.t = rnd(3, 5);
        if (people.some((_, i) => goSee(r, people[(from + i) % people.length]))) return;
      }
      const rest = restSpots();
      const spot = rest.length && chance() < 0.5 ? rest[Math.floor(chance() * rest.length)] : sunSpot();
      if (spot) { r.mode = 'nap'; r.t = rnd(10, 16); r.spot = spot; walkTo(r, spot.x + 0.5, spot.z + 0.5); return; }
    } else {
      const roll = chance();
      const fav = favourite(r.data);
      if (fav && roll < 0.3 && goSee(r, fav)) { r.t = rnd(5, 8); return; }
      if (roll < 0.5) {
        const desks = perches('desk');
        if (desks.length) { const p = desks[Math.floor(chance() * desks.length)]; r.mode = 'knock'; r.perch = p; r.t = rnd(4, 6); walkTo(r, p.fx, p.fz); return; }
      }
      const spots = [...perches('rack'), ...perches('desk'), ...restSpots().map((s) => ({ ...s, fx: s.x + 0.5, fz: s.z + 0.5 }))];
      if (spots.length) { const p = spots[Math.floor(chance() * spots.length)]; r.mode = 'sleep'; r.perch = p; r.t = rnd(14, 22); walkTo(r, p.fx, p.fz); return; }
    }
    r.mode = 'idle'; r.t = rnd(3, 6);
  }

  function pose(r, dt, t) {
    const g = r.rig;
    const moving = r.path.length > 0 || !!r.hop || !!r.stepping;
    const k = 1 - Math.exp(-dt * 10);
    let bodyY = RIG[r.species].hip, legSwing = 0, tailWag = Math.sin(t * 3 + r.phase) * 0.2, headTilt = 0, lie = 0;
    if (moving) {
      const f = r.speed > 2 ? 16 : 10;
      legSwing = Math.sin(t * f) * 0.6;
      bodyY += Math.abs(Math.sin(t * f)) * 0.015;
      tailWag = Math.sin(t * 8) * 0.3;
    } else if (r.pose === 'lie') {
      lie = 1;
      bodyY = 0.07;
      tailWag = Math.sin(t * 0.8) * 0.08;
      headTilt = 0.35 + Math.sin(t * 1.1 + r.phase) * 0.03;
    } else if (r.pose === 'sit') {
      bodyY -= 0.03;
      tailWag = r.species === 'dog' ? Math.sin(t * 14) * 0.6 : Math.sin(t * 1.2) * 0.25;
      headTilt = Math.sin(t * 1.3 + r.phase) * 0.12;
    } else if (r.pose === 'swipe') {
      g.legs[3].rotation.x = -1.2 + Math.max(0, Math.sin(t * 6)) * 1.1;
    }
    g.body.position.y += (bodyY - g.body.position.y) * k;
    g.legs.forEach((l, i) => {
      const tgt = lie ? (i < 2 ? -1.4 : 1.4) : (i % 2 ? legSwing : -legSwing) * (i < 2 ? -1 : 1);
      if (r.pose === 'swipe' && i === 3 && !moving) return;
      l.rotation.x += (tgt - l.rotation.x) * k;
    });
    g.tail.rotation.x = -0.7 - (r.pose === 'sit' ? 0.4 : 0);
    g.tail.rotation.z = tailWag;
    g.neck.rotation.x += (headTilt - g.neck.rotation.x) * k;
    g.neck.rotation.z = r.pose === 'sit' && r.species === 'dog' ? Math.sin(t * 0.9) * 0.18 : 0;
  }

  // The spot in front of a cat on a desk, and `out`, the way to the desk's open side.
  const pawSpot = (p) => ({ x: p.x + (p.fx - p.x) * 0.33, y: p.y, z: p.z + (p.fz - p.z) * 0.33, out: Math.atan2(p.fz - p.z, p.fx - p.x) });
  // Off the desk with the mug that stood there (set out as the cat arrived), and a pen. On Low, just a pen.
  function knockPen(p, mug) {
    const go = (turn, speed, up) => [Math.cos(p.out + turn) * speed, up, Math.sin(p.out + turn) * speed];
    if (mug && loose.shove(mug, go(rnd(-0.25, 0.25), 1.9, 1.1), [Math.sin(p.out) * 6, 0, -Math.cos(p.out) * 6])) {
      loose.toss('pen', [p.x, p.y + 0.18, p.z], { vel: go(rnd(0.3, 0.6), 1.7, 1.6) });
      return;
    }
    const m = new THREE.Mesh(penGeo, mat('marker_orange'));
    m.castShadow = true;
    m.position.set(p.x, p.y + 0.02, p.z);
    m.rotation.z = Math.PI / 2;
    parent.add(m);
    pens.push({ m, v: new THREE.Vector3(rnd(-0.6, 0.6), 1.2, rnd(-0.6, 0.6)), t: 0, spin: rnd(6, 10) });
  }

  const dir = new THREE.Vector3();
  let clock = 0;
  function update(dt) {
    if (!office.current) return;
    clock += dt;
    scanIn -= dt;
    const scan = scanIn <= 0;
    if (scan) scanIn = PET_GREET.scanS;
    for (const r of pets.values()) {
      const g = r.rig;
      if (r.petter && (low() || r.petter.who.hidden || r.petter.who.goal?.hidden || !recs.has(r.petter.who.id) || r.petter.who.temp !== r.petter.temp || r.petter.temp.t <= 0 || r.petter.who.path.length)) releasePetter(r);
      if (scan) greetPasser(r);
      if (r.emoteT > 0) {
        r.emoteT -= dt;
        r.emoteAge = (r.emoteAge ?? 0) + dt;
        g.emote.scale.setScalar(EMOTE_SIZE * emotePop(r.emoteAge));
        if (r.emoteT <= 0) g.emote.visible = false;
      }
      if (r.mode === 'chase' && r.target && !r.target.hop && r.t > 0) {
        // Keep following the cat as it runs, stopping short of it.
        r.retarget = (r.retarget ?? 0) - dt;
        if (!r.path.length) r.t -= dt;
        if (r.retarget <= 0) {
          r.retarget = 0.5;
          const c = r.target.pos;
          const d = Math.hypot(c.x - r.pos.x, c.z - r.pos.z);
          if (d > 0.7) {
            const k = (d - 0.55) / d;
            walkTo(r, r.pos.x + (c.x - r.pos.x) * k, r.pos.z + (c.z - r.pos.z) * k, true);
            r.speed = 2.3;
            r.arrived = false;
          } else r.path = [];
        }
      }
      if (!r.petter && !r.hop && r.path.length) lookAhead(r);
      if (r.petter) {
        const p = r.petter;
        p.age += dt;
        r.pose = 'sit';
        r.yaw += (p.yaw - r.yaw) * (1 - Math.exp(-dt * 6));
        if (p.age >= 0.6 && p.temp.stage.beat !== 'stroke') {
          const dx = p.at.x - r.pos.x, dz = p.at.z - r.pos.z, d = Math.hypot(dx, dz);
          const step = Math.min(d, SPEED[r.species] * dt);
          if (d > 0.001) {
            r.pos.x += dx * step / d; r.pos.z += dz * step / d;
            r.path = [p.at]; r.speed = SPEED[r.species]; r.pose = 'stand';
            p.temp.stage.beat = 'approach';
          } else {
            r.path = [];
            p.temp.anim = 'pet'; p.temp.stage.beat = 'stroke';
          }
        }
      } else if (r.hop) {
        // A short arc onto or off a perch.
        r.hop.t += dt / 0.45;
        const q = Math.min(1, r.hop.t);
        r.pos.lerpVectors(r.hop.from, r.hop.to, q);
        r.y = r.hop.y0 + (r.hop.y1 - r.hop.y0) * q + Math.sin(q * Math.PI) * 0.35;
        if (q >= 1) { r.y = r.hop.y1; r.hop = null; }
      } else if (r.path.length) {
        const tgt = r.path[0];
        dir.set(tgt.x - r.pos.x, 0, tgt.z - r.pos.z);
        const d = dir.length();
        const step = r.speed * (r.slow ?? 1) * dt;
        if (d <= step) { r.pos.set(tgt.x, 0, tgt.z); r.path.shift(); } else {
          dir.multiplyScalar(1 / d);
          r.pos.addScaledVector(dir, step);
          r.yaw = angleLerp(r.yaw, Math.atan2(dir.x, dir.z), 1 - Math.exp(-dt * 10));
        }
        r.pose = 'stand';
      } else {
        r.t -= dt;
        // Off again when they leave, or when somebody squeezing past pushes it aside.
        if (r.arrived && r.mode === 'visit' && r.who && (!stillThere(r) || r.pushed > VISIT.off)) r.t = 0;
        arrive(r);
        if (r.arrived && r.mode === 'visit' && r.who) r.yaw = angleLerp(r.yaw, r.facing, 1 - Math.exp(-dt * 10));
        // Not while a scene has the camera: a pen on the floor beside its people looks like it hangs in the air.
        if (r.knockT > 0 && !filming() && (r.knockT -= dt) <= 0 && r.mode === 'knock' && r.perch && r.y > 0.3) {
          knockPen(pawSpot(r.perch), r.mug);
          r.mug = null;
          petEmote(r, 'sparkle', 1.2);
        }
        if (r.t <= 0) leave(r);
      }
      pose(r, dt, clock);
      g.root.position.set(r.pos.x, r.y, r.pos.z);
      g.root.rotation.y = r.yaw;
      if (r.petter) {
        g.root.updateMatrixWorld(true);
        r.petter.target.set(0, 0.17, 0.015).applyMatrix4(g.head.matrixWorld);
        r.petter.who.char.setPetTarget(r.petter.target);
      }
    }
    for (let i = pens.length - 1; i >= 0; i--) {
      const p = pens[i];
      p.t += dt;
      p.v.y -= 9.8 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.spin * dt;
      if (p.m.position.y < 0.01) { p.m.position.y = 0.01; p.v.set(0, 0, 0); p.spin = 0; }
      if (p.t > 6) { p.m.removeFromParent(); pens.splice(i, 1); }
    }
  }

  // Runs while a pet is at its destination.
  function arrive(r) {
    if (r.arrived) return;
    r.arrived = true;
    if (r.mode === 'visit' && r.who) {
      const { x, z } = r.who.char.root.position;
      // Gone, or moved meanwhile: after them, or it sits down where it is for a moment.
      if (!stillThere(r)) {
        if (r.again-- > 0 && goSee(r, r.who)) { r.arrived = false; return; }
        r.who = null; r.pose = 'sit'; r.t = Math.min(r.t, 1);
        return;
      }
      r.facing = Math.atan2(x - r.pos.x, z - r.pos.z);
      r.pose = 'sit';
      if (r.species === 'dog') { if (!r.who.char.emote) staffEmote(r.who, 'heart', 2.2); petEmote(r, 'heart', 1.6); } else petEmote(r, 'heart', 2);
    } else if (r.mode === 'nap' && r.spot) {
      if (r.spot.y > 0) r.hop = { from: r.pos.clone(), to: new THREE.Vector3(r.spot.x, 0, r.spot.z), y0: 0, y1: r.spot.y, t: 0 };
      r.pose = 'lie';
      petEmote(r, 'zzz', 3);
    } else if ((r.mode === 'sleep' || r.mode === 'knock') && r.perch) {
      const p = r.perch;
      r.hop = { from: r.pos.clone(), to: new THREE.Vector3(p.x, 0, p.z), y0: 0, y1: p.y, t: 0 };
      r.yaw = Math.atan2(p.fx - p.x, p.fz - p.z);
      r.pose = r.mode === 'sleep' ? 'lie' : 'swipe';
      if (r.mode === 'sleep') petEmote(r, 'zzz', 3);
      else {
        r.knockT = 1.6;
        const at = pawSpot(p);
        r.mug = loose?.toss('mug', [at.x, at.y + 0.07, at.z], { spin: [0, 0, 0], turn: [0, rnd(0, 6), 0] }) ?? null;
      }
    } else if (r.mode === 'chase') {
      r.pose = 'sit';
      petEmote(r, 'exclamation', 1.2);
    } else if (r.mode === 'flee') {
      r.pose = 'sit';
      petEmote(r, 'storm', 1.5);
    } else {
      r.pose = 'sit';
    }
  }

  function leave(r) {
    r.arrived = false;
    if (r.y > 0.01) {
      // Hop back down to the floor beside the perch before the next plan.
      const p = r.perch ?? { fx: r.pos.x + 0.6, fz: r.pos.z + 0.6 };
      const to = r.spot && r.mode === 'nap' ? new THREE.Vector3(r.spot.x + 0.5, 0, r.spot.z + 0.5) : new THREE.Vector3(p.fx, 0, p.fz);
      r.hop = { from: r.pos.clone(), to, y0: r.y, y1: 0, t: 0 };
    }
    r.perch = null; r.spot = null; r.who = null; r.target = null;
    r.pose = 'stand';
    if (r.y > 0.01) { r.mode = 'idle'; r.t = 0.5; return; }
    decide(r);
  }

  function reset() {
    for (const r of pets.values()) { releasePetter(r); r.rig.root.removeFromParent(); gone(r); }
    staffCooldown.clear();
    pets.clear();
    for (const p of pens) p.m.removeFromParent();
    pens.length = 0;
  }

  return {
    sync, update, reset, bodies, settled, makeWay, shift, resting,
    get count() { return pets.size; },
    // Checks place an idle pet beside a walking route and can set the incoming headings, and have it lie down.
    standAt(id, x, z, passer = null) {
      const r = pets.get(id);
      if (!r) return false;
      releasePetter(r);
      r.pos.set(x, 0, z); r.y = 0; r.hop = null; r.path = [];
      r.mode = 'idle'; r.pose = passer?.pose ?? 'sit'; r.t = 30; r.arrived = true; r.cooldown = 0; scanIn = 0;
      if (passer?.yaw != null) recs.get(passer.id).yaw = passer.yaw;
      r.yaw = passer?.petYaw ?? r.yaw;
      return true;
    },
    // Test hook: force a plan now ('visit' | 'nap' | 'chase' | 'sleep' | 'knock'). staffId: whom to visit.
    force(id, mode, staffId = null) {
      const r = pets.get(id);
      if (!r) return false;
      releasePetter(r);
      r.path = []; r.hop = null; r.y = 0; r.arrived = false;
      if (staffId) { r.t = 4; r.again = VISIT.again; return !!recs.get(staffId) && goSee(r, recs.get(staffId)); }
      for (let i = 0; i < 40; i++) { decide(r); if (r.mode === mode) return true; r.path = []; }
      return false;
    },
    // Read-only snapshot for scripts: one pet by id, or every pet when called with no id.
    peek(id) {
      const one = (r) => {
        const last = r.path.length ? r.path[r.path.length - 1] : null;
        const target = r.who ? { staffId: r.who.id } : r.target ? { petId: r.target.id } : r.perch ? { x: +r.perch.x.toFixed(2), z: +r.perch.z.toFixed(2), y: +r.perch.y.toFixed(2) }
          : r.spot ? { x: +r.spot.x.toFixed(2), z: +r.spot.z.toFixed(2) } : last ? { x: +last.x.toFixed(2), z: +last.z.toFixed(2) } : null;
        const plan = r.mode === 'sleep' ? 'perch' : r.mode;
        return { petter: r.petter?.who.id ?? null, contact: r.petter?.target.toArray() ?? null, id: r.id, species: r.species, plan, pose: r.pose, y: +r.y.toFixed(2), path: r.path.length, pos: [+r.pos.x.toFixed(2), +r.pos.z.toFixed(2)], target };
      };
      if (id === undefined) return [...pets.values()].map(one);
      const r = pets.get(id);
      return r ? one(r) : null;
    },
    get state() { return lastState; },
  };
}
