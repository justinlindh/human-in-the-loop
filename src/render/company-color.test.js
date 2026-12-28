import { describe, it, expect } from 'vitest';
import { inCompanyColor } from './company-color.js';
import { characterLook } from './look.js';
import { ROLE_COLORS } from './palette.js';
import { createGame } from '../sim/index.js';
import { refreshCandidates } from '../sim/staff.js';

describe("the company's color on the staff", () => {
  const TEAL = '#3fb6b0';
  const person = (i, more = {}) => ({ id: `s${i}`, role: ['engineer', 'designer', 'support'][i % 3], hiredWeek: 4, appearance: { skin: i % 5, hair: i % 9, hairColor: '#7a4b2a', shirt: ['#d9a441', '#c8553d', '#2b3a55'][i % 3], pants: '#2e3440', accessory: 'none', build: i % 3, style: i }, ...more });
  const lookOf = (p) => characterLook(p.appearance, p.role);
  const people = Array.from({ length: 300 }, (_, i) => person(i));
  const at = (logoColor, staff = people) => ({ founding: { logoColor }, staff });

  it('goes on hired staff only', () => {
    expect(inCompanyColor(people[1], at(TEAL)).appearance.company).toBe(TEAL);
    const founder = person(1, { founder: true });
    expect(inCompanyColor(founder, at(TEAL, [founder]))).toBe(founder);
    expect(inCompanyColor(null, at(TEAL))).toBe(null);
    expect(inCompanyColor(people[0], at(null))).toBe(people[0]);
    expect(inCompanyColor(people[0], null)).toBe(people[0]);
  });

  it('is on nobody who only applies, and on them once they are hired', () => {
    const state = createGame({ seed: 7, logoColor: TEAL });
    refreshCandidates(state);
    expect(state.candidates.length).toBeGreaterThan(0);
    for (const c of state.candidates) expect(inCompanyColor(c, state)).toBe(c);
    const [hired] = state.candidates;
    state.staff.push(hired);
    expect(inCompanyColor(hired, state).appearance.company).toBe(TEAL);
  });

  it('gives some a plain shirt in it and some a mug, and changes nothing else about them', () => {
    let shirts = 0, mugs = 0;
    for (const p of people) {
      const { mug, ...now } = lookOf(inCompanyColor(p, at(TEAL))), { mug: none, ...was } = lookOf(p);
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
    for (const p of people) expect(lookOf(inCompanyColor(p, at(ROLE_COLORS[p.role]))).shirt).toBe(lookOf(p).shirt);
  });
});
