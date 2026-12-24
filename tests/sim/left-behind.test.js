import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { B } from '../../src/sim/balance.js';
import { createGame, dispatch, tick } from '../../src/sim/index.js';
import { applyEffects } from '../../src/sim/effects.js';
import { choiceParts } from '../../src/sim/choice-effects.js';
import { runBot } from '../../src/sim/bots.js';
import { makeCtx } from '../../src/sim/registry.js';
import { assignSeats, desksOf } from '../../src/sim/office.js';
import { leftBehindSystem } from '../../src/sim/left-behind.js';
import { LEFT_LINES, THING_NAMES } from '../../src/data/left-behind.js';
import { saveGame, loadGame, SAVE_KEY } from '../../src/save/save.js';
import { game, addStaff, passOfficeGates } from './helpers.js';

const L = B.leftBehind;
const { enabled } = L;
afterEach(() => { L.enabled = enabled; });

// A company at week 200 with a row of desks and room for everybody.
function company(seats = 8) {
  const s = game(1);
  s.week = 200;
  s.officeStage = 2;
  s.office.stage = 2;
  s.office.placed = Array.from({ length: seats }, (_, i) => ({ id: `d${i}`, itemId: 'desk', level: 1, x: 2 + 6 * (i % 4), y: 2 + 6 * Math.floor(i / 4), rot: 2 }));
  for (const p of s.staff) p.deskId = null;
  assignSeats(s);
  return s;
}
const hire = (s, weeks = 100, over = {}) => {
  const p = addStaff(s, 'engineer', 'mid', { hiredWeek: s.week - weeks, deskId: null, ...over });
  assignSeats(s);
  return p;
};
const fire = (s, p) => dispatch(s, { type: 'fire', staffId: p.id });
// Runs only this feature's weekly work, `weeks` weeks on, and returns the lines written.
function pass(s, weeks = 1) {
  const said = [];
  for (let i = 0; i < weeks; i++) {
    s.week++;
    const ctx = makeCtx(s);
    leftBehindSystem(ctx);
    said.push(...ctx.events.filter((e) => e.type === 'chat'));
  }
  return said;
}
const first = (p) => p.name.split(' ')[0];
const said = (id, p, thing) => LEFT_LINES[id].text.replaceAll('{gone}', first(p)).replaceAll('{thing}', THING_NAMES[thing] ?? '');
const textsOf = (kind) => Object.values(LEFT_LINES).filter((l) => l.kind === kind).map((l) => l.text);

describe('what people leave behind', () => {
  it('is switched on', () => {
    expect(L.enabled).toBe(true);
  });

  it('is nothing in a new company', () => {
    expect(createGame({ seed: 1 }).leftBehind).toEqual([]);
  });

  it('is one thing on the desk of somebody who was let go', () => {
    const s = company();
    const p = hire(s);
    const { deskId } = p;
    expect(deskId).toBeTruthy();
    fire(s, p);
    expect(s.leftBehind).toEqual([{ deskId, staffId: p.id, thing: expect.stringMatching(/^(duck|cactus|globe)$/), untilWeek: 200 + L.weeks }]);
  });

  it('is there for the consultants\' cuts and for people who leave by themselves', () => {
    const s = company();
    hire(s, 100, { salary: 1 });
    const quits = hire(s);
    applyEffects(makeCtx(s), { resign: 'poached' }, quits.id);
    expect(s.leftBehind.map((e) => e.staffId)).toEqual([quits.id]);
    applyEffects(makeCtx(s), { efficiencyCuts: 1 }, null);
    expect(s.leftBehind).toHaveLength(2);
  });

  it('is nothing for somebody without a desk', () => {
    const s = company();
    const p = hire(s);
    p.deskId = null;
    fire(s, p);
    expect(s.leftBehind).toEqual([]);
  });

  it('is fixed by the person, and all three kinds turn up', () => {
    const things = (seed) => Array.from({ length: 30 }, (_, i) => {
      const s = company();
      s.seed = seed;
      const p = hire(s);
      p.id = `x${i}`;
      fire(s, p);
      return s.leftBehind[0].thing;
    });
    expect(things(1)).toEqual(things(2));
    expect(new Set(things(1))).toEqual(new Set(['duck', 'cactus', 'globe']));
  });

  it('stays for its weeks, also when somebody new sits there', () => {
    const s = company();
    const p = hire(s);
    fire(s, p);
    const next = hire(s, 0, { deskId: p.deskId });
    expect(next.deskId).toBe(p.deskId);
    pass(s, L.weeks - 2);
    expect(s.leftBehind).toHaveLength(1);
    // The system runs at the end of a week, so the thing is gone when week `untilWeek` begins.
    pass(s, 1);
    expect(s.leftBehind).toEqual([]);
  });

  it('gives way to the thing of the next person who leaves that desk', () => {
    const s = company();
    const a = hire(s);
    fire(s, a);
    const b = hire(s, 0, { deskId: a.deskId });
    fire(s, b);
    expect(s.leftBehind.map((e) => e.staffId)).toEqual([b.id]);
  });

  it('goes with its desk when that is sold, and stays when it is moved', () => {
    const s = company();
    const p = hire(s);
    fire(s, p);
    const desk = s.office.placed.find((d) => d.id === p.deskId);
    expect(dispatch(s, { type: 'moveItem', id: desk.id, x: desk.x + 2, y: desk.y + 2, rot: desk.rot }).ok).toBe(true);
    expect(s.leftBehind).toHaveLength(1);
    expect(dispatch(s, { type: 'sellItem', id: desk.id }).ok).toBe(true);
    expect(s.leftBehind).toEqual([]);
  });

  it('moves along to a new office', () => {
    const s = game(1);
    s.cash = 1e9;
    Object.assign(s, { brand: 100, week: 900 });
    const p = hire(s);
    expect(p.deskId).toBeTruthy();
    fire(s, p);
    const stage = s.officeStage;
    passOfficeGates(s);
    expect(dispatch(s, { type: 'upgradeOffice' })).toMatchObject({ ok: true });
    expect(s.officeStage).toBe(stage + 1);
    expect(desksOf(s.office.placed).map((d) => d.id)).toContain(s.leftBehind[0].deskId);
  });

  it('is not touched by a preview of a choice that sends somebody away', () => {
    const s = company();
    const p = hire(s);
    choiceParts(s, { on: [[{ resign: true }, p.id]], source: 'test' });
    choiceParts(s, { on: [[{ efficiencyCuts: 1 }, null]], source: 'test' });
    expect(s.leftBehind).toEqual([]);
    expect(s.flags.missed).toBeUndefined();
  });

  it('starts empty after a takeover', () => {
    const s = createGame({ seed: 3, startEra: 'agents', startMode: 'takeover' });
    expect(s.leftBehind).toEqual([]);
    expect(s.flags.missed).toBeUndefined();
  });

  it('is saved, and a save without it loads with an empty list', () => {
    const data = new Map();
    const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
    const s = company();
    fire(s, hire(s));
    saveGame(s, storage);
    expect(loadGame(storage).state.leftBehind).toEqual(s.leftBehind);
    delete s.leftBehind;
    saveGame(s, storage);
    expect(loadGame(storage).state.leftBehind).toEqual([]);
  });
});

describe('the line a colleague writes', () => {
  it('comes the week after, once, in #general, and counts as important', () => {
    const s = company();
    const friend = hire(s);
    const p = hire(s);
    fire(s, p);
    const now = makeCtx(s);
    leftBehindSystem(now);
    expect(now.events).toEqual([]);
    const lines = pass(s, 5);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ week: 201, channel: 'general', fromId: friend.id, important: true });
    expect(s.chatLog.at(-1)).toBe(lines[0]);
    expect(lines[0].text).not.toMatch(/[{}]/);
  });

  it('does not come for somebody who left by themselves', () => {
    const s = company();
    hire(s);
    applyEffects(makeCtx(s), { resign: true }, hire(s).id);
    expect(pass(s, 3)).toEqual([]);
  });

  it('comes from their mentor first, then from the junior they were mentoring', () => {
    const s = company();
    hire(s, 190);
    const junior = hire(s, 50, { seniority: 'junior' });
    const mentor = hire(s, 60, { seniority: 'senior', menteeId: junior.id });
    fire(s, junior);
    const [fromMentor] = pass(s);
    expect(fromMentor).toMatchObject({ fromId: mentor.id, text: said(13, junior) });

    const next = hire(s, 50, { seniority: 'junior' });
    mentor.menteeId = next.id;
    fire(s, mentor);
    const [fromJunior] = pass(s);
    expect(fromJunior).toMatchObject({ fromId: next.id, text: said(14, mentor) });
  });

  it('comes from a neighbour before somebody who worked with them longer', () => {
    const s = company(5);
    const p = hire(s, 100);
    const near = hire(s, 20);
    const far = hire(s, 190);
    const desk = (id) => s.office.placed.find((d) => d.id === id);
    const at = desk(p.deskId);
    Object.assign(desk(near.deskId), { x: at.x + 2, y: at.y });
    Object.assign(desk(far.deskId), { x: at.x + 14, y: at.y + 6 });
    fire(s, p);
    expect(pass(s)[0].fromId).toBe(near.id);
  });

  it('comes from whoever worked with them the longest when nobody sits near', () => {
    const s = company();
    for (const d of s.office.placed) d.x *= 2;
    hire(s, 20);
    const old = hire(s, 150);
    hire(s, 40);
    fire(s, hire(s, 190));
    expect(pass(s)[0].fromId).toBe(old.id);
  });

  it('passes over people who are away, and over a friend who has left by then', () => {
    const s = company();
    const other = hire(s, 30);
    const away = hire(s, 150, { mood: 'away', sabbaticalWeeksLeft: 9, assignment: { type: 'sabbatical', targetId: null } });
    const junior = hire(s, 50, { seniority: 'junior' });
    const mentor = hire(s, 60, { seniority: 'senior', menteeId: junior.id });
    fire(s, junior);
    applyEffects(makeCtx(s), { resign: true }, mentor.id);
    const [line] = pass(s);
    expect(line.fromId).toBe(other.id);
    expect(line.fromId).not.toBe(away.id);
    expect(line.text).not.toBe(said(13, junior));
  });

  it('never comes from a founder', () => {
    const s = company();
    fire(s, hire(s));
    expect(s.staff.every((p) => p.founder)).toBe(true);
    expect(pass(s, 3)).toEqual([]);
    expect(s.leftBehind).toHaveLength(1);
  });

  it('has its own words for somebody who had only just started', () => {
    const s = company();
    hire(s);
    const p = hire(s, L.shortWeeks - 1);
    fire(s, p);
    const [line] = pass(s);
    expect(textsOf('short').map((t) => t.replaceAll('{gone}', first(p)))).toContain(line.text);
  });

  it('is one line for three or more, and one each for two', () => {
    const s = company(12);
    hire(s);
    const gone = [hire(s), hire(s), hire(s)];
    for (const p of gone) fire(s, p);
    const lines = pass(s);
    expect(lines).toHaveLength(1);
    expect(textsOf('several')).toContain(lines[0].text);
    expect(s.leftBehind).toHaveLength(3);

    const two = [hire(s), hire(s)];
    for (const p of two) fire(s, p);
    const each = pass(s);
    expect(each).toHaveLength(2);
    expect(new Set(each.map((m) => m.id)).size).toBe(2);
    expect(each[0].text).not.toBe(each[1].text);
  });

  it('does not talk about a thing that is not there', () => {
    for (let i = 0; i < 40; i++) {
      const s = company();
      s.seed = i;
      hire(s);
      const p = hire(s);
      p.deskId = null;
      fire(s, p);
      expect(pass(s)[0].text).not.toMatch(/duck|cactus|snow globe/);
    }
  });

  it('waits for eight others before it says the same again', () => {
    const s = company();
    hire(s, 190);
    const texts = [];
    for (let i = 0; i < 40; i++) {
      const p = hire(s, 50, { name: 'Kim Oduya' });
      fire(s, p);
      texts.push(pass(s)[0].text.replace(/rubber duck|cactus|snow globe/, '{thing}'));
    }
    for (let i = 0; i < texts.length; i++) expect(texts.slice(Math.max(0, i - L.lineMemory), i)).not.toContain(texts[i]);
    expect(new Set(texts).size).toBe(textsOf('friend').length);
  });
});

describe('the rest of the game', () => {
  // A whole game with somebody let go every 20 weeks, and everything in it but the chat and the list.
  function play(enabled, bot, seed) {
    L.enabled = enabled;
    let fired = 0;
    let lines = 0;
    const { state } = runBot(bot, seed, 320, {
      onWeek: (s, events) => {
        lines += (events ?? []).filter((e) => e.type === 'chat' && String(e.id).startsWith('lb')).length;
        const p = s.week % 20 === 10 && !s.pendingDecision && !s.gameOver ? s.staff.find((x) => !x.founder) : null;
        if (p && dispatch(s, { type: 'fire', staffId: p.id }).ok) fired++;
      },
    });
    const { chatLog, leftBehind, ...rest } = state;
    // outageChat says which messages in the log were about an outage, so it goes with the chat.
    const { missed, missedLines, outageChat, ...flags } = rest.flags;
    const wrote = chatLog.filter((m) => String(m.id).startsWith('lb')).length;
    return { fired, lines: Math.max(lines, wrote, missedLines?.length ?? 0), left: leftBehind.length, game: JSON.stringify({ ...rest, flags }) };
  }

  it.each([['balanced', 1], ['sensible', 4], ['allHumans', 7]])('plays out the same with it on or off: %s, seed %i', (bot, seed) => {
    const off = play(false, bot, seed);
    const on = play(true, bot, seed);
    expect(on.fired).toBeGreaterThan(2);
    expect(on.lines).toBeGreaterThan(0);
    expect(off.lines).toBe(0);
    expect(off.left).toBe(0);
    expect(on.game).toBe(off.game);
  });

  // Real saves of long careers from before the list existed.
  const oldSaves = JSON.parse(readFileSync(new URL('../fixtures/era-career-saves.json', import.meta.url)));
  it.each(Object.keys(oldSaves))('starts from nothing in an old save, which plays on: %s', (name) => {
    expect(oldSaves[name]).not.toHaveProperty('leftBehind');
    const data = new Map([[SAVE_KEY, JSON.stringify(oldSaves[name])]]);
    const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
    const loaded = loadGame(storage);
    expect(loaded.ok).toBe(true);
    const s = loaded.state;
    const week = () => {
      if (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 });
      return tick(s).filter((e) => e.type === 'chat' && String(e.id).startsWith('lb-'));
    };
    // Nobody who had already gone left a thing or gets a line.
    const before = new Set(s.staff.map((p) => p.id));
    expect(s.leftBehind).toEqual([]);
    for (let i = 0; i < 4; i++) expect(week()).toEqual([]);
    for (const e of s.leftBehind) expect(before).toContain(e.staffId);

    const p = s.staff.find((x) => !x.founder && x.deskId && x.mood !== 'away');
    const { deskId } = p;
    if (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 });
    expect(fire(s, p).ok).toBe(true);
    expect(s.leftBehind).toContainEqual(expect.objectContaining({ deskId, staffId: p.id }));
    const lines = [...week(), ...week()];
    expect(lines).toHaveLength(1);
    expect(lines[0].id).toBe(`lb-${p.id}`);
    expect(JSON.parse(JSON.stringify(s.leftBehind))).toEqual(s.leftBehind);
  });

  it('leaves the state alone while it is off', () => {
    L.enabled = false;
    const s = company();
    hire(s);
    fire(s, hire(s));
    expect(s.leftBehind).toEqual([]);
    expect(s.flags.missed).toBeUndefined();
    expect(tick(s).filter((e) => String(e.id).startsWith('lb'))).toEqual([]);
  });
});
