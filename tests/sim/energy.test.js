import { describe, it, expect } from 'vitest';
import { strainSystem, strainDelta } from '../../src/sim/strain.js';
import { outputMult } from '../../src/sim/staff.js';
import { B } from '../../src/sim/balance.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, withItem, makeCtx } from './helpers.js';

const JOB = { type: 'marketing', targetId: null };
// A person with no traits in a job that adds no load of its own.
const worker = (s, over = {}) => addStaff(s, 'marketer', 'mid', { traits: [], strain: 50, assignment: { ...JOB }, ...over });
const week = (s, p) => strainDelta(s, p, 0);

describe('Energy is what is left before burnout (100 minus strain)', () => {
  it('a normal week costs more than it gives back, and rest gives a lot more', () => {
    const s = game(2);
    expect(week(s, worker(s))).toBeCloseTo(B.strainWork - B.strainRecoverWorking);
    expect(week(s, worker(s))).toBeGreaterThan(0);
    expect(week(s, worker(s, { assignment: { type: 'idle', targetId: null } }))).toBeCloseTo(-B.strainRecoverRest);
    expect(week(s, worker(s, { mood: 'away', assignment: { type: 'sabbatical', targetId: null } }))).toBeCloseTo(-B.strainRecoverAway);
  });

  it('traits scale the whole load, the normal week included', () => {
    const s = game(2);
    for (const [trait, mult] of [['burnout_prone', 1.5], ['night_owl', 1.2], ['caffeinated', 1.1], ['steady', 0.7]]) {
      expect(week(s, worker(s, { traits: [trait] }))).toBeCloseTo(B.strainWork * mult - B.strainRecoverWorking);
    }
    s.policies.crunch = true;
    expect(week(s, worker(s, { traits: ['burnout_prone'], assignment: { type: 'maintenance', targetId: null } })))
      .toBeCloseTo((B.strainWork + B.crunchStrain) * 1.5 - B.strainRecoverWorking);
  });

  it('recovery items add to what comes back, at work and idle, and not while away', () => {
    const plain = game(7), s = withItem(game(7), 'espresso', 3);
    expect(week(s, worker(s))).toBeCloseTo(B.strainWork - B.strainRecoverWorking * 1.45);
    const idle = { type: 'idle', targetId: null };
    expect(week(s, worker(s, { assignment: idle }))).toBeCloseTo(week(plain, worker(plain, { assignment: idle })) * 1.45);
    expect(week(s, worker(s, { mood: 'away' }))).toBeCloseTo(-B.strainRecoverAway);
  });

  it('desks and the oat milk take from the drain, and never turn it into a gain', () => {
    const s = withItem(game(7), 'standing_desk', 3);
    expect(week(s, worker(s))).toBeCloseTo(B.strainWork * 0.7 - B.strainRecoverWorking);
    s.modifiers.push({ key: 'staminaDrain', value: -0.1, untilWeek: s.week + 10, label: 'The oat milk reserve' });
    expect(week(s, worker(s))).toBeCloseTo(B.strainWork * 0.6 - B.strainRecoverWorking);
    s.modifiers.push({ key: 'staminaDrain', value: -5, untilWeek: s.week + 10, label: 'x' });
    expect(week(s, worker(s))).toBeCloseTo(-B.strainRecoverWorking);
  });

  it('No Crunch halves the extra load and leaves the normal week alone', () => {
    const s = game(4);
    const p = worker(s, { assignment: { type: 'support', targetId: null } });
    s.ops.supportShortfall = 1;
    expect(week(s, p)).toBeCloseTo(B.strainWork + B.strainUnderstaffed - B.strainRecoverWorking);
    s.policies.no_crunch = true;
    expect(week(s, p)).toBeCloseTo(B.strainWork + B.strainUnderstaffed * B.noCrunchStrainMult - B.strainRecoverWorking);
  });

  it('output is full down to 70 Energy, then falls evenly by up to 30%', () => {
    const s = game(5);
    const at = (energy) => outputMult(s, worker(s, { level: B.levelOutput.par, strain: 100 - energy }));
    expect(at(100)).toBeCloseTo(1);
    expect(at(70)).toBeCloseTo(1);
    expect(at(35)).toBeCloseTo(0.85);
    expect(at(0)).toBeCloseTo(0.7);
  });

  it('a new person has no stamina, and an old save keeps its strain and drops it', () => {
    const s = game(8);
    const p = worker(s, { strain: 37 });
    expect('stamina' in p).toBe(false);
    const old = JSON.parse(JSON.stringify(s));
    for (const x of [...old.staff, ...old.candidates]) x.stamina = 12;
    const mem = new Map();
    const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(old, store);
    const back = loadGame(store).state;
    expect(back.staff.find((x) => x.id === p.id).strain).toBe(37);
    expect([...back.staff, ...back.candidates].some((x) => 'stamina' in x)).toBe(false);
  });

  it('Crunch Mode left on burns a builder out within a year, vacations aside', () => {
    const s = game(3);
    s.policies.crunch = true;
    const p = worker(s, { role: 'engineer', strain: 0, assignment: { type: 'maintenance', targetId: null } });
    s.staff = [p];
    let weeks = 0;
    while (p.strain < B.strainBurnout && weeks < 200) { strainSystem(makeCtx(s)); weeks++; }
    expect(weeks).toBeLessThanOrEqual(52);
  });
});
