import { describe, expect, it } from 'vitest';
import { lookYaw, standYaw, turnedAway } from './turn.js';
import { LYING } from './character.js';

const person = (anim, extra = {}) => ({ char: { anim }, pos: { x: 0, z: 0 }, path: [], temp: null, goal: null, ...extra });
const east = { pos: { x: 1, z: 0 } };

describe('lookYaw', () => {
  it('turns a standing person to face who they look at', () => {
    expect(lookYaw(person('idle'), east, 0.9)).toBeCloseTo(Math.PI / 2);
  });

  it('leaves anyone lying, napping or sprawled facing as they are', () => {
    for (const anim of LYING) expect(lookYaw(person(anim), east, 0.9)).toBeNull();
    expect(lookYaw(person('lie', { goal: { seated: true, yaw: 0 } }), east, 0.9)).toBeNull();
  });

  it('leaves someone asleep on their arms at the desk facing it', () => {
    expect(lookYaw(person('desknap', { goal: { seated: true, yaw: 0 } }), east, 0.9)).toBeNull();
  });

  it('leaves a facepalmer facing the camera', () => {
    expect(lookYaw(person('facepalm'), east, 0.9)).toBeNull();
    expect(lookYaw(person('facepalmsit'), east, 0.9)).toBeNull();
  });

  it('only swivels someone seated', () => {
    expect(lookYaw(person('sit', { goal: { seated: true, yaw: 0 } }), east, 0.9)).toBeCloseTo(0.9);
  });
});

describe('turnedAway', () => {
  it('is over once the chair faces the desk again, whichever way round it is counted', () => {
    expect(turnedAway({ yaw: 2.5 }, { yaw: 3.1 })).toBe(true);
    expect(turnedAway({ yaw: 3.1 }, { yaw: 3.1 })).toBe(false);
    expect(turnedAway({ yaw: 3.1 - 2 * Math.PI }, { yaw: 3.1 })).toBe(false);
  });
});

describe('standYaw', () => {
  const goal = { yaw: 1 }, face = { yaw: -2, t: 3 };
  it('keeps the body of someone whose hands are on something with it, whoever they look at', () => {
    for (const anim of ['play', 'playsit', 'paddle', 'browse', 'water']) expect(standYaw(person(anim, { temp: { anim }, face }), goal)).toBe(1);
  });

  it('turns anyone else, and them too on the way there and once they are done', () => {
    expect(standYaw(person('idle', { temp: { anim: 'idle' }, face }), goal)).toBe(-2);
    expect(standYaw(person('celebrate', { temp: { anim: 'celebrate' }, face }), goal)).toBe(-2);
    expect(standYaw(person('walk', { temp: { anim: 'play' }, path: [{}], face }), goal)).toBe(-2);
    expect(standYaw(person('idle', { temp: { anim: 'idle' } }), goal)).toBe(1);
  });
});
