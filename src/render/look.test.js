import { describe, it, expect } from 'vitest';
import { characterLook, HEADPHONE_HAIR, HEADSCARF, SET_LOOK,PRINTS, EYES, BROWS, BEARDS, MARKS, AGES, FRAMES, EARS, TOPS } from './look.js';
import { DESIGNS } from './prints.js';
import { ROLE_COLORS } from './palette.js';

const base = { skin: 2, hair: 3, hairColor: '#7a4b2a', shirt: '#9b6bff', pants: '#2e3440', accessory: 'none', build: 1 };

describe('characterLook', () => {
  it('returns hex colours and the role colour', () => {
    const l = characterLook({ ...base, style: 3 }, 'engineer');
    for (const k of ['skin', 'hairColor', 'shirt', 'pants']) expect(l[k]).toMatch(/^#[0-9a-f]{6}$/);
    expect(l.roleColor).toBe(ROLE_COLORS.engineer);
    expect(l.garment).toBe('hood');
  });
  it('swaps a shirt that clashes with the role colour, the same way every time', () => {
    const a = characterLook({ ...base, shirt: ROLE_COLORS.support }, 'support');
    const b = characterLook({ ...base, shirt: ROLE_COLORS.support }, 'support');
    expect(a.shirt).not.toBe(characterLook({ ...base, shirt: ROLE_COLORS.support }, 'designer').shirt);
    expect(a.shirt).toBe(b.shirt);
  });
  it('gives support only its headset, but lets it keep glasses', () => {
    expect(characterLook({ ...base, accessory: 'cap' }, 'support').accessory).toBe('none');
    expect(characterLook({ ...base, accessory: 'headphones' }, 'support').accessory).toBe('none');
    expect(characterLook({ ...base, accessory: 'glasses' }, 'support').accessory).toBe('glasses');
  });
  it('colours hats from the look, and honours capBack', () => {
    const cap = characterLook({ ...base, accessory: 'cap' }, 'designer');
    expect(cap.hatColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(characterLook({ ...base, accessory: 'cap', capBack: true }, 'designer').capBack).toBe(true);
    expect(characterLook({ ...base, accessory: 'none' }, 'designer').hatColor).toBe(null);
  });
  it('tucks the hood for engineers with long hair', () => {
    expect(characterLook({ ...base, hair: 2 }, 'engineer').garment).toBe('hood_tucked');
    expect(characterLook({ ...base, hair: 2, accessory: 'beanie' }, 'engineer').garment).toBe('hood_tucked');
    expect(characterLook({ ...base, style: 12 }, 'engineer').garment).toBe('hood');
    expect(characterLook({ ...base, style: 12, accessory: 'cap' }, 'engineer').garment).toBe('hood_tucked');
  });

  // Every sim appearance: skins, hair 0..7, hair colours, shirts (src/sim/staff.js ranges).
  const HAIRC = ['#2b1d16', '#4a3222', '#7a4b2a', '#c68b4e', '#e8c170', '#b8b8b8', '#1c1c24', '#a3442f'];
  const SHIRTS = ['#4f8cff', '#ff7eb6', '#ffb020', '#34c38f', '#e5484d', '#9b6bff', '#f2efe6', '#2f3a4a', '#7fc8c0', '#d98c5f'];
  const looks = [];
  for (let hair = 0; hair < 8; hair++) for (const hairColor of HAIRC) for (const shirt of SHIRTS) looks.push({ ...base, hair, hairColor, shirt, skin: hair % 6 });

  it('moves some looks onto the extra hair styles, and keeps the rest on the sim\'s own', () => {
    const styles = looks.map((a) => characterLook(a, 'designer').hair);
    const extra = styles.filter((h) => h >= 8).length / styles.length;
    expect(new Set(styles.filter((h) => h >= 8))).toEqual(new Set([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]));
    expect(extra).toBeGreaterThan(0.5);
    expect(extra).toBeLessThan(0.75);
    looks.forEach((a, i) => { if (styles[i] < 8) expect(styles[i]).toBe(a.hair); });
    expect(looks.map((a) => characterLook(a, 'designer').hair)).toEqual(styles);
  });
  it('wears a headscarf without a hat, and not with a masc voice', () => {
    for (const accessory of ['beanie', 'cap']) {
      const l = characterLook({ ...base, style: 15, accessory }, 'designer');
      expect([l.accessory, l.hatColor, l.linear.scarf.length]).toEqual(['none', null, 3]);
    }
    for (const a of looks) expect(characterLook(a, 'designer', null, 'masc').hair).not.toBe(15);
    expect(characterLook({ ...base, style: 15 }, 'designer').garment).toBeNull();
    expect(characterLook({ ...base, style: 15 }, 'marketer').garment).toBe('blazer');
  });
  it('under headphones or a support headset, gives only the extra styles that fit the band', () => {
    for (const a of looks) {
      for (const [app, role] of [[{ ...a, accessory: 'headphones' }, 'engineer'], [a, 'support']]) {
        const h = characterLook(app, role).hair;
        expect(h < 8 || HEADPHONE_HAIR.has(h)).toBe(true);
      }
    }
  });
  it('prints a role graphic on most shirts that show, and none under a tie, vest or blazer', () => {
    for (const role of ['sales', 'security', 'marketer']) for (const a of looks) expect(characterLook(a, role).print).toBeNull();
    for (const role of Object.keys(PRINTS)) {
      const prints = looks.map((a) => characterLook(a, role).print);
      const share = prints.filter(Boolean).length / prints.length;
      expect(share).toBeGreaterThan(0.5);
      expect(share).toBeLessThan(0.8);
      expect(new Set(prints.filter(Boolean))).toEqual(new Set(PRINTS[role]));
    }
    for (const list of Object.values(PRINTS)) for (const d of list) expect(DESIGNS[d], d).toBeTypeOf('function');
  });

  const share = (list, ok) => list.filter(ok).length / list.length;
  it('gives every kind of face to someone, the same one each time', () => {
    const faces = looks.map((a) => characterLook(a, 'designer').face);
    for (const [key, all] of [['eyes', EYES], ['brow', BROWS], ['beard', BEARDS], ['marks', MARKS], ['age', AGES]]) {
      expect(new Set(faces.map((f) => f[key])), key).toEqual(new Set(all));
      for (const v of all) expect([key, v, share(faces, (f) => f[key] === v) < 0.8]).toEqual([key, v, true]);
    }
    expect(looks.map((a) => characterLook(a, 'designer').face)).toEqual(faces);
    expect(new Set(faces.map((f) => f.tall))).toEqual(new Set([-2, -1, 0, 1, 2]));
  });
  it('ties no feature to a role, a skin or a build', () => {
    for (const a of looks.slice(0, 80)) {
      const own = characterLook(a, 'designer').face;
      for (const role of Object.keys(ROLE_COLORS)) expect(characterLook(a, role).face).toEqual(own);
      for (const build of [0, 2]) expect(characterLook({ ...a, build }, 'designer').face).toEqual(own);
    }
    const bySkin = [0, 1, 2, 3, 4, 5].map((skin) => share(looks.map((a) => characterLook({ ...a, skin }, 'designer').face), (f) => f.beard !== 'none'));
    for (const s of bySkin) { expect(s).toBeGreaterThan(0.35); expect(s).toBeLessThan(0.6); }
  });
  it('gives facial hair only to a masc voice', () => {
    for (const a of looks) expect(characterLook(a, 'designer', null, 'fem').face.beard).toBe('none');
    const masc = looks.map((a) => characterLook(a, 'designer', null, 'masc').face);
    expect(share(masc, (f) => f.beard !== 'none')).toBeGreaterThan(0.35);
    // Only the facial hair follows the voice.
    looks.forEach((a, i) => expect({ ...characterLook(a, 'designer', null, 'fem').face, beard: masc[i].beard }).toEqual(masc[i]));
  });
  it('keeps facial hair apart from any skin, in the hair\'s own colour or a darker shade of it', () => {
    const lum = ([r, g, b]) => r * 0.2126 + g * 0.7152 + b * 0.0722, l = (c) => lum(c) + 0.05;
    for (const hairColor of HAIRC) for (let skin = 0; skin < 6; skin++) for (const age of AGES) {
      const { linear } = characterLook({ ...base, hairColor, skin, face: { age, beard: 'full' } }, 'designer');
      const a = l(linear.beard), b = l(linear.skin), k = lum(linear.beard) / lum(linear.hairColor);
      expect([hairColor, skin, age, Math.max(a, b) / Math.min(a, b) >= 1.3, k <= 1.0001]).toEqual([hairColor, skin, age, true, true]);
      // No channel comes out lighter than the hair's by more than a touch of warmth.
      linear.beard.forEach((v, i) => expect(v).toBeLessThanOrEqual(linear.hairColor[i] * 1.05));
    }
    // Black hair comes with a black beard on every skin.
    for (let skin = 0; skin < 6; skin++) {
      const { linear } = characterLook({ ...base, hairColor: '#1c1c24', skin, face: { age: 'adult', beard: 'full' } }, 'designer');
      expect(linear.beard).toEqual(linear.hairColor);
    }
  });
  it('never puts facial hair under a headscarf, whatever the voice', () => {
    for (const a of looks) for (const voice of [null, 'fem', 'masc']) for (const role of [null, 'designer', 'support']) {
      const l = characterLook(a, role, null, voice);
      expect(l.hair === HEADSCARF && l.face.beard !== 'none').toBe(false);
    }
    expect(looks.some((a) => characterLook(a, null).hair === HEADSCARF)).toBe(true);
    expect(looks.some((a) => characterLook(a, null).face.beard !== 'none')).toBe(true);
  });
  it('deals nothing to a character whose look is set', () => {
    const drop = ({ shirt, pants, hairColor, skin, linear, face: { side, ...face }, ...l }) => ({ ...l, face });
    const set = looks.slice(0, 200).map((a) => drop(characterLook({ ...a, ...SET_LOOK, accessory: 'glasses', hair: 1, style: 1, print: null }, 'designer')));
    for (const l of set) expect(l).toEqual(set[0]);
  });
  it('gives every frame, earring and two-colour top to someone', () => {
    const all = looks.map((a) => characterLook({ ...a, accessory: 'glasses' }, 'designer'));
    expect(new Set(all.map((l) => l.frames.shape))).toEqual(new Set(FRAMES));
    expect(new Set(all.map((l) => l.ears.kind))).toEqual(new Set(EARS));
    expect(new Set(all.map((l) => l.top.cut))).toEqual(new Set(TOPS));
    expect(new Set(all.map((l) => l.shoes)).size).toBeGreaterThan(5);
    for (const l of all) expect([l.top.cut, !!l.top.trim, l.top.cut === 'stripes' && !!l.print]).toEqual([l.top.cut, l.top.cut !== 'plain', false]);
    expect(characterLook(looks[0], 'designer').frames).toBeNull();
  });
  it('puts nothing on an ear that is covered, and no second colour under a jacket', () => {
    for (const a of looks) {
      expect(characterLook({ ...a, accessory: 'headphones' }, 'engineer').ears.kind).toBe('none');
      expect(characterLook(a, 'support').ears.kind).toBe('none');
      expect(characterLook({ ...a, style: 19, ears: { kind: 'hoops' } }, 'designer').ears.kind).toBe('none');
      for (const role of ['marketer', 'sales']) expect(characterLook(a, role).top.cut).toBe('plain');
      expect(['plain', 'sleeves']).toContain(characterLook(a, 'security').top.cut);
    }
  });
  it('takes any feature an appearance names', () => {
    const f = characterLook({ ...base, face: { eyes: 'keen', beard: 'full', age: 'older', tall: 2 } }, 'sales').face;
    expect([f.eyes, f.beard, f.age, f.tall]).toEqual(['keen', 'full', 'older', 2]);
  });
});
