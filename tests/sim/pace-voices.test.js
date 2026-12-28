import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { CHATTER } from '../../src/data/chatter.js';
import { STANDUP } from '../../src/data/standup.js';
import { SAY_SOLO, TALK } from '../../src/data/talk.js';
import { resolveSubjects } from '../../src/sim/events.js';
import { soundsCoasting, soundsTired } from '../../src/sim/pace.js';
import { chatSystem } from '../../src/sim/chat.js';
import { talkSystem } from '../../src/sim/talk.js';
import { standupSystem } from '../../src/sim/standup.js';
import { makeCtx } from '../../src/sim/registry.js';
import { game, addDesks, addStaff } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

function both(fn) {
  const on = fn();
  B.pace.enabled = false;
  const off = fn();
  B.pace.enabled = true;
  return { on, off };
}
const { soundsCoastingBelow, soundsTiredOver, speaksUpBelow, lowMeaning, tiredFrom } = B.pace.chores;
// A company where everybody is in the same state.
function company(over = {}) {
  const s = game(1);
  s.week = 60;
  addDesks(s, 6);
  while (s.staff.length < 6) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) Object.assign(p, { mood: 'ok', strain: 0, meaning: 60, assignment: { type: 'sales', targetId: null } }, over);
  return s;
}

describe('issue #3192: people sound worn out before the office sends them home', () => {
  it('starts before the office steps in', () => {
    expect(soundsCoastingBelow).toBeGreaterThan(lowMeaning);
    expect(soundsTiredOver).toBeLessThan(tiredFrom);
  });

  it('checked out: coasting, or still ok with little Meaning', () => {
    const at = (p) => both(() => soundsCoasting(p));
    expect(at({ mood: 'coasting', meaning: 90 })).toEqual({ on: true, off: true });
    expect(at({ mood: 'ok', meaning: soundsCoastingBelow - 0.1 })).toEqual({ on: true, off: false });
    expect(at({ mood: 'ok', meaning: soundsCoastingBelow })).toEqual({ on: false, off: false });
    for (const mood of ['burnout', 'away']) expect(at({ mood, meaning: 1 }), mood).toEqual({ on: false, off: false });
  });

  it('tired: from less strain than the warning', () => {
    const at = (strain) => both(() => soundsTired({ strain }));
    expect(at(soundsTiredOver)).toEqual({ on: false, off: false });
    expect(at(soundsTiredOver + 0.1)).toEqual({ on: true, off: false });
    expect(at(B.strainWarn)).toEqual({ on: true, off: false });
    expect(at(B.strainWarn + 0.1)).toEqual({ on: true, off: true });
    expect(both(() => soundsTired({}))).toEqual({ on: false, off: false });
  });

  // In how many of 400 weeks somebody said one of these lines.
  const heard = (lines, over, system, read) => both(() => {
    const s = company(over);
    let n = 0;
    for (let i = 0; i < 400; i++, s.week++) {
      const ctx = makeCtx(s);
      system(ctx);
      if (read(ctx.events).some((text) => lines.has(text))) n++;
    }
    return n;
  });
  const said = (events) => events.filter((e) => e.type === 'say').map((e) => e.text);
  const openings = (spec) => new Set(TALK.filter((x) => x.stream === 'say' && x.cast.a === spec).flatMap((x) => x.turns[0][1]));
  const checkedOut = { meaning: soundsCoastingBelow - 0.5 };
  const tired = { strain: soundsTiredOver + 1 };

  it.each([['coasting', checkedOut], ['tired', tired]])('%s: in the office, alone and with others', (key, over) => {
    const talk = (ctx) => talkSystem(ctx, {});
    for (const lines of [new Set(SAY_SOLO[key]), openings(key)]) {
      const { on, off } = heard(lines, over, talk, said);
      expect(on).toBeGreaterThan(0);
      expect(off).toBe(0);
    }
  });

  it('checked out: in Yak and at the standup', () => {
    const yak = heard(new Set(CHATTER.coasting), checkedOut, chatSystem, (events) => events.filter((e) => e.type === 'chat').map((e) => e.text));
    expect(yak.on).toBeGreaterThan(0);
    expect(yak.off).toBe(0);
    const daily = heard(new Set(STANDUP.coasting), checkedOut, (ctx) => { ctx.state.policies.daily_standups = true; standupSystem(ctx); for (const p of ctx.state.staff) p.meaning = checkedOut.meaning; },
      (events) => events.find((e) => e.type === 'standup').lines.map((l) => l.text));
    expect(daily.on).toBeGreaterThan(0);
    expect(daily.off).toBe(0);
  });
});

describe('issue #3192: two questions about worn out people still reach the player', () => {
  const who = (s, id) => resolveSubjects(s, EVENTS[id]).length;
  const seen = (s, id) => { s.asksSeen = [id]; return s; };
  const checkedOutAt = (under) => ({ meaning: soundsCoastingBelow - under });

  it('the letter comes from anybody low on Meaning until the player has seen it once', () => {
    const low = () => company({ meaning: speaksUpBelow - 1 });
    const staff = low().staff.filter((p) => !p.founder).length;
    expect(both(() => who(low(), 'resignation_letter'))).toEqual({ on: staff, off: 0 });
    expect(both(() => who(seen(low(), 'resignation_letter'), 'resignation_letter'))).toEqual({ on: 0, off: 0 });
    expect(both(() => who(company({ meaning: speaksUpBelow }), 'resignation_letter'))).toEqual({ on: 0, off: 0 });
    expect(both(() => who(seen(company({ mood: 'burnout' }), 'resignation_letter'), 'resignation_letter'))).toEqual({ on: staff, off: staff });
  });

  it('the warning about burnout, which asks nothing, still needs somebody burnt out', () => {
    expect(both(() => who(company({ meaning: speaksUpBelow - 1 }), 'burnout_warning'))).toEqual({ on: 0, off: 0 });
  });

  it('the one about doing exactly what the ticket says comes from anybody who sounds checked out, until seen once', () => {
    const all = company().staff.length;
    expect(both(() => who(company(checkedOutAt(0.5)), 'quiet_quitter'))).toEqual({ on: all, off: 0 });
    expect(both(() => who(company(checkedOutAt(0)), 'quiet_quitter'))).toEqual({ on: 0, off: 0 });
    expect(both(() => who(seen(company(checkedOutAt(0.5)), 'quiet_quitter'), 'quiet_quitter'))).toEqual({ on: 0, off: 0 });
    expect(both(() => who(seen(company({ mood: 'coasting' }), 'quiet_quitter'), 'quiet_quitter'))).toEqual({ on: all, off: all });
  });
});
