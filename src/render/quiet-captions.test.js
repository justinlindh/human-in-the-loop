import { expect, it } from 'vitest';
import { EVENTS } from '../data/events.js';
import { QUIET_CAPTIONS, nextQuietCaption, quietCaption } from './quiet-captions.js';

// The longest line a bubble holds in three short rows.
const LONGEST = 80;

it('every event with a line puts up a prop, and has one entry per choice', () => {
  for (const [id, lines] of Object.entries(QUIET_CAPTIONS)) {
    expect(EVENTS[id]?.stage?.prop, id).toBeTruthy();
    expect(lines.length, id).toBe(EVENTS[id].choices.length);
  }
});

it('every line is a short, whole sentence', () => {
  for (const [id, lines] of Object.entries(QUIET_CAPTIONS)) {
    expect(lines.some(Boolean), id).toBe(true);
    for (const line of lines.flat().filter((l) => l !== null)) {
      expect(line.length, line).toBeLessThanOrEqual(LONGEST);
      expect(line, line).toMatch(/\.$/);
    }
  }
});

it('a choice without a line, a notice without a choice and an unknown event say nothing', () => {
  for (const e of [{ eventId: 'printer_jam', choice: 0 }, { eventId: 'printer_jam', choice: null }, { eventId: 'no_such_event', choice: 0 }]) {
    expect(quietCaption(e)).toBeNull();
    expect(nextQuietCaption(e, new Map())).toBeNull();
  }
});

it('an outcome with several wordings says them in turn, each outcome on its own count, and asking moves nothing on', () => {
  const turns = new Map(), home = { eventId: 'conference_expo', choice: 0 }, booth = { eventId: 'conference_expo', choice: 1 }, no = { eventId: 'pet_request', choice: 1 };
  const said = [];
  for (let i = 0; i < 9; i++) {
    said.push(nextQuietCaption(home, turns));
    expect(quietCaption(home)).toBe(QUIET_CAPTIONS.conference_expo[0][0]);
    nextQuietCaption(no, turns);
  }
  const list = QUIET_CAPTIONS.conference_expo[0];
  expect(list).toHaveLength(7);
  expect(said).toEqual([...list, list[0], list[1]]);
  expect(nextQuietCaption(no, turns)).toBe(QUIET_CAPTIONS.pet_request[1][0]);
  expect([1, 2].map(() => nextQuietCaption(booth, turns))).toEqual([QUIET_CAPTIONS.conference_expo[1], QUIET_CAPTIONS.conference_expo[1]]);
});

it('no wording comes twice in its list', () => {
  for (const [id, lines] of Object.entries(QUIET_CAPTIONS)) for (const list of lines.filter(Array.isArray)) {
    expect(list.length, id).toBeGreaterThan(1);
    expect(new Set(list).size, id).toBe(list.length);
  }
});
