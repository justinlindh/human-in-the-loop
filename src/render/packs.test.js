import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

async function load(mod, query = '') {
  vi.stubGlobal('location', { search: query });
  return import(mod);
}

const company = (packs) => ({ era: { id: 'classic' }, founding: packs ? { packs } : {} });

test('a company without founding.packs has the two base packs', async () => {
  const m = await load('./packs.js');
  expect([...m.packsOf(company())]).toEqual(m.BASE_PACKS);
  expect(m.packOn(company(), 'cubicle_classics')).toBe(true);
  expect(m.packOn(company(), 'throwback')).toBe(false);
  expect(m.packOn(company(['throwback']), 'throwback')).toBe(true);
  expect(m.packOn(company(['throwback']), 'cubicle_classics')).toBe(false);
});

test('?packs overrides the state', async () => {
  const m = await load('./packs.js', '?packs=incident_room,rival_trophies');
  expect(m.packOn(company(['throwback']), 'throwback')).toBe(false);
  expect(m.packOn(company(), 'incident_room')).toBe(true);
});

test('Throwback dresses one person in four in a period look, fixed per person', async () => {
  const w = await load('./wardrobe.js');
  expect(w.wardrobeEra(company())).toBe(null);
  expect(w.wardrobeEra(company(['throwback']))).toBe('throwback');
  const people = Array.from({ length: 200 }, (_, i) => ({ skin: i % 6, hair: i % 8, style: (i * 7) % 8, hairColor: `#${(i * 2654435761 >>> 8).toString(16).padStart(6, '0').slice(0, 6)}`, shirt: '#336699', pants: '#222222' }));
  const looks = people.map((p) => w.wardrobeLook(p, 'throwback'));
  const dressed = looks.filter(Boolean);
  expect(dressed.length / people.length).toBeGreaterThan(0.15);
  expect(dressed.length / people.length).toBeLessThan(0.35);
  expect(new Set(dressed.map((l) => l.era)).size).toBeGreaterThan(1);
  expect(dressed.some((l) => l.cut === 'tee')).toBe(true);
  expect(people.map((p) => w.wardrobeLook(p, 'throwback'))).toEqual(looks);
});

test('Throwback keeps a CRT on every third desk where the era has none', async () => {
  const m = await load('./era-art.js', '?eras');
  m.syncEraArt(company(['throwback']));
  expect([0, 1, 2, 3, 4, 5].map((s) => m.throwbackCrt(s, 'classic'))).toEqual([false, true, false, false, true, false]);
  expect(m.eraArtWanted(company(['throwback']))).toBe(true);
  m.syncEraArt(company());
  expect(m.throwbackCrt(1, 'classic')).toBe(false);
  expect(m.eraArtWanted(company())).toBe(false);
});

test('the dartboard and the outlasted plaque hang clear of everything on the walls', async () => {
  const { rivalSpot, PLAQUE, BOARD_W } = await load('./rival.js');
  const L = { W: 16, D: 12 };
  for (const w of [PLAQUE.w, BOARD_W]) {
    const clear = (s, busy) => busy.filter((b) => b.wall === s.wall).every((b) => s.at + w / 2 <= b.a || s.at - w / 2 >= b.b);
    expect(rivalSpot(L, [], 2, w)).toEqual({ wall: 'x', at: 2 });
    const sign = [{ wall: 'x', a: 1.5, b: 3.0 }];
    const s = rivalSpot(L, sign, 2, w);
    expect(s.wall).toBe('x');
    expect(clear(s, sign)).toBe(true);
    expect(Math.abs(s.at - 2)).toBeLessThan(1.3);
    const full = [{ wall: 'x', a: -6, b: 6 }, { wall: 'z', a: -8, b: -5 }];
    const z = rivalSpot(L, full, 2, w);
    expect(z.wall).toBe('z');
    expect(clear(z, full)).toBe(true);
    expect(rivalSpot(L, [{ wall: 'x', a: -6, b: 6 }, { wall: 'z', a: -8, b: 8 }], 2, w)).toBe(null);
  }
});
