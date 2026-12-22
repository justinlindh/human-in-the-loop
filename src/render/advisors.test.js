import { describe, expect, it } from 'vitest';
import { ADVISORS, advisorPerson } from './advisors.js';
import { characterLook } from './look.js';
import { consultantLook } from './moments.js';
import { ROLE_COLORS } from './palette.js';

describe('advisors', () => {
  it('builds a portrait person per advisor, never in a staff role colour', () => {
    for (const key of Object.keys(ADVISORS)) {
      const p = advisorPerson(key);
      expect(p.id.startsWith('advisor:')).toBe(true);
      expect(Object.values(ROLE_COLORS)).not.toContain(p.roleColor);
      expect(p.pose).toBeNull();
      expect(advisorPerson(key, { idea: true }).pose).toBe('idea');
    }
    expect(advisorPerson('nobody')).toBeNull();
  });
  // Players know these people: a change to how looks are dealt must not reach them.
  const PLAIN = { age: 'adult', eyes: 'round', brow: 'plain', marks: 'none', iris: 'iris', beard: 'none', tall: 0 };
  const ROUND = { shape: 'round', color: 'plastic_charcoal' };
  const worn = (l) => { const { side, ...face } = l.face; return { hair: l.hair, frames: l.frames, ears: l.ears.kind, top: l.top.cut, print: l.print, garment: l.garment, shoes: l.shoes, face }; };
  it('keeps each advisor\'s own look', () => {
    const of = (key) => { const p = advisorPerson(key); return worn(characterLook(p.appearance, p.role, p.roleColor)); };
    const same = { ears: 'none', top: 'plain', shoes: 'plastic_charcoal', face: PLAIN };
    expect(of('cfo')).toEqual({ ...same, hair: 5, frames: ROUND, print: null, garment: 'blazer' });          // a grey bun
    expect(of('people')).toEqual({ ...same, hair: 8, frames: null, print: 'swatches', garment: 'scarf' });   // an afro
    expect(of('tech')).toEqual({ ...same, hair: 3, frames: null, print: 'brackets', garment: 'hood' });      // a ponytail
  });
  it('keeps each efficiency consultant\'s own look', () => {
    for (let skin = 0; skin < 6; skin++) {
      expect(worn(characterLook(consultantLook(skin)))).toEqual({ hair: [1, 1, 11, 1, 1, 10][skin], frames: ROUND, ears: 'none', top: 'plain', print: null, garment: null, shoes: 'plastic_charcoal', face: PLAIN });
    }
  });
});
