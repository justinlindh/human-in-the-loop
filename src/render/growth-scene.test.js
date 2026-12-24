import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Promotions, career paths and legends on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'floor', quality: 'medium', width: 1280, height: 720, transform: (file, src) => (file.endsWith('/render/sync.js') ? src.replace('const recs = new Map();', 'const recs = globalThis.__recs = new Map();')
    : file.endsWith('/render/growth-scene.js') ? src.replace('keys: keys(kind', 'keys: globalThis.__keys = keys(kind') : src) });
  const S = made ?? state, G = R.growthScenes, out = {};
  let heard = [], t = 0;
  window.addEventListener('hitl:growthCard', ({ detail: d }) => heard.push({ t, what: d.phase + (d.i ?? ''), kind: d.kind, size: d.size, who: d.lead?.staffId, path: d.lead?.pathId, pay: d.lead?.salary, others: d.others?.map((o) => o.staffId), ids: d.ids }));
  const tell = (name, detail = {}) => window.dispatchEvent(new CustomEvent(name, { detail }));
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); t = +(t + 1 / 30).toFixed(3); note?.(); } };
  const later = (seconds) => R.swoop.step(0, seconds);   // play that only the camera's limits see
  const take = () => { const was = heard; heard = []; t = 0; return was; };
  const person = (id) => S.staff.find((p) => p.id === id);
  run(4);
  const seated = S.staff.map((p) => p.id).filter((id) => R.walkOf(id)?.anim === 'typing');
  const [a, b, c] = seated;
  out.seated = seated.length;
  for (const p of S.staff) { p.path = null; p.legend = false; p.seniority = 'mid'; }
  run(1);

  // Promoted: a small card beside them, and what else the office would have shown for it stays away.
  const promoted = (id) => ({ type: 'promoted', staffId: id, seniority: 'senior', salary: { from: 2000, to: 2600 } });
  person(a).seniority = 'senior';
  take();
  R.handleEvents([promoted(a), { type: 'levelUp', staffId: a, level: 10, gains: {} }], S);
  run(1);
  person(b).seniority = 'senior';
  R.handleEvents([promoted(b)], S);
  run(5);
  out.promotion = take();
  out.clockRan = !R.spotlight();

  // The menu is still counted as open while its closing tells of the pick, and two picks come at once.
  run(3);
  person(a).path = 'tech_lead'; person(b).path = 'ux_lead';
  R.sync(S);
  take();
  R.setMenuOpen(true);
  tell('hitl:pathPicked', { staffId: a, pathId: 'tech_lead' });
  tell('hitl:pathPicked', { staffId: b, pathId: 'ux_lead' });
  tell('hitl:stopOver');
  R.setMenuOpen(false);
  out.held = !!R.spotlight()?.holds;
  out.playing = G.debug;
  const plates = () => { let n = 0; R.scene.traverse((o) => { if (o.name === 'nameplate') n++; }); return n; };
  const hands = [];
  run(9, () => { const g = G.debug; if (g) hands.push([g.t, plates(), g.placed]); });
  out.path = take();
  out.inHand = hands.filter(([, n, placed]) => n === 1 && !placed).length;
  out.leftOver = hands.filter(([, n, placed]) => n && placed).length;
  out.after = { a: R.walkOf(a).anim, scene: G.debug, plates: plates() };

  // A new legend: no halo until the scene, which comes with the next stop, a minute after the last.
  run(8);
  take();
  const lit = (id) => { let on = false; globalThis.__recs.get(id).char.root.traverse((o) => { if (o.geometry?.type === 'TorusGeometry' && Math.abs(o.geometry.parameters.radius - 0.14) < 1e-6 && o.visible) on = true; }); return on; };
  person(c).legend = true;
  person(c).growth = [...(person(c).growth ?? []), { week: S.week, kind: 'legend', detail: {} }];
  R.handleEvents([{ type: 'celebrate', staffId: c }], S);
  run(2);
  out.legendDue = take();
  tell('hitl:stopOver');
  out.tooSoon = G.debug;
  later(60);
  out.dark = !lit(c);
  tell('hitl:stopOver');
  let first = null;
  run(10, () => { if (first === null && lit(c)) first = G.debug?.t ?? -1; });
  out.halo = first;
  out.stillLit = lit(c);
  out.legend = take();

  // Pressed away: the result at once. And one no stop ever comes for: the small card.
  later(60);
  const d = seated.find((id) => id !== b && !person(id).path && R.walkOf(id).anim === 'typing');
  person(d).path = 'architect'; person(d).seniority = 'senior';
  R.sync(S);
  tell('hitl:pathPicked', { staffId: d, pathId: 'architect' });
  out.cutPlaying = G.debug?.size;
  run(1.5);
  R.endSpotlight();
  run(2);
  out.cut = take();
  out.cutPlates = plates();
  person(b).legend = true;
  R.sync(S);
  run(119);
  out.waiting = take().length;
  run(8);
  out.late = take();

  // With a water cooler right where the camera would stand for one of them, and nobody's raise known.
  S.office.placed = [...S.office.placed, { id: 'cooler', itemId: 'water_cooler', level: 1, x: 3, y: 8, rot: 0 }];
  for (const p of S.staff) { p.path = null; p.legend = false; p.seniority = 'senior'; }
  run(5);
  out.covered = {};
  for (const id of seated) {
    for (let i = 0; i < 40 && R.walkOf(id).anim !== 'typing'; i++) run(1);
    later(600);
    take();
    person(id).path = 'ux_lead';
    R.sync(S);
    tell('hitl:pathPicked', { staffId: id, pathId: 'ux_lead' });
    if (G.debug) out.covered[id] = G.debug.cover;
    if (G.debug && id !== a && id !== b && !out.noRaise) { run(9); out.noRaise = take(); }
    R.endSpotlight();
    run(1);
    person(id).path = null;
    run(2);
  }

  // How squarely the camera sees the plate on the desk from where it stops, with the office seen from behind
  // the desks: most plates are close to the camera and off to one side there.
  const turnView = () => { for (let k = 0; k < 2; k++) { R.rotateView(1); for (let i = 0; i < 180; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } } };
  S.office.placed = S.office.placed.filter((q) => q.id !== 'cooler');
  turnView();
  out.aside = {};
  for (const id of seated) {
    for (let i = 0; i < 40 && R.walkOf(id).anim !== 'typing'; i++) run(1);
    later(600);
    person(id).path = 'ux_lead';
    R.sync(S);
    tell('hitl:pathPicked', { staffId: id, pathId: 'ux_lead' });
    if (G.debug?.size === 'full') {
      const { position: p, rotation: { y: turn } } = R.office.current.desks.find((d) => d.id === globalThis.__recs.get(id).seat).obj;
      const [cx, , cz] = globalThis.__keys.at(-2).pos, dx = cx - (p.x - Math.sin(turn) * 0.45), dz = cz - (p.z - Math.cos(turn) * 0.45);
      out.aside[id] = +(Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn)) / Math.hypot(dx, dz)).toFixed(2);
    }
    R.endSpotlight();
    person(id).path = null;
    run(2);
  }
  turnView();

  // The camera flies in over the top of a column: how solid the nearest is on the way, and while it stays.
  // Somebody walking by their desk would be in the picture, so it waits for a quiet moment.
  out.columns = { passing: 1, staying: 1, near: 9 };
  const passing = () => S.staff.some((p) => R.walkOf(p.id)?.path?.length);
  for (let i = 0; i < 60 && (R.walkOf(a).anim !== 'typing' || passing()); i++) run(1);
  later(600);
  person(a).path = 'ux_lead';
  R.sync(S);
  tell('hitl:pathPicked', { staffId: a, pathId: 'ux_lead' });
  out.flown = G.debug?.size;
  for (let i = 0; i < 300 && G.debug; i++) {
    clock.tick(); R.sync(S); R.render(1 / 30, { draw: false });
    const g = G.debug, { x, y, z } = R.swoop.camera.position;
    if (!g || !R.swoop.active) break;
    for (const c of R.office.current.columns) {
      const gap = Math.hypot(x - c.x, Math.max(0, y - c.h), z - c.z);
      if (gap < out.columns.near) { out.columns.near = gap; out.columns.passing = c.fade; }
      if (g.t > g.beats.stats[0] && g.t < g.beats.close) out.columns.staying = Math.min(out.columns.staying, c.fade);
    }
  }
  R.endSpotlight();
  person(a).path = null;
  run(3);
  S.office.placed = [...S.office.placed, { id: 'cooler', itemId: 'water_cooler', level: 1, x: 3, y: 8, rot: 0 }];

  // With the cooler by the way in to someone's desk, where the easiest clear view has their plate edge-on.
  S.office.placed = S.office.placed.map((q) => (q.id === 'cooler' ? { ...q, x: 12, y: 4 } : q));
  run(5);
  for (let i = 0; i < 40 && R.walkOf('s6').anim !== 'typing'; i++) run(1);
  later(600);
  person('s6').path = 'ux_lead';
  R.sync(S);
  tell('hitl:pathPicked', { staffId: 's6', pathId: 'ux_lead' });
  out.beside = G.debug && { square: G.debug.square, cover: G.debug.cover };
  R.endSpotlight();
  run(3);

  // Picked while still sliding onto the chair.
  for (let i = 0; i < 40 && R.walkOf('s6').anim !== 'typing'; i++) run(1);
  later(600);
  const slider = globalThis.__recs.get('s6');
  slider.pos.z += 0.3;
  tell('hitl:pathPicked', { staffId: 's6', pathId: 'ux_lead' });
  out.sliding = G.asked;
  slider.pos.z -= 0.3;
  G.reset();

  // Walled in by coolers, nobody can be filmed: the small card tells of the pick.
  S.office.placed = S.office.placed.filter((q) => q.id !== 'cooler');
  const at6 = R.walkOf('s6').at, L6 = R.office.current.L;
  const wall = [];
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) === 2) wall.push({ id: 'wall' + wall.length, itemId: 'water_cooler', level: 1, x: Math.floor(at6.x + L6.W / 2) + dx, y: Math.floor(at6.z + L6.D / 2) + dz, rot: 0 });
  }
  S.office.placed = [...S.office.placed, ...wall];
  person('s6').path = null;
  run(5);
  for (let i = 0; i < 40 && R.walkOf('s6').anim !== 'typing'; i++) run(1);
  later(600);
  take();
  person('s6').path = 'ux_lead';
  R.sync(S);
  tell('hitl:pathPicked', { staffId: 's6', pathId: 'ux_lead' });
  out.asked = G.asked;
  run(8);
  out.placeless = take();

  // A new legend whose job is away from their desk, in the middle of a standup.
  const e = S.staff.map((p) => p.id).find((id) => ![a, b, c, d, 's6'].includes(id) && R.walkOf(id).anim === 'typing');
  const job = person(e).assignment, lines = S.staff.map((p) => ({ staffId: p.id, text: 'Today I look at a thing.' }));
  // A week back counts as a loaded game, so this standup is held in person however recent the last one was.
  const present = (l) => person(l.staffId) && person(l.staffId).mood !== 'away';
  const standup = () => { S.week -= 1; R.handleEvents([{ type: 'standup', mode: 'daily', lines: lines.filter(present) }], S); };
  const meeting = () => S.staff.filter((p) => R.walkOf(p.id)?.temp?.standup).map((p) => p.id);
  person(e).assignment = { type: 'oversight' };
  run(20);
  out.awayFrom = R.walkOf(e).anim;
  standup();
  run(6);
  out.met = meeting().includes(e);
  person(e).legend = true;
  person(e).growth = [...(person(e).growth ?? []), { week: S.week, kind: 'legend', detail: {} }];
  R.handleEvents([{ type: 'celebrate', staffId: e }], S);
  run(30);
  out.backAt = R.walkOf(e).anim;
  // Nobody even gets up for the next one.
  standup();
  out.metAgain = meeting().length;
  run(3);
  later(600);
  tell('hitl:stopOver');
  out.fromDesk = G.debug && { id: G.debug.id === e, size: G.debug.size };
  run(9);
  person(e).assignment = job;
  run(20);
  take();

  // One who goes off sick while waiting, and is back before two minutes are up. Then one who leaves for good.
  const others = () => S.staff.map((p) => p.id).filter((id) => ![a, b, c, d, e, 's6'].includes(id) && R.walkOf(id).anim === 'typing');
  for (let i = 0; i < 40 && others().length < 2; i++) run(1);
  const [f, g] = others();
  const crown = (id) => {
    person(id).legend = true;
    person(id).growth = [...(person(id).growth ?? []), { week: S.week, kind: 'legend', detail: {} }];
    R.handleEvents([{ type: 'celebrate', staffId: id }], S);
  };
  const mood = person(f).mood;
  crown(f);
  run(2);
  out.waitsFor = G.wanted;
  person(f).mood = 'away';
  run(2);
  standup();
  out.metWithout = { people: meeting().length, them: meeting().includes(f) };
  for (let i = 0; i < 60 && meeting().length; i++) run(1);
  person(f).mood = mood;
  for (let i = 0; i < 30 && R.walkOf(f).anim !== 'typing'; i++) run(1);
  out.waitsAgain = G.wanted;
  later(600);
  tell('hitl:stopOver');
  out.whenBack = G.debug && { id: G.debug.id === f, size: G.debug.size };
  run(12);
  crown(g);
  run(2);
  S.staff = S.staff.filter((p) => p.id !== g);
  run(1);
  standup();
  out.metAfter = meeting().length;
  for (let i = 0; i < 60 && meeting().length; i++) run(1);
  take();

  // Camera scenes switched off: the event comes seconds after the growth entry, and there is still one card.
  tell('hitl:cameraSettings', { swoops: false });
  person(a).legend = true;
  person(a).growth = [...(person(a).growth ?? []), { week: S.week, kind: 'legend', detail: {} }];
  run(6);
  R.handleEvents([{ type: 'celebrate', staffId: a }], S);
  run(8);
  out.once = take();
  tell('hitl:cameraSettings', {});
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('OUT'));
  if (!line) throw new Error(r.stderr.slice(-1500));
  out = JSON.parse(line.slice(3));
}, 240000);
const whats = (list) => list.map((h) => h.what);

describe('a promotion to senior', () => {
  it('has a small card with the pay, while play goes on', () => {
    expect(out.promotion[0]).toMatchObject({ what: 'due', t: 0 });
    expect(out.promotion.find((h) => h.what === 'open')).toMatchObject({ kind: 'promotion', size: 'small', pay: { from: 2000, to: 2600 }, others: [] });
    expect(out.clockRan).toBe(true);
  });
  it('shares it with another one a moment later', () => {
    const opens = out.promotion.filter((h) => h.what === 'open');
    expect(opens).toHaveLength(2);
    expect(opens[1].who).toBe(opens[0].who);
    expect(opens[1].others).toHaveLength(1);
    expect(whats(out.promotion).filter((w) => w === 'close')).toHaveLength(1);
  });
});

describe('a career path picked in a menu', () => {
  it('takes the clock before the menu lets go of it', () => {
    expect(out.held).toBe(true);
    expect(out.playing).toMatchObject({ kind: 'path', size: 'full' });
  });
  it('plays for the first of two picks only, every beat once', () => {
    expect(whats(out.path)).toEqual(['open', 'stat0', 'stat1', 'means', 'close']);
    expect(out.path[0]).toMatchObject({ kind: 'path', size: 'full', path: 'tech_lead', pay: { from: 2000, to: 2600 } });
  });
  it('puts one plate from their hands onto the desk, and leaves them at work', () => {
    expect(out.inHand).toBeGreaterThan(30);
    expect(out.leftOver).toBe(0);
    expect(out.after).toMatchObject({ scene: null, plates: 0 });
  });
  it('ends with the result at once when the player presses something', () => {
    expect(out.cutPlaying).toBe('full');
    expect(whats(out.cut)).toEqual(['open', 'skip']);
    expect(out.cutPlates).toBe(0);
  });
  it('is never filmed from behind a water cooler', () => {
    expect(out.covered.s1).toBeDefined();
    for (const share of Object.values(out.covered)) expect(share).toBeLessThanOrEqual(0.2);
  });
  it('stops where a plate off to one side is not edge-on', () => {
    expect(Object.keys(out.aside).length).toBeGreaterThan(1);
    for (const square of Object.values(out.aside)) expect(square).toBeGreaterThan(0.4);
  });
  it('clears a column away only while the camera flies close by it', () => {
    expect(out.flown).toBe('full');
    expect(out.columns.near).toBeLessThan(1.2);
    expect(out.columns.passing).toBeLessThan(0.05);
    expect(out.columns.staying).toBe(1);
  });
  it('sees the plate on the desk from a side it can be read from', () => {
    expect(out.beside.square).toBeGreaterThan(0.4);
    expect(out.beside.cover).toBeLessThanOrEqual(0.2);
  });
  it('has the small card when there is no place to film them from', () => {
    expect(out.asked).toMatchObject({ size: 'full', played: false });
    expect(out.placeless.filter((h) => h.what === 'open')).toHaveLength(1);
    expect(out.placeless.find((h) => h.what === 'open')).toMatchObject({ kind: 'path', size: 'small', who: 's6', path: 'ux_lead' });
  });
  it('is not filmed while they are still sliding onto their chair', () => {
    expect(out.sliding).toMatchObject({ size: 'full', played: false });
  });
  it('has one number for someone whose raise is not known', () => {
    expect(whats(out.noRaise)).toEqual(['open', 'stat0', 'means', 'close']);
  });
});

describe('a new legend', () => {
  it('waits, without a halo, for a stop a minute after the last scene', () => {
    expect(whats(out.legendDue)).toEqual(['due']);
    expect(out.tooSoon).toBe(null);
    expect(out.dark).toBe(true);
  });
  it('lights up after the held breath, before the card opens', () => {
    expect(out.halo).toBeGreaterThan(3.4);
    expect(out.halo).toBeLessThan(3.6);
    expect(whats(out.legend)).toEqual(['open', 'means', 'close']);
    expect(out.legend[0]).toMatchObject({ kind: 'legend', size: 'full' });
    expect(out.stillLit).toBe(true);
  });
  it('waits at their desk, wherever their job is, and a standup gives way to it', () => {
    expect(out.awayFrom).toBe('idle');
    expect(out.met).toBe(true);
    expect(out.backAt).toBe('typing');
    expect(out.metAgain).toBe(0);
    expect(out.fromDesk).toEqual({ id: true, size: 'full' });
  });
  it('holds up no standup while they are off sick, and has the scene once they are back', () => {
    expect(out.waitsFor).toBe(true);
    expect(out.metWithout.people).toBeGreaterThan(1);
    expect(out.metWithout.them).toBe(false);
    expect(out.waitsAgain).toBe(true);
    expect(out.whenBack).toEqual({ id: true, size: 'full' });
  });
  it('holds up no standup once they have left the company', () => {
    expect(out.metAfter).toBeGreaterThan(1);
  });
  it('has one small card with camera scenes off, though it is told of twice', () => {
    expect(out.once.filter((h) => h.what === 'open')).toHaveLength(1);
    expect(out.once.find((h) => h.what === 'open')).toMatchObject({ kind: 'legend', size: 'small' });
  });
  it('gets the small card when no stop comes for two minutes', () => {
    expect(out.waiting).toBe(0);
    expect(out.late.find((h) => h.what === 'open')).toMatchObject({ kind: 'legend', size: 'small' });
  });
});
