import { describe, it, expect } from 'vitest';
import { createHeldEvents, HELD_MAX_S } from './held-events.js';

const launch = { type: 'launch' };
const incident = { type: 'incident' };
const back = { type: 'trainingLanded' };

function setup() {
  const played = [];
  const queue = createHeldEvents((events) => played.push(...events.map((e) => e.type)));
  return { queue, played };
}

describe('events that wait for the office', () => {
  it('holds them until the office is built, then plays them once, in order', () => {
    const { queue, played } = setup();
    const company = {};
    expect(queue.hold([launch], company)).toBe(true);
    queue.hold([incident, back], company);
    queue.release(null);
    expect(played).toEqual([]);
    queue.release(company);
    queue.release(company);
    expect(played).toEqual(['launch', 'incident', 'trainingLanded']);
    expect(queue.waiting).toBe(false);
    expect(queue.hold([launch], company)).toBe(false);
  });

  it('drops an incident after too much play, and keeps a training return however long', () => {
    const { queue, played } = setup();
    const company = {};
    queue.hold([incident, back], company);
    queue.tick(HELD_MAX_S, false);
    queue.hold([launch], company);
    queue.tick(1000, false);
    queue.release(company);
    expect(played).toEqual(['trainingLanded']);
  });

  it('ages each event from when it came, up to the limit', () => {
    const { queue, played } = setup();
    const company = {};
    queue.hold([incident], company);
    queue.tick(1, false);
    queue.hold([launch], company);
    queue.tick(HELD_MAX_S - 0.5, false);
    queue.release(company);
    expect(played).toEqual(['launch']);
  });

  it('does not count paused time', () => {
    const { queue, played } = setup();
    const company = {};
    queue.hold([incident], company);
    queue.tick(1000, true);
    queue.release(company);
    expect(played).toEqual(['incident']);
  });

  it.each([
    ['a decision', { decisionOpen: true, frozen: true }],
    ['a menu', { menuOpen: true, frozen: true }],
    ['a card that froze the game', { frozen: true }],
    ['a card over a paused game', { menuOpen: true, frozen: true, speedZero: true }],
  ])('holds them under %s', (_, up) => {
    const { queue, played } = setup();
    const company = {};
    queue.hold([launch], company);
    queue.release(company, up);
    expect(played).toEqual([]);
    queue.release(company, {});
    expect(played).toEqual(['launch']);
  });

  it('releases them under a plain pause, so a later hire is played as it comes', () => {
    const { queue, played } = setup();
    const company = {};
    queue.hold([launch], company);
    queue.release(company, { frozen: true, speedZero: true });
    expect(played).toEqual(['launch']);
    expect(queue.hold([{ type: 'hire' }], company)).toBe(false);
  });

  it('leaves nothing for a reloaded company', () => {
    const { queue, played } = setup();
    const before = {};
    queue.hold([launch, back], before);
    queue.release(structuredClone(before));
    expect(played).toEqual([]);
    expect(queue.waiting).toBe(false);
  });
});
