import { describe, it, expect } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { runBot } from '../../src/sim/bots.js';
import { loadGame, saveGame } from '../../src/save/save.js';

const game = () => createGame({ seed: 1, companyName: 'Loopworks' });
const leave = (s, key, level) => dispatch(s, { type: 'leaveNeed', key, level });
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

describe('things the player left', () => {
  it('leaveNeed stores the week and level, and leaving again replaces them', () => {
    const s = game();
    expect(s.needsLeft).toEqual({});
    s.week = 12;
    expect(leave(s, 'weak:p1', 2).ok).toBe(true);
    expect(leave(s, 'maintenance').ok).toBe(true);
    expect(s.needsLeft).toEqual({ 'weak:p1': { week: 12, level: 2 }, maintenance: { week: 12, level: 0 } });
    s.week = 30;
    leave(s, 'weak:p1', 3);
    expect(s.needsLeft['weak:p1']).toEqual({ week: 30, level: 3 });
  });

  it('refuses a bad key or level and changes nothing', () => {
    const s = game();
    leave(s, 'idle:s1', 1);
    const before = structuredClone(s);
    for (const key of [undefined, null, 7, {}, '', 'x'.repeat(81)]) expect(leave(s, key, 1)).toMatchObject({ ok: false, reason: 'Bad key' });
    for (const level of ['2', NaN, Infinity, {}]) expect(leave(s, 'idle:s1', level)).toMatchObject({ ok: false, reason: 'Bad level' });
    expect(s).toEqual(before);
    expect(leave(s, 'x'.repeat(80), -1.5).ok).toBe(true);
  });

  it('returnNeed removes the entry, and a key that is not there is fine', () => {
    const s = game();
    leave(s, 'weak:p1');
    leave(s, 'weak:p2');
    expect(dispatch(s, { type: 'returnNeed', key: 'weak:p1' }).ok).toBe(true);
    for (const key of ['weak:p1', 'toString', undefined]) expect(dispatch(s, { type: 'returnNeed', key }).ok).toBe(true);
    expect(Object.keys(s.needsLeft)).toEqual(['weak:p2']);
  });

  it('keeps 100: the oldest week goes first, then the first one stored', () => {
    const s = game();
    s.week = 5;
    for (let i = 0; i < 99; i++) leave(s, `idle:s${i}`);
    s.week = 2;
    leave(s, 'old');
    s.week = 5;
    leave(s, 'weak:p1');
    expect(Object.keys(s.needsLeft)).toHaveLength(100);
    expect(s.needsLeft.old).toBeUndefined();
    // Leaving a stored one again takes no extra room, and makes it the last one stored.
    leave(s, 'idle:s0', 1);
    expect(Object.keys(s.needsLeft)).toHaveLength(100);
    leave(s, 'weak:p2');
    expect(s.needsLeft['idle:s0']).toEqual({ week: 5, level: 1 });
    expect(s.needsLeft['idle:s1']).toBeUndefined();
    expect(Object.keys(s.needsLeft)).toHaveLength(100);
  });

  it('pushes no event and draws nothing', () => {
    const s = game();
    const rng = structuredClone(s.rng);
    expect(leave(s, 'weak:p1', 1)).toEqual({ ok: true, events: [] });
    expect(dispatch(s, { type: 'returnNeed', key: 'weak:p1' })).toEqual({ ok: true, events: [] });
    expect(s.rng).toEqual(rng);
  });

  it('survives saving and loading, and an old save loads with nothing left', () => {
    const s = game();
    const storage = memory();
    leave(s, 'weak:p1', 2);
    saveGame(s, storage);
    expect(loadGame(storage).state.needsLeft).toEqual({ 'weak:p1': { week: 0, level: 2 } });
    delete s.needsLeft;
    saveGame(s, storage);
    expect(loadGame(storage).state.needsLeft).toEqual({});
  });

  it('a bot game ends identically whatever was left', () => {
    const play = (onWeek) => {
      let last;
      runBot('balanced', 3, 200, { onWeek: (s) => { onWeek(s); last = s; } });
      const { needsLeft, ...rest } = last;
      return { needsLeft, rest: JSON.stringify(rest) };
    };
    const plain = play(() => {});
    const left = play((s) => {
      leave(s, `weak:${s.week}`, s.week % 3);
      if (s.week % 5 === 0) dispatch(s, { type: 'returnNeed', key: `weak:${s.week - 1}` });
    });
    expect(plain.needsLeft).toEqual({});
    expect(Object.keys(left.needsLeft).length).toBeGreaterThan(50);
    // Compared as a boolean: a failure would print two whole games.
    expect(left.rest === plain.rest).toBe(true);
  });
});
