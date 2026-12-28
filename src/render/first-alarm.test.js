import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { createFirstAlarm, hadWorst } from './first-alarm.js';
import { ALARM } from './swoop.js';

const ROOT = resolve(__dirname, '../..');
// Incidents as the renderer plays them, on the studio engine: the whole renderer, in a process of its own.
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  let told = [];
  window.addEventListener('hitl:firstAlarm', (e) => told.push(e.detail.phase));
  // As the game runs one: an open question freezes the picture (setPaused).
  const frame = () => { clock.tick(); R.sync(S); R.setPaused(!!S.pendingDecision); R.render(1 / 30, { draw: false }); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) frame(); };
  const reds = () => R.office.current.desks.filter((d) => d.screenKind === 'red').length;
  const settings = (swoops) => dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops } }));
  R.perks.hold = true;
  // The one before plays out in full: while it does, the next is not filmed.
  const over = () => { S.outage = null; S.pendingDecision = null; run(27); };
  let n = 0, why = null;
  const no = (how) => strike(how) || why;   // true, or why it was not filmed
  // An incident in a game of its own, unless \`same\`. before: how many this bad the game was loaded with.
  // during: the one before is still playing.
  const strike = ({ severity = 5, caught = false, down = true, before = 0, speed = 1, swoops = true, same = false, during = false } = {}) => {
    if (!during) over();
    settings(swoops);
    const productId = S.products[0]?.id ?? null, e = { kind: 'db_wipe', productId, caught, severity };
    if (!same) {
      R.swoop.setGame('game' + n++);
      S.incidentLog = Array.from({ length: before }, () => ({ week: S.week, ...e }));
      R.firstAlarm.meet(S);
    }
    R.swoop.step(0, 601);
    S.incidentLog.push({ week: S.week, ...e });
    if (down && !caught) S.outage = { productId, kind: 'db_wipe', severity, weeks: 0, unrecoverable: false, responderIds: S.staff.slice(0, 2).map((p) => p.id), etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: 'x' };
    // An attack's question comes with it.
    if (severity >= 4 && !caught) S.pendingDecision = { eventId: 'ransomware', title: 'x', text: 'x', choices: [], stage: { prop: 'screens_skull', anchor: 'screens' } };
    R.sync(S);
    R.setSpeed(speed);
    told = [];
    R.handleEvents([{ type: 'incident', ...e }], S);
    out.toldAtOnce.push(told.join());
    const filmed = R.firstAlarm.active;
    R.setSpeed(1);
    why = R.firstAlarm.refused;
    return filmed;
  };
  const watch = (seconds, stop = null) => {
    const d = R.firstAlarm.debug, desk = R.office.current.desks.find((q) => q.id === d.desk), spot = R.spotlight();
    const g = { desks: R.office.current.desks.filter((q) => q.screen).length, spot: spot && { kind: spot.kind, holds: !!spot.holds }, own: null, early: 0, landed: null, swoopEnd: null };
    for (let i = 1; i <= seconds * 30; i++) {
      if (stop && i / 30 >= stop) { R.swoop.cancel(); stop = null; g.cut = { active: R.firstAlarm.active, reds: reds(), told: told.join() }; }
      frame();
      if (desk.screenKind === 'red') g.own ??= +(i / 30).toFixed(2);
      if (told.includes('red')) g.heard ??= +(i / 30).toFixed(2);
      if (i / 30 < ${ALARM.spread[0]} - 0.1) g.early = Math.max(g.early, reds());
      if (!R.firstAlarm.active) g.landed ??= +(i / 30).toFixed(2);
      if (!R.swoop.active) g.swoopEnd ??= +(i / 30).toFixed(2);
    }
    g.reds = reds();
    g.told = told.join();
    g.next = R.spotlight()?.kind ?? null;
    return g;
  };
  run(6);
  const out = { toldAtOnce: [] };
  out.no = { mild: no({ severity: 4 }), caught: no({ caught: true }), second: no({ before: 1 }), fast: no({ speed: 4 }), swoopsOff: no({ swoops: false }) };
  out.full = strike() && watch(6);
  out.no.again = no({ same: true });
  // The first two of a game can't be filmed: one lands on a milder one, the other at top speed.
  strike({ severity: 2, down: false });
  run(1);
  out.missed = [strike({ same: true, during: true }), strike({ same: true, speed: 4 }), strike({ same: true }), strike({ same: true })];
  out.early = strike() && watch(1, 0.4);
  out.no.skipped = no({ same: true });
  out.late = strike() && watch(3, 2);
  out.up = strike({ down: false }) && watch(3.2);
  out.held = strike() && (() => { run(1); R.firstAlarm.forget(); run(0.2); return { active: R.firstAlarm.active, told: told.join() }; })();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('which incident is filmed', () => {
  const bad = { severity: 5, caught: false };
  it('counts only the worst ones that got through', () => {
    expect(hadWorst({ incidentLog: [{ ...bad, severity: 4 }, { ...bad, caught: true }] })).toBe(false);
    expect(hadWorst({ incidentLog: [bad, { ...bad, severity: 2 }] })).toBe(true);
    expect(hadWorst({})).toBe(false);
  });
  it('is none on Low', () => {
    const scene = createFirstAlarm({ office: {}, recs: new Map(), spotlights: {}, calmKind: () => 'code', low: () => true });
    expect(scene.start({ incidentLog: [bad] }, bad, () => {})).toBe(false);
    expect(scene.refused).toBe('low quality');
  });
});

describe('the first of the worst incidents', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  it('is not a milder or a caught one, one in a game loaded with one behind it, one at top speed, or one with the close camera off', () => {
    expect(r.no).toEqual({ mild: null, caught: null, second: 'not the first', fast: 'busy', swoopsOff: 'camera off', again: 'not the first', skipped: 'not the first' });
  });
  it('tells the sound before the incident reaches it, and once when the screen turns, also when it is cut short', () => {
    // One start for each that is filmed, none for the others, and the screen's turn never with it.
    expect(r.toldAtOnce.filter(Boolean)).toEqual(Array(6).fill('start'));
    expect(r.full.heard).toBeCloseTo(ALARM.red, 1);
    for (const g of [r.full, r.early, r.late, r.up]) expect(g.told).toBe('start,red');
    expect(r.early.cut.told).toBe('start,red');
    expect(r.held.told).toBe('start,red');
  });
  it('holds the clock, turns their screen first and every other one before the incident starts', () => {
    expect(r.full.spot).toEqual({ kind: 'first_alarm', holds: true });
    expect(r.full.own).toBeCloseTo(ALARM.red, 1);
    expect(r.full.early).toBe(1);
    expect(r.full.reds).toBe(r.full.desks);
    expect(r.full.landed).toBeCloseTo(ALARM.land, 1);
    expect(r.full.swoopEnd).toBeCloseTo(ALARM.seconds, 1);
    expect(r.full.next).not.toBe('first_alarm');
  });
  it('is the first that can be filmed when an earlier one could not, and only that one', () => {
    expect(r.missed).toEqual([false, false, true, false]);
  });
  it('goes straight to the incident at a press, early or late', () => {
    for (const g of [r.early, r.late]) {
      expect(g.cut.active).toBe(false);
      expect(g.cut.reds).toBe(g.desks);
    }
  });
  it('turns only their own screen when nothing is down', () => {
    expect(r.up.own).toBeCloseTo(ALARM.red, 1);
    expect(r.up.reds).toBe(1);
  });
  it('is dropped with the game', () => {
    expect(r.held.active).toBe(false);
  });
});
