import { describe, it, expect, beforeEach, afterEach, onTestFinished } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { checkUnlocks } from '../../src/sim/unlocks.js';
import { outputMult } from '../../src/sim/staff.js';
import { strainDelta } from '../../src/sim/strain.js';
import { runBot } from '../../src/sim/bots.js';
import { B } from '../../src/sim/balance.js';
import { POLICIES } from '../../src/data/policies.js';
import { classicGame, game, addStaff } from './helpers.js';

describe('Crunch Mode', () => {
  it('opens at the first launch', () => {
    const s = classicGame(2);
    checkUnlocks(makeCtx(s));
    expect(dispatch(s, { type: 'setPolicy', id: 'crunch', on: true }).ok).toBe(false);
    s.stats.launches = 1;
    for (let i = 0; i < 40 && s.unlocks['policy.crunch'] === undefined; i++) { s.week++; checkUnlocks(makeCtx(s)); }
    expect(dispatch(s, { type: 'setPolicy', id: 'crunch', on: true }).ok).toBe(true);
  });

  it('says that being tired gets nobody time off until they burn out, only at the calmer pace', () => {
    const says = /nobody gets time off for being tired until they burn out\.$/;
    const keep = B.pace.enabled;
    onTestFinished(() => { B.pace.enabled = keep; });
    B.pace.enabled = false;
    expect(POLICIES.crunch.desc).not.toMatch(says);
    B.pace.enabled = true;
    expect(POLICIES.crunch.desc).toMatch(says);
  });

  describe('what the office says in Yak when it is switched', () => {
    let keep;
    beforeEach(() => { keep = B.pace.enabled; B.pace.enabled = true; });
    afterEach(() => { B.pace.enabled = keep; });
    const ON = "Crunch Mode is on. I'm not sending tired people home any more, unless they burn out.";
    const OFF = 'Crunch Mode is off. Whoever is tired goes home again.';
    const company = () => { const s = game(3); s.week = 60; s.unlocks['policy.crunch'] = 0; s.unlocks['policy.no_crunch'] = 0; return s; };
    const flip = (s, id, on) => dispatch(s, { type: 'setPolicy', id, on }).events.filter((e) => e.type === 'chat').map((e) => [e.channel, e.from, e.text]);

    it('one line for on and one for off, at most one in a while', () => {
      const s = company();
      expect(flip(s, 'crunch', true)).toEqual([['general', '@officebot', ON]]);
      expect(flip(s, 'crunch', false)).toEqual([]);
      s.week += B.pace.chores.crunchNoteWeeks - 1;
      expect(flip(s, 'crunch', true)).toEqual([]);
      s.week += 1;
      expect(flip(s, 'crunch', false)).toEqual([['general', '@officebot', OFF]]);
    });

    it('also when No Crunch switches it off, and nothing when nothing changes', () => {
      const s = company();
      expect(flip(s, 'crunch', false)).toEqual([]);
      s.policies.crunch = true;
      expect(flip(s, 'crunch', true)).toEqual([]);
      expect(flip(s, 'no_crunch', true)).toEqual([['general', '@officebot', OFF]]);
    });

    it('draws nothing, and says nothing without the calmer pace', () => {
      const s = company();
      const before = JSON.stringify([s.rng, s.flags.reactSeq]);
      flip(s, 'crunch', true);
      expect(JSON.stringify([s.rng, s.flags.reactSeq])).toBe(before);
      B.pace.enabled = false;
      expect(flip(company(), 'crunch', true)).toEqual([]);
    });
  });

  it('and No Crunch turn each other off', () => {
    const s = game(3);
    s.unlocks['policy.crunch'] = 0;
    s.unlocks['policy.no_crunch'] = 0;
    dispatch(s, { type: 'setPolicy', id: 'crunch', on: true });
    dispatch(s, { type: 'setPolicy', id: 'no_crunch', on: true });
    expect(s.policies).toMatchObject({ no_crunch: true });
    expect(s.policies.crunch).toBeUndefined();
    dispatch(s, { type: 'setPolicy', id: 'crunch', on: true });
    expect(s.policies.crunch).toBe(true);
    expect(s.policies.no_crunch).toBeUndefined();
  });

  it('builders ship more and everyone working gets more tired', () => {
    const s = game(4);
    const eng = addStaff(s, 'engineer', 'mid', { traits: [], assignment: { type: 'project', targetId: 'j1' } });
    const sup = addStaff(s, 'support', 'mid');
    const out = outputMult(s, eng);
    const outSup = outputMult(s, sup);
    const strain = strainDelta(s, eng, 0);
    s.policies.crunch = true;
    expect(outputMult(s, eng)).toBeCloseTo(out * (1 + B.crunchOutput));
    expect(outputMult(s, sup)).toBeCloseTo(outSup);
    expect(strainDelta(s, eng, 0)).toBeCloseTo(strain + B.crunchStrain);
  });

  it('postpones vacations like any crunch, at most twice in a row', async () => {
    const { vacationSystem } = await import('../../src/sim/strain.js');
    const s = game(6);
    const p = addStaff(s, 'engineer', 'mid', { hiredWeek: -200, strain: 0 });
    s.policies.crunch = true;
    const c = makeCtx(s);
    vacationSystem(c);
    expect(p.mood).not.toBe('away');
    expect(c.events.find((e) => e.type === 'toast')?.text).toMatch(/because of the crunch/);
    for (let i = 0; i < 5 && p.mood !== 'away'; i++) { s.week = s.flags.vacationDue[p.id]; vacationSystem(makeCtx(s)); }
    expect(p.mood).toBe('away');
    expect(p.strain).toBe(B.vacationMaxPostpones * B.vacationPostponeStrain);
  });

  // The real-run burnout check is in full-runs.full.test.js.
});
