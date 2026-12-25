import { describe, expect, it } from 'vitest';
import { HUMAN, actSeconds, goneLine, pacing, pacingReport, reader, readSeconds, stillUnread, transients } from '../../scripts/tools/fresh-human.mjs';
import { toolList } from '../../scripts/tools/fresh-game.mjs';
import { KINDS, HUMAN_SYSTEM, SYSTEM } from '../../scripts/tools/fresh-player.mjs';

const perWord = 60 / HUMAN.wordsPerMinute;

describe('a person\'s time', () => {
  it('counts only words new to the picture, and glances at ones read before', () => {
    const r = reader();
    expect(r.screen(['Hire an engineer', 'Cash $1,000'])).toBe(5);
    // A ticking number is the same line.
    expect(r.screen(['Hire an engineer', 'Cash $2,500'])).toBe(0);
    expect(r.screen(['Release notes are due'])).toBe(4);
    expect(r.screen(['Hire an engineer'])).toBe(Math.round(3 * HUMAN.rereadShare));
  });

  it('takes reading, deciding and reaching before a press, and skims a wall of text', () => {
    expect(actSeconds(20)).toBeCloseTo(20 * perWord + HUMAN.decideS + HUMAN.reachS);
    expect(readSeconds(10000)).toBe(HUMAN.maxReadS);
  });

  it('counts a toast as missed when it was never shown or went before it could be read', () => {
    const t = transients();
    const long = { kind: 'toast', text: 'one two three four five six seven eight nine ten' };
    const short = { kind: 'bubble', text: 'hello there' };
    t.seen([long, short], 0, true);
    expect(t.seen([long], 2)).toEqual([expect.objectContaining({ text: 'hello there', missed: false })]);
    expect(t.seen([], 3)).toEqual([expect.objectContaining({ text: long.text, stayed: 3, missed: true })]);
    t.seen([short], 4);
    expect(t.seen([], 9)).toEqual([expect.objectContaining({ pictured: false, missed: true })]);
  });
});

describe('the pacing report', () => {
  const step = (t, o = {}) => ({ kind: 'step', t, dt: 1, era: 'classic', speed: 1, going: true, menu: false, watching: false, acted: false, losing: 0, ...o });
  const log = [
    step(1), step(2, { menu: true }), step(3, { acted: true, losing: 1 }), step(4, { watching: true, losing: 2 }),
    step(601, { era: 'dotcom', speed: 0, going: false }),
    { kind: 'act', t: 2, era: 'classic', why: 'told', read: 30 },
    { kind: 'gone', at: 3.5, missed: true }, { kind: 'gone', at: 601, missed: false },
  ];

  it('splits the figures by ten minutes of play and by era', () => {
    const p = pacing(log);
    expect(p.all).toMatchObject({ actions: 1, missed: 1, shortLived: 2, losingShown: 1, reading: 0.5 });
    expect(p.slices.map(([n]) => n)).toEqual(['0-10 min', '10-20 min']);
    expect(p.eras.map(([n, f]) => [n, f.actions, f.shortLived, f.speed[0]])).toEqual([['classic', 1, 1, 0], ['dotcom', 0, 1, 100]]);
    expect(pacingReport('p1', log)).toContain('| classic |');
  });
});

describe('what the driver writes', () => {
  const stepAt = (t) => ({ kind: 'step', t, dt: 1, era: 'classic', speed: 1, going: true, menu: false, watching: false, acted: false, losing: 0 });
  const seen = () => {
    const t = transients();
    t.seen([{ kind: 'toast', text: 'a toast' }, { kind: 'bubble', text: 'a bubble' }], 0);
    return t.seen([], 1);
  };

  it('reaches the report as missed, for toasts and bubbles alike', () => {
    const log = [stepAt(1), ...seen().map((g) => goneLine(g, 1))];
    expect(pacing(log).all).toMatchObject({ shortLived: 2, missed: 2 });
  });

  it('is read too from lines that carry the toast\'s or bubble\'s own kind', () => {
    const log = [stepAt(1), ...seen().map((g) => ({ kind: 'gone', sitting: 1, ...g }))];
    expect(log.map((e) => e.kind)).toEqual(['step', 'toast', 'bubble']);
    expect(pacing(log).all).toMatchObject({ shortLived: 2, missed: 2 });
  });

  it('keeps the reading of a press that was beaten without counting it as an action', () => {
    const log = [stepAt(1), { kind: 'act', t: 1, era: 'classic', why: 'told', read: 30, beaten: true }];
    expect(pacing(log).all).toMatchObject({ actions: 0, reading: 0.5, why: { told: 0 } });
  });

  it('takes time spent watching off what is left to read', () => {
    expect(stillUnread(100, 12)).toBe(100 - Math.round((12 * HUMAN.wordsPerMinute) / 60));
    expect(stillUnread(10, 60)).toBe(0);
  });
});

describe('the human-time player', () => {
  it('has to say why with every hand on the game, and only they do', () => {
    const tools = Object.fromEntries(toolList(false, true).map((t) => [t.name, t.inputSchema]));
    for (const name of ['click', 'scroll', 'type', 'key']) expect(tools[name].required, name).toContain('why');
    expect(tools.wait.required).toEqual(['seconds']);
    expect(toolList(false).find((t) => t.name === 'click').inputSchema.required).toEqual(['x', 'y']);
  });

  it('is told the game waits while they think', () => {
    expect(HUMAN_SYSTEM).not.toBe(SYSTEM);
    expect(HUMAN_SYSTEM).toContain('The game waits while you think');
    expect(['past', 'classic'].every((k) => KINDS[k].human && KINDS[k].wholeGame && KINDS[k].maxMinutes === 240)).toBe(true);
  });
});
