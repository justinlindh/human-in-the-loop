import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Someone sent on a course through the real game rules, from the wave to the last number, on the
// studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const transform = (file, src) => (file.endsWith('/render/sync.js') ? src.replace('const recs = new Map();', 'const recs = globalThis.__recs = new Map();') : src);
  const { createGame, dispatch, tick } = await at('src/sim/index.js');
  const S = createGame({ seed: 7 });
  S.cash = 1e6;
  // Somebody short: their hand swings lower than the bag is tall.
  Object.assign(S.staff[0].appearance, { build: 0, face: { tall: -2 } });
  const { R, clock } = await createRuntime({ state: S, quality: process.env.QUALITY ?? 'medium', transform });
  const heard = [];
  for (const n of ['hitl:training', 'hitl:trainingCard', 'hitl:swoop']) window.addEventListener(n, (e) => heard.push({ n: n.slice(5), ...e.detail, landed: e.detail.landed?.staffId, others: e.detail.others?.length }));
  const seen = {};
  const rec = (id) => globalThis.__recs.get(id);
  let holds = 0;
  // One game week is seven seconds of play; the clock stands still while a scene holds it.
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); const s = R.spotlight(); if (s?.holds) holds++; else if (s) seen.unheld = (seen.unheld ?? 0) + 1; note?.(i); } };
  const next = () => { const ev = tick(S) ?? []; if (S.pendingDecision) dispatch(S, { type: 'resolveDecision', choice: 0 }); R.handleEvents(ev, S); return ev; };
  run(3);
  const who = S.staff[0].id, out = { who };
  const sent = dispatch(S, { type: 'train', staffId: who, program: 'course' });
  out.sent = sent.ok ?? sent;
  R.handleEvents(sent.events ?? [], S);
  out.anims = [];
  let hiddenAt = null;
  // How far the bag moves in a frame, in the office or against the body carrying it, whichever is less:
  // on the floor it stands still, and in the hand it turns and walks with them.
  out.bag = { step: 0, missing: 0, floor: 0, low: 9, touching: 0, clear: 0 };
  let bagWas = null;
  const bagStep = (r) => {
    const bag = R.training.bagOf(r.id);
    if (!bag?.parent) { out.bag.missing++; bagWas = null; return; }
    r.char.root.updateMatrixWorld(true);
    bag.updateWorldMatrix(true, false);
    const p = bag.getWorldPosition(r.pos.clone()), here = [p.clone(), r.char.root.worldToLocal(p.clone())];
    if (bagWas) out.bag.step = Math.max(out.bag.step, Math.min(...here.map((q, k) => q.distanceTo(bagWas[k]))));
    if (R.training.bagDown(r.id)) out.bag.floor++;
    const v = p.clone();
    let low = 9;
    bag.updateMatrixWorld(true);
    bag.traverse((o) => { const at = o.geometry?.attributes.position; for (let k = 0; k < (at?.count ?? 0); k++) low = Math.min(low, v.fromBufferAttribute(at, k).applyMatrix4(o.matrixWorld).y); });
    out.bag.low = Math.min(out.bag.low, low);
    // Walking with it: how far it is from the hand, on frames where it touches the floor and where it doesn't.
    if (r.char.anim === 'walk') { const off = p.distanceTo(bag.parent.getWorldPosition(v)), k = low < 0.03 ? 'touching' : 'clear'; out.bag[k] = Math.max(out.bag[k], off); }
    bagWas = here;
  };
  // Two people about to walk past the one waving, seen from the first view: one a metre in front, one behind.
  const passing = (r, k) => { const s = Math.SQRT1_2, at = (side) => ({ x: r.pos.x + s * k + s * side, z: r.pos.z + s * k - s * side }); return R.training.keepsOut({ id: 'passer', pos: at(0.8), path: [at(-2)] }); };
  // And people whose way leads right over the spot, from k metres toward the camera and side metres across.
  const through = (r, k, side) => { const s = Math.SQRT1_2, pos = { x: r.pos.x + s * k + s * side, z: r.pos.z + s * k - s * side }; return R.training.keepsOut({ id: 'passer', pos, path: [{ x: r.pos.x, z: r.pos.z }] }); };
  run(16, (i) => { const r = rec(who), a = r.char.anim; if (a === 'wave') out.passing ??= { front: passing(r, 1), behind: passing(r, -1), overFromBehind: through(r, -1, 0), overFromTheEdge: through(r, 0.6, 0.55), alreadyInFront: through(r, 0.9, 0.1) }; if (!r.temp && !r.hidden && out.passing) out.passed ??= passing(r, 1); if (out.anims.at(-1) !== a) out.anims.push(a); if (r.hidden && hiddenAt == null) hiddenAt = i / 30; if (!r.hidden) bagStep(r); });
  out.hiddenAt = hiddenAt;
  let landed = null;
  for (let w = 0; w < 5 && !landed; w++) { landed = next().find((e) => e.type === 'trainingLanded'); if (!landed) run(7); }
  out.landed = landed;
  const beats = [];
  run(26, () => { const d = R.training.debug, k = d && d.size + ':' + d.phase; if (k && beats.at(-1) !== k) beats.push(k); if (d?.beats) out.beats = d.beats; });
  out.phases = beats;
  out.heard = heard.splice(0);
  out.holdSeconds = +(holds / 30).toFixed(1);
  out.after = { anim: rec(who).char.anim, hidden: rec(who).hidden, temp: rec(who).temp?.moment ?? null };
  // The small one: someone else back soon after, and a press during a full one.
  const land = (e) => { R.handleEvents([{ ...landed, ...e }], S); };
  S.week++;
  const other = S.staff[1].id;
  run(20);
  heard.length = 0;
  holds = 0;
  land({ staffId: other, first: false });
  run(14);
  out.small = heard.splice(0);
  out.smallHeld = holds;
  S.week++;
  run(70);
  land({ staffId: who, first: true });
  run(14, () => { const d = R.training.debug; if (d?.phase === 'scene' && d.size === 'full' && d.t > 2.4 && !seen.pressed) { seen.pressed = true; R.swoop.cancel(); } });
  out.pressed = !!seen.pressed;
  out.cut = heard.splice(0);
  out.cutAfter = { debug: R.training.debug, spot: R.spotlight()?.kind ?? null };
  // Due back before they reached the door: out they go, and in again, with the cap on.
  heard.length = 0;
  const p = S.staff.find((x) => x.id === other);
  p.trainedWeek = null;
  const again = dispatch(S, { type: 'train', staffId: other, program: 'conference' });
  R.handleEvents(again.events ?? [], S);
  run(2.5);
  out.stillIn = !rec(other).hidden;
  const capOn = () => { let on = false; rec(other).char.head.traverse((o) => { if (o.children?.length === 5) on = true; }); return on; };
  let quick = null;
  for (let w = 0; w < 3 && !quick; w++) quick = next().find((e) => e.type === 'trainingLanded') ?? null;
  out.quickSent = again.ok ?? again;
  out.wentOut = false;
  out.cameCapped = false;
  run(26, () => { if (rec(other).hidden) out.wentOut = true; else if (out.wentOut && capOn()) out.cameCapped = true; });
  out.quick = heard.splice(0);
  out.capOff = !capOn();
  // Several back at once, the one with the best news gone before anyone could show it.
  R.handleEvents([{ ...landed, staffId: other }, { ...landed, staffId: 'gone', legend: true }], S);
  out.atOnce = heard.splice(0);
  run(1);
  out.gone = heard.splice(0);
  // A workshop, by someone who otherwise stands at the whiteboard, and one that lands beside a
  // breakthrough from a course.
  run(20);
  heard.length = 0;
  const w = S.staff.find((x) => x.id === who), look = () => {
    let book = false;
    rec(who).char.root.traverse((o) => { if (o.name === 'leaf') book = true; });
    const r = rec(who), desk = R.office.deskById(r.seat)?.seat;
    return { anim: r.char.anim, mark: r.char.emote, book, atDesk: !!desk && Math.hypot(desk.x - r.pos.x, desk.z - r.pos.z) < 0.1 };
  };
  w.assignment = { type: 'hardProblem', targetId: null };
  w.training = { program: 'workshop', focus: null, startWeek: S.week, landsWeek: S.week + 1 };
  run(12);
  out.studying = look();
  S.week++;
  w.training = null;
  land({ staffId: who, program: 'workshop', first: true });
  const seen2 = [];
  out.hushed = { before: R.training.hushes(rec(other)), during: true };
  run(10, () => {
    const d = R.training.debug, l = look();
    if (!d) return;
    const k = [d.size, l.anim, l.atDesk].join();
    if (seen2.at(-1) !== k) seen2.push(k);
    if (!R.training.hushes(rec(other))) out.hushed.during = false;
    // The view a game starts with looks in from the corner, at 45 degrees.
    if (l.anim === 'growthpump' && d.t > 1.5) out.facing = Math.cos(rec(who).yaw - Math.PI / 4);
  });
  out.hushed.after = R.training.hushes(rec(other));
  out.workshop = heard.splice(0);
  out.workshopLook = seen2;
  out.studied = look();
  S.week++;
  land({ staffId: who, program: 'workshop' });
  run(0.2);
  S.week++;
  R.handleEvents([{ ...landed, staffId: who, program: 'workshop' }, { ...landed, staffId: other, breakthrough: { skill: 'features', gain: 8 } }], S);
  run(40);
  out.beside = heard.splice(0);
  w.assignment = { type: 'idle' };
  // On their feet at their own chair when the card comes, with a colleague between them and the camera.
  run(20);
  S.week++;
  const up = rec(who), mate = rec(other), blocked = () => {
    const dx = mate.pos.x - up.pos.x, dz = mate.pos.z - up.pos.z, k = Math.SQRT1_2;
    return (dx + dz) * k > 0.2 && (dx + dz) * k < 2.2 && Math.abs(dx - dz) * k < 0.45;
  };
  up.path = []; mate.path = [];
  mate.pos.set(up.pos.x + 0.7, 0, up.pos.z + 0.7);
  mate.temp = { anim: 'idle', t: 1e6, keepPos: true };
  up.temp = { anim: 'celebrate', t: 0.5, keepPos: true };
  run(0.2);
  out.onFeet = { seated: up.char.seated, before: blocked(), during: 0, pumped: 0 };
  land({ staffId: who, program: 'workshop' });
  run(12, () => { if (up.char.anim === 'growthpump') { out.onFeet.pumped++; if (blocked()) out.onFeet.during++; } });
  mate.temp = null;
  // Camera swoops off: a breakthrough, and an ordinary return right behind it.
  run(20);
  heard.length = 0;
  S.week++;
  window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: false } }));
  const opened = {};
  land({ staffId: who, breakthrough: { skill: 'features', gain: 8 } });
  run(1);
  S.week++;
  land({ staffId: other, first: false });
  run(24, (i) => { for (const e of heard) if (e.n === 'trainingCard' && e.phase === 'open') opened[e.landed] ??= i / 30 + 1; });
  out.off = { opened, phases: heard.filter((e) => e.n === 'trainingCard').map((e) => [e.phase, e.size]), swoops: heard.filter((e) => e.n === 'swoop').length };
  // Two legends made in one week: one by a workshop, whose card is small, and one with a scene.
  const cheered = () => { const on = []; for (const id of [who, other]) if (rec(id).temp?.moment === 'growth' && rec(id).temp.stage.role === 'honoree') on.push(id); return on; };
  const honoured = new Set();
  // This garage has no open floor to celebrate on near their desks: they stay where they are.
  R.moments.growthSpot = (r) => ({ x: r.pos.x, z: r.pos.z });
  S.week++;
  for (const id of [who, other]) S.staff.find((x) => x.id === id).legend = true;
  R.handleEvents([{ ...landed, staffId: who, program: 'workshop', legend: true }, { ...landed, staffId: other, legend: true }], S);
  run(30, () => cheered().forEach((id) => honoured.add(id)));
  out.honoured = [...honoured];
  out.other = other;
  // The office gathers for a standup on the very tick a workshop lands.
  heard.length = 0;
  S.week++;
  R.handleEvents([{ ...landed, staffId: who, program: 'workshop' }, { type: 'standup', mode: 'daily', lines: [who, other].map((id) => ({ staffId: id, text: 'Morning.' })) }], S);
  out.gathered = [who, other].filter((id) => rec(id).temp?.standup);
  run(8);
  out.standupWeek = heard.splice(0);
  // A workshop that starts while they stand in a standup, their line still to come. It comes long
  // enough after the last one that the office gathers for it.
  run(170);
  S.week++;
  R.handleEvents([{ type: 'standup', mode: 'daily', lines: [other, who].map((id) => ({ staffId: id, text: 'Morning.' })) }], S);
  run(1);
  const ringed = () => [who, other].filter((id) => rec(id).temp?.standup);
  out.during = { ring: ringed().length };
  w.training = { program: 'workshop', focus: null, startWeek: S.week, landsWeek: S.week + 1 };
  run(45);
  out.during.left = ringed().length;
  S.week++;
  w.training = null;
  heard.length = 0;
  land({ staffId: who, program: 'workshop' });
  run(12);
  out.during.card = heard.splice(0);
  // Two workshops that finish in the same week share one card.
  run(20);
  S.week++;
  heard.length = 0;
  R.handleEvents([who, other].map((id) => ({ ...landed, staffId: id, program: 'workshop' })), S);
  run(20);
  out.shared = heard.splice(0);
  // The same week for someone who has no desk.
  run(12);
  w.deskId = null;
  w.training = { program: 'workshop', focus: null, startWeek: S.week, landsWeek: S.week + 1 };
  run(12);
  const stood = rec(who), readAt = { x: stood.pos.x, z: stood.pos.z };
  out.deskless = { ...look(), walks: stood.path.length };
  S.week++;
  w.training = null;
  heard.length = 0;
  let moved = 0, pumped = false;
  land({ staffId: who, program: 'workshop' });
  run(8, () => { if (!R.training.debug) return; moved = Math.max(moved, Math.hypot(stood.pos.x - readAt.x, stood.pos.z - readAt.z)); if (stood.char.anim === 'growthpump') pumped = true; });
  out.desklessEnd = { moved, pumped, phases: heard.filter((e) => e.n === 'trainingCard' && e.phase !== 'due').map((e) => e.phase) };
  // Off on a course, but too slow to reach the spot in time.
  run(12);
  const slow = S.staff.find((x) => x.id === who);
  slow.trainedWeek = null;
  slow.training = { program: 'course', focus: null, startWeek: S.week, landsWeek: S.week + 3 };
  slow.mood = 'away';
  out.slow = { waved: 0, walking: 0, gone: false };
  run(30, () => {
    const r = rec(who);
    if (r.temp?.moment === 'training') r.speed = 0.05; else if (r.path.length) r.speed = 1.25;
    if (r.char.anim === 'wave') { out.slow.waved++; if (r.path.length) out.slow.walking++; }
    out.slow.gone ||= r.hidden;
  });
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  out = JSON.parse(line.slice(7));
}, 130000);

const said = (list, n) => list.filter((e) => e.n === n && e.phase !== 'due');
const due = (list) => list.filter((e) => e.phase === 'due').map((e) => e.ids);
const phases = (list) => said(list, 'trainingCard').map((e) => (e.phase === 'stat' ? `stat${e.all ? 's' : e.i}` : e.phase));
const sounds = (list) => said(list, 'training').map((e) => e.sound + (e.step ?? ''));

describe('someone sent on a course', () => {
  it('waves goodbye, walks out and comes back', () => {
    expect(out.sent).toBe(true);
    expect(out.anims).toContain('wave');
    expect(out.anims.at(-1)).toBe('walk');
    expect(out.hiddenAt).toBeGreaterThan(3);
    expect(out.landed).toMatchObject({ staffId: out.who, program: 'course', first: true });
  });

  it('holds anyone about to walk between the camera and the wave until it is over', () => {
    expect(out.passing).toEqual({ front: true, behind: false, overFromBehind: true, overFromTheEdge: true, alreadyInFront: false });
    expect(out.passed).toBe(false);
  });

  it('waves standing still where they have got to when the way there takes too long', () => {
    expect(out.slow.waved).toBeGreaterThan(20);
    expect(out.slow.walking).toBe(0);
    expect(out.slow.gone).toBe(true);
  });

  it('bends to set the bag down and to lift it, and it never jumps or sinks into the floor', () => {
    expect(out.bag.low).toBeGreaterThan(0.01);
    expect(out.anims.filter((a) => a === 'reachbag' || a === 'wave')).toEqual(['reachbag', 'wave', 'reachbag']);
    expect(out.bag.missing).toBe(0);
    expect(out.bag.floor).toBeGreaterThan(30);
    // A thirtieth of a second: a hand at 1.8 metres a second.
    expect(out.bag.step).toBeLessThan(0.06);
  });

  it('hangs the bag from the hand again after a swing so low that it stood on the floor', () => {
    expect(out.bag.touching).toBeGreaterThan(0.01);
    expect(out.bag.clear).toBeLessThan(0.001);
  });

  it('shows what they gained one number at a time with the clock stopped, the first time', () => {
    const rows = out.landed.stats.length;
    expect(phases(out.heard)).toEqual(['open', ...out.landed.stats.map((_, i) => `stat${i}`), 'means', 'close']);
    expect(said(out.heard, 'trainingCard')[0]).toMatchObject({ size: 'full', landed: out.who, others: 0, more: 0 });
    expect(out.beats.stats).toHaveLength(rows);
    expect(out.holdSeconds).toBeCloseTo(out.beats.end, 0);
    expect(out.after).toEqual({ anim: expect.any(String), hidden: false, temp: null });
  });

  it('shows a workshop at their own desk: a book, a mark, and the small card when it lands', () => {
    expect(out.studying).toEqual({ anim: 'study', mark: 'study', book: true, atDesk: true });
    expect(due(out.workshop)).toEqual([[out.who]]);
    expect(phases(out.workshop)).toEqual(['open', 'stats', 'means', 'close']);
    // Up from the desk, over to open floor, and a cheer to the camera there.
    expect(out.workshopLook.at(-1)).toBe('medium,growthpump,false');
    expect(out.workshopLook.some((k) => k.startsWith('medium,walk'))).toBe(true);
    expect(out.facing).toBeGreaterThan(0.95);
    expect(said(out.workshop, 'swoop')).toEqual([]);
    expect(out.studied).toMatchObject({ mark: null, book: false });
  });

  it('finds a clear place for the cheer when they are already standing behind a colleague', () => {
    expect(out.onFeet).toMatchObject({ seated: false, before: true, during: 0 });
    expect(out.onFeet.pumped).toBeGreaterThan(30);
  });

  it('keeps people nearby from talking over a small card', () => {
    expect(out.hushed).toEqual({ before: false, during: true, after: false });
  });

  it('gives someone with no desk a place to stand and read, and the cheer right there', () => {
    expect(out.deskless).toEqual({ anim: 'studyup', mark: 'study', book: true, atDesk: false, walks: 0 });
    expect(out.desklessEnd.pumped).toBe(true);
    expect(out.desklessEnd.moved).toBeLessThan(0.05);
    expect(out.desklessEnd.phases).toEqual(['open', 'stat', 'means', 'close']);
  });

  it('shows a workshop card as well when someone comes back from a course the same week, after a breakthrough', () => {
    const opened = said(out.beside, 'trainingCard').filter((e) => e.phase === 'open').map((e) => [e.landed, e.size]);
    expect(opened).toEqual([[out.other, 'full'], [out.who, 'medium'], [out.who, 'medium']]);
  });

  it('names who the card is about as they land, before anything else, and nobody beside them', () => {
    expect(out.heard.find((e) => e.n === 'trainingCard')).toMatchObject({ phase: 'due', ids: [out.who] });
    expect(due(out.heard)).toHaveLength(1);
    expect(out.atOnce.map((e) => e.phase)).toEqual(['due']);
    expect(due(out.atOnce)).toEqual([['gone']]);
  });

  it('still shows the card for the others when the one it was for has left', () => {
    expect(phases(out.gone)).toEqual(['open', 'skip']);
    expect(said(out.gone, 'trainingCard')[0].landed).not.toBe('gone');
  });

  it('opens the card without waiting for a camera the player turned off, whatever the news', () => {
    expect(out.off.opened[out.who]).toBeLessThan(8);
    expect(Object.keys(out.off.opened)).toEqual([out.who]);
    expect(out.off.phases.every(([phase, size]) => phase === 'due' || size === 'medium')).toBe(true);
    expect(out.off.swoops).toBe(0);
  });

  it('still celebrates a legend made by a workshop, whose card is small, and not one with a scene of their own', () => {
    expect(out.honoured).toEqual([out.who]);
  });

  it('shows a workshop card in a week that starts with a standup, which gathers everyone else', () => {
    expect(out.gathered).toEqual([out.other]);
    expect(phases(out.standupWeek)).toEqual(['open', 'stats', 'means', 'close']);
  });

  it('ends a standup that somebody starts a workshop in the middle of, and shows their card', () => {
    expect(out.during.ring).toBe(2);
    expect(out.during.left).toBe(0);
    expect(phases(out.during.card)).toEqual(['open', 'stats', 'means', 'close']);
  });

  it('names everyone else who finished a workshop the same week on the one small card', () => {
    expect(phases(out.shared)).toEqual(['open', 'stats', 'others', 'means', 'close']);
  });

  it('sounds each number as it lands: a rise, a zero, and the biggest last', () => {
    const kinds = out.landed.stats.map((s, i, all) => (s.to === s.from ? 'zero' : i === all.length - 1 ? 'biggest' : `stat${i + 1}`));
    expect(sounds(out.heard)).toEqual(['greeting', 'held', ...kinds, 'chord']);
    expect(said(out.heard, 'training').every((e) => e.full)).toBe(true);
  });

  it('plays the next one small, all at once, without stopping the clock or moving the camera', () => {
    expect(phases(out.small)).toEqual(['open', 'stats', 'means', 'close']);
    expect(said(out.small, 'trainingCard').every((e) => e.size === 'medium')).toBe(true);
    expect(said(out.small, 'training').some((e) => e.full)).toBe(false);
    expect(said(out.small, 'swoop')).toEqual([]);
    expect(out.smallHeld).toBe(0);
  });

  it('skips to the result on a press, with the last chord, and gives the clock back', () => {
    expect(out.pressed).toBe(true);
    expect(phases(out.cut)).toEqual(['open', 'skip']);
    expect(sounds(out.cut)).toEqual(['greeting', 'held', 'chord']);
    expect(out.cutAfter).toEqual({ debug: null, spot: null });
  });

  it('sends someone due back at once out of the door and in again, and takes the cap off at their desk', () => {
    expect(out.quickSent).toBe(true);
    expect(out.stillIn).toBe(true);
    expect(out.wentOut).toBe(true);
    expect(out.cameCapped).toBe(true);
    expect(phases(out.quick).at(0)).toBe('open');
    expect(phases(out.quick).at(-1)).toBe('close');
    expect(out.capOff).toBe(true);
  });
});
