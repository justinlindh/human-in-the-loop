import { describe, expect, it } from 'vitest';
import { spotBeside } from './cardSpot.js';

const open = () => ({ left: 8, top: 100, right: 1912, bottom: 900 });
const size = { width: 320, height: 300 };
const overlaps = (s, b) => s.x < b.left + b.width && s.x + size.width > b.left && s.y < b.top + b.height && s.y + size.height > b.top;
const person = (left, top) => ({ left, top, width: 60, height: 120 });

describe('the small card beside a person', () => {
  it('takes the side with room and never covers them', () => {
    for (const [box, side] of [[person(300, 400), 'right'], [person(1600, 400), 'left']]) {
      const spot = spotBeside(box, size, open, { width: 1920 });
      expect(spot.side).toBe(side);
      expect(overlaps(spot, box)).toBe(false);
    }
  });

  it('keeps its side while it fits, and turns when it does not', () => {
    expect(spotBeside(person(900, 400), size, open, { width: 1920, keep: 'left' }).side).toBe('left');
    expect(spotBeside(person(100, 400), size, open, { width: 1920, keep: 'left' }).side).toBe('right');
  });

  it('stays between the bars', () => {
    expect(spotBeside(person(300, 110), size, open, { width: 1920 }).y).toBe(100);
    expect(spotBeside(person(300, 860), size, open, { width: 1920 }).y).toBe(600);
  });

  it('goes above or below on an upright phone, or nowhere', () => {
    const phone = () => ({ left: 8, top: 120, right: 382, bottom: 760 });
    const narrow = { width: 374, height: 240 };
    expect(spotBeside(person(160, 180), narrow, phone, { width: 390, upright: true }).side).toBe('below');
    expect(spotBeside(person(160, 560), narrow, phone, { width: 390, upright: true }).side).toBe('above');
    expect(spotBeside(person(160, 320), { width: 374, height: 400 }, phone, { width: 390, upright: true })).toBe(null);
  });
});
