import * as THREE from 'three';
import { B } from '../sim/balance.js';
import { pickSpot, spotDebug } from './spots.js';
import { solidHits } from './solid-hits.js';
import { PALETTE as P } from './palette.js';
import { tileCenter, footprint, spansMeet } from './layout.js';
import { roundedBox, roundedCylinder, mesh } from './prims.js';
import { getModel } from './models.js';
import { printerInParts, printerRemains, printerWhole, printerWreck } from './printer.js';
import { mat, glow } from './materials.js';
import { holdSeconds } from './reading.js';
import { packOn } from './packs.js';
import { groundY } from './surroundings.js';
import { cupSpot } from './tired.js';
import { EDGE, lettersOn } from './company-sign.js';

// Staged props (contract: Staged props): the open decision's stage prop and the lingering
// office.props, diffed each sync. New props pop in, gone ones shrink away, on the frame clock.
//
// createProps(office) -> { sync(state), update(dt), ids }
// Props this file can draw are in BUILDERS; the sim only uses ids listed there.

const POP_S = 0.22, GONE_S = 0.18;

const SCREEN_OVERLAYS = { screens_red: 'red', screens_skull: 'skull' };

// Seconds a decision's stage prop stays up after the card closes, by event and choice index, so the
// staged moment plays where the card no longer covers it. The broken coffee machine smokes on
// while someone fans it: briefly until the repair, longer when the office lives with it.
const AFTER_CHOICE = { coffee_machine_broke: { 1: 6, 2: 12 }, open_plan_office: { 0: 20, 1: 18 } };
// An event resolved with no card (quietEvent) shows its stage for QUIET_STAGE_S of running play (paused
// or in a menu doesn't count), or for its text's reading time plus QUIET_READ_PAD_S, or its AFTER_CHOICE
// time, whichever is longest. A jammed printer that is about to be carried out shows only for
// QUIET_JAM_S: the carry starts once it goes.
const QUIET_STAGE_S = 15, QUIET_READ_PAD_S = 8;
export const QUIET_JAM_S = 2.5;

// upAndGone(staffId, deskId): whether that person has got up from that desk to leave, or left already.
export function createProps(office, screens = null, { upAndGone = () => true } = {}) {
  const live = new Map();   // key -> { obj, t, gone, waits }
  const dropped = new Set(); // keys whose desk was sold: not rebuilt while the sim still lists them
  let overlay = null;        // the screen takeover shown now ('red' | 'skull' | null)
  let clock = 0;
  const gone = [];          // { prop, x, z, at }: props that just went, for a few seconds (a pet leaving its carrier)
  let root = null;

  // What is staged now: the open decision's stage, and those of open Yak prompts (an event delivered
  // as a prompt stages its prop exactly as behind a card).
  const stages = (state) => [state.pendingDecision?.stage, ...(state.chatPrompts ?? []).filter((c) => !c.resolved).map((c) => c.stage)].filter((st) => st?.prop);

  // A staged prop that outlives its card for some answers (AFTER_CHOICE): the stage each open
  // decision or prompt showed, by event id, and the stages kept on after their answer, by key.
  const lastStage = new Map(), after = new Map();
  let lastState = null;
  const stageKey = (st) => `stage|${st.prop}|${st.x},${st.y}`;
  function noteStages(state) {
    const d = state.pendingDecision;
    if (d?.stage?.prop) lastStage.set(d.eventId, d.stage);
    for (const c of state.chatPrompts ?? []) if (!c.resolved && c.stage?.prop) lastStage.set(c.kind, c.stage);
  }
  // decisionResolved (or a prompt's): keep its stage up for the answer's seconds.
  function decided(e) {
    const s = AFTER_CHOICE[e.eventId]?.[e.choice];
    const st = lastStage.get(e.eventId);
    lastStage.delete(e.eventId);
    if (!s || !st) return;
    after.set(stageKey(st), { st, t: s });
    if (lastState) sync(lastState);
  }
  // quietEvent: no card was shown, so its stage goes up now and stays for a beat.
  function quiet(e) {
    const st = e.stage;
    if (!st?.prop) return;
    const text = e.short || e.text;
    const s = e.eventId === 'printer_jam' && e.choice === 0 ? QUIET_JAM_S
      : Math.max(QUIET_STAGE_S, text ? holdSeconds(text) + QUIET_READ_PAD_S : 0, AFTER_CHOICE[e.eventId]?.[e.choice] ?? 0);
    after.set(stageKey(st), { st, t: s, play: true });
    if (lastState) sync(lastState);
  }

  // The office printer (byKitchen): where it stands, kept so every printer prop takes the same place
  // while the kitchen stays put; and a count that moves it when furniture lands on it.
  let printerSpot = null, printerMoves = 0;
  const kitchenKey = (state) => {
    const k = kitchenPick(state.office?.placed ?? []);
    return k ? `${k.id}@${k.x},${k.y},${k.rot ?? 0}` : null;
  };

  function wanted(state) {
    const out = [];
    for (const st of stages(state)) if (BUILDERS[st.prop] && st.anchor !== 'screens') out.push({ key: stageKey(st), ...st });
    for (const [key, a] of after) if (BUILDERS[a.st.prop] && !out.some((w) => w.key === key)) out.push({ key, ...a.st });
    for (const p of state.office?.props ?? []) if (BUILDERS[p.prop]) {
      // The saved rollover printer has its own placement and lifetime, outside kitchen handovers.
      const prop = p.prop === 'printer' && p.id === state.flags?.y2k?.printerId ? 'y2k_printer' : p.prop;
      out.push({ key: `prop|${p.id}|${prop}`, ...p, prop });
    }
    // From the Office Floor on, the printer stands by the kitchen unless one of its moments has it:
    // jammed, out back as a wreck, or dead under its sign.
    const kk = kitchenKey(state);
    if ((state.officeStage ?? 0) >= 1 && kk && !out.some((w) => PRINTER_PROPS.has(w.prop))) {
      out.push({ key: `kitchen|printer|${kk}|${printerMoves}`, prop: 'printer', anchor: 'kitchen' });
    }
    // The Incident Room pack (#547): the war room round the ops corner, while there is one.
    const ops = packOn(state, 'incident_room') && opsItem(state.office?.placed ?? []);
    if (ops) {
      const at = `${ops.id}@${ops.x},${ops.y},${ops.rot ?? 0}`;
      for (const prop of ['war_skull', 'war_corner']) out.push({ key: `pack|${prop}|${at}`, prop, x: ops.x, y: ops.y, anchor: 'ops', pack: 'incident_room' });
    }
    // What people who left have left on their desks. An entry the desk has no room for just now is
    // tried again when something else on that desk goes.
    for (const l of state.leftBehind ?? []) if (LEFT[l.thing]) out.push({ key: leftKey(l), prop: LEFT[l.thing], deskId: l.deskId, leftBy: l.staffId });
    return out;
  }
  const leftKey = (l) => `left|${l.deskId}|${l.staffId}|${l.thing}`;
  const noRoom = new Map();   // key of a left thing -> how many other props its desk had when it didn't fit

  function sync(state) {
    const cur = office.current;
    if (!cur || !state) return;
    lastState = state;
    noteStages(state);
    if (cur.root !== root) {
      // A new office shell: the old props went with the old one.
      for (const e of live.values()) dispose(e.obj);
      live.clear();
      root = cur.root;
    }
    // A 'screens' prop takes over every monitor while its decision or prompt is open.
    const st = stages(state).find((x) => x.anchor === 'screens');
    overlay = st ? SCREEN_OVERLAYS[st.prop] ?? null : null;
    screens?.setOverlay(overlay);
    const kk = kitchenKey(state);
    if (printerSpot && printerSpot.kitchen !== kk) printerSpot = null;
    // Furniture placed over the printer or the war-room corner sends it to a new spot.
    for (const [k, e] of live) {
      const r = !e.gone && (e.prop === 'printer' || e.obj.userData.repick) && e.obj.userData.rect;
      if (!r || ![...(office.placed?.values() ?? [])].some((o) => o.obj && boxHitsRect(new THREE.Box3().setFromObject(o.obj), r))) continue;
      if (e.prop === 'printer') { printerMoves++; printerSpot = null; } else { dispose(e.obj); live.delete(k); }
    }
    // Tall furniture placed where a lasting wall prop hangs sends it to a new spot too; with none free,
    // it stays until the furniture changes again.
    const standing = () => office.wallBusy.filter((b) => !b.decor);
    const among = (spans) => spans.map((b) => `${b.wall}${b.a.toFixed(1)},${b.b.toFixed(1)}`).sort().join('|');
    const lasting = [...live].filter(([k, e]) => !e.gone && e.obj.userData.span && !k.startsWith('stage|'));
    if (lasting.length) {
      const now = standing(), key = among(now);
      for (const [k, e] of lasting) {
        if (e.among === key) continue;
        e.among = key;
        if (now.some((b) => spansMeet(e.obj.userData.span, b))) { dispose(e.obj); live.delete(k); }
      }
    }
    const want = wanted(state);
    const keys = new Set(want.map((w) => w.key));
    // One printer prop handing over to another (jammed, fixed, signed off) swaps in place, with no pop.
    const handover = want.some((w) => KITCHEN_SWAP.has(w.prop) && !live.has(w.key));
    let swapped = false;
    for (const [k, e] of live) {
      if (keys.has(k) || e.gone) continue;
      gone.push({ prop: e.prop, x: e.obj.position.x, z: e.obj.position.z, at: clock, out: e.obj.userData.out ?? null });
      if (handover && KITCHEN_SWAP.has(e.prop) && kitchenOf(office)) { dispose(e.obj); live.delete(k); swapped = true; continue; }
      e.gone = true; e.t = 0;
    }
    for (const k of dropped) if (!keys.has(k)) dropped.delete(k);
    for (const w of want) {
      const e = live.get(w.key);
      if ((e && !e.gone) || dropped.has(w.key)) continue;
      // Wall props keep clear of each other and of a reward's picture, as well as of windows and wall
      // pieces. The rival's board counts as decor: it moves over by itself.
      const going = new Set([...live.values()].filter((l) => l.gone).map((l) => l.obj));
      const taken = root.children.filter((o) => o.userData.span && !going.has(o)).map((o) => ({ ...o.userData.span, decor: !!o.userData.movesOver }));
      // Desk props already up, so another one on the same desk takes a different spot.
      const onDesk = [...live.values()].filter((l) => !l.gone && l.obj.userData.deskRect).map((l) => ({ deskId: l.obj.userData.follow.deskId, ...l.obj.userData.deskRect }));
      // There is one printer: a printer prop about to go up replaces any other still standing.
      if (KITCHEN_SWAP.has(w.prop)) {
        for (const [k2, e2] of live) if (k2 !== w.key && KITCHEN_SWAP.has(e2.prop)) { dispose(e2.obj); live.delete(k2); swapped = true; }
      }
      const printerAt = () => (printerSpot && printerSpot.kitchen === kk ? printerSpot : null);
      const others = w.leftBy ? onDesk.filter((r) => r.deskId === w.deskId) : null;
      if (others && noRoom.get(w.key) === others.length) continue;
      const obj = others ? leftThing(office, w.deskId, w.prop, others)
        : BUILDERS[w.prop](cur.L, w, { busy: office.wallBusy.concat(taken), state, office, onDesk, printerAt, standing: floorRects() });
      if (others) { if (obj) noRoom.delete(w.key); else noRoom.set(w.key, others.length); }
      // Pack dressing with no room for it waits for its anchor to move rather than searching again.
      if (!obj) { if (w.pack) dropped.add(w.key); continue; }
      obj.userData.propId = w.prop;
      if (obj.userData.blocks) obj.userData.rect = floorRect(obj, obj.userData.blockPart);
      const inPlace = swapped && KITCHEN_SWAP.has(w.prop);
      if (KITCHEN_SWAP.has(w.prop) && kk && kitchenOf(office)) printerSpot = { x: obj.position.x, z: obj.position.z, rot: obj.rotation.y, wall: !!obj.userData.out, kitchen: kk };
      if (!obj.userData.noPop && !inPlace) obj.scale.setScalar(0.001);
      root.add(obj);
      live.set(w.key, { obj, t: inPlace ? POP_S + 1 : 0, gone: false, prop: w.prop, staffId: w.staffId ?? null, waits: w.leftBy ?? null, among: obj.userData.span ? among(standing()) : null });
      // On a load every prop goes up in this one pass, so each takes its floor before the next one looks.
      if (obj.userData.rect) pushObstacles();
    }
    pushObstacles();
    office.settleWalls?.();
  }

  // Props standing on the floor block walking while they are up (office.setPropObstacles).
  // Objects a staged moment keeps on the floor after their prop has gone block walking too (pin).
  const pinned = new Map();
  const floorRects = () => [...live.values()].filter((e) => !e.gone && e.obj.userData.rect).map((e) => e.obj.userData.rect).concat([...pinned.values()]);
  function pushObstacles() { office.setPropObstacles?.(floorRects()); }
  function pin(obj) { pinned.set(obj, floorRect(obj)); pushObstacles(); }
  function unpin(obj) { if (pinned.delete(obj)) pushObstacles(); }

  // playDt: running play only (0 while paused or in a menu), which a quiet event's hold counts. liveDt: for what a
  // prop does by itself (its smoke, a lamp), which plays on behind the card of the question that staged it.
  function update(dt, playDt = dt, liveDt = playDt) {
    clock += dt;
    while (gone.length && clock - gone[0].at > 8) gone.shift();
    let ended = false;
    for (const [k, a] of after) if ((a.t -= a.play ? playDt : dt) <= 0) { after.delete(k); ended = true; }
    if (ended && lastState) sync(lastState);
    let moved = false, replace = false, bared = false;
    for (const [k, e] of live) {
      e.t += dt;
      e.obj.userData.tick?.(liveDt);
      const f = e.obj.userData.follow;
      if (f && !e.gone) {
        const desk = office.placed?.get(f.deskId);
        // A desk rebuilt in place (an era's dressing) may have something new where the prop sat on
        // its top: the prop finds its spot again.
        if (desk && f.obj && desk.obj !== f.obj && e.obj.userData.deskRect) { dispose(e.obj); live.delete(k); moved = true; replace = true; continue; }
        if (e.obj.userData.deskRect) e.obj.visible = !office.waiting?.(f.deskId);
        // Nobody has left anything while they still sit there.
        if (e.waits && desk) {
          if (upAndGone(e.waits, f.deskId)) e.waits = null;
          else { e.obj.visible = false; e.t = 0; }
        }
        if (desk) {
          follow(e.obj, desk);
          const r = e.obj.userData.rect;
          if (r && Math.hypot(e.obj.position.x - r.px, e.obj.position.z - r.pz) > 0.05) { e.obj.userData.rect = floorRect(e.obj, e.obj.userData.blockPart); moved = true; }
        } else { e.gone = true; e.t = 0; dropped.add(k); moved = true; }
      }
      // Effects are built in office coordinates and fade on their own: no pop, no shrink.
      if (e.obj.userData.noPop) {
        if (e.gone) { dispose(e.obj); live.delete(k); }
        continue;
      }
      if (e.gone) {
        if (e.obj.userData.rect) { e.obj.userData.rect = null; moved = true; }
        const q = Math.min(1, e.t / GONE_S);
        e.obj.scale.setScalar(Math.max(0.001, 1 - q));
        if (q >= 1) { dispose(e.obj); live.delete(k); bared ||= !!e.obj.userData.span; }
      } else if (e.t <= POP_S + dt) {
        const q = Math.min(1, e.t / POP_S);
        e.obj.scale.setScalar(q < 0.7 ? Math.max(0.001, (q / 0.7) * 1.15) : 1.15 - ((q - 0.7) / 0.3) * 0.15);
      }
    }
    if (replace && lastState) sync(lastState);
    if (moved) pushObstacles();
    if (bared) office.settleWalls?.();
  }

  // The live object for a lingering prop id (office.props[].id), for checks.
  const objectOf = (id) => [...live.entries()].find(([k, e]) => !e.gone && k.startsWith(`prop|${id}|`))?.[1].obj ?? null;

  // The running moonshot's curtain, which opens its card, under a raycaster: { id, distance }, or null.
  // `id` is its office.props id. Null while there is nothing to open (contract: openMoonshot).
  function moonshotUnder(raycaster) {
    if (!B.pace?.enabled || !lastState?.flags?.moonshot?.active) return null;
    for (const p of lastState.office?.props ?? []) {
      const obj = p.prop === 'curtain' ? objectOf(p.id) : null;
      const hit = obj && raycaster.intersectObject(obj, true)[0];
      if (hit) return { id: p.id, distance: hit.distance };
    }
    return null;
  }

  // What somebody left on this desk, whether or not it shows yet, as an object, or null. With a state it
  // is put up first if that hasn't happened, so a scene can aim at it as they get up.
  function leftOn(deskId, state = null) {
    const find = () => [...live.entries()].find(([k, e]) => !e.gone && k.startsWith(`left|${deskId}|`))?.[1].obj ?? null;
    if (state?.leftBehind?.some((l) => l.deskId === deskId && !live.has(leftKey(l)))) sync(state);
    return find();
  }

  // What is up now, for staff moments: [{ prop, obj }] and the screen takeover ('red' | 'skull' | null).
  // What is up now: { prop, obj, staffId } (staffId: whose desk a desk-staged prop is on, or null).
  const current = () => [...live.values()].filter((e) => !e.gone).map((e) => ({ prop: e.prop, obj: e.obj, staffId: e.staffId }));

  // For checks: the free-top grid of a placed desk entry, as rows of '.' (free) and '#' (taken).
  const deskMap = (e) => { const g = deskGrid(e); const rows = []; for (let k = 0; k < g.nz; k++) { let r = ''; for (let i = 0; i < g.nx; i++) r += g.cells[i + k * g.nx] ? '#' : '.'; rows.push(r); } return rows; };

  // Where a prop of this id stood if it went within the last `within` seconds, else null.
  const goneAt = (prop, within = 5) => [...gone].reverse().find((g) => g.prop === prop && clock - g.at <= within) ?? null;

  // For checks: a counter's free grids for a prop this tall, one per level, as rows of '.' and '#'.
  const counterMap = (e, tall) => counterGrid(e, tall).map((g) => { const rows = []; for (let k = 0; k < g.nz; k++) { let r = ''; for (let i = 0; i < g.nx; i++) r += g.free[i + k * g.nx] ? '.' : '#'; rows.push(r); } return { y: g.y, rows }; });
  return { sync, update, decided, quiet, objectOf, moonshotUnder, leftOn, current, deskMap, counterMap, goneAt, pin, unpin, get overlay() { return overlay; }, get ids() { return [...Object.keys(BUILDERS), ...Object.keys(SCREEN_OVERLAYS)]; } };
}

// Frees what a prop made for itself: geometry and materials marked own. Palette materials (mat()),
// prims geometry (cached and shared) and loaded models (userData.shared) belong to everyone.
// A floor prop's footprint in office coordinates (of `part` alone when given: the solid piece of a
// prop whose effects spill round it), measured at full size, with a little room around it; px, pz
// remember where it stood so a moving prop can tell when to re-measure.
function floorRect(obj, part = null) {
  const s = obj.scale.x;
  obj.scale.setScalar(1);
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(part ?? obj);
  obj.scale.setScalar(s);
  obj.updateMatrixWorld(true);
  const pad = 0.05;
  return { x0: b.min.x - pad, x1: b.max.x + pad, z0: b.min.z - pad, z1: b.max.z + pad, px: obj.position.x, pz: obj.position.z };
}

function dispose(obj) {
  obj.removeFromParent();
  const walk = (o) => {
    if (o.userData.shared) return;
    if (o.isMesh) {
      if (o.geometry.userData.own) o.geometry.dispose();
      if (o.material.userData.own) o.material.dispose();
    }
    for (const c of o.children) walk(c);
  };
  walk(obj);
}
const own = (m) => { m.userData.own = true; return m; };
const plane = (w, h) => own(new THREE.PlaneGeometry(w, h));

// A wall prop's spot: the anchor tile's place along its back wall, slid to the nearest stretch
// clear of windows, doors, the era's wall pieces, tall furniture and other props; if that wall is
// full, the nearest clear stretch of the other back wall. A staged prop matters more than decor,
// so when both walls are full it takes an era wall piece's place, and that one moves (office.settleWalls).
export function wallSpot(L, { x, y }, busy, w) {
  const home = y === 0 || x !== 0 ? 'z' : 'x';
  const c = tileCenter(L, x ?? 0, y ?? 0);
  for (const [wall, ignoreDecor] of [[home, false], [home === 'z' ? 'x' : 'z', false], [home, true], [home === 'z' ? 'x' : 'z', true]]) {
    const len = wall === 'x' ? L.D : L.W;
    // On the other wall, start from the corner nearest the anchor.
    const want = wall === home ? (wall === 'x' ? c.z : c.x) : -len / 2;
    const spans = busy.filter((b) => b.wall === wall && !(ignoreDecor && b.decor));
    const free = (at) => at - w / 2 > -len / 2 + 0.3 && at + w / 2 < len / 2 - 0.3 && spans.every((b) => at + w / 2 + 0.08 < b.a || at - w / 2 - 0.08 > b.b);
    for (let k = 0; k <= len * 10; k++) {
      for (const at of [want + k * 0.1, want - k * 0.1]) if (free(at)) return { wall, at };
    }
  }
  return { wall: home, at: home === 'x' ? c.z : c.x };
}

const texCache = new Map();
function canvasTex(key, w, h, draw) {
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

const tapeGeo = new THREE.PlaneGeometry(0.1, 0.035);  // shared by every tape strip; never disposed
let tapeMat = null;

// A printed picture taped to the wall at eye level, a little crooked.
// frame: hung in a dark wood frame instead of taped up.
function wallPrint(tex, { w = 0.84, h = 0.63, tilt = 0.035, y = 1.45, frame = false } = {}) {
  return (L, anchor, env) => {
    const spot = wallSpot(L, anchor, env.busy, w);
    const g = new THREE.Group();
    g.userData.span = { wall: spot.wall, a: spot.at - w / 2, b: spot.at + w / 2 };
    const onX = spot.wall === 'x';
    // y: a height, or (L) => a height, for props that hang relative to the wall's top.
    g.position.set(onX ? -L.W / 2 + 0.06 : spot.at, typeof y === 'function' ? y(L) : y, onX ? spot.at : -L.D / 2 + 0.06);
    if (onX) g.rotation.y = Math.PI / 2;
    const sheet = new THREE.Mesh(plane(w, h), own(new THREE.MeshStandardMaterial({ map: tex(env.state), roughness: 0.9 })));
    sheet.rotation.z = tilt;
    sheet.userData.noAO = true;
    sheet.receiveShadow = true;
    g.add(sheet);
    if (frame) {
      const f = mesh(roundedBox(w + 0.09, h + 0.09, 0.04, 0.01, 2), mat('wood_dark'), 0, 0, -0.024);
      f.rotation.z = tilt;
      g.add(f);
      return g;
    }
    tapeMat ??= new THREE.MeshStandardMaterial({ color: new THREE.Color(P.paper_sheet), roughness: 0.6, transparent: true, opacity: 0.75 });
    for (const sx of [-1, 1]) {
      const tape = new THREE.Mesh(tapeGeo, tapeMat);
      tape.position.set(sx * (w / 2 - 0.03), h / 2 - 0.02 + sx * tilt * (w / 2), 0.004);
      tape.rotation.z = sx * -0.6 + tilt;
      tape.userData.noAO = true;
      g.add(tape);
    }
    return g;
  };
}

// The ping pong print: a table in a sunny room, a caption, and (after "Not yet") a tiny ball
// someone drew on in marker.
function pingPongPicture(ball) {
  return () => canvasTex(`pingpong|${ball}`, 512, 384, (ctx, W, H) => {
    ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = P.fabric_mustard; ctx.fillRect(18, 18, W - 36, H - 110);
    ctx.fillStyle = P.wood_dark; ctx.fillRect(18, 214, W - 36, H - 110 - 196);
    // Table: a green top in perspective, white edges, a centre line, the net and legs.
    const top = [[110, 120], [402, 120], [470, 222], [42, 222]];
    ctx.fillStyle = P.ink;
    for (const [x0, x1] of [[74, 90], [422, 438]]) ctx.fillRect(x0, 222, x1 - x0, 52);
    ctx.fillStyle = P.fabric_teal;
    ctx.beginPath(); top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2f5a57'; ctx.fillRect(42, 222, 428, 14);
    ctx.strokeStyle = P.paper; ctx.lineWidth = 6;
    ctx.beginPath(); top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(256, 120); ctx.lineTo(256, 222); ctx.stroke();
    ctx.fillStyle = P.paper_sheet; ctx.fillRect(80, 156, 352, 22);
    ctx.strokeStyle = P.ink; ctx.lineWidth = 3; ctx.strokeRect(80, 156, 352, 22);
    // Paddles resting on the table.
    for (const [x, y, r, col] of [[160, 196, 0.4, P.fabric_terracotta], [360, 140, -0.5, P.role_engineer]]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(r);
      ctx.fillStyle = P.wood_dark; ctx.fillRect(-5, 16, 10, 28);
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, 26, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = P.ink; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = P.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 54px Fredoka, sans-serif';
    ctx.fillText('PING PONG?', W / 2, H - 62);
    ctx.font = '500 22px Fredoka, sans-serif';
    ctx.fillText('morale +100%* (*citation needed)', W / 2, H - 22);
    if (ball) {
      // Marker additions: a ball mid-flight with a dashed arc and a scrawled note.
      ctx.strokeStyle = P.paper; ctx.lineWidth = 6; ctx.setLineDash([12, 10]); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(180, 170); ctx.quadraticCurveTo(250, 30, 330, 80); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = P.paper; ctx.beginPath(); ctx.arc(336, 84, 16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = P.ink; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.save(); ctx.translate(410, 60); ctx.rotate(-0.12);
      ctx.fillStyle = P.ink; ctx.font = '700 36px Fredoka, sans-serif';
      ctx.fillText('soon!!', 0, 0);
      ctx.restore();
    }
  });
}


// Hand-lettering and small drawing helpers for the printed props.
function text(ctx, t, x, y, px, col, wt = 700, align = 'center') {
  ctx.fillStyle = col; ctx.font = `${wt} ${px}px Fredoka, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(t, x, y);
}
// The largest size up to `px` at which `t` fits in `maxW`.
function fitPx(ctx, t, px, maxW, wt = 700) {
  ctx.font = `${wt} ${px}px Fredoka, sans-serif`;
  const w = ctx.measureText(t).width;
  return w > maxW ? Math.max(12, Math.floor(px * maxW / w)) : px;
}
function lines(ctx, x, y, w, n, gap, col = P.metal_soft) {
  ctx.fillStyle = col;
  for (let i = 0; i < n; i++) ctx.fillRect(x, y + i * gap, w * (i % 3 === 2 ? 0.6 : 1), 7);
}
function lakeScene(ctx, x, y, w, h) {
  ctx.fillStyle = '#bcd7e6'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#5d8f8b';
  ctx.beginPath(); ctx.moveTo(x, y + h * 0.55); ctx.lineTo(x + w * 0.3, y + h * 0.2); ctx.lineTo(x + w * 0.55, y + h * 0.5); ctx.lineTo(x + w * 0.8, y + h * 0.25); ctx.lineTo(x + w, y + h * 0.5); ctx.lineTo(x + w, y + h * 0.6); ctx.lineTo(x, y + h * 0.6); ctx.fill();
  ctx.fillStyle = '#4f8cff'; ctx.fillRect(x, y + h * 0.6, w, h * 0.4);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 5; i++) ctx.fillRect(x + w * (0.1 + i * 0.18), y + h * (0.7 + (i % 2) * 0.12), w * 0.08, 3);
}

// Offsite brochure: a tri-fold with the cabin and the lake.
const brochure = () => canvasTex('brochure', 512, 384, (ctx, W, H) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
  lakeScene(ctx, 16, 16, 160, 352);
  ctx.fillStyle = P.wood_dark; ctx.fillRect(60, 150, 70, 50);
  ctx.fillStyle = P.fabric_terracotta; ctx.beginPath(); ctx.moveTo(50, 152); ctx.lineTo(95, 115); ctx.lineTo(140, 152); ctx.fill();
  text(ctx, 'LAKESIDE', 344, 60, 44, P.ink); text(ctx, 'CABIN', 344, 104, 44, P.ink);
  text(ctx, 'zero wifi. zero Yak.', 344, 150, 24, P.fabric_teal, 600);
  lines(ctx, 200, 190, 290, 6, 26);
  ctx.strokeStyle = P.metal_soft; ctx.lineWidth = 2;
  for (const x of [180, 346]) { ctx.beginPath(); ctx.moveTo(x, 10); ctx.lineTo(x, H - 10); ctx.stroke(); }
});
// Offsite photo: the team at the lake, one of them mid-splash.
const photoLake = () => canvasTex('photo_lake', 512, 384, (ctx, W, H) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
  lakeScene(ctx, 20, 20, W - 40, H - 90);
  const cols = [P.role_engineer, P.role_designer, P.role_marketer, P.role_sales, P.fabric_mustard];
  cols.forEach((c, i) => {
    const x = 70 + i * 62, y = 200;
    ctx.fillStyle = c; ctx.fillRect(x - 16, y, 32, 44);
    ctx.fillStyle = P.skin_2 ?? '#d9a37a'; ctx.beginPath(); ctx.arc(x, y - 14, 18, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = P.paper; for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(420 + Math.cos(i) * 30, 250 + Math.sin(i * 2) * 10 - i * 3, 9, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = P.skin_3 ?? '#b97b55'; ctx.beginPath(); ctx.arc(420, 238, 15, 0, Math.PI * 2); ctx.fill();
  text(ctx, 'best offsite ever', W / 2, H - 36, 34, P.ink, 600);
});
// The agent invoice: a long itemised sheet with a stamped total.
const invoice = () => canvasTex('invoice', 384, 512, (ctx, W, H) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
  // A solid red header, so it reads as a bill from across the room.
  ctx.fillStyle = P.alarm_red; ctx.fillRect(0, 0, W, 112);
  text(ctx, 'INVOICE', 40, 50, 54, P.paper, 800, 'left');
  text(ctx, 'agent compute, itemised', 40, 92, 20, P.paper, 500, 'left');
  for (let i = 0; i < 11; i++) {
    ctx.fillStyle = P.metal_soft; ctx.fillRect(40, 130 + i * 24, 200 - (i % 4) * 25, 8);
    ctx.fillRect(290, 130 + i * 24, 54, 8);
  }
  ctx.fillStyle = P.ink; ctx.fillRect(40, 404, 304, 4);
  text(ctx, 'TOTAL', 40, 436, 30, P.ink, 700, 'left');
  text(ctx, '$$$$$$', 344, 436, 30, P.ink, 700, 'right');
  ctx.save(); ctx.translate(200, 270); ctx.rotate(-0.3);
  ctx.strokeStyle = P.alarm_red; ctx.lineWidth = 12; ctx.strokeRect(-150, -48, 300, 96);
  text(ctx, 'PAST DUE', 0, 2, 62, P.alarm_red, 900);
  ctx.restore();
});
// The pre-rebrand sign: the company name in its own colour, kept for posterity.
const oldSign = (state) => {
  const name = String(state?.companyName ?? 'Our Company').slice(0, 24);
  const col = state?.founding?.logoColor ?? P.role_engineer;
  return canvasTex(`old_sign|${name}|${col}`, 512, 256, (ctx, W, H) => {
    ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(24, 24, W - 48, 150, 20); ctx.fill();
    const label = name.toUpperCase(), px = fitPx(ctx, label, 72, W - 48 - 56), { fill, edge } = lettersOn(col);
    text(ctx, label, W / 2, 100, px, fill);
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = px * EDGE; ctx.lineJoin = 'round'; ctx.strokeText(label, W / 2, 100); ctx.fillText(label, W / 2, 100); }
    text(ctx, 'the old logo. we miss it.', W / 2, 212, 28, P.ink, 600);
  });
};
// #163: the rival keeps copying you, and someone keeps count.
const rivalCopied = (state) => {
  const name = String(state?.rival?.name ?? 'The Rival').slice(0, 24);
  const col = state?.rival?.logoColor ?? P.fabric_slate;
  return canvasTex(`rival_copied|${name}|${col}`, 512, 384, (ctx, W, H) => {
    ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
    text(ctx, 'DAYS SINCE', W / 2, 56, 50, P.ink);
    const label = name.toUpperCase();
    text(ctx, label, W / 2, 116, fitPx(ctx, label, 54, W - 48), col);
    text(ctx, 'COPIED US:', W / 2, 176, 50, P.ink);
    // The flip counter.
    for (const [i, d] of [[0, '0']]) {
      ctx.fillStyle = P.ink; ctx.beginPath(); ctx.roundRect(W / 2 - 60 + i * 130, 214, 120, 146, 14); ctx.fill();
      ctx.fillStyle = P.paper_sheet; ctx.fillRect(W / 2 - 60 + i * 130, 286, 120, 4);
      text(ctx, d, W / 2 + i * 130, 290, 118, P.paper);
    }
  });
};

// Desk props sit on (or beside) the subject's desk: the desk whose footprint covers the anchor
// tile, else the nearest desk. Offsets are in the desk's own frame: x across the top, z from its
// centre toward the sitter; y is the height (the desk top for things on it, 0 beside it). The prop
// remembers its desk, follows it when it moves and goes when it is sold (see follow()). Without a
// desk, or for other anchors, it stands on the anchor tile's floor.
const deskList = (office) => [...(office.placed?.values() ?? [])].filter((o) => o.desk && o.target);
const dist = (a, b) => Math.hypot(a.target.x - b.target.x, a.target.z - b.target.z);
// The desk a prop goes on: the named person's own (anchor.staffId, with their deskId in state),
// else the one covering the anchor tile, else (nearest) the closest.
function deskFor(L, anchor, office, nearest, state = null) {
  const desks = [...(office.placed?.values() ?? [])].filter((e) => e.desk && e.target);
  const own = anchor.staffId && state?.staff?.find((p) => p.id === anchor.staffId)?.deskId;
  const theirs = own && desks.find((e) => e.id === own);
  if (theirs) return theirs;
  const covers = (e) => { const f = footprint(e.itemId, e.rot ?? 0); return anchor.x >= e.x && anchor.x < e.x + f.w && anchor.y >= e.y && anchor.y < e.y + f.h; };
  const c = tileCenter(L, anchor.x ?? 0, anchor.y ?? 0);
  const d = (e) => Math.hypot(e.target.x - c.x, e.target.z - c.z);
  return desks.find(covers) ?? (nearest ? desks.sort((a, b) => d(a) - d(b))[0] : null) ?? null;
}
// sprawl: the sitter's own mess (the mugs) may use their hand zone, so it keeps its full size.
function atDesk(build, { x: lx = -0.5, z: lz = -0.28, rot = 0.3, y = TOP_Y, scale = DESK_PROP_SCALE, overhang = 0, group = false, sprawl = false } = {}) {
  // Defaults read at call time: the constants are declared further down.
  return (L, anchor, env) => {
    const g = new THREE.Group();
    g.userData.spotMoment = anchor.prop;
    // Oversized, like the rest of the furniture, so a small thing still reads at gameplay zoom.
    const item = build();
    item.scale.setScalar(scale);
    g.add(item);
    if (item.userData.tick) g.userData.tick = item.userData.tick;
    // Things on a desk always find one, whatever the anchor (a wall anchor means the nearest desk);
    // things beside a desk only when the anchor tile is a desk's.
    const onTop = y > 0;
    g.userData.blocks = !onTop;
    const e = onTop || anchor.anchor === undefined || anchor.anchor === 'subjectDesk' ? deskFor(L, anchor, env.office, onTop, env.state) : null;
    if (e) {
      // A prop too big for the free top shrinks a little until it fits (a big pizza stack).
      // Whatever stands around the desk: a prop overhanging its side may only hang over clear floor.
      const around = overhang > 0 ? [...(env.office.placed?.values() ?? [])].filter((o) => o !== e && o.obj).map((o) => new THREE.Box3().setFromObject(o.obj)) : [];
      // On the top: this desk, shrinking a little if need be, else the nearest desks with room. A
      // prop that belongs to its desk's sitter (a subjectDesk anchor: their letter, their stapler)
      // stays on that desk, since moments find the person by the desk it is on.
      let spot = onTop ? null : { x: lx, z: lz }, desk = e;
      if (onTop) {
        // A group prop (a pizza stack for everyone) is nobody's in particular and may move on.
        const mine = anchor.anchor === 'subjectDesk' && !group;
        const near = mine ? [e] : [e, ...deskList(env.office).filter((o) => o !== e).sort((a2, b2) => dist(a2, e) - dist(b2, e)).slice(0, 6)];
        // The first desk with a spot the default view sees past the monitor and the sitter; else the
        // first with any spot.
        let seenLess = null;
        for (const d of near) {
          const others = (env.onDesk ?? []).filter((r) => r.deskId === d.id);
          item.scale.setScalar(scale);
          spot = deskSpot(d, g, lx, lz, rot, overhang, around, others, !sprawl, spotDebug(env.office), anchor.prop);
          for (let k = 0; !spot && k < 4; k++) { item.scale.multiplyScalar(0.88); spot = deskSpot(d, g, lx, lz, rot, overhang, around, others, !sprawl, spotDebug(env.office), anchor.prop); }
          // Only spots hidden from the default view: a little smaller may fit one it sees.
          if (spot?.hidden) {
            const full = item.scale.x;
            for (let k = 0; k < 3; k++) {
              item.scale.multiplyScalar(0.88);
              const s = deskSpot(d, g, lx, lz, rot, overhang, around, others, !sprawl, spotDebug(env.office), anchor.prop);
              if (s && !s.hidden) { spot = s; break; }
            }
            if (spot.hidden) item.scale.setScalar(full);
          }
          if (spot && !spot.hidden) { desk = d; seenLess = null; break; }
          if (spot && !seenLess) seenLess = { spot, d, s: item.scale.x };
          spot = null;
        }
        if (seenLess) { spot = seenLess.spot; desk = seenLess.d; item.scale.setScalar(seenLess.s); }
        // Still no room on its own desk: it may take the sitter's hand zone (the thing is theirs,
        // and they will move it), shrinking a little further, rather than leave the desk its
        // moment looks for.
        if (!spot && mine) {
          const others = (env.onDesk ?? []).filter((r) => r.deskId === e.id);
          item.scale.setScalar(scale);
          spot = deskSpot(e, g, lx, lz, rot, overhang, around, others, false, spotDebug(env.office), anchor.prop);
          for (let k = 0; !spot && k < 6; k++) { item.scale.multiplyScalar(0.88); spot = deskSpot(e, g, lx, lz, rot, overhang, around, others, false, spotDebug(env.office), anchor.prop); }
        }
      }
      if (spot) {
        g.userData.follow = { deskId: desk.id, obj: desk.obj, lx: spot.x, lz: spot.z, rot, y };
        if (onTop) g.userData.deskRect = spot.rect;
        follow(g, desk);
      } else if (group && (spot = onCounter(env.office, g, item, scale, rot, e))) {
        // A group prop with no desk to go on: the nearest table or counter with room.
        g.position.set(spot.x, spot.y, spot.z);
      } else {
        // No room on any nearby desk even shrunk: it goes on the floor beside its desk, full size.
        item.scale.setScalar(scale);
        g.userData.blocks = true;
        const o = e.obj, r = o.rotation.y, side = { x: o.position.x + Math.cos(r) * 0.95, z: o.position.z - Math.sin(r) * 0.95 };
        g.rotation.y = rot;
        const at = clearSpot(L, env.office, g, side, { gather: group });
        g.position.set(at.x, 0, at.z);
      }
    } else {
      const c = tileCenter(L, anchor.x ?? 0, anchor.y ?? 0);
      g.rotation.y = rot;
      const p = onTop ? c : clearSpot(L, env.office, g, c);
      g.position.set(p.x, onTop ? 0 : y, p.z);
    }
    return g;
  };
}
// What somebody who left leaves on their desk (state.leftBehind): the thing -> its model.
const LEFT = { duck: 'left_duck', cactus: 'left_cactus', globe: 'left_globe' };
// Where on the desk it goes, facing the chair or the keyboard: at the side, where the sitter doesn't hide
// it from the overhead view, and never between them and their screen (BEFORE_SCREEN). On a crowded desk
// it moves over or shrinks a little.
const LEFT_AT = { x: 0.38, z: -0.36 }, LEFT_SIZES = [1, 0.92, 0.84, 0.76, 0.68, 0.6, 0.52], LEFT_TURNS = [0, -Math.PI / 2];
const LEFT_HANG = 0.08;  // metres it may stick out past the desk's side
// The camera has to see it down to a quarter of its height, past the sitter's head with hair or a hat.
const LEFT_SIGHT = { r: 0.3, up: 0.25 };
const BEFORE_SCREEN = { x0: -0.2, x1: 0.2, z0: -1, z1: 1 }, HEAD_DOWN = { x0: -0.32, x1: 0.32, z0: -0.25, z1: 1 };   // where a sleeper's head and hair lie
// Null when nothing fits: it never goes on the floor or on somebody else's desk.
function leftThing(office, deskId, model, others) {
  const e = office.placed?.get(deskId), debug = spotDebug(office);
  if (!e?.desk) return null;
  // What stands close enough for the overhanging side to touch.
  const around = [...office.placed.values()].filter((o) => o !== e && o.obj && Math.hypot(o.obj.position.x - e.obj.position.x, o.obj.position.z - e.obj.position.z) < 3).map((o) => new THREE.Box3().setFromObject(o.obj));
  const g = new THREE.Group(), item = getModel(model);
  item.userData.shared = true;
  g.add(item);
  let best = null;
  search: for (const size of LEFT_SIZES) for (const rot of LEFT_TURNS) {
    item.scale.setScalar(size);
    const spot = deskSpot(e, g, LEFT_AT.x, LEFT_AT.z, rot, 0, around, [...others, BEFORE_SCREEN, HEAD_DOWN], true, debug, model, LEFT_HANG, LEFT_SIGHT);
    if (spot && (!best || spot.hidden < best.spot.hidden)) best = { spot, size, rot };
    if (spot && !spot.hidden) { best = { spot, size, rot }; break search; }
  }
  if (!best) return null;
  item.scale.setScalar(best.size);
  g.userData.follow = { deskId: e.id, obj: e.obj, lx: best.spot.x, lz: best.spot.z, rot: best.rot, y: TOP_Y };
  g.userData.deskRect = best.spot.rect;
  item.updateMatrixWorld(true);
  g.userData.mid = new THREE.Box3().setFromObject(item).getSize(new THREE.Vector3()).y / 2;   // half its height
  follow(g, e);
  return g;
}

// The nearest spot to c where a floor prop fits: clear of furniture and other props with room to
// walk round it, inside the walls, and off the doorway. Wall and door anchors land here.
const DOOR_CLEAR = 1.6, WALK_ROOM = 0.25;
const GATHER_R = [0.95, 1.25], GATHER_OPEN = 14;
// gather: people stand round it (pizza), so it also wants open floor for a ring of them.
function clearSpot(L, office, g, c, { gather = false } = {}) {
  const nav = office.nav?.();
  if (!nav) return c;
  g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g, g.children.some((o) => o.userData.exactBox));
  const door = L.doorWorld;
  // Furniture reaches past its blocked tiles (a chair mat, a desk's overhang), so the nav grid alone
  // can put a floor prop against it.
  const furniture = [...(office.placed?.values() ?? [])].filter((o) => o.obj).map((o) => new THREE.Box3().setFromObject(o.obj)).filter((f) => f.min.y < b.max.y);
  const fits = (x, z) => {
    if (x + b.min.x < -L.W / 2 + 0.15 || x + b.max.x > L.W / 2 - 0.15 || z + b.min.z < -L.D / 2 + 0.15 || z + b.max.z > L.D / 2 - 0.15) return 'room bounds';
    if (door && Math.hypot(x - door.x, z - door.z) < DOOR_CLEAR) return 'door clearance';
    if (furniture.some((f) => x + b.min.x < f.max.x + 0.02 && x + b.max.x > f.min.x - 0.02 && z + b.min.z < f.max.z + 0.02 && z + b.max.z > f.min.z - 0.02)) return 'furniture footprint';
    for (let sx = b.min.x - WALK_ROOM; sx <= b.max.x + WALK_ROOM + 1e-6; sx += 0.2) {
      for (let sz = b.min.z - WALK_ROOM; sz <= b.max.z + WALK_ROOM + 1e-6; sz += 0.2) if (nav.isBlocked(x + sx, z + sz)) return 'walk clearance';
    }
    return true;
  };
  // Standing room round it: of 24 places at eating distance, enough are open floor for a crowd.
  const room = (q) => {
    let open = 0;
    for (const r of GATHER_R) for (let i = 0; i < 12; i++) {
      const a = (i + (r === GATHER_R[0] ? 0 : 0.5)) * Math.PI / 6;
      if (!nav.isBlocked(q.x + Math.cos(a) * r, q.z + Math.sin(a) * r, 0.2)) open++;
    }
    return open >= GATHER_OPEN;
  };
  const needs = gather ? ['clear', 'room'] : ['clear'];
  const checks = { clear: (q) => fits(q.x, q.z), room };
  const opts = { ring: { centerFirst: true, radii: Array.from({ length: 31 }, (_, i) => (i + 1) * 0.25), count: (d) => Math.max(8, Math.round(d * 12)) },
    checks, debug: spotDebug(office), moment: g.userData.spotMoment ?? 'props' };
  if (gather) {
    const q = pickSpot(c, { ...opts, needs, search: 'floorGather' });
    if (q) return q;
  }
  return pickSpot(c, { ring: opts.ring,
    needs: ['clear'], checks: { clear: (q) => fits(q.x, q.z) }, fallback: c,
    debug: spotDebug(office), moment: g.userData.spotMoment ?? 'props', search: 'floor',
  });
}

// Free desk top, per desk model: a grid over the top marking cells where something already stands
// (monitor, keyboard, mug, plant, papers, era dressing), found by rasterising the desk's triangles
// that rise above the top. The sitter's hands keep the front middle clear too.
const TOP_X = 0.72, TOP_Z0 = -0.66, TOP_Z1 = -0.04, CELL = 0.02;
const OVER = new THREE.Vector3();
const deskGrids = new WeakMap();
// hands: keep the sitter's hand zone clear (the default); off, only real clutter counts.
function deskGrid(e, hands = true) {
  const key = hands ? e.obj : e.obj.userData;
  let grid = deskGrids.get(key);
  if (grid) return grid;
  const nx = Math.ceil((2 * TOP_X) / CELL), nz = Math.ceil((TOP_Z1 - TOP_Z0) / CELL);
  const cells = new Uint8Array(nx * nz);
  const mark = (x0, x1, z0, z1) => {
    const i0 = Math.max(0, Math.floor((x0 + TOP_X) / CELL)), i1 = Math.min(nx - 1, Math.floor((x1 + TOP_X) / CELL));
    const k0 = Math.max(0, Math.floor((z0 - TOP_Z0) / CELL)), k1 = Math.min(nz - 1, Math.floor((z1 - TOP_Z0) / CELL));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) cells[i + k * nx] = 1;
  };
  e.obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(e.obj.matrixWorld).invert();
  const m = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  // The top's real extent: desk models differ in width, and the grid spans the widest.
  let tx0 = Infinity, tx1 = -Infinity, tz0 = Infinity, tz1 = -Infinity;
  e.obj.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    const n = idx ? idx.count : pos.count;
    for (let t = 0; t < n; t += 3) {
      const v = (j) => (idx ? idx.getX(t + j) : t + j);
      a.fromBufferAttribute(pos, v(0)).applyMatrix4(m);
      b.fromBufferAttribute(pos, v(1)).applyMatrix4(m);
      c.fromBufferAttribute(pos, v(2)).applyMatrix4(m);
      const lo = Math.min(a.y, b.y, c.y), hi = Math.max(a.y, b.y, c.y);
      if (hi - lo < 0.002 && Math.abs(hi - TOP_Y) < 0.01) {
        tx0 = Math.min(tx0, a.x, b.x, c.x); tx1 = Math.max(tx1, a.x, b.x, c.x);
        tz0 = Math.min(tz0, a.z, b.z, c.z); tz1 = Math.max(tz1, a.z, b.z, c.z);
      }
      // Only what stands on the top: above it, below head height.
      if (hi < TOP_Y + 0.012 || lo > 1.3) continue;
      mark(Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z));
    }
  });
  if (hands) mark(-0.3, 0.3, -0.2, TOP_Z1);
  const cups = cupSpot(e.obj);
  if (cups) mark(cups.x - cups.foot, cups.x + cups.foot, cups.z - cups.foot, cups.z + cups.foot);
  // Off the top is taken too, so nothing lands in the air beside a narrow desk.
  if (tx1 > tx0) {
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const x = -TOP_X + (i + 0.5) * CELL, z = TOP_Z0 + (k + 0.5) * CELL;
      if (x < tx0 || x > tx1 || z < tz0 || z > tz1) cells[i + k * nx] = 1;
    }
  }
  grid = { cells, nx, nz, x0: tx0, x1: tx1 };
  deskGrids.set(key, grid);
  return grid;
}
// The desk-frame spot nearest (lx, lz) where the prop's footprint lands on free desk top, clear of
// `others` (desk-frame rects of the props already on this desk); with that rect.
// overhang: how far past the desk's side edges the prop may stick out (a stack of boxes), and only
// where none of `around` (world boxes of the items near the desk) is under the part that sticks out.
// hang: the same, but past the sides of this desk's own top, which may be narrower than the grid.
// sight: how wide the sitter is taken to be (r), and how far up the prop the camera looks (up, a share).
function deskSpot(e, g, lx, lz, rot, overhang = 0, around = [], others = [], hands = true, debug, moment, hang = 0, sight = { r: SITTER_R, up: 0.6 }) {
  g.position.set(0, 0, 0);
  g.rotation.y = rot;
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g);
  const { cells, nx, nz, x0: left, x1: right } = deskGrid(e, hands);
  const past = (i) => { const x = -TOP_X + (i + 0.5) * CELL; return hang > 0 && (x < left || x > right); };
  const sides = hang > 0 ? [left, right] : [-TOP_X, TOP_X];
  const fits = (x, z) => {
    if (hang > 0 && (x + b.min.x < left - hang || x + b.max.x > right + hang)) return 'desk bounds';
    if (x + b.min.x < -TOP_X - overhang || x + b.max.x > TOP_X + overhang || z + b.min.z < TOP_Z0 || z + b.max.z > TOP_Z1) return 'desk bounds';
    if (others.some((r) => x + b.min.x < r.x1 + 0.01 && x + b.max.x > r.x0 - 0.01 && z + b.min.z < r.z1 + 0.01 && z + b.max.z > r.z0 - 0.01)) return 'another desk prop';
    const i0 = Math.floor((x + b.min.x + TOP_X) / CELL), i1 = Math.floor((x + b.max.x + TOP_X) / CELL);
    const k0 = Math.floor((z + b.min.z - TOP_Z0) / CELL), k1 = Math.floor((z + b.max.z - TOP_Z0) / CELL);
    for (let k = Math.max(0, k0); k <= Math.min(nz - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) if (cells[i + k * nx] && !past(i)) return 'desk clutter or hand zone';
    if (around.length && (x + b.min.x < sides[0] || x + b.max.x > sides[1])) {
      // The overhanging part, sampled on a 4 cm grid, in world space at the desk top's height.
      const x0 = x + b.min.x, x1 = x + b.max.x, z0 = z + b.min.z, z1 = z + b.max.z;
      for (let px = x0; px <= x1 + 1e-6; px += 0.04) {
        if (px >= sides[0] && px <= sides[1]) continue;
        for (let pz = z0; pz <= z1 + 1e-6; pz += 0.04) {
          const w = OVER.set(px, TOP_Y + 0.05, pz).applyMatrix4(e.obj.matrixWorld);
          if (around.some((a) => a.containsPoint(w))) return 'overhang blocked';
        }
      }
    }
    return true;
  };
  const at = (x, z) => ({ x, z, rect: { x0: x + b.min.x, x1: x + b.max.x, z0: z + b.min.z, z1: z + b.max.z } });
  function* radii() { for (let d = CELL; d < 1.4; d += CELL) yield d; }
  // The nearest clear spot the default camera sees past the desk's monitor and its sitter; else the
  // one it sees best.
  const hidden = (q) => blockedFromView(e, q.x, (b.min.x + b.max.x) / 2, b.max.x - b.min.x, q.z + (b.min.z + b.max.z) / 2, TOP_Y + b.max.y * sight.up, sight.r);
  const spot = pickSpot({ x: lx, z: lz }, { ring: { centerFirst: true, radii: radii(), count: (d) => Math.max(8, Math.round(d * 60)) },
    needs: ['clear'], checks: { clear: (q) => fits(q.x, q.z) }, score: hidden, minScore: 0, debug, moment, search: 'desk',
  });
  return spot && { ...at(spot.x, spot.z), hidden: hidden(spot) };
}

// How many of three sight lines from a desk prop to the default camera (view 0) its desk or the
// person at it blocks: from the prop's left, middle and right (desk frame: x0 + cx + -w/3..w/3 at z,
// height y) along the camera's direction. The desk's own meshes (monitor, chair) are ray-tested; the
// sitter is a standing body's cylinder at the seat.
const VIEW0_PITCH = Math.atan(1 / Math.SQRT2), VIEW0_YAW = Math.PI / 4;
const VIEW0 = new THREE.Vector3(Math.sin(VIEW0_YAW) * Math.cos(VIEW0_PITCH), Math.sin(VIEW0_PITCH), Math.cos(VIEW0_YAW) * Math.cos(VIEW0_PITCH));
const SITTER_R = 0.24, SITTER_H = 1.3;
const sightRay = new THREE.Raycaster(), SIGHT = new THREE.Vector3();
function blockedFromView(e, x, cx, w, z, y, sitterR = SITTER_R) {
  const o = e.obj;
  o.updateMatrixWorld(true);
  sightRay.far = 4;
  const seat = e.desk?.seat;
  let n = 0;
  for (const k of [-1 / 3, 0, 1 / 3]) {
    const p = SIGHT.set(x + cx + k * w, y, z).applyMatrix4(o.matrixWorld);
    sightRay.set(p, VIEW0);
    let hit = solidHits(sightRay, o).some((h) => h.object.visible);
    if (!hit && seat) {
      // The ray's nearest pass by the seat's upright axis, below head height.
      const hx = VIEW0.x, hz = VIEW0.z, hl = hx * hx + hz * hz;
      const t = ((seat.x - p.x) * hx + (seat.z - p.z) * hz) / hl;
      if (t > 0 && p.y + t * VIEW0.y < SITTER_H) hit = Math.hypot(p.x + t * hx - seat.x, p.z + t * hz - seat.z) < sitterR;
    }
    if (hit) n++;
  }
  return n;
}

// Put a desk-following prop where its desk is now (it may be sliding to a new spot).
function follow(g, e) {
  const f = g.userData.follow, o = e.obj, r = o.rotation.y, cs = Math.cos(r), sn = Math.sin(r);
  g.position.set(o.position.x + cs * f.lx + sn * f.lz, f.y, o.position.z - sn * f.lx + cs * f.lz);
  g.rotation.y = r + f.rot;
}
// A flat, clear spot on the top of the nearest table or counter (a meeting table, a coffee corner)
// for g at its current scale and rotation, as { x, y, z }, or null: the prop's whole footprint must
// be over one level surface at table or counter height, with room above it.
const COUNTERS = new Set(['meeting_table']);
// counterSpot at full size, then shrinking a little, as on a desk.
function onCounter(office, g, item, scale, rot, near) {
  item.scale.setScalar(scale);
  g.rotation.y = rot;
  let spot = counterSpot(office, g, near);
  for (let k = 0; !spot && k < 4; k++) { item.scale.multiplyScalar(0.88); spot = counterSpot(office, g, near); }
  return spot;
}
function counterSpot(office, g, near) {
  const saved = g.position.clone();
  g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g);
  g.position.copy(saved);
  const tall = b.max.y - b.min.y;
  const nw = Math.ceil((b.max.x - b.min.x) / CELL), nd = Math.ceil((b.max.z - b.min.z) / CELL);
  const items = [...(office.placed?.values() ?? [])].filter((o) => COUNTERS.has(o.itemId) && o.target)
    .sort((a, c) => Math.hypot(a.target.x - near.target.x, a.target.z - near.target.z) - Math.hypot(c.target.x - near.target.x, c.target.z - near.target.z));
  function* candidates() {
    for (const it of items.slice(0, 4)) for (const grid of counterGrid(it, tall)) {
      const { nx, nz, x0, z0, y } = grid;
      for (let i = 0; i + nw <= nx; i++) for (let k = 0; k + nd <= nz; k++) {
        yield { x: x0 + (i + nw / 2) * CELL, y, z: z0 + (k + nd / 2) * CELL, grid, i, k };
      }
    }
  }
  const spot = pickSpot(near.target, { candidates: candidates(), needs: ['clear'], checks: {
    clear: ({ grid: { free, nx }, i, k }) => {
      for (let a = 0; a < nw; a++) for (let c = 0; c < nd; c++) if (!free[i + a + (k + c) * nx]) return 'counter footprint blocked';
      return true;
    },
  }, debug: spotDebug(office), moment: g.userData.spotMoment ?? 'props', search: 'counter' });
  return spot && { x: spot.x, y: spot.y, z: spot.z };
}

// A table or counter top as grids of CELL cells in world space, one per surface level: flat, upward
// triangles at table or counter height, largest first (a shelf inside is covered, so all taken). A
// cell is free when that surface is under it and nothing stands on it lower than `tall` above (a
// cabinet higher up is no obstacle). Measured from the triangles, once per item and prop height, like
// the desk-top grid, so choosing a spot casts no rays. The grids are in world space, so they are
// kept for the item's pose and measured again once it moves (build mode slides the same object).
const counterGrids = new WeakMap();
function counterGrid(it, tall) {
  const key = Math.round(tall * 100);
  it.obj.updateMatrixWorld(true);
  const m = it.obj.matrixWorld.elements, pose = [m[0], m[2], m[12], m[14]].map((v) => Math.round(v * 1000)).join();
  let cached = counterGrids.get(it.obj);
  if (cached?.pose !== pose) { cached = { pose, byTall: new Map() }; counterGrids.set(it.obj, cached); }
  const byTall = cached.byTall;
  if (byTall.has(key)) return byTall.get(key);
  const box = new THREE.Box3().setFromObject(it.obj);
  const tris = [];
  const a = new THREE.Vector3(), b2 = new THREE.Vector3(), c = new THREE.Vector3();
  it.obj.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
    for (let t = 0; t < n; t += 3) {
      const v = (j) => (idx ? idx.getX(t + j) : t + j);
      a.fromBufferAttribute(pos, v(0)).applyMatrix4(o.matrixWorld);
      b2.fromBufferAttribute(pos, v(1)).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, v(2)).applyMatrix4(o.matrixWorld);
      tris.push([Math.min(a.x, b2.x, c.x), Math.max(a.x, b2.x, c.x), Math.min(a.y, b2.y, c.y), Math.max(a.y, b2.y, c.y), Math.min(a.z, b2.z, c.z), Math.max(a.z, b2.z, c.z),
        Math.abs((b2.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b2.z - a.z)) / 2]);
    }
  });
  // The surfaces: heights (to the centimetre) of flat triangle area in range, the largest first.
  const area = new Map();
  for (const t of tris) if (t[3] - t[2] < 0.002 && t[2] >= 0.6 && t[3] <= 1.1) { const h = Math.round(t[3] * 100); area.set(h, (area.get(h) ?? 0) + t[6]); }
  const levels = [...area].sort((p, q) => q[1] - p[1]).slice(0, 8).map(([h]) => h / 100);
  const grids = levels.map((y) => levelGrid(tris, box, y, tall));
  byTall.set(key, grids);
  return grids;
}

function levelGrid(tris, box, y, tall) {
  const nx = Math.floor((box.max.x - box.min.x) / CELL), nz = Math.floor((box.max.z - box.min.z) / CELL);
  const top = new Uint8Array(nx * nz), taken = new Uint8Array(nx * nz);
  const cellsOf = (t, into) => {
    const i0 = Math.max(0, Math.ceil((t[0] - box.min.x) / CELL - 0.5)), i1 = Math.min(nx - 1, Math.floor((t[1] - box.min.x) / CELL - 0.5));
    const k0 = Math.max(0, Math.ceil((t[4] - box.min.z) / CELL - 0.5)), k1 = Math.min(nz - 1, Math.floor((t[5] - box.min.z) / CELL - 0.5));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) into[i + k * nx] = 1;
  };
  for (const t of tris) {
    if (t[3] - t[2] < 0.002 && Math.abs(t[3] - y) < 0.006) cellsOf(t, top);
    else if (t[3] > y + 0.012 && t[2] < y + tall + 0.02) { const w = [t[0] - CELL, t[1] + CELL, t[2], t[3], t[4] - CELL, t[5] + CELL]; cellsOf(w, taken); }
  }
  const free = new Uint8Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) free[i] = top[i] && !taken[i] ? 1 : 0;
  return { free, nx, nz, x0: box.min.x, z0: box.min.z, y };
}

// A free-standing prop on the anchor tile's floor, or beside the subject's desk for that anchor.
function onFloor(build, opts = {}) {
  return atDesk(build, { x: 0.95, z: 0.1, rot: 0, y: 0, scale: 1, ...opts });
}
const TOP_Y = 0.57;         // the desk model's top surface
const DESK_PROP_SCALE = 1.6;
// Flat paper needs more size than objects to read from above. It sits on the sitter's right, where
// their head does not hide it from the camera.
const FLAT = { scale: 1.8, x: 0.4, z: -0.3, rot: -0.12, overhang: 0.04 };
const flatMat = (tex, rough = 0.85) => own(new THREE.MeshStandardMaterial({ map: tex, roughness: rough }));
const cardTex = (key, w, h, draw) => canvasTex(key, w, h, draw);

// The thick one is the hearing summons: a fat official-red envelope with a white address label,
// a black bar and a gold seal, so it stands out on a pale desk from across the office.
const SUMMONS = { w: 0.3, d: 0.2, h: 0.07 };
function envelope(thick) {
  return () => {
    const g = new THREE.Group();
    const h = thick ? SUMMONS.h : 0.012;
    const w = thick ? SUMMONS.w : 0.26, d = thick ? SUMMONS.d : 0.17;
    const tex = cardTex(`env|${thick}`, 256, 170, (ctx, W, H) => {
      ctx.fillStyle = thick ? P.summons_red : P.paper_sheet; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = thick ? P.summons_red_dark : P.metal_soft; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W / 2, H * 0.55); ctx.lineTo(W, 0); ctx.stroke();
      if (thick) {
        ctx.fillStyle = P.paper; ctx.fillRect(W * 0.12, H * 0.58, W * 0.46, H * 0.3);
        ctx.fillStyle = P.ink; for (let i = 0; i < 3; i++) ctx.fillRect(W * 0.16, H * (0.63 + i * 0.075), W * (0.36 - i * 0.06), 6);
        ctx.fillRect(W * 0.66, H * 0.62, W * 0.24, 12);
        ctx.fillStyle = P.gold; ctx.beginPath(); ctx.arc(W / 2, H * 0.55, 20, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = P.ink; ctx.fillRect(W * 0.3, H * 0.72, W * 0.4, 8);
        // A red urgent stamp, so it reads as bad news at gameplay zoom.
        ctx.strokeStyle = P.alarm_red; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(W * 0.78, H * 0.3, 26, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = P.alarm_red; ctx.fillRect(W * 0.78 - 4, H * 0.3 - 16, 8, 20); ctx.fillRect(W * 0.78 - 4, H * 0.3 + 8, 8, 7);
      }
    });
    const body = mesh(roundedBox(w, h, d, Math.min(0.006, h / 2.2), 2), mat(thick ? 'summons_red' : 'paper_sheet'), 0, h / 2, 0);
    const top = new THREE.Mesh(plane(w, d), flatMat(tex));
    top.rotation.x = -Math.PI / 2; top.position.y = h + 0.001;
    g.add(body, top);
    return g;
  };
}
// The policy binders: three fat ring binders standing in a row, bright covers, a white label on
// both spines and the cover, so they read as paperwork from any side of the desk.
const binderLabel = (word) => cardTex(`binder|${word}`, 128, 256, (ctx, W, H) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 2);
  text(ctx, word, 0, 4, 64, P.ink, 900);
  ctx.restore();
});
// One fat binder, narrow enough for the strip beside a monitor that the default view sees on a desk
// facing the camera, labelled on both spines so one faces the camera whichever way the desk turns:
// POLICY on one and FINAL on the other.
function binder() {
  const g = new THREE.Group(), h = 0.36;
  g.add(mesh(roundedBox(0.1, h, 0.3, 0.012, 2), mat('role_security'), 0, h / 2, 0));
  for (const s of [-1, 1]) {
    const spine = new THREE.Mesh(plane(0.06, h * 0.7), flatMat(binderLabel(s < 0 ? 'POLICY' : 'FINAL')));
    spine.position.set(0, h / 2, s * 0.151);
    spine.rotation.y = s < 0 ? Math.PI : 0;
    spine.userData.noAO = true;
    g.add(spine);
  }
  // The three rings showing over the top edge.
  for (const rz of [-0.08, 0, 0.08]) {
    const ring = mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 12, Math.PI), mat('metal_soft'), 0, h, rz);
    ring.geometry.userData.own = true;
    ring.rotation.y = Math.PI / 2;
    g.add(ring);
  }
  return g;
}
// The gift cards: fanned upright in a little stand, faces out, each a bright card with a big $.
const giftCardTex = (col) => cardTex(`giftcard|${col}`, 192, 120, (ctx, W, H) => {
  ctx.fillStyle = P[col]; ctx.beginPath(); ctx.roundRect(0, 0, W, H, 14); ctx.fill();
  ctx.fillStyle = P.paper; ctx.fillRect(0, H * 0.62, W, H * 0.14);
  text(ctx, '$', W * 0.28, H * 0.36, 70, P.paper, 900);
  text(ctx, 'GIFT', W * 0.7, H * 0.36, 34, P.paper, 900);
});
function giftCards() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.26, 0.03, 0.07, 0.01, 2), mat('plastic_charcoal'), 0, 0.015, 0));
  const cols = ['fabric_mustard', 'role_engineer', 'marker_green', 'screen_pink'];
  cols.forEach((c, i) => {
    const card = new THREE.Group();
    const face = new THREE.Mesh(plane(0.15, 0.094), flatMat(giftCardTex(c), 0.5));
    face.position.y = 0.047;
    face.userData.noAO = true;
    const back = new THREE.Mesh(plane(0.15, 0.094), flatMat(giftCardTex(c), 0.5));
    back.position.y = 0.047;
    back.rotation.y = Math.PI;
    back.userData.noAO = true;
    card.add(face, back);
    // Fanned from the stand: each leans back a little and turns about the stand's middle. Each
    // card stands just in front of the one to its left, so every $ on a left edge stays in view.
    card.position.set((i - 1.5) * 0.055, 0.025, (i - 1.5) * 0.006);
    card.rotation.set(-0.3, 0, (1.5 - i) * 0.24);
    g.add(card);
  });
  return g;
}
// Sticky notes everywhere: a small memo board standing up and covered in them, a cube of them, and
// big bright notes stuck all over the desk top, so the mess reads from across the room.
function stickyNotes() {
  const g = new THREE.Group();
  const cols = ['fabric_mustard', 'marker_orange', 'screen_pink', 'marker_green'];
  const board = new THREE.Group();
  board.add(mesh(roundedBox(0.26, 0.22, 0.02, 0.008, 2), mat('plastic_charcoal'), 0, 0.11, 0));
  for (let i = 0; i < 4; i++) {
    const n = mesh(roundedBox(0.1, 0.1, 0.006, 0.002, 1), mat(cols[(i + 2) % 4]), ((i % 2) - 0.5) * 0.115, 0.06 + Math.floor(i / 2) * 0.105, 0.013);
    n.rotation.z = ((i * 31) % 7 - 3) * 0.06;
    board.add(n);
  }
  board.position.set(0.04, 0, -0.06);
  board.rotation.x = -0.22;
  g.add(board);
  for (let i = 0; i < 6; i++) g.add(mesh(roundedBox(0.1, 0.016, 0.1, 0.003, 1), mat(cols[i % 4]), -0.15, 0.008 + i * 0.016, 0.06));
  for (let i = 0; i < 3; i++) {
    const n = mesh(roundedBox(0.11, 0.004, 0.11, 0.002, 1), mat(cols[(i + 1) % 4]), i * 0.1 - 0.02, 0.003 + i * 0.002, 0.09 + (i % 2) * 0.02);
    n.rotation.set(((i * 29) % 7 - 3) * 0.04, ((i * 37) % 11 - 5) * 0.08, 0);
    g.add(n);
  }
  return g;
}
function photosLaminated() {
  const g = new THREE.Group();
  const tex = cardTex('dogphoto', 128, 96, (ctx, W, H) => {
    ctx.fillStyle = '#bcd7e6'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#5d8f8b'; ctx.fillRect(0, H * 0.7, W, H * 0.3);
    ctx.fillStyle = P.wood_light; ctx.beginPath(); ctx.ellipse(W * 0.5, H * 0.6, 30, 18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.72, H * 0.42, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = P.wood_dark; ctx.beginPath(); ctx.ellipse(W * 0.8, H * 0.32, 5, 9, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(W * 0.76, H * 0.4, 2.5, 0, Math.PI * 2); ctx.fill();
  });
  for (let i = 0; i < 4; i++) {
    const card = new THREE.Group();
    card.add(mesh(roundedBox(0.15, 0.003, 0.115, 0.002, 1), mat('paper'), 0, 0.0015, 0));
    const pic = new THREE.Mesh(plane(0.13, 0.095), flatMat(tex, 0.25));
    pic.rotation.x = -Math.PI / 2; pic.position.y = 0.0035;
    card.add(pic);
    card.position.set(i * 0.05 - 0.07, i * 0.004, (i % 2) * 0.03);
    card.rotation.y = (i - 1.5) * 0.25;
    g.add(card);
  }
  return g;
}


// Hackathon aftermath: a leaning stack of pizza boxes.
function pizzaBoxes() {
  const g = new THREE.Group();
  const lid = cardTex('pizza', 128, 128, (ctx, W, H) => {
    ctx.fillStyle = P.wood_light; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = P.fabric_terracotta; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(W / 2, H / 2, 38, 0, Math.PI * 2); ctx.stroke();
    text(ctx, 'PIZZA', W / 2, H / 2, 24, P.fabric_terracotta);
  });
  for (let i = 0; i < 4; i++) {
    const box = new THREE.Group();
    box.add(mesh(roundedBox(0.42, 0.05, 0.42, 0.008, 1), mat('wood_light'), 0, 0.025, 0));
    const top = new THREE.Mesh(plane(0.4, 0.4), flatMat(lid));
    top.rotation.x = -Math.PI / 2; top.position.y = 0.051;
    box.add(top);
    box.position.set(((i * 7) % 3 - 1) * 0.015, i * 0.052, ((i * 5) % 3 - 1) * 0.015);
    box.rotation.y = (i % 2 ? 1 : -1) * 0.04 * i;
    g.add(box);
  }
  return g;
}
// The moonshot's secret corner: a curtain on a rod between two stands.
function curtain() {
  const g = new THREE.Group();
  const W = 1.5, H = 1.9;
  for (const x of [-W / 2, W / 2]) {
    g.add(mesh(roundedCylinder(0.02, 0.02, H, 0.006, 8), mat('metal_dark'), x, 0, 0));
    g.add(mesh(roundedCylinder(0.12, 0.14, 0.03, 0.01, 12), mat('metal_dark'), x, 0.015, 0));
  }
  // roundedCylinder grows up from its base; turned onto its side it runs from x toward -x.
  const rod = mesh(roundedCylinder(0.018, 0.018, W + 0.08, 0.006, 8), mat('metal_dark'), (W + 0.08) / 2, H, 0);
  rod.rotation.z = Math.PI / 2;
  g.add(rod);
  // Folds: a row of soft, slightly staggered panels.
  const n = 9;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + 0.06 + (i / (n - 1)) * (W - 0.12);
    g.add(mesh(roundedBox(W / n + 0.03, H - 0.12, 0.05, 0.02, 2), mat('fabric_terracotta'), x, (H - 0.12) / 2 + 0.06, (i % 2) * 0.04));
  }
  return g;
}
// Lying on the floor where someone put it down.
function sledgehammer() {
  const g = new THREE.Group();
  const handle = mesh(roundedCylinder(0.025, 0.03, 0.85, 0.008, 8), mat('wood_light'), 0.425, 0.05, 0);
  handle.rotation.z = Math.PI / 2;
  g.add(handle);
  g.add(mesh(roundedBox(0.12, 0.12, 0.24, 0.025, 2), mat('metal_dark'), 0.47, 0.06, 0));
  return g;
}
// A tape measure with its tape run out across the floor.
function tapeMeasure() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.12, 0.12, 0.06, 0.025, 3), mat('fabric_mustard'), 0, 0.06, 0));
  g.add(mesh(roundedCylinder(0.03, 0.03, 0.065, 0.008, 12), mat('metal_dark'), 0, 0.06, -0.0325).rotateX(Math.PI / 2));
  const tape = mesh(roundedBox(0.9, 0.004, 0.03, 0.001, 1), mat('fabric_mustard'), 0.52, 0.004, 0);
  g.add(tape);
  g.add(mesh(roundedBox(0.012, 0.03, 0.035, 0.002, 1), mat('metal_dark'), 0.97, 0.015, 0));
  return g;
}
// A pet carrier with a wire door and a handle.
function petCarrier() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.55, 0.36, 0.38, 0.06, 3), mat('pot_cream'), 0, 0.18, 0));
  g.add(mesh(roundedBox(0.56, 0.05, 0.39, 0.02, 2), mat('fabric_teal'), 0, 0.2, 0));
  g.add(mesh(roundedBox(0.24, 0.04, 0.05, 0.015, 2), mat('fabric_teal'), 0, 0.39, 0));
  const door = new THREE.Group();
  door.add(mesh(roundedBox(0.012, 0.24, 0.26, 0.004, 1), mat('metal_dark'), 0, 0, 0));
  for (let i = -2; i <= 2; i++) door.add(mesh(roundedBox(0.016, 0.24, 0.012, 0.003, 1), mat('metal_soft'), 0.004, 0, i * 0.05));
  door.position.set(0.28, 0.18, 0);
  g.add(door);
  // Two eyes looking out.
  for (const z of [-0.035, 0.035]) g.add(mesh(roundedBox(0.01, 0.022, 0.022, 0.005, 1), mat('paper'), 0.27, 0.2, z));
  return g;
}
// A network cable run along the floor from the desk, bitten through, frayed ends and all.
// A thick hazard-yellow cable lying on the floor, chewed through in the middle: a plug on one end,
// frayed wires and a few glowing sparks at the gap, so it reads on the floor from across the room.
const CABLE_R = 0.035;
const sparkGeo = new THREE.OctahedronGeometry(1, 0);   // shared by every spark; never disposed
function cableChewed() {
  const g = new THREE.Group();
  // Lying on the floor: the centre line one radius up.
  const seg = (x0, x1) => { const m = mesh(roundedCylinder(CABLE_R, CABLE_R, x1 - x0, 0.01, 10), mat('fabric_mustard'), x1, CABLE_R, 0); m.rotation.z = Math.PI / 2; return m; };
  g.add(seg(-0.48, -0.08), seg(0.06, 0.55));
  g.add(mesh(roundedBox(0.12, 0.08, 0.1, 0.015, 2), mat('ink'), -0.54, 0.04, 0));
  for (const z of [-0.022, 0.022]) g.add(mesh(roundedBox(0.05, 0.012, 0.012, 0.003, 1), mat('metal_soft'), -0.62, 0.035, z));
  for (const [x, y, z, s] of [[-0.01, 0.07, 0.02, 0.035], [0.03, 0.1, -0.03, 0.025], [-0.04, 0.12, -0.01, 0.02]]) {
    const spark = mesh(sparkGeo, glow('led_amber', 3), x, y, z, { cast: false });
    spark.scale.setScalar(s);
    spark.rotation.set(0.4, 0.6, 0);
    g.add(spark);
  }
  for (const [x, s] of [[-0.08, 1], [0.06, -1]]) {
    for (let i = 0; i < 4; i++) {
      const w = mesh(roundedCylinder(0.006, 0.006, 0.06, 0.002, 4), mat(['fabric_terracotta', 'marker_green', 'role_engineer', 'paper'][i]), x + s * 0.02, CABLE_R, (i - 1.5) * 0.014);
      w.rotation.z = Math.PI / 2 + (i - 1.5) * 0.4 * s;
      g.add(w);
    }
  }
  return g;
}
// The demo-day smoothie: a tall cup with a lid and a straw.
function smoothie() {
  const g = new THREE.Group();
  g.add(mesh(roundedCylinder(0.035, 0.045, 0.14, 0.01, 14), mat('screen_pink'), 0, 0, 0));
  g.add(mesh(roundedCylinder(0.048, 0.048, 0.02, 0.006, 14), mat('paper'), 0, 0.135, 0));
  const straw = mesh(roundedCylinder(0.006, 0.006, 0.12, 0.002, 6), mat('marker_green'), 0.01, 0.14, 0);
  straw.rotation.z = -0.25;
  g.add(straw);
  return g;
}
// A visitor pulls up a spare desk chair beside the desk.
function visitorChair() {
  const m = getModel('chair');
  m.userData.shared = true;
  return m;
}


// Effects on existing furniture: soft rising puffs (smoke, heat) from the item on the anchor tile.
let puffTex = null;
function puffTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  puffTex = new THREE.CanvasTexture(c);
  return puffTex;
}
// The item standing on the anchor tile (or the nearest one of the given kinds), as a world box.
function itemAt(L, anchor, office, kinds = null) {
  const c = tileCenter(L, anchor.x ?? 0, anchor.y ?? 0);
  let best = null, bestD = Infinity;
  for (const e of office.placed?.values() ?? []) {
    if (kinds && !kinds.some((k) => e.itemId.includes(k))) continue;
    const f = footprint(e.itemId, e.rot ?? 0);
    const covers = anchor.x >= e.x && anchor.x < e.x + f.w && anchor.y >= e.y && anchor.y < e.y + f.h;
    const d = covers ? -1 : Math.hypot(e.target.x - c.x, e.target.z - c.z);
    if (d < bestD) { bestD = d; best = e; }
  }
  if (!best || (!kinds && bestD > 0)) return { box: new THREE.Box3(new THREE.Vector3(c.x - 0.3, 0, c.z - 0.3), new THREE.Vector3(c.x + 0.3, 0.6, c.z + 0.3)) };
  return { box: new THREE.Box3().setFromObject(best.obj), entry: best };
}
// n puffs rising `rise` metres from the top of box over `life` seconds, looping, staggered.
// origin: where puffs start (default the top centre of box); drift: extra travel per life (x, z).
function puffs(box, { n = 8, color = P.metal_soft, rise = 1.2, life = 2.4, size = 0.35, opacity = 0.55, spread = 0.2, glow = false, origin = null, drift = [0, 0] } = {}) {
  const g = new THREE.Group();
  const top = origin ?? new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
  const parts = [];
  for (let i = 0; i < n; i++) {
    const m = own(new THREE.SpriteMaterial({ map: puffTexture(), color: new THREE.Color(color), transparent: true, opacity: 0, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending }));
    const sp = new THREE.Sprite(m);
    sp.userData.noAO = true;
    parts.push({ sp, t0: (i / n) * life, dx: Math.sin(i * 2.4) * spread, dz: Math.cos(i * 1.7) * spread });
    g.add(sp);
  }
  let t = 0;
  g.userData.tick = (dt) => {
    t += dt;
    for (const p of parts) {
      const q = ((t + p.t0) % life) / life;
      p.sp.position.set(top.x + (p.dx + drift[0]) * q, top.y + 0.05 + q * rise, top.z + (p.dz + drift[1]) * q);
      p.sp.scale.setScalar(size * (0.5 + q * 1.3));
      p.sp.material.opacity = opacity * Math.min(1, q * 5) * (1 - q);
    }
  };
  g.userData.tick(0);
  g.userData.noPop = true;
  g.userData.noteAt = top.clone();   // a line about it points at what is smoking
  return g;
}
// Something is burning (the toaster, the demo): grey smoke from the item on the anchor tile.
const COFFEE_KINDS = ['espresso'];
function smokePuff(L, anchor, env) {
  // Dark enough to read against the cream walls behind most counters. It comes off the coffee
  // machine nearest the anchor (the espresso item), not whatever tile the anchor names, which is
  // often bare floor.
  return puffs(itemAt(L, anchor, env.office, COFFEE_KINDS).box, { color: P.metal_dark, size: 0.5, opacity: 0.75, rise: 1.4 });
}
// The server rack is running hot: a pulsing orange glow over its front and heat rising off the top.
const OWN_RACK_YAW = Math.PI / 4;   // a staged rack of its own faces the default camera
function rackHot(L, anchor, env) {
  const { box: found, entry } = itemAt(L, anchor, env.office, ['rack']);
  const g = new THREE.Group();
  let box = found;
  if (!entry) {
    // No rack in this office: the staged one brings its own, on clear floor near the anchor, facing
    // the room three-quarters to the camera, and it blocks walking. The effects follow it round.
    const rack = getModel('server_rack');
    rack.userData.shared = true;
    g.add(rack);
    const c = tileCenter(L, anchor.x ?? 0, anchor.y ?? 0);
    g.userData.spotMoment = anchor.prop;
    const q = clearSpot(L, env.office, g, { x: c.x, z: c.z });
    box = new THREE.Box3().setFromObject(rack);
    g.position.set(q.x, 0, q.z);
    g.rotation.y = OWN_RACK_YAW;
    g.userData.blocks = true;
    g.userData.blockPart = rack;
  }
  const heat = puffs(box, { n: 10, color: P.marker_orange, rise: 1.0, life: 1.6, size: 0.6, opacity: 0.9, spread: 0.22, glow: true });
  g.add(heat);
  // Smoke pouring out of the rack's front vents into the room.
  const front = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y + (box.max.y - box.min.y) * 0.4, box.max.z + 0.05);
  // Light grey: dark smoke vanishes against the dark rack behind it.
  const smoke = puffs(box, { n: 14, color: P.metal_soft, rise: 0.6, life: 2.4, size: 0.7, opacity: 1, spread: 0.5, origin: front, drift: [0, 1.4] });
  g.add(smoke);
  const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  // A soft orange wash on the rack's face (racks stand with their backs to a wall).
  const glowMat = own(new THREE.MeshBasicMaterial({ map: puffTexture(), color: new THREE.Color(P.marker_orange), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  const glow = new THREE.Mesh(plane(size.x * 1.3, size.y * 1.1), glowMat);
  glow.position.set(mid.x, mid.y, box.max.z + 0.03);
  glow.userData.noAO = true;
  g.add(glow);
  let t = 0;
  g.userData.tick = (dt) => {
    t += dt;
    heat.userData.tick(dt);
    smoke.userData.tick(dt);
    glowMat.opacity = 0.62 + 0.3 * Math.sin(t * 4);
  };
  g.userData.noPop = true;
  return g;
}


// #339, office classics. The banner: a wide corporate-blue motivational question over the wall.
const companyBanner = () => canvasTex('banner_company', 1024, 256, (ctx, W, H) => {
  ctx.fillStyle = P.role_engineer; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = P.paper; ctx.fillRect(10, 10, W - 20, 6); ctx.fillRect(10, H - 16, W - 20, 6);
  text(ctx, 'IS THIS GOOD FOR', W / 2, 92, 84, P.paper);
  text(ctx, 'THE COMPANY?', W / 2, 184, 84, P.paper);
});
// TPS report cover sheets: a squared-up stack with the memo about them on top.
function coverSheets() {
  const g = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const sh = mesh(roundedBox(0.21, 0.004, 0.28, 0.002, 1), mat('paper'), (i % 2) * 0.004, 0.002 + i * 0.004, (i % 3) * 0.003);
    sh.rotation.y = (i % 2 ? 1 : -1) * 0.02;
    g.add(sh);
  }
  const memo = cardTex('tps', 128, 170, (ctx, W, H) => {
    ctx.fillStyle = P.paper_sheet; ctx.fillRect(0, 0, W, H);
    text(ctx, 'TPS', W / 2, 28, 30, P.ink);
    text(ctx, 'COVER SHEET', W / 2, 56, 15, P.ink);
    ctx.fillStyle = P.metal_soft; for (let i = 0; i < 5; i++) ctx.fillRect(18, 80 + i * 14, 92 - (i % 2) * 20, 5);
    ctx.fillStyle = P.fabric_mustard; ctx.fillRect(W - 40, 8, 32, 32);
  });
  const top = new THREE.Mesh(plane(0.2, 0.27), flatMat(memo));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.027;
  g.add(top);
  return g;
}
// A red stapler, generic: a rounded base, a hinged top and a steel strip.
function stapler() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.06, 0.02, 0.2, 0.008, 2), mat('metal_dark'), 0, 0.01, 0));
  const top = mesh(roundedBox(0.056, 0.035, 0.19, 0.014, 3), mat('alarm_red'), 0, 0.04, -0.004);
  top.rotation.x = -0.05;
  g.add(top);
  g.add(mesh(roundedBox(0.04, 0.006, 0.05, 0.002, 1), mat('metal_soft'), 0, 0.058, -0.08));
  return g;
}
// An office printer: a boxy body, a paper tray, a jammed sheet sticking out, a blinking light and
// a small screen that says PC LOAD LETTER.
const printerScreen = () => cardTex('pcload', 256, 48, (ctx, W, H) => {
  ctx.fillStyle = '#9fc7a1'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = P.ink; ctx.font = '700 26px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('PC LOAD LETTER', W / 2, H / 2);
});
// The same printer on an ordinary day.
const readyScreen = () => cardTex('printer-ready', 256, 48, (ctx, W, H) => {
  ctx.fillStyle = '#9fc7a1'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = P.ink; ctx.font = '700 26px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('READY', W / 2, H / 2);
});
export function y2kPrinterModel() { return printerBody({ jammed: false, screen: readyScreen }); }
// The visitor's chair, for a moment that keeps it after the staged prop has gone.
export function visitorChairModel() { return visitorChair(); }
// The jammed printer with every part a mesh of its own, for moments.js to carry out and take apart.
export function printerPieces() { return printerInParts({ screen: flatMat(printerScreen()), jammed: true }); }
const printerBody = ({ jammed = true, screen = printerScreen } = {}) => printerWhole({ screen: flatMat(screen()), jammed });
const statusLight = (color, x = 0.29) => {
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), own(new THREE.MeshStandardMaterial({ color: new THREE.Color(color), emissive: new THREE.Color(color), emissiveIntensity: 0.3 })));
  light.geometry.userData.own = true;
  light.position.set(x, 0.405, 0.2);
  return light;
};
// The kitchen printer on an ordinary day: its light blinks now and then, and every so often it hums
// through a print job, shivering on the floor.
const IDLE_BLINK_S = 5.5, IDLE_HUM_S = 17, HUM_LEN_S = 1.6;
function printerIdle() {
  const g = new THREE.Group();
  const body = printerBody({ jammed: false, screen: readyScreen });
  g.add(body);
  const light = statusLight(P.marker_green);
  light.scale.setScalar(1.5);
  body.add(light);
  // The sheet a print job pushes out of the slot, hidden between jobs. Built fully out, so the floor
  // the printer keeps clear covers it.
  const sheet = mesh(roundedBox(0.22, 0.004, 0.2, 0.002, 1), mat('paper'), -0.14, 0.305, 0.36);
  sheet.visible = false;
  body.add(sheet);
  let t = 0;
  g.userData.tick = (dt) => {
    t += dt;
    const b = t % IDLE_BLINK_S;
    const h = (t + 6) % IDLE_HUM_S;
    const printing = h < HUM_LEN_S;
    light.material.emissiveIntensity = printing ? (Math.sin(t * 12) > 0 ? 2.6 : 0.6) : b < 0.14 || (b > 0.32 && b < 0.46) ? 2.6 : 0.3;
    const hum = printing ? Math.sin((h / HUM_LEN_S) * Math.PI) : 0;
    body.position.x = hum * Math.sin(t * 90) * 0.01;
    body.rotation.y = hum * Math.sin(t * 70) * 0.02;
    sheet.visible = printing;
    sheet.position.z = 0.2 + Math.min(1, h / HUM_LEN_S) * 0.16;
  };
  return g;
}
// After "Print less": the printer, dead, with a sign taped over it.
const outOfOrderSign = () => cardTex('out-of-order', 256, 160, (ctx, W, H) => {
  ctx.fillStyle = P.paper_sheet; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = P.alarm_red; ctx.fillRect(10, 10, W - 20, H - 20);
  ctx.fillStyle = P.paper_sheet; ctx.font = '900 58px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('OUT OF', W / 2, H * 0.33);
  ctx.fillText('ORDER', W / 2, H * 0.7);
});
function printerOutOfOrder() {
  const g = printerBody({ jammed: false });
  const sign = new THREE.Group();
  const card = new THREE.Mesh(plane(0.56, 0.35), flatMat(outOfOrderSign()));
  card.position.y = 0.175;
  sign.add(card);
  // Tape along its top edge.
  sign.add(mesh(roundedBox(0.2, 0.035, 0.006, 0.002, 1), mat('paper'), 0, 0.345, 0.004));
  sign.position.set(0, 0.405, -0.1);
  sign.rotation.x = -0.2;
  g.add(sign);
  return g;
}
function printerJammed() {
  const g = printerBody();
  const light = statusLight(P.alarm_red);
  g.add(light);
  let t = 0;
  g.userData.tick = (dt) => { t += dt; light.material.emissiveIntensity = Math.sin(t * 7) > 0 ? 2.4 : 0.2; };
  return g;
}
// After "Take it out back": what is left of the printer, its parts round it, and the bat. When the smash
// was seen, moments.js puts what it really left in place of `remains`.
export const printerLeft = (places) => printerRemains({ screen: flatMat(printerScreen()), places });
function printerWrecked() {
  const g = new THREE.Group();
  g.add(g.userData.remains = printerWreck({ screen: flatMat(printerScreen()) }));
  const bat = new THREE.Group();
  bat.add(mesh(roundedCylinder(0.03, 0.05, 0.8, 0.02, 10), mat('wood_light'), 0, 0, 0));
  // Dropped flat on the floor beside it.
  bat.rotation.set(0, 0.5, Math.PI / 2);
  bat.position.set(0.6, 0.05, 0.24);
  g.add(g.userData.bat = bat);
  return g;
}
// The office printer's place: on the floor beside the kitchen (the coffee corner or espresso machine),
// facing the way it faces, its back in line with the kitchen's. Every printer prop but the wreck goes
// there while a kitchen stands, so the everyday printer, the jammed one and the one under the OUT OF
// ORDER sign are the same printer in the same place. Without a kitchen, the anchor tile's floor.
// In the sim's order of preference: the espresso machine, else the water cooler.
const KITCHEN_ORDER = ['espresso', 'water_cooler'];
const kitchenPick = (items) => KITCHEN_ORDER.map((id) => items.find((i) => i.itemId === id)).find(Boolean) ?? null;
const PRINTER_SCALE = 1.2;
// Props that stand in for the everyday printer, and the printer props that swap with each other in place.
const PRINTER_PROPS = new Set(['printer_jammed', 'printer_wrecked', 'printer_out_of_order']);
const KITCHEN_SWAP = new Set(['printer', 'printer_jammed', 'printer_out_of_order']);
// Whether a furniture box reaches into a floor rect (floorRect's padding left out).
const boxHitsRect = (b, r, pad = 0.06) => b.min.x < r.x1 - pad && b.max.x > r.x0 + pad && b.min.z < r.z1 - pad && b.max.z > r.z0 + pad;
const kitchenOf = (office) => kitchenPick([...(office.placed?.values() ?? [])].filter((o) => o.obj));
function byKitchen(build) {
  const fallback = onFloor(build, { x: 1.1, z: 0.2, rot: 0.2, scale: PRINTER_SCALE });
  return (L, anchor, env) => {
    const k = kitchenOf(env.office);
    if (!k) return fallback(L, anchor, env);
    const g = new THREE.Group();
    g.userData.spotMoment = anchor.prop;
    g.userData.blocks = true;
    const item = build();
    item.scale.setScalar(PRINTER_SCALE);
    g.add(item);
    if (item.userData.tick) g.userData.tick = item.userData.tick;
    const at = env.printerAt?.() ?? kitchenSpot(L, env.office, g, k, anchor.prop, env.standing);
    g.rotation.y = at.rot;
    g.position.set(at.x, 0, at.z);
    // Its back is to a wall: the way out into the room, for a moment that moves it (goneAt's out).
    if (at.wall) g.userData.out = [Math.sin(at.rot), Math.cos(at.rot)];
    return g;
  };
}
// Against a wall, nearest the kitchen: clear of furniture and of the floor in front of it (where people
// stand to use it), clear of the props already on the floor (`standing`, their floorRects), off the
// doorway, with open floor in front to reach it. Falls back to the nearest clear floor.
const PRINTER_WALL_GAP = 0.12, FRONT_KEEP = 0.75, REACH = 0.6;
function kitchenSpot(L, office, g, k, moment, standing = []) {
  const nav = office.nav?.();
  g.rotation.y = 0;
  g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g);
  const hw = (b.max.x - b.min.x) / 2, hd = (b.max.z - b.min.z) / 2;
  const kc = new THREE.Box3().setFromObject(k.obj).getCenter(new THREE.Vector3());
  // Each piece of furniture with the floor in front of it that it needs kept clear.
  const furniture = [...(office.placed?.values() ?? [])].filter((o) => o.obj).map((o) => {
    const f = new THREE.Box3().setFromObject(o.obj);
    const r = o.obj.rotation.y, fx = Math.round(Math.sin(r)), fz = Math.round(Math.cos(r));
    const keep = f.clone();
    if (fx > 0) keep.max.x += FRONT_KEEP; else if (fx < 0) keep.min.x -= FRONT_KEEP;
    if (fz > 0) keep.max.z += FRONT_KEEP; else if (fz < 0) keep.min.z -= FRONT_KEEP;
    return keep;
  });
  const W2 = L.W / 2, D2 = L.D / 2;
  // The four walls: the printer's back to the wall, facing into the room.
  const walls = [
    { rot: 0, along: 'x', fixed: -D2 + PRINTER_WALL_GAP + hd, n: [0, 1] },
    { rot: Math.PI / 2, along: 'z', fixed: -W2 + PRINTER_WALL_GAP + hd, n: [1, 0] },
    { rot: Math.PI, along: 'x', fixed: D2 - PRINTER_WALL_GAP - hd, n: [0, -1] },
    { rot: -Math.PI / 2, along: 'z', fixed: W2 - PRINTER_WALL_GAP - hd, n: [-1, 0] },
  ];
  function* candidates() {
    for (const w of walls) {
      const span = (w.along === 'x' ? W2 : D2) - 0.15 - hw;
      for (let s = -span; s <= span + 1e-6; s += 0.2) {
        const x = w.along === 'x' ? s : w.fixed, z = w.along === 'x' ? w.fixed : s;
        const ex = w.along === 'x' ? hw : hd, ez = w.along === 'x' ? hd : hw;
        yield { x, z, rot: w.rot, n: w.n, rect: { x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez } };
      }
    }
  }
  const door = L.doorWorld;
  const checks = {
    door: (q) => !door || Math.hypot(q.x - door.x, q.z - door.z) >= DOOR_CLEAR,
    furniture: (q) => !furniture.some((f) => f.min.x < q.rect.x1 + 0.05 && f.max.x > q.rect.x0 - 0.05 && f.min.z < q.rect.z1 + 0.05 && f.max.z > q.rect.z0 - 0.05),
    props: (q) => !standing.some((r) => r.x0 < q.rect.x1 && r.x1 > q.rect.x0 && r.z0 < q.rect.z1 && r.z1 > q.rect.z0),
    floor: (q) => !nav || !nav.isBlocked(q.x, q.z),
    // Open floor in front, so it can be reached and never closes off a gap.
    reach: (q) => {
      if (!nav) return true;
      const [nx, nz] = q.n, px = -nz, pz = nx;
      for (const d of [hd + 0.25, hd + REACH]) for (const s of [-hw, 0, hw]) if (nav.isBlocked(q.x + nx * d + px * s, q.z + nz * d + pz * s)) return false;
      return true;
    },
  };
  const p = pickSpot(kc, { candidates: candidates(), needs: ['door', 'furniture', 'props', 'floor', 'reach'], checks,
    score: (q) => Math.hypot(q.x - kc.x, q.z - kc.z), debug: spotDebug(office), moment, search: 'kitchenWall' });
  if (p) return { x: p.x, z: p.z, rot: p.rot, wall: true };
  g.rotation.y = k.obj.rotation.y;
  const c = clearSpot(L, office, g, kc);
  return { x: c.x, z: c.z, rot: k.obj.rotation.y };
}
// Left or delivered by the door: inside, its back to the wall the door is in, as near the doorway as the
// furniture allows and never across it. With that wall full, the nearest open floor to the door.
const BESIDE = { door: 0.75, gap: 0.06, step: 0.15, reach: 0.3, max: 6 };
function besideDoor(build, scale = 1) {
  return (L, anchor, env) => {
    const g = new THREE.Group();
    g.userData.spotMoment = anchor.prop;
    const item = build();
    item.scale.setScalar(scale);
    g.add(item);
    g.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(g), d = L.doorWorld, nav = env.office.nav?.();
    const z = L.D / 2 - BESIDE.gap - b.max.z, furniture = [...(env.office.placed?.values() ?? [])].filter((o) => o.obj).map((o) => new THREE.Box3().setFromObject(o.obj));
    const others = [...furniture.map((f) => ({ x0: f.min.x, x1: f.max.x, z0: f.min.z, z1: f.max.z })), ...(env.standing ?? [])];
    function* candidates() {
      for (let off = 0; off <= BESIDE.max; off += BESIDE.step) {
        yield { x: d.x - BESIDE.door - off - b.max.x, z };
        yield { x: d.x + BESIDE.door + off - b.min.x, z };
      }
    }
    const checks = {
      inside: (q) => q.x + b.min.x > -L.W / 2 + BESIDE.gap && q.x + b.max.x < L.W / 2 - BESIDE.gap,
      clear: (q) => !others.some((o) => q.x + b.min.x < o.x1 + 0.05 && q.x + b.max.x > o.x0 - 0.05 && q.z + b.min.z < o.z1 + 0.05 && q.z + b.max.z > o.z0 - 0.05),
      // Open floor in front of it, so it never closes off a gap or a seat.
      reach: (q) => { if (nav) for (let x = b.min.x; x <= b.max.x + 1e-6; x += 0.2) if (nav.isBlocked(q.x + x, q.z + b.min.z - BESIDE.reach)) return false; return true; },
    };
    const p = pickSpot(d, { candidates: candidates(), needs: ['inside', 'clear', 'reach'], checks, debug: spotDebug(env.office), moment: anchor.prop, search: 'besideDoor' })
      ?? clearSpot(L, env.office, g, d);
    g.position.set(p.x, 0, p.z);
    g.userData.blocks = true;
    return g;
  };
}
// A sign for passers-by: on the grass at the Garage's front corner by the drive, its arm out over the lawn,
// so the board shows past the building from every view. The other offices have no ground at their door, so
// there it stands beside the door inside.
const GARAGE_CORNER = { x: 0.5, z: 1.3,rot: Math.PI * 1.25 };   // out from the inner faces of the walls
function outsideSign(build, scale) {
  const indoors = besideDoor(build, scale);
  return (L, anchor, env) => {
    if (env.office.current?.stage !== 0) return indoors(L, anchor, env);
    const g = new THREE.Group(), item = build();
    item.scale.setScalar(scale);
    g.add(item);
    g.position.set(-L.W / 2 - GARAGE_CORNER.x, groundY(0), L.D / 2 + GARAGE_CORNER.z);
    g.rotation.y = GARAGE_CORNER.rot;
    return g;
  };
}
// Inside, a little way in from the door: where the printer was taken to be smashed.
const WRECK_IN = [1.8, 2.2, 2.6, 3];   // metres in from the door the Office Floor wreck may lie
const WRECK_COLUMN_GAP = 2.3;         // and how far it keeps from a column when it can
function byDoor(build, scale = 1, rot = 0.4) {
  return (L, anchor, env) => {
    const g = new THREE.Group();
    g.userData.spotMoment = anchor.prop;
    const item = build();
    item.scale.setScalar(scale);
    g.add(item);
    const d = L.doorWorld;
    {
      // In from the door, clear of the cut-away front wall and away from the columns, so the smash
      // that leaves it shows from either side.
      const cols = (L.blocked ?? []).map(([bx, by]) => ({ x: bx + 0.5 - L.W / 2, z: by + 0.5 - L.D / 2 }));
      const l = Math.hypot(d.x, d.z) || 1, inx = -d.x / l, inz = -d.z / l;
      function* candidates() {
        for (const along of WRECK_IN) for (const side of [0, 1, -1, 2, -2]) {
          yield clearSpot(L, env.office, g, { x: d.x + inx * along - inz * side, z: d.z + inz * along + inx * side });
        }
      }
      const p = pickSpot(d, { candidates: candidates(), minScore: -WRECK_COLUMN_GAP,
        score: (q) => -Math.min(WRECK_COLUMN_GAP, ...cols.map((c) => Math.hypot(c.x - q.x, c.z - q.z))),
        debug: spotDebug(env.office), moment: anchor.prop, search: 'doorColumns',
      });
      g.position.set(p.x, 0, p.z);
      g.userData.blocks = true;
    }
    g.rotation.y = rot;
    return g;
  };
}

// The #228 set: reusable props several decisions stage.

// A printed sheet taped up: a one-star review, a heading, lines of text, a bar chart.
const printout = () => canvasTex('printout', 384, 512, (ctx, W, H) => {
  ctx.fillStyle = P.paper_sheet; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = P.alarm_red; ctx.fillRect(0, 0, W, 60);
  // One big gold star and four grey ones: a one-star review from across the room.
  ctx.font = '700 84px sans-serif'; ctx.textBaseline = 'top';
  ctx.fillStyle = P.gold; ctx.fillText('★', 22, 70);
  ctx.font = '700 52px sans-serif'; ctx.fillStyle = P.metal_soft; ctx.fillText('★★★★', 112, 92);
  for (let i = 0; i < 7; i++) ctx.fillRect(28, 180 + i * 22, W - 56 - (i % 3) * 60, 9);
  const bars = [0.8, 0.55, 0.35, 0.2];
  bars.forEach((b, i) => { ctx.fillStyle = i ? P.metal_soft : P.alarm_red; ctx.fillRect(40 + i * 80, H - 40 - b * 110, 56, b * 110); });
});
// Marker on a whiteboard: boxes, arrows between them, a scribbled heading and a circled word.
// The pivot board: wiped (the board's own writing gone, a smear left over), then "the market has
// spoken" in big marker over a panicked diagram of boxes, arrows and a circled "?!".
const scrawl = () => canvasTex('whiteboard_scrawl', 1024, 640, (ctx, W, H) => {
  ctx.fillStyle = P.plastic_white; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.12; ctx.fillStyle = P.marker_blue;
  for (let i = 0; i < 5; i++) ctx.fillRect(80 + i * 170, 380 + (i % 2) * 60, 150, 24);
  ctx.globalAlpha = 1;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const pen = (col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; };
  ctx.fillStyle = P.marker_blue; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = '800 92px sans-serif';
  ctx.save(); ctx.translate(56, 92); ctx.rotate(-0.035); ctx.fillText('the market', 0, 0); ctx.restore();
  ctx.save(); ctx.translate(96, 200); ctx.rotate(-0.02); ctx.fillText('has spoken', 0, 0); ctx.restore();
  pen(P.marker_blue, 9);
  ctx.beginPath(); ctx.moveTo(96, 262); for (let x = 96; x < 600; x += 30) ctx.lineTo(x + 15, 262 + ((x / 30) % 2 ? -9 : 9)); ctx.stroke();
  pen(P.ink, 8);
  ctx.strokeRect(90, 340, 170, 100); ctx.strokeRect(380, 330, 180, 100); ctx.strokeRect(680, 440, 200, 100);
  pen(P.marker_orange, 8);
  ctx.beginPath(); ctx.moveTo(265, 390); ctx.lineTo(375, 380); ctx.moveTo(355, 364); ctx.lineTo(377, 380); ctx.lineTo(358, 398);
  ctx.moveTo(560, 400); ctx.lineTo(675, 470); ctx.moveTo(652, 470); ctx.lineTo(677, 472); ctx.lineTo(665, 450); ctx.stroke();
  pen(P.ink, 6);
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(115, 368 + i * 24); ctx.lineTo(235 - i * 26, 368 + i * 24); ctx.stroke(); }
  pen(P.alarm_red, 14);
  ctx.beginPath(); ctx.ellipse(850, 170, 110, 90, -0.1, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = P.alarm_red; ctx.font = '900 120px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('?!', 850, 176);
});
// The writing on a back wall, as a wall-mounted whiteboard: a brushed frame, a marker tray, and
// the sheet lit a touch so the white and the ink read like the real board.
function wallBoard(L, anchor, env) {
  const { w, h } = WALL_SCRAWL;
  const g = wallPrint(scrawl, WALL_SCRAWL)(L, anchor, env);
  // A board has no tape.
  for (const c of g.children) if (!c.material?.map) c.visible = false;
  const sheet = g.children.find((c) => c.material?.map);
  if (sheet) { sheet.material.emissive = new THREE.Color(P.plastic_white); sheet.material.emissiveIntensity = 0.18; sheet.material.emissiveMap = sheet.material.map; sheet.position.z = 0.02; }
  g.add(mesh(roundedBox(w + 0.07, h + 0.07, 0.03, 0.012, 2), mat('metal_soft'), 0, 0, 0));
  g.add(mesh(roundedBox(w * 0.5, 0.03, 0.07, 0.01, 1), mat('metal_soft'), 0, -h / 2 - 0.04, 0.04));
  return g;
}
// Written on the board's face (both faces of a free-standing one); on the back wall without a board.
const DEFAULT_CAM = [Math.SQRT1_2, Math.SQRT1_2];   // the default camera's side of the room, as a floor direction
// Without a readable board the writing goes up big on a back wall as a wall-mounted board.
const WALL_SCRAWL = { w: 1.5, h: 0.94, tilt: 0, y: 1.55 };
const BOARD_ROOM = 1.2;      // metres of open floor a written board face needs in front of it to count as facing the room
function whiteboardScrawl(L, anchor, env) {
  const selection = {
    debug: spotDebug(env.office), moment: 'whiteboard_scrawl', search: 'face',
    fallback: () => {
      const obj = wallBoard(L, anchor, env);
      return { x: obj.position.x, y: obj.position.y, z: obj.position.z, yaw: obj.rotation.y, obj };
    },
  };
  const { entry } = itemAt(L, anchor, env.office, ['whiteboard']);
  if (!entry) return pickSpot(null, { ...selection, candidates: [] }).obj;
  const face = new THREE.Box3();
  entry.obj.updateMatrixWorld(true);
  entry.obj.traverse((o) => { if (o.isMesh && /whiteboard/.test(o.material?.name ?? '')) face.expandByObject(o); });
  if (face.isEmpty()) face.setFromObject(entry.obj);
  const r = entry.target.rotY, n = [Math.sin(r), Math.cos(r)];
  const c = face.getCenter(new THREE.Vector3()), size = face.getSize(new THREE.Vector3());
  // A written face has to face the default camera with open room in front of it. A board against
  // the cut-away front wall shows the camera the face that looks at that wall, and the room its back:
  // then the writing goes up on the back wall instead, where everyone reads it.
  const sides = entry.itemId === 'whiteboard_wall' ? [1] : [1, -1];
  const readable = pickSpot(c, {
    ...selection,
    candidates: sides.map((sd) => ({ x: c.x, y: c.y, z: c.z, yaw: r + (sd < 0 ? Math.PI : 0), nx: n[0] * sd, nz: n[1] * sd })),
    needs: ['facesCamera', 'openRoom'],
    checks: {
      facesCamera: ({ nx, nz }) => nx * DEFAULT_CAM[0] + nz * DEFAULT_CAM[1] > 0.2 || 'face points away from camera',
      openRoom: ({ nx, nz }) => {
        const room = Math.min(nx > 0 ? (L.W / 2 - c.x) / nx : nx < 0 ? (-L.W / 2 - c.x) / nx : Infinity, nz > 0 ? (L.D / 2 - c.z) / nz : nz < 0 ? (-L.D / 2 - c.z) / nz : Infinity);
        return room > BOARD_ROOM || 'insufficient room in front of face';
      },
    },
  });
  if (readable.obj) return readable.obj;
  // The face's width across the board, its thickness along the facing.
  const across = Math.abs(n[1]) * size.x + Math.abs(n[0]) * size.z, thick = Math.abs(n[0]) * size.x + Math.abs(n[1]) * size.z;
  const g = new THREE.Group();
  g.position.set(c.x, c.y, c.z);
  g.rotation.y = r;
  const m = own(new THREE.MeshStandardMaterial({ map: scrawl(), roughness: 0.6 }));
  for (const side of sides) {
    // Nearly the whole face, so none of the board's own writing shows round it.
    const pl = new THREE.Mesh(plane(across * 0.94, size.y * 0.9), m);
    // In front of anything already written on the board (the rival note sits 12 mm out).
    // It is in the AO pass, or the contact shadows of what it hides would show through it.
    pl.position.z = side * (thick / 2 + 0.02);
    if (side < 0) pl.rotation.y = Math.PI;
    g.add(pl);
  }
  return g;
}
function mugMesh(scale = 1, color = 'mug') {
  const g = new THREE.Group();
  g.add(mesh(roundedCylinder(0.04 * scale, 0.036 * scale, 0.1 * scale, 0.01 * scale, 14), mat(color), 0, 0, 0));
  g.add(mesh(roundedCylinder(0.034 * scale, 0.034 * scale, 0.004, 0.001, 14), mat('coffee'), 0, 0.09 * scale, 0));
  const handle = mesh(new THREE.TorusGeometry(0.024 * scale, 0.007 * scale, 6, 12), mat(color), 0.045 * scale, 0.05 * scale, 0);
  handle.geometry.userData.own = true;
  g.add(handle);
  return g;
}
// Mugs nobody took back to the kitchen: a row of three on the desk and a leaning tower of three
// more balanced on the middle one, each a different colour, so it reads as many mugs and as a
// tall silhouette from across the room.
function mugPile() {
  const g = new THREE.Group();
  const S = 1.4, w = 0.095 * S, pitch = 0.125;
  ['plastic_white', 'fabric_teal', 'fabric_mustard'].forEach((c, i) => {
    const m = mugMesh(S, c);
    m.position.set((i - 1) * w, 0, (i % 2) * 0.03);
    m.rotation.y = i * 2.1 + 0.4;
    g.add(m);
  });
  ['screen_pink', 'marker_orange', 'plastic_white'].forEach((c, i) => {
    const k = i + 1, m = mugMesh(S, c);
    m.position.set(k * 0.012, k * pitch, 0.03 + k * 0.004);
    m.rotation.set(0, k * 1.7, (k % 2 ? 1 : -1) * 0.05);
    g.add(m);
  });
  return g;
}
// One absurdly big mug: the size of a waste bin, on the floor beside its owner's desk.
function mugBucket() { return mugMesh(5.5, 'fabric_teal'); }
// A wall shelf with a big mug on it, its slogan to the room: SOFTWEAR, the swapped letters in red
// and askew, so the typo reads without reading the word.
// Two lines, SOFT over WEAR, so the whole word sits on the part of the mug the camera sees.
const mugLabel = () => canvasTex('mug_typo2', 256, 256, (ctx, W, H) => {
  ctx.fillStyle = P.plastic_white; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'middle'; ctx.font = '900 92px sans-serif';
  const line = (parts, y) => {
    const widths = parts.map(([t]) => ctx.measureText(t).width);
    let x = (W - widths.reduce((a, b) => a + b, 0)) / 2;
    parts.forEach(([t, col, rot], i) => {
      ctx.save(); ctx.translate(x + widths[i] / 2, y + (rot ? -6 : 0)); ctx.rotate(rot);
      ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(t, 0, 0); ctx.restore();
      x += widths[i];
    });
  };
  line([['SOFT', P.ink, 0]], H * 0.29);
  line([['W', P.ink, 0], ['E', P.alarm_red, -0.25], ['A', P.alarm_red, 0.3], ['R', P.ink, 0]], H * 0.73);
});
// The printed front turns toward the default camera, which looks at the back walls 45 degrees off
// either wall's normal; the handle goes to the side, so the mug still reads as a mug.
function mugShelf(wall) {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.5, 0.03, 0.28, 0.01, 2), mat('wood_honey'), 0, 0, 0.14));
  for (const sx of [-0.19, 0.19]) g.add(mesh(roundedBox(0.025, 0.09, 0.14, 0.006, 1), mat('metal_dark'), sx, -0.06, 0.07));
  const face = wall === 'x' ? -Math.PI / 4 : Math.PI / 4;
  const S = 3.4;
  const m = mugMesh(S, 'plastic_white');
  // Far enough out that the mug's back clears the wall.
  m.position.set(0, 0.015, 0.18);
  // The handle stands out to the side away from the wall's corner, a little behind the slogan and
  // clear of the wall.
  m.rotation.y = wall === 'x' ? face + 0.35 : face + Math.PI - 0.35;
  g.add(m);
  // The slogan on a band wrapped round the mug's front, just proud of its tapered side.
  const y0 = 0.025 * S, y1 = 0.085 * S, rAt = (y) => 0.036 * S + (0.004 * S * y) / (0.1 * S) + 0.003;
  const band = new THREE.Mesh(own(new THREE.CylinderGeometry(rAt(y1), rAt(y0), y1 - y0, 24, 1, true, face - 0.7, 1.4)), flatMat(mugLabel(), 0.6));
  band.position.set(0, 0.015 + (y0 + y1) / 2, 0.18);
  band.userData.noAO = true;
  g.add(band);
  return g;
}
// A 3D thing on the wall at a height, placed along the wall as a print is.
function wallThing(build, { w = 0.5, y = 1.3, scale = 1 } = {}) {
  return (L, anchor, env) => {
    const spot = wallSpot(L, anchor, env.busy, w);
    const g = new THREE.Group();
    g.userData.span = { wall: spot.wall, a: spot.at - w / 2, b: spot.at + w / 2 };
    const onX = spot.wall === 'x';
    g.position.set(onX ? -L.W / 2 + 0.03 : spot.at, y, onX ? spot.at : -L.D / 2 + 0.03);
    if (onX) g.rotation.y = Math.PI / 2;
    const item = build(spot.wall);
    item.scale.setScalar(scale);
    g.add(item);
    return g;
  };
}
// Two cardboard boxes stacked by the door, the top one open with a monitor peeking out.
function movingBoxes() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.55, 0.38, 0.42, 0.02, 2), mat('cardboard'), 0, 0.19, 0));
  const top = mesh(roundedBox(0.48, 0.3, 0.38, 0.02, 2), mat('cardboard'), 0.03, 0.53, 0.01);
  top.rotation.y = 0.12;
  g.add(top);
  for (const [sx, r] of [[-1, 0.9], [1, -0.9]]) {
    const flap = mesh(roundedBox(0.2, 0.012, 0.36, 0.004, 1), mat('cardboard'), 0.03 + sx * 0.33, 0.7, 0.01);
    flap.rotation.set(0, 0.12, r);
    g.add(flap);
  }
  const mon = mesh(roundedBox(0.36, 0.24, 0.03, 0.01, 2), mat('plastic_charcoal'), 0.03, 0.72, -0.02);
  mon.rotation.set(-0.2, 0.12, 0.05);
  g.add(mon);
  g.add(mesh(roundedBox(0.4, 0.004, 0.06, 0.001, 1), mat('paper'), 0, 0.38, 0.21));
  return g;
}
// A would-be mentor's hand-painted sign on a gallows post: INCUBATOR in uneven brush letters.
const incubatorBoard = () => canvasTex('house_sign', 512, 200, (ctx, W, H) => {
  ctx.fillStyle = P.wood_honey; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = P.wood_dark; ctx.lineWidth = 3;
  for (let y = 34; y < H; y += 44) { ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(W * 0.3, y + 6, W * 0.6, y - 5, W, y + 3); ctx.stroke(); }
  ctx.fillStyle = P.paper_sheet; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.font = '900 68px sans-serif';
  // Letter by letter, each a little off, as if painted by someone confident and in a hurry.
  const word = 'INCUBATOR';
  word.split('').forEach((ch, i) => {
    ctx.save();
    ctx.translate(46 + i * 52, H * 0.46 + ((i * 7) % 5 - 2) * 3);
    ctx.rotate(((i * 13) % 7 - 3) * 0.025);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  // A drip under the second I, and the underline that ran out of paint.
  ctx.fillRect(44, H * 0.64, 6, 26);
  ctx.strokeStyle = P.paper_sheet; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(40, H * 0.84); ctx.lineTo(W * 0.62, H * 0.82); ctx.stroke();
});
function houseSign() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.08, 1.35, 0.08, 0.015, 2), mat('wood_dark'), 0, 0.675, 0));
  g.add(mesh(roundedBox(0.7, 0.06, 0.06, 0.012, 2), mat('wood_dark'), 0.32, 1.3, 0));
  const board = new THREE.Group();
  board.position.set(0.36, 1.02, 0);
  board.rotation.z = 0.04;
  board.add(mesh(roundedBox(0.66, 0.28, 0.035, 0.012, 2), mat('wood_honey'), 0, 0, 0));
  for (const sz of [-1, 1]) {
    const face = new THREE.Mesh(plane(0.62, 0.24), flatMat(incubatorBoard(), 0.8));
    face.position.z = sz * 0.019;
    if (sz < 0) face.rotation.y = Math.PI;
    face.userData.noAO = true;
    board.add(face);
  }
  for (const sx of [-0.26, 0.26]) board.add(mesh(roundedBox(0.012, 0.16, 0.012, 0.004, 1), mat('metal_soft'), sx, 0.2, 0));
  g.add(board);
  return g;
}
// The rival's keynote poster: a brushed aluminium cube floating on a gradient, and very little else.
const boxPoster = () => canvasTex('box_poster', 480, 640, (ctx, W, H) => {
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, P.fabric_slate); bg.addColorStop(1, P.ink);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H * 0.42, s = 120;
  const face = (pts, a, b) => {
    const gr = ctx.createLinearGradient(pts[0][0], pts[0][1], pts[2][0], pts[2][1]);
    gr.addColorStop(0, a); gr.addColorStop(1, b);
    ctx.fillStyle = gr; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
  };
  const top = [[cx, cy - s], [cx + s * 0.87, cy - s / 2], [cx, cy], [cx - s * 0.87, cy - s / 2]];
  const left = [[cx - s * 0.87, cy - s / 2], [cx, cy], [cx, cy + s], [cx - s * 0.87, cy + s / 2]];
  const right = [[cx, cy], [cx + s * 0.87, cy - s / 2], [cx + s * 0.87, cy + s / 2], [cx, cy + s]];
  face(top, P.plastic_white, P.metal_soft);
  face(left, P.metal_soft, P.fabric_slate);
  face(right, P.plastic_white, P.metal_soft);
  // A soft glow under it, as if it hovers.
  const glow = ctx.createRadialGradient(cx, cy + s * 1.35, 4, cx, cy + s * 1.35, s);
  glow.addColorStop(0, 'rgba(242,236,225,0.45)'); glow.addColorStop(1, 'rgba(242,236,225,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, cy + s, W, s * 0.8);
  ctx.fillStyle = P.plastic_white; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '300 64px sans-serif'; ctx.fillText('The Box', cx, H * 0.82);
  ctx.font = '400 22px sans-serif'; ctx.globalAlpha = 0.7; ctx.fillText('It is a box.', cx, H * 0.9);
});
// A small brushed aluminium cube left on a desk: the company's own box.
function boxCube() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.13, 0.13, 0.13, 0.018, 3), mat('metal_soft'), 0, 0.065, 0));
  const led = mesh(roundedBox(0.05, 0.006, 0.004, 0.002, 1), glow('led_green', 3), 0, 0.04, 0.066);
  led.userData.noAO = true;
  g.add(led);
  return g;
}
// Pallets of shrink-wrapped oat milk cartons, the kind that fill a lobby: slatted pallets, cartons
// stacked three high, and a glossy wrap round each stack.
const cartonsTex = () => canvasTex('oat_cartons', 256, 256, (ctx, W, H) => {
  ctx.fillStyle = P.plastic_white; ctx.fillRect(0, 0, W, H);
  const cw = W / 3, ch = H / 3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const x = i * cw, y = j * ch;
    ctx.fillStyle = P.fabric_mustard; ctx.fillRect(x + 6, y + ch * 0.5, cw - 12, ch * 0.28);
    ctx.fillStyle = P.fabric_teal; ctx.font = '800 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('OAT', x + cw / 2, y + ch * 0.3);
    ctx.strokeStyle = P.metal_soft; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, cw - 3, ch - 3);
  }
});
let wrapMat = null;
function oatMilk() {
  const g = new THREE.Group();
  wrapMat ??= new THREE.MeshStandardMaterial({ color: new THREE.Color(P.glass), roughness: 0.15, metalness: 0, transparent: true, opacity: 0.28, depthWrite: false });
  for (const [px, pz, rot] of [[-0.44, 0, 0.04], [0.44, 0.06, -0.06]]) {
    const pal = new THREE.Group();
    pal.position.set(px, 0, pz);
    pal.rotation.y = rot;
    for (const sx of [-0.3, 0, 0.3]) pal.add(mesh(roundedBox(0.12, 0.08, 0.6, 0.012, 1), mat('wood_honey'), sx, 0.04, 0));
    for (const sz of [-0.25, 0, 0.25]) pal.add(mesh(roundedBox(0.8, 0.03, 0.1, 0.008, 1), mat('wood_honey'), 0, 0.095, sz));
    const stack = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.66, 0.54), flatMat(cartonsTex(), 0.8));
    stack.geometry.userData.own = true;
    stack.position.y = 0.11 + 0.33;
    stack.castShadow = stack.receiveShadow = true;
    pal.add(stack);
    const wrap = mesh(roundedBox(0.77, 0.69, 0.57, 0.04, 2), wrapMat, 0, 0.11 + 0.345, 0);
    wrap.castShadow = false;
    wrap.userData.noAO = true;
    pal.add(wrap);
    g.add(pal);
  }
  return g;
}
// An oversized novelty cheque: the hackathon prize, to the winner, the amount left blank.
const cheque = () => canvasTex('giant_cheque', 1024, 440, (ctx, W, H) => {
  ctx.fillStyle = '#e9f1e4'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = P.fabric_teal; ctx.lineWidth = 14; ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = P.ink; ctx.textBaseline = 'middle';
  ctx.font = '700 40px sans-serif'; ctx.fillText('PAY TO THE ORDER OF', 60, 110);
  ctx.fillStyle = P.metal_soft; ctx.fillRect(520, 128, 440, 6);
  ctx.fillStyle = P.ink; ctx.font = 'italic 700 56px sans-serif'; ctx.fillText('Winner', 560, 104);
  ctx.fillStyle = P.ink; ctx.font = '800 120px sans-serif'; ctx.fillText('$', 60, 260);
  ctx.strokeStyle = P.fabric_teal; ctx.lineWidth = 8; ctx.strokeRect(160, 200, 420, 110);
  ctx.fillStyle = P.metal_soft; ctx.fillRect(620, 360, 340, 6);
  ctx.strokeStyle = P.ink; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(640, 350);
  for (let x = 640; x < 940; x += 30) ctx.quadraticCurveTo(x + 15, 300 + (x % 60), x + 30, 345);
  ctx.stroke();
});
// An open box of stickers and swag, a folded banner leaning on it.
function swagBox() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.5, 0.26, 0.38, 0.02, 2), mat('cardboard'), 0, 0.13, 0));
  const cols = ['fabric_mustard', 'fabric_teal', 'screen_pink', 'marker_green', 'marker_orange', 'role_engineer'];
  for (let i = 0; i < 12; i++) {
    const st = mesh(roundedBox(0.08, 0.01, 0.08, 0.003, 1), mat(cols[i % cols.length]), -0.18 + (i % 4) * 0.12, 0.26 + (i % 3) * 0.008, -0.12 + Math.floor(i / 4) * 0.12);
    st.rotation.set(((i * 7) % 5 - 2) * 0.08, i * 0.7, 0);
    g.add(st);
  }
  const banner = mesh(roundedBox(0.5, 0.06, 0.2, 0.02, 2), mat('fabric_teal'), 0.26, 0.24, 0.02);
  banner.rotation.set(0, 0, 1.25);
  g.add(banner);
  return g;
}
// A French press on a small round stand.
function frenchPress() {
  const g = new THREE.Group();
  g.add(mesh(roundedCylinder(0.2, 0.2, 0.03, 0.01, 20), mat('wood_honey'), 0, 0.62, 0));
  g.add(mesh(roundedCylinder(0.025, 0.035, 0.6, 0.008, 10), mat('metal_dark'), 0, 0.02, 0));
  g.add(mesh(roundedCylinder(0.15, 0.15, 0.02, 0.008, 16), mat('metal_dark'), 0, 0, 0));
  const top = 0.65;
  const glass = mesh(roundedCylinder(0.065, 0.065, 0.2, 0.01, 18), mat('glass'), 0, top, 0);
  g.add(glass);
  g.add(mesh(roundedCylinder(0.058, 0.058, 0.12, 0.005, 16), mat('coffee'), 0, top + 0.01, 0));
  g.add(mesh(roundedCylinder(0.07, 0.07, 0.025, 0.008, 18), mat('metal_soft'), 0, top + 0.2, 0));
  g.add(mesh(roundedCylinder(0.008, 0.008, 0.08, 0.003, 8), mat('metal_soft'), 0, top + 0.22, 0));
  g.add(mesh(roundedCylinder(0.02, 0.02, 0.018, 0.006, 10), mat('plastic_charcoal'), 0, top + 0.3, 0));
  const handle = mesh(roundedBox(0.02, 0.14, 0.03, 0.008, 2), mat('plastic_charcoal'), 0.085, top + 0.08, 0);
  g.add(handle);
  return g;
}

// #547, the Incident Room pack: the ops corner turned war room. The ransomware skull, printed and
// framed with what was paid for it, hangs on the wall nearest the NOC, monitoring wall or rack;
// on clear floor beside it, a camp cot with a crumpled blanket and a tower of pizza boxes.
const OPS_KINDS = ['noc', 'monitoring_wall', 'server_rack'];
function opsItem(placed) {
  for (const k of OPS_KINDS) { const e = placed.find((p) => p.itemId === k); if (e) return e; }
  return null;
}
const warSkull = () => canvasTex('war_skull', 384, 480, (ctx, W, H) => {
  ctx.fillStyle = '#12090c'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = P.alarm_red; ctx.lineWidth = 10; ctx.strokeRect(16, 16, W - 32, H - 32);
  const cx = W / 2, cy = 186;
  ctx.fillStyle = '#e8e2d4';
  ctx.beginPath(); ctx.arc(cx, cy, 94, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx - 56, cy + 58, 112, 62);
  ctx.fillStyle = '#12090c';
  for (const dx of [-38, 38]) { ctx.beginPath(); ctx.arc(cx + dx, cy - 4, 26, 0, Math.PI * 2); ctx.fill(); }
  ctx.beginPath(); ctx.moveTo(cx, cy + 28); ctx.lineTo(cx - 14, cy + 54); ctx.lineTo(cx + 14, cy + 54); ctx.fill();
  for (let i = -2; i <= 2; i++) ctx.fillRect(cx + i * 22 - 3, cy + 86, 6, 34);
  text(ctx, 'PAY UP', cx, 356, 56, P.alarm_red, 900);
  // In marker over the demand: what the company paid.
  ctx.save(); ctx.translate(cx, 420); ctx.rotate(-0.08);
  text(ctx, 'PAID: $0', 0, 0, 50, P.marker_green, 700);
  ctx.restore();
});
function warCot() {
  const g = new THREE.Group();
  const L = 1.8, Wd = 0.66, H = 0.38;
  for (const sz of [-1, 1]) {
    const rail = mesh(roundedCylinder(0.018, 0.018, L, 0.005, 8), mat('metal_soft'), L / 2, H, sz * Wd / 2);
    rail.rotation.z = Math.PI / 2;
    g.add(rail);
  }
  // Crossed legs at each end and the middle.
  for (const x of [-L / 2 + 0.08, 0, L / 2 - 0.08]) for (const s of [-1, 1]) {
    const leg = mesh(roundedCylinder(0.014, 0.014, Math.hypot(H, Wd) * 0.98, 0.004, 6), mat('metal_soft'), x, 0, -s * Wd / 2);
    leg.rotation.x = s * Math.atan2(Wd, H);
    g.add(leg);
  }
  g.add(mesh(roundedBox(L - 0.04, 0.03, Wd - 0.02, 0.01, 2), mat('fabric_sage'), 0, H + 0.01, 0));
  g.add(mesh(roundedBox(0.36, 0.09, 0.46, 0.04, 3), mat('paper'), -L / 2 + 0.26, H + 0.07, 0));
  const blanket = mesh(roundedBox(0.95, 0.08, Wd - 0.02, 0.04, 3), mat('fabric_teal'), 0.28, H + 0.06, 0);
  blanket.rotation.y = 0.08;
  g.add(blanket);
  g.add(mesh(roundedBox(0.4, 0.07, 0.3, 0.03, 3), mat('fabric_teal'), -0.12, H + 0.09, 0.12));
  return g;
}
function pizzaTower(n = 8) {
  const g = new THREE.Group();
  const lid = cardTex('pizza', 128, 128, (ctx, W, H) => {
    ctx.fillStyle = P.wood_light; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = P.fabric_terracotta; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(W / 2, H / 2, 38, 0, Math.PI * 2); ctx.stroke();
    text(ctx, 'PIZZA', W / 2, H / 2, 24, P.fabric_terracotta);
  });
  for (let i = 0; i < n; i++) {
    const box = new THREE.Group();
    box.add(mesh(roundedBox(0.42, 0.05, 0.42, 0.008, 1), mat('wood_light'), 0, 0.025, 0));
    const top = new THREE.Mesh(plane(0.4, 0.4), flatMat(lid));
    top.rotation.x = -Math.PI / 2; top.position.y = 0.051;
    box.add(top);
    box.position.set(Math.sin(i * 2.3) * 0.025, i * 0.052, Math.cos(i * 1.7) * 0.025);
    box.rotation.y = Math.sin(i * 1.3) * 0.18;
    g.add(box);
  }
  return g;
}
function warCorner(L, anchor, env) {
  const { box } = itemAt(L, anchor, env.office, OPS_KINDS);
  const mid = box.getCenter(new THREE.Vector3());
  const g = new THREE.Group();
  const cot = warCot();
  const tower = pizzaTower();
  tower.position.set(1.18, 0, -0.06);
  g.add(cot, tower);
  g.userData.spotMoment = 'war_corner';
  // Long side along whichever axis finds clear floor nearer the ops corner.
  let best = null;
  for (const rot of [0, Math.PI / 2]) {
    g.rotation.y = rot;
    const q = clearSpot(L, env.office, g, { x: mid.x, z: mid.z });
    if (q.x === mid.x && q.z === mid.z) continue;
    const d = Math.hypot(q.x - mid.x, q.z - mid.z);
    if (d < 4 && (!best || d < best.d)) best = { ...q, rot, d };
  }
  if (!best) return null;
  g.rotation.y = best.rot;
  g.position.set(best.x, 0, best.z);
  g.traverse((c) => { if (c.isMesh) c.castShadow = true; });
  g.userData.blocks = true;
  g.userData.repick = true;
  return g;
}

const BUILDERS = {
  war_skull: wallPrint(warSkull, { w: 0.6, h: 0.75, tilt: 0, y: 1.5, frame: true }),
  war_corner: warCorner,
  picture_pingpong: wallPrint(pingPongPicture(false)),
  picture_pingpong_ball: wallPrint(pingPongPicture(true)),
  brochure: wallPrint(brochure),
  photo_lake: wallPrint(photoLake),
  invoice: wallPrint(invoice, { w: 0.7, h: 0.93 }),
  old_sign: wallPrint(oldSign, { w: 1.4, h: 0.7, tilt: 0.02, y: 1.55 }),
  sign_rival_copied: wallPrint(rivalCopied),
  envelope: atDesk(envelope(false), FLAT),
  envelope_thick: atDesk(envelope(true), FLAT),
  binder: atDesk(binder, { x: -0.62, z: -0.42, rot: 0, scale: 1.2 }),
  gift_cards: atDesk(giftCards, { ...FLAT, scale: 1.6, x: 0.4, z: -0.35, rot: 0.1, group: true }),
  sticky_notes: atDesk(stickyNotes, { x: 0.38, z: -0.3, rot: 0.1 }),
  photos_laminated: atDesk(photosLaminated, FLAT),
  smoothie: atDesk(smoothie, { x: 0.45, z: -0.25, rot: 0, group: true }),
  pizza_boxes: atDesk(pizzaBoxes, { x: 0.5, z: -0.38, rot: 0.06, scale: 1.0, overhang: 0.1, group: true }),
  curtain: onFloor(curtain, { x: 1.4, z: -0.3, rot: Math.PI / 2 }),
  sledgehammer: onFloor(sledgehammer, { scale: 1.3 }),
  tape_measure: onFloor(tapeMeasure, { x: 0.9, z: 0.35, rot: 0.4, scale: 1.4 }),
  pet_carrier: besideDoor(petCarrier, 1.2),
  cable_chewed: onFloor(cableChewed, { x: 0.95, z: 0.25, rot: 0.6, scale: 1.4 }),
  visitor_chair: onFloor(visitorChair, { x: 0.95, z: 0.15, rot: Math.PI + 0.7 }),
  smoke_puff: smokePuff,
  rack_hot: rackHot,
  // A banner hangs high, across the top of the wall, over the posters.
  banner_company: wallPrint(companyBanner, { w: 2.0, h: 0.46, tilt: 0.01, y: (L) => L.wallH - 0.3 }),
  cover_sheets: atDesk(coverSheets, FLAT),
  stapler: atDesk(stapler, { x: 0.45, z: -0.35, rot: -0.3, scale: 1.8 }),
  printer: byKitchen(printerIdle),
  y2k_printer: onFloor(y2kPrinterModel, { x: 1.1, z: 0.2, rot: 0.2, scale: PRINTER_SCALE }),
  printer_jammed: byKitchen(printerJammed),
  printer_out_of_order: byKitchen(printerOutOfOrder),
  printer_wrecked: byDoor(printerWrecked, 1.2, 0),
  printout: wallPrint(printout, { w: 0.72, h: 0.96, tilt: -0.04 }),
  whiteboard_scrawl: whiteboardScrawl,
  mug_pile: atDesk(mugPile, { x: 0.2, z: -0.25, rot: 0.3, scale: 1.1, sprawl: true }),
  mug_bucket: onFloor(mugBucket, { x: 0.95, z: 0.05, rot: -0.4 }),
  mug_typo: wallThing(mugShelf, { w: 1.0, y: 1.15, scale: 1.8 }),
  moving_boxes: onFloor(movingBoxes, { x: 0.9, z: 0.2, rot: 0.3, scale: 1.1 }),
  house_sign: outsideSign(houseSign, 1.3),
  box_poster: wallPrint(boxPoster, { w: 0.84, h: 1.12, tilt: 0, y: 1.55 }),
  box_cube: atDesk(boxCube, { x: FLAT.x, z: FLAT.z, rot: 0.5, scale: 1.8 }),
  oat_milk: besideDoor(oatMilk),
  giant_cheque: wallPrint(cheque, { w: 1.6, h: 0.69, tilt: 0.02, y: 1.5 }),
  swag_box: onFloor(swagBox, { x: 0.9, z: 0.25, rot: -0.3, scale: 1.25 }),
  french_press: onFloor(frenchPress, { x: 0.9, z: 0.2, rot: 0.2, scale: 1.3 }),
};
