import { describe, it, expect } from 'vitest';
import { dispatch, trainReason, createGame } from '../../src/sim/index.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { advice } from '../../src/sim/advisors.js';
import { B } from '../../src/sim/balance.js';
import { TRAINING } from '../../src/data/training.js';
import { game, addStaff, oldTraining } from './helpers.js';

oldTraining();
const rich = (seed) => { const s = game(seed); s.cash = 1e6; return s; };
const train = (s, p, program = 'workshop') => dispatch(s, { type: 'train', staffId: p.id, program, focus: 'polish' });

describe('the training limit', () => {
  it('nobody has trained when they join, so a new hire or a founder can go at once', () => {
    const s = rich(1);
    const p = addStaff(s, 'engineer', 'mid');
    for (const x of [p, ...s.staff, ...createGame({ seed: 2 }).staff]) expect(x.trainedWeek).toBeNull();
    expect(trainReason(s, p.id)).toBeNull();
    expect(train(s, p).ok).toBe(true);
    expect(p.trainedWeek).toBe(s.week);
  });

  it.each(Object.keys(TRAINING))('after a %s, every program waits, and the refusal costs nothing', (program) => {
    const s = rich(3);
    const p = addStaff(s, 'engineer', 'mid');
    expect(train(s, p, program).ok).toBe(true);
    p.mood = 'ok';
    s.week += 1;
    const before = JSON.stringify(s);
    for (const next of Object.keys(TRAINING)) {
      expect(train(s, p, next)).toMatchObject({ ok: false, reason: `Trained recently. Can go again in ${B.trainingGapWeeks - 1} weeks` });
    }
    expect(JSON.stringify(s)).toBe(before);
  });

  it('they can go again exactly the gap later, and the last week reads as one week', () => {
    const s = rich(4);
    const p = addStaff(s, 'engineer', 'mid');
    train(s, p);
    s.week += B.trainingGapWeeks - 1;
    expect(train(s, p).reason).toBe('Trained recently. Can go again in 1 week');
    s.week += 1;
    expect(train(s, p).ok).toBe(true);
    expect(p.trainedWeek).toBe(s.week);
  });

  it('one person training leaves everyone else free to go', () => {
    const s = rich(5);
    const [a, b] = [addStaff(s, 'engineer', 'mid'), addStaff(s, 'designer', 'mid')];
    train(s, a);
    expect(train(s, b).ok).toBe(true);
  });

  it('a refused training does not start the wait', () => {
    const s = rich(6);
    const p = addStaff(s, 'engineer', 'mid');
    s.cash = 10;
    expect(train(s, p).reason).toBe('Not enough cash');
    expect(p.trainedWeek).toBeNull();
  });

  it('trainReason gives the words the action refuses with', () => {
    const s = rich(7);
    const p = addStaff(s, 'engineer', 'mid');
    const same = (program) => expect(trainReason(s, p.id, program)).toBe(train(s, p, program).reason);
    s.cash = TRAINING.workshop.cost;
    expect(trainReason(s, p.id, 'workshop')).toBeNull();
    same('conference');
    expect(trainReason(s, p.id)).toBeNull();
    s.cash = 1e6;
    train(s, p);
    same('course');
    p.mood = 'away';
    same('course');
    expect(trainReason(s, 'nobody')).toBe('No such staff member');
  });

  it('a save with no recorded date lets everyone train now, and a recorded date survives a save', () => {
    const slots = {};
    const storage = { getItem: (k) => slots[k] ?? null, setItem: (k, v) => { slots[k] = v; }, removeItem: (k) => { delete slots[k]; } };
    const s = rich(8);
    const [a, b] = [addStaff(s, 'engineer', 'mid'), addStaff(s, 'designer', 'mid')];
    train(s, a);
    delete b.trainedWeek;
    saveGame(s, storage);
    const back = loadGame(storage).state;
    const at = (p) => back.staff.find((x) => x.id === p.id);
    expect(at(b).trainedWeek).toBeNull();
    expect(trainReason(back, b.id)).toBeNull();
    expect(at(a).trainedWeek).toBe(s.week);
    expect(trainReason(back, a.id)).toMatch(/Can go again in/);
  });

  it('an advisor never suggests training someone who has to wait', () => {
    const s = rich(9);
    for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'junior');
    const offers = () => advice(s).flatMap((a) => a.options ?? []).filter((o) => / to training$/.test(o.text));
    expect(offers().length).toBeGreaterThan(0);
    for (const p of s.staff) p.trainedWeek = s.week;
    expect(offers()).toEqual([]);
  });
});
