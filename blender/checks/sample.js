// In-page state sampler for the scene integrity sweep (sweep.mjs). It steps the live renderer
// through real states and runs the checks in intersect.js on each, collecting violations.
//
//   sampleMock(opts)   the loaded mock scene, over `seconds` of office life; with propDesks, first
//                      every staged prop at its anchor, against that many desks
//   sampleSeed(opts)   the loaded seeded game, played by a bot: a window of office life every
//                      `every` weeks, on each office stage and era change, and whenever a decision
//                      with a staged prop is open (so its moment plays)
//
// A violation: { check, key, state, t, a, b, value, at, crop? }. key names the check and the two
// things by kind (item ids, prop ids), not by instance, so a baseline entry holds across states.
import * as X from './intersect.js';
import { mentions, isWorse, doing, meeting, personSides } from './sweep-plan.js';
import { WEEK_SECONDS } from '../../src/pacing.js';

const DT = 1 / 30;

// Pairs never compared: the shell against itself, and a wall item or wall print against the wall
// it hangs on (it is meant to touch; its support check covers the gap).
function skipPair(A, B) {
  const k = [A.kind, B.kind];
  if (k.every((x) => x === 'wall' || x === 'column')) return true;
  const wallish = (x) => x.kind === 'wallProp' || x.wallMounted;
  if ((wallish(A) && B.kind === 'wall') || (wallish(B) && A.kind === 'wall')) return true;
  // The robot parks on its own dock's pad.
  if ((A.kind === 'robot' && B.label === 'office_robot') || (B.kind === 'robot' && A.label === 'office_robot')) return true;
  return false;
}

// With `item`, only violations that involve that item are kept (and cropped). A key in `known` is
// cropped too when its value is past its accepted depth in `worst`, so the media for a raised entry exists.
// New rows get up to `crops` crops whatever else was cropped. With `cropAll`, an accepted row is cropped
// too while the crops taken so far stay under `spare`, so accepted rows never take a new row's crop.
export const isNewRow = (known, worst, key, value) => !known.includes(key) || isWorse(value, worst[key]);
export function createCollector({ state, known, worst = {}, crops, spare = crops, cropAll = false, tol, item = null, cropAt = X.crop, screen = !globalThis.__sweepNoDom }) {
  const found = new Map();
  let cropped = 0, extra = 0;
  return {
    add(R, check, t, a, b, value, at, detail = null, shot = null) {
      if (item && !mentions(item, a, b, detail)) return;
      const [x, y] = [a, b].sort();
      const key = `${check}|${x}|${y}`;
      const prev = found.get(key);
      if (prev && prev.value >= value) { prev.seen++; return; }
      const v = { check, key, state, t: +t.toFixed(2), a: x, b: y, value: +value.toFixed(3), at: at ? [+at.x.toFixed(2), +at.y.toFixed(2), +at.z.toFixed(2)] : null, seen: (prev?.seen ?? 0) + 1, crop: prev?.crop ?? null, ...(detail ? { detail } : {}) };
      const isNew = isNewRow(known, worst, key, value);
      if (!v.crop && (at || shot) && (isNew ? cropped < crops : cropAll && cropped + extra < spare)) {
        v.crop = at ? cropAt(R, at) : shot();
        if (isNew) cropped++; else extra++;
      }
      found.set(key, v);
    },
    // The same collector, recording under another state name (a moment played in this scene).
    at(other) { const self = this; return { ...self, add: (R, ...a) => { const s0 = state; state = other; try { self.add(R, ...a); } finally { state = s0; } }, tol }; },
    get list() { return [...found.values()]; },
    tol,
    // Screen checks read the page's DOM; a run without one (the Node host) turns them off.
    screen,
    // How a pair of meshes is measured; the Node host supplies the studio engine's.
    measure: globalThis.__sweepMeasure,
  };
}

// One pass of every check on the current frame. Object checks rerun only when the set of bodies or
// where they stand changes; the hand check runs every time (people move).
function checkFrame(R, C, t, memo) {
  const list = X.bodies(R);
  const sig = list.map((b) => `${b.key}@${b.box.min.x.toFixed(3)},${b.box.min.y.toFixed(3)},${b.box.min.z.toFixed(3)}`).join('|');
  if (sig !== memo.sig) {
    memo.sig = sig;
    // One entry per pair of parts (materials), so a new clash on a baselined pair of things (pizza
    // into the monitor where a plant was accepted) still shows as new.
    for (const o of X.overlaps(list, { tol: C.tol.overlap, skip: skipPair, touch: X.robotTouch, skipPart: X.robotPlate, measure: C.measure })) {
      for (const p of o.parts) C.add(R, 'overlap', t, `${o.a.label}/${p.a}`, `${o.b.label}/${p.b}`, p.depth, o.at, `${o.a.label}${o.a.id ? `#${o.a.id}` : ''}[${p.a}] ~ ${o.b.label}${o.b.id ? `#${o.b.id}` : ''}[${p.b}]`);
    }
    for (const s of X.support(list, (b) => b.kind === 'deskProp' || b.kind === 'floorProp' || (b.kind === 'placed' && !b.wallMounted))) {
      if (s.gap > C.tol.float) C.add(R, 'float', t, s.b.label, s.under, s.gap, s.at, `${s.b.label} ${s.gap.toFixed(3)} m above ${s.under}`);
    }
    const stage = R.office.current?.stage;
    for (const o of X.bounds(R, list, { tol: C.tol.bounds })) if (!OUTSIDE[o.b.label]?.includes(stage)) C.add(R, 'bounds', t, o.b.label, 'room', o.over, o.at);
  }
  for (const h of X.held(R)) if (h.gap > C.tol.hand) C.add(R, 'hand', t, h.label, 'wrist', h.gap, h.at);
  // The scenery outside (neighbours, data centre, billboard, the lanes cars and bikes drive down).
  for (const o of X.exteriorOverlaps(R)) C.add(R, 'exterior', t, o.a, o.b, o.depth, null, `${o.kind}: ${o.a} ~ ${o.b} by ${o.depth.toFixed(2)}`);
}

// People against the world and each other: nobody's head or torso (or legs, walking) inside
// furniture, props, walls or another person, except what they are using.
export function checkPeople(R, C, t, list = X.bodies(R)) {
  const ps = X.people(R, list);
  const skip = (A, B) => {
    const [p, w] = A.kind === 'person' ? [A, B] : [B, A];
    return w.kind !== 'person' && p.own.has(w.key);
  };
  for (const o of X.crossOverlaps(ps, list, { tol: C.tol.person, skip, measure: C.measure })) {
    const [p, w] = o.a.kind === 'person' ? [o.a, o.b] : [o.b, o.a];
    for (const q of o.parts) {
      const [pp, wp] = o.a === p ? [q.a, q.b] : [q.b, q.a];
      // One row per furniture, pose and body part: the material touched is in the detail only, so one
      // brush past a bookshelf is one row, not one per material on it.
      C.add(R, 'person', t, `person(${doing(p)})/${pp}`, w.label, q.depth, o.at, `${p.id} (${doing(p)}) ${pp} in ${w.label}${w.id ? `#${w.id}` : ''}[${wp}]`);
    }
  }
  // Two people get more room than a person and a thing: a shallower clip is a pixel or two at game zoom.
  // The limit is applied to the result: passed as tol it would also switch a pair 2 to 4 cm deep to the
  // crossing reading (pairDepths), which is far larger.
  for (const o of X.overlaps(ps, { tol: C.tol.person, measure: C.measure })) {
    if (o.depth <= C.tol.between) continue;
    const [a, b] = [o.a, o.b].map((p) => ({ ...p, standup: !!R.walkOf?.(p.id)?.temp?.standup }));
    C.add(R, 'person', t, ...personSides(a, b), o.depth, o.at, `${a.id} (${meeting(a)}) in ${b.id} (${meeting(b)})`);
  }
  // What they hold or carry against their own head and torso (a printer through the carrier's head).
  const byId = new Map(ps.map((p) => [p.id, p]));
  for (const h of X.carried(R)) {
    const p = byId.get(h.staffId);
    const act = p ? doing(p) : 'still';
    for (const o of X.crossOverlaps([h.thing], [h.body], { tol: C.tol.self, measure: C.measure })) {
      for (const q of o.parts) {
        const [tp, bp] = o.a === h.thing ? [q.a, q.b] : [q.b, q.a];
        C.add(R, 'self', t, `held/${h.thing.label}`, `own ${bp}`, q.depth, o.at, `${h.staffId} (${act}) holds ${h.thing.label}[${tp}] ${q.depth.toFixed(3)} m into their own ${bp}`);
      }
    }
  }
}

// Frames as the game runs them, without drawing (the harness's __advance, which refreshes world
// matrices as render() would).
function stepWorld(R, S, n) { frames(window.__advance, n); }

const WEEK_FRAMES = Math.round(WEEK_SECONDS * 30);

// The game releases a tick's queued Yak posts over simulated time; a sweep holds the page's live frames, so each
// frame it steps is also given to the game's Yak pacer (`__HITL.yakStep`, which main.js and the studio host both
// provide), and both engines show the renderer the same chat.
function frames(advance, n) {
  const yak = window.__HITL?.yakStep;
  if (!yak) { advance(n); return; }
  for (let i = 0; i < n; i++) { advance(1); yak(1 / 30); }
}

// Screen space: speech bubbles and stat labels must not cover each other, a face, or an emote.
// The labels' layout eases into place over a few frames, so only an overlap that lasts SCREEN_HOLD
// frames in a row counts; its value is the largest overlap seen, as a share of the smaller shape.
const SCREEN_HOLD = 8;
function checkScreen(R, C, t, track) {
  const sc = X.screen(R);
  const now = new Map();
  const pair = (kind, a, b, o, what, ra, rb) => {
    if (o.share <= C.tol.screen) return;
    const key = `${kind}|${a}|${b}`;
    const prev = track.get(key) ?? { n: 0, worst: 0 };
    const cur = { n: prev.n + 1, worst: Math.max(prev.worst, o.share) };
    now.set(key, cur);
    const shot = () => X.cropScreen(R, (Math.max(ra.left, rb.left) + Math.min(ra.right, rb.right)) / 2, (Math.max(ra.top, rb.top) + Math.min(ra.bottom, rb.bottom)) / 2,
      [{ r: ra.r ?? ra, color: '#ff2d55', text: a }, { r: rb.r ?? rb, color: '#2d7dff', text: b }]);
    if (cur.n >= SCREEN_HOLD) C.add(R, 'screen', t, a, b, cur.worst, null, what, shot);
  };
  const L = sc.labels;
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    pair('label', L[i].kind, L[j].kind, X.rectOverlap(L[i].r, L[j].r), `${L[i].kind} "${L[i].text}" over ${L[j].kind} "${L[j].text}"`, L[i].r, L[j].r);
  }
  for (const l of L) for (const f of sc.faces) pair('face', l.kind, 'face', X.rectOverlap(l.r, f.r), `${l.kind} "${l.text}" over ${f.id}'s face${f.id === nearestBelow(l, sc.faces) ? ' (likely its speaker)' : ''}`, l.r, f.r);
  for (const l of L) for (const e of sc.emotes) pair('emote', l.kind, 'emote', X.rectOverlap(l.r, e.r), `${l.kind} "${l.text}" over ${e.id}'s emote`, l.r, e.r);
  // Pairs are tracked by kind, so one lasting overlap is one entry however the labels shuffle.
  track.clear();
  for (const [k, v] of now) track.set(k, v);
}

// The face most likely to belong to a label: the nearest one under its bottom centre.
function nearestBelow(l, faces) {
  const cx = (l.r.left + l.r.right) / 2;
  let best = null, d = Infinity;
  for (const f of faces) {
    if (f.r.bottom < l.r.top) continue;
    const dd = Math.abs((f.r.left + f.r.right) / 2 - cx) + Math.max(0, f.r.top - l.r.bottom);
    if (dd < d) { d = dd; best = f.id; }
  }
  return best;
}

// Tooltips (ui's __HITL_UI.showTip): each [data-tip] element on screen opens its tooltip once; it
// must stay inside the window and must not cover the element it explains.
function tooltipPass(R, C) {
  const UI = window.__HITL_UI;
  if (!UI?.showTip) return 0;
  const vw = innerWidth, vh = innerHeight;
  const els = [...document.querySelectorAll('[data-tip]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh; });
  for (const el of els) {
    if (!UI.showTip(el)) continue;
    // Two draws that advance no time: the tooltip is laid out, and the world stays where it was, so
    // what is played after this pass does not depend on how many tooltips the page has.
    R.render(0); R.render(0);
    const tip = document.querySelector('.gtip');
    const tr = tip?.getBoundingClientRect(), er = el.getBoundingClientRect();
    if (tr && tr.width > 0) {
      const name = (el.getAttribute('data-tip') || el.textContent || '').trim().slice(0, 40);
      const inside = Math.max(0, Math.min(tr.right, vw) - Math.max(tr.left, 0)) * Math.max(0, Math.min(tr.bottom, vh) - Math.max(tr.top, 0));
      const out = 1 - inside / (tr.width * tr.height);
      if (out > 0.02) C.add(R, 'tooltip', 0, name, 'window', out, null, `tooltip "${name}" is ${Math.round(out * 100)}% off screen`);
      const o = X.rectOverlap(tr, er);
      if (o.share > C.tol.screen) C.add(R, 'tooltip', 0, name, 'its element', o.share, null, `tooltip "${name}" covers ${Math.round(o.share * 100)}% of its element`);
    }
    UI.hideTip();
  }
  return els.length;
}

// A window of office life: `seconds` long, things checked every `every` seconds and people every
// PEOPLE_EVERY (a walk past a desk takes well under a second).
const PEOPLE_EVERY = 0.2;
// `quiet` steps the world exactly as a checked window does and checks nothing, so a run that skips a
// window still reaches the next one in the same state.
// A screen-only run (the browser step beside the engine's collision rows) makes only the page checks in
// every window it plays.
let SCREEN_ONLY = false;
function window_(R, S, C, { seconds, every, t0 = 0, quiet = false, screenOnly = SCREEN_ONLY }) {
  const memo = {};
  // One drawn frame settles the camera on the office as it is now, so crops frame the spot.
  R.render(0);
  const k = Math.max(1, Math.round(every / PEOPLE_EVERY));
  const n = Math.round(seconds / every) * k;
  const track = new Map();
  const per = Math.round(PEOPLE_EVERY / DT);
  for (let i = 0; i <= n; i++) {
    // Drawn frames, as the game runs: the labels lay themselves out in render().
    if (i) for (let f = 0; f < per; f++) { frames(window.__step, 1); if (!quiet && C.screen !== false) checkScreen(R, C, t0 + (i - 1) * PEOPLE_EVERY + (f + 1) * DT, track); }
    if (quiet || screenOnly) continue;
    const t = t0 + i * PEOPLE_EVERY;
    if (i % k === 0) checkFrame(R, C, t, memo);
    checkPeople(R, C, t);
  }
}

// Metres. hand: the wrist sits inside the hand, so a held thing's surface is a hand's width away.
// Props meant to lie outside the room on some office stages (by stage index): the wrecked printer
// ends up on the ground past the door in the garage and the HQ.
const OUTSIDE = { printer_wrecked: [0, 2] };

export const TOL = { overlap: 0.01, float: 0.015, hand: 0.08, bounds: 0.02, person: 0.02, between: 0.04, self: 0.01, grid: 0.03, screen: 0.15 };

// Every staged prop the renderer can draw, put on `desks` different desks one at a time (desk
// models vary by seat and era: monitor or laptop, plant, papers), and checked once it has popped in.
// Each prop stands where its decision stages it (the event's anchor, placed by the sim's
// stageTile): on or beside the subject's desk, or at the door, a wall or the kitchen. A prop no
// event stages goes on the desk.
async function propsPass(R, S, C, desks) {
  const { EVENTS } = await import('/src/data/events.js');
  const { stageTile } = await import('/src/sim/props.js');
  const anchorOf = new Map(Object.values(EVENTS).filter((e) => e.stage).map((e) => [e.stage.prop, e.stage.anchor]));
  const all = [...R.office.placed.values()].filter((e) => e.desk);
  const pick = Array.from({ length: Math.min(desks, all.length) }, (_, i) => all[Math.floor((i * all.length) / Math.min(desks, all.length))]);
  const ids = R.props.ids.filter((id) => !/^screens_/.test(id));
  S.office.props ??= [];
  for (const d of pick) for (const prop of ids) {
    const id = `sweep_${prop}`;
    const anchor = anchorOf.get(prop) ?? 'subjectDesk';
    let at = { x: d.x, y: d.y };
    if (anchor !== 'subjectDesk') { try { const t = stageTile(S, anchor, null); if (t.x != null) at = t; } catch { /* the desk */ } }
    S.office.props.push({ id, prop, anchor, x: at.x, y: at.y, since: S.week, until: { weeks: 4 } });
    stepWorld(R, S, 12);
    checkFrame(R, C, 0, {});
    S.office.props = S.office.props.filter((p) => p.id !== id);
    stepWorld(R, S, 8);
  }
}

// dump.mjs --sweep-row names the window a replay stops at, as it starts (`stopAt` of sampleMock).
let STOP_AT = null;
const STOP = Symbol('stop');
// The collector for the window `state`, or the end of the replay when it stops there.
function entering(C, state) {
  if (state === STOP_AT) throw STOP;
  return C.at(state);
}

// Every moment, played on purpose so none depends on a seeded game firing it: each decision event
// with a caption (src/data/moments.js) or a staged prop opens on a person with a desk, with its prop
// staged as the sim would, plays for `open` seconds, resolves with each of the first `choices`
// choices (so a moment that answers the choice plays too) for `after` seconds, and is cleared. Then
// each ambient prop moment (keyed by its prop) stands in the office for `open` seconds.
async function momentsPass(R, S, C, { open = 10, after = 5, choices = 1, every = 1 } = {}) {
  const { EVENTS } = await import('/src/data/events.js');
  const { MOMENT_CAPTIONS } = await import('/src/data/moments.js');
  const { stageTile } = await import('/src/sim/props.js');
  const ids = Object.keys(EVENTS).filter((id) => EVENTS[id].stage || (MOMENT_CAPTIONS[id] && EVENTS[id].choices));
  const seated = S.staff.filter((p) => p.mood !== 'away' && R.perks.peek(p.id)?.seat);
  const played = [];
  let k = 0;
  for (const eventId of ids) {
    const ev = EVENTS[eventId];
    const subject = seated[k++ % seated.length];
    let tile = {};
    if (ev.stage) { try { tile = stageTile(S, ev.stage.anchor, subject.id); } catch { tile = {}; } }
    if (ev.stage && ev.stage.anchor === 'subjectDesk' && tile.x == null) {
      const desk = S.office.placed.find((p) => p.id === R.perks.peek(subject.id).seat);
      tile = { x: desk.x, y: desk.y };
    }
    for (let c = 0; c < Math.min(choices, ev.choices?.length ?? 1); c++) {
      S.pendingDecision = { eventId, subjectId: subject.id, stage: ev.stage ? { ...ev.stage, x: tile.x ?? 4, y: tile.y ?? 0 } : null };
      R.handleEvents([{ type: 'decision' }], S);
      const C2 = entering(C, `moment:${eventId}${choices > 1 ? `:choice${c}` : ''}`);
      window_(R, S, C2, { seconds: open, every });
      S.pendingDecision = null;
      R.handleEvents([{ type: 'decisionResolved', eventId, choice: c, subjectId: subject.id }], S);
      window_(R, S, C2, { seconds: after, every, t0: open });
      stepWorld(R, S, 60);
      played.push(eventId);
    }
  }
  S.office.props ??= [];
  for (const prop of Object.keys(MOMENT_CAPTIONS).filter((k2) => !EVENTS[k2] && R.props.ids.includes(k2))) {
    const subject = seated[k++ % seated.length];
    const desk = S.office.placed.find((p) => p.id === R.perks.peek(subject.id).seat) ?? S.office.placed[0];
    const id = `sweep_moment_${prop}`;
    S.office.props.push({ id, prop, x: desk.x, y: desk.y, since: S.week, until: { weeks: 2 } });
    window_(R, S, entering(C, `moment:${prop}`), { seconds: open, every });
    S.office.props = S.office.props.filter((p) => p.id !== id);
    stepWorld(R, S, 60);
    played.push(prop);
  }
  const { setupPetPasser } = await import('/src/render/checks.js');
  const savedPets = S.pets;
  R.setQuality('medium');
  for (const species of ['dog', 'cat']) {
    R.pets.reset();
    setupPetPasser(R, S, species);
    window_(R, S, entering(C, `moment:pet:${species}`), { seconds: 5, every });
    played.push(`pet:${species}`);
  }
  S.pets = savedPets; R.sync(S);
  // The office robot slapped back to life, from each breakdown it can be found in.
  const { setupRobotFix } = await import('/src/render/checks.js');
  const savedPlaced = S.office.placed, savedRobot = S.robot;
  for (const cause of ['spin', 'stuck', 'cone', 'emptyDesk', 'unplug']) {
    setupRobotFix(R, S, { cause });
    window_(R, S, entering(C, `moment:robot:${cause}`), { seconds: 8, every });
    played.push(`robot:${cause}`);
  }
  // It serves at a waffle party and plays DJ at a music night.
  const { setupRobotParty } = await import('/src/render/checks.js');
  for (const reward of ['waffle_party', 'music_night']) {
    setupRobotParty(R, S, reward);
    window_(R, S, entering(C, `moment:robot:${reward}`), { seconds: 10, every });
    played.push(`robot:${reward}`);
  }
  R.incentives?.reset();
  S.office.placed = savedPlaced; S.robot = savedRobot; R.sync(S); stepWorld(R, S, 60);
  // The monitor game: played until a founder walks up behind, then stared at burnt out. A checkout
  // whose renderer has no game has no setup for it.
  const { setupGame } = await import('/src/render/checks.js');
  for (const [state, opts] of setupGame ? [['play', { seconds: 10 }], ['stall', { seconds: 8, stall: true, walker: false }]] : []) {
    if (!setupGame(R, S, opts)) { played.push(`game:${state}:nobody`); continue; }
    window_(R, S, entering(C, `moment:game:${state}`), { seconds: 8, every });
    stepWorld(R, S, 150);
    played.push(`game:${state}`);
  }
  R.setQuality('low');
  return played;
}

// Layout agreement: every item at every level and rotation, alone in the middle of the room. The
// sim's footprint cells (src/sim/office.js) are where the sim lets neighbours stand, so the model
// must stay inside them: overhang past a side is room the sim gives away twice. A desk's seat must
// also land on the sim's chair tile.
async function gridPass(R, S, C, { rots = [0, 1, 2, 3], only = null } = {}) {
  const { ITEMS } = await import('/src/data/items.js');
  const { footprintCells, seatTile, frontCells } = await import('/src/sim/office.js');
  const L = R.office.current.L;
  const saved = S.office.placed;
  const tx = Math.floor(L.grid.w / 2) - 1, ty = Math.floor(L.grid.h / 2) - 1;
  const SIDES = ['front', 'right', 'back', 'left'];
  for (const [itemId, it] of Object.entries(ITEMS)) {
    if (only && itemId !== only) continue;
    for (let level = 1; level <= (it.costs?.length ?? 1); level++) for (const rot of rots) {
      // A fresh id each time: the same id with a new rotation would slide rather than rebuild.
      const p = { id: `sweep_grid_${itemId}_${level}_${rot}`, itemId, level, x: tx, y: ty, rot };
      S.office.placed = [p];
      stepWorld(R, S, 12);
      const e = R.office.placed.get(p.id);
      if (!e) { C.add(R, 'grid', 0, `${itemId}@L${level}`, 'unbuilt', 1, null, `${itemId} L${level} rot ${rot} was not built`); continue; }
      for (let i = 0; i < 30 && Math.abs(e.obj.scale.x - 1) > 1e-3; i++) stepWorld(R, S, 1);
      const [b] = X.bodies(R).filter((x) => x.key === `placed:${p.id}`);
      if (!b) continue;
      const cells = footprintCells(itemId, p.x, p.y, rot);
      const x0 = Math.min(...cells.map((c) => c[0])) - L.W / 2, x1 = Math.max(...cells.map((c) => c[0])) + 1 - L.W / 2;
      const z0 = Math.min(...cells.map((c) => c[1])) - L.D / 2, z1 = Math.max(...cells.map((c) => c[1])) + 1 - L.D / 2;
      // Overhang past each world side, named by the side of the item it is (rot 0 faces +z).
      const world = { pz: b.box.max.z - z1, px: b.box.max.x - x1, nz: z0 - b.box.min.z, nx: x0 - b.box.min.x };
      const order = ['pz', 'nx', 'nz', 'px']; // the item's front at rot 0, 1, 2, 3
      for (let k = 0; k < 4; k++) {
        const side = SIDES[k], w = order[(k + rot) % 4], over = world[w];
        // A wall item's back is meant to sit in the wall, and an item with a front zone (the sim keeps
        // the row in front of it clear: frontCells) may reach onto that row.
        if (side === 'back' && b.wallMounted) continue;
        if (side === 'front' && over <= 1 && frontCells(itemId, p.x, p.y, rot, level).length) continue;
        if (over > C.tol.grid) C.add(R, 'grid', 0, `${itemId}@L${level}/${side}`, 'footprint', over, b.box.getCenter(new b.box.min.constructor()), `${itemId} L${level} reaches ${over.toFixed(3)} m past its footprint at its ${side} (rot ${rot})`);
      }
      if (itemId === 'desk' && e.desk) {
        const [sx, sy] = seatTile(p);
        const seat = e.desk.seat;
        const off = Math.max(Math.abs(seat.x - (sx + 0.5 - L.W / 2)), Math.abs(seat.z - (sy + 0.5 - L.D / 2)));
        if (off > 0.5) C.add(R, 'grid', 0, 'desk/seat', 'chair tile', off - 0.5, null, `desk seat is ${(off - 0.5).toFixed(2)} m off the sim's chair tile (rot ${rot})`);
      }
    }
  }
  S.office.placed = saved;
  stepWorld(R, S, 30);
}


// `sweep.mjs --packs`: the state plays on as a company founded with these theme packs, which replace its own.
function foundWith(state, packs) {
  if (packs) state.founding = { ...state.founding, packs: [...packs] };
}

// stopAt: a state this replay ends at as its window starts (`mock:<name>`, the office window, or a moment's
// `moment:...`), the scene as the sweep sampled it; the result is `{ stopped: { why } }`.
export async function sampleMock(o) {
  STOP_AT = o.stopAt ?? null;
  try { return await playMock(o); } catch (e) {
    if (e === STOP) return { stopped: { why: o.stopAt }, violations: [], windows: [] };
    throw e;
  } finally { STOP_AT = null; }
}

async function playMock({ name, seconds = 20, every = 1, known = [], worst = {}, crops = 60, cropAll = false, propDesks = 0, moments = null, grid = false, item = null, screenOnly = false, packs = null }) {
  const R = window.__hitlRender, S = window.__HITL.state;
  foundWith(S, packs);
  R.moments.full = true;
  const C = createCollector({ state: `mock:${name}`, known, worst, crops, cropAll, tol: TOL, item });
  stepWorld(R, S, 90);
  R.render(0);
  // A screen-only run makes the page checks alone (the collision rows come from the engine run), so the
  // passes that only sample collisions are left out.
  SCREEN_ONLY = screenOnly;
  if (screenOnly) { propDesks = 0; grid = false; }
  // Scoped to an item: its footprint pass, and the office window only where the item stands.
  if (item) { propDesks = 0; moments = null; }
  if (propDesks) { R.perks.hold = true; await propsPass(R, S, C, propDesks); R.perks.hold = false; }
  if (grid) { R.perks.hold = true; await gridPass(R, S, C, { only: item }); R.perks.hold = false; }
  const here = !item || S.office.placed.some((p) => p.itemId === item);
  if (STOP_AT === `mock:${name}`) throw STOP;
  if (here) window_(R, S, C, { seconds, every });
  const tips = item ? 0 : tooltipPass(R, C);
  const windows = [{ state: `mock:${name}`, why: 'mock', bodies: X.bodies(R).length, staff: S.staff.length, tooltips: tips }];
  if (moments) {
    R.perks.hold = true;
    const played = await momentsPass(R, S, C, { ...moments, every });
    R.perks.hold = false;
    windows.push({ state: `mock:${name}`, why: 'moments', played });
  }
  return { violations: C.list, windows };
}

// A loaded snapshot of an indexed moment (scripts/events): `open` seconds as loaded (the decision
// open, its prop staged), then, if a decision is open, the choice made (the index's, or 0) and
// `after` seconds more.
export async function sampleLoaded({ label, open = 16, after = 8, every = 1, choice = 0, known = [], worst = {}, crops = 60, cropAll = false, item = null, screenOnly = false, packs = null }) {
  const R = window.__hitlRender, H = window.__HITL;
  foundWith(H.state, packs);
  SCREEN_ONLY = screenOnly;
  R.moments.full = true;
  const C = createCollector({ state: label, known, worst, crops, cropAll, tol: TOL, item });
  // The loaded office builds on the first sync; a second settles it.
  frames(window.__step, 30);
  window_(R, H.state, C, { seconds: open, every });
  if (H.state.pendingDecision) {
    H.dispatch({ type: 'resolveDecision', choice: choice ?? 0 });
    window_(R, H.state, C, { seconds: after, every, t0: open });
  }
  return { violations: C.list, windows: [{ state: label, why: 'event', bodies: X.bodies(R).length, staff: H.state.staff.length }] };
}

export async function sampleSeed({ seed, bot = 'balanced', weeks = 1040, every = 52, seconds = 6, stagedSeconds = 20, step = 1, known = [], worst = {}, crops = 60, cropAll = false, maxStaged = 6, item = null, only = null, screenOnly = false, stopAt = null, packs = null }) {
  const R = window.__hitlRender, H = window.__HITL;
  foundWith(H.state, packs);
  SCREEN_ONLY = screenOnly;
  const { botDecide, botTurn } = await import('/src/sim/bots.js');
  const { tick } = await import('/src/sim/index.js');
  R.moments.full = true;
  const out = [], windows = [];
  let stage = -1, era = null, staged = 0;
  const route = (events) => { if (events?.length) H.emit(events); };
  const last = only ? Math.max(...only) : Infinity;
  // Why week w of a state opens a window, or null.
  const windowFor = (S, w) => S.officeStage !== stage ? `stage ${S.officeStage}` : S.era?.id !== era ? `era ${S.era?.id}`
    : S.pendingDecision?.stage?.prop && staged < maxStaged ? `decision ${S.pendingDecision.eventId}` : w % every === 0 ? 'every' : null;
  for (let w = 0; w <= weeks && H.state.week <= last && !H.state.gameOver; w++) {
    // In Node, a turn of the event loop each week lets the process see a signal between windows.
    if (typeof setImmediate === 'function') await new Promise((r) => setImmediate(r));
    const S = H.state;
    const why = windowFor(S, w);
    if (why) {
      stage = S.officeStage; era = S.era?.id;
      if (why.startsWith('decision')) staged++;
      console.log(`sweep-progress w${S.week}`);
    }
    // The triggers above run every week whatever is checked, so a scoped or replayed run reaches the
    // same windows a full one does; only the checking is skipped.
    const wanted = why && (!only || only.includes(S.week)) && (!item || S.office.placed.some((p) => p.itemId === item));
    if (why && !wanted) {
      stepWorld(R, S, 120);
      window_(R, S, null, { seconds: why.startsWith('decision') ? stagedSeconds : seconds, every: step, quiet: true });
    }
    if (wanted) {
      const taken = out.filter((v) => v.crop);
      const fresh = taken.filter((v) => isNewRow(known, worst, v.key, v.value)).length;
      const C = createCollector({ state: `seed:${seed}:w${S.week}`, known, worst, crops: crops - fresh, spare: crops - taken.length, cropAll, tol: TOL, item });
      // Settle what the weeks since the last window changed (a stage move, new furniture popping in).
      stepWorld(R, S, 120);
      // dump.mjs --sweep-row: the scene as this window starts, before anything is sampled.
      if (stopAt === S.week) return { stopped: { week: S.week, why }, violations: out, windows, end: { week: S.week, over: null } };
      window_(R, S, C, { seconds: why.startsWith('decision') ? stagedSeconds : seconds, every: step });
      for (const v of C.list) v.why = why;
      out.push(...C.list);
      windows.push({ state: `seed:${seed}:w${S.week}`, why, stage: S.officeStage, era: S.era?.id, bodies: X.bodies(R).length, staff: S.staff.length, props: (S.office?.props ?? []).length });
    }
    botDecide(bot, S, { onEvents: route });
    if (S.gameOver) break;
    botTurn(bot, S, { onEvents: route });
    // The renderer is given weeks between windows faster than it can play them, so their scenes pile up.
    // Before the tick that opens a window it takes the office as a load would (another state object ends
    // every scene and puts people in place), and the window shows what that week itself raises.
    const next = structuredClone(S);
    tick(next);
    if (windowFor(next, w + 1)) { R.sync({ ...S, staff: [] }); R.sync(S); }
    H.tickN(1);
    // The week this tick starts runs its game seconds through the Yak pacer too, so posts from weeks between windows
    // are shown or expire in their own time, not at the next window.
    for (let i = 0; i < WEEK_FRAMES; i++) H.yakStep?.(1 / 30);
    R.sync(S);
  }
  return { violations: out, windows, end: { week: H.state.week, over: H.state.gameOver?.reason ?? null } };
}
