import { describe, it, expect } from 'vitest';
import { inCompanyColor } from './company-color.js';
import { characterLook } from './look.js';
import { ROLE_COLORS } from './palette.js';

describe("the company's color on the staff", () => {
  const TEAL = '#3fb6b0';
  const person = (i, more = {}) => ({ id: `s${i}`, role: ['engineer', 'designer', 'support'][i % 3], hiredWeek: 4, appearance: { skin: i % 5, hair: i % 9, hairColor: '#7a4b2a', shirt: ['#d9a441', '#c8553d', '#2b3a55'][i % 3], pants: '#2e3440', accessory: 'none', build: i % 3, style: i }, ...more });
  const lookOf = (p) => characterLook(p.appearance, p.role);
  const people = Array.from({ length: 300 }, (_, i) => person(i));

  it('goes on hired staff only', () => {
    expect(inCompanyColor(person(1), TEAL).appearance.company).toBe(TEAL);
    for (const p of [person(1, { founder: true }), person(1, { hiredWeek: undefined })]) expect(inCompanyColor(p, TEAL)).toBe(p);
    expect(inCompanyColor(null, TEAL)).toBe(null);
    expect(inCompanyColor(people[0], null)).toBe(people[0]);
  });

  it('gives some a plain shirt in it and some a mug, and changes nothing else about them', () => {
    let shirts = 0, mugs = 0;
    for (const p of people) {
      const { mug, ...now } = lookOf(inCompanyColor(p, TEAL)), { mug: none, ...was } = lookOf(p);
      expect(none).toBe(null);
      if (mug) { mugs++; expect(mug).toBe(TEAL); }
      if (now.shirt === was.shirt) { expect(now).toEqual(was); continue; }
      shirts++;
      expect(now.top).toEqual({ cut: 'plain', trim: null });
      const bare = ({ shirt, top, print, linear: { shirt: _, ...linear }, ...rest }) => ({ ...rest, linear });
      expect(bare(now)).toEqual(bare(was));
    }
    for (const n of [shirts, mugs]) { expect(n).toBeGreaterThan(30); expect(n).toBeLessThan(200); }
  });

  it("never hides a role's own color", () => {
    for (const p of people) expect(lookOf(inCompanyColor(p, ROLE_COLORS[p.role])).shirt).toBe(lookOf(p).shirt);
  });
});
