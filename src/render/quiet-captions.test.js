import { expect, it } from 'vitest';
import { EVENTS } from '../data/events.js';
import { QUIET_CAPTIONS, quietCaption } from './quiet-captions.js';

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
    for (const line of lines.filter((l) => l !== null)) {
      expect(line.length, line).toBeLessThanOrEqual(LONGEST);
      expect(line, line).toMatch(/\.$/);
    }
  }
});

it('a choice without a line, a notice without a choice and an unknown event say nothing', () => {
  expect(quietCaption({ eventId: 'printer_jam', choice: 0 })).toBeNull();
  expect(quietCaption({ eventId: 'printer_jam', choice: null })).toBeNull();
  expect(quietCaption({ eventId: 'no_such_event', choice: 0 })).toBeNull();
});
