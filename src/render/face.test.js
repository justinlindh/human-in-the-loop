import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { EYES, BROWS, AGES, IRIS } from './look.js';
import { PALETTE, SKINS } from './palette.js';
import { createLighting } from './lighting.js';
import { bakedMaterial } from './bake.js';
import { createFaceGeometry, eyeColors, faceWeights, faceMetrics, bakeFace, closeEyes, EXPRESSIONS, EYE_SHAPES, MORPHS, OPEN_MOUTHS } from './face.js';

const geo = createFaceGeometry({ ink: { color: new THREE.Color(0.1, 0.1, 0.1) }, shine: { color: new THREE.Color(1, 1, 1) } });
const m = (name) => faceMetrics(geo, faceWeights(name));
const ok = m('ok');

// What each expression has to show, measured on the face geometry (metres, head space).
const RULES = {
  delighted: (x) => x.mouthCorner >= 0.02 && x.mouthOpen >= 0.025 && x.lidGap <= 0.035 && x.browLift >= 0.006,
  beaming: (x) => x.mouthCorner >= 0.02 && x.mouthOpen >= 0.025 && x.lidGap >= ok.lidGap * 0.95 && x.browLift >= 0.006,
  shocked: (x) => x.mouthOpen >= 0.03 && x.lidGap >= ok.lidGap * 1.1 && x.browLift >= 0.012,
  flat: (x) => Math.abs(x.mouthCorner) <= 0.003 && x.lidGap <= ok.lidGap * 0.85,
  coasting: (x) => Math.abs(x.mouthCorner) <= 0.003 && x.lidGap <= ok.lidGap * 0.85,
  panicked: (x) => x.browTilt >= 0.012 && x.lidGap >= ok.lidGap * 1.05,
  gritted: (x) => x.browTilt <= -0.012 && x.mouthOpen >= 0.012,
  sad: (x) => x.mouthCorner <= -0.012 && x.browTilt >= 0.012 && x.gazeY < 0,
  smug: (x) => x.mouthCorner >= 0.005 && x.lidGap <= ok.lidGap * 0.9,
  sideeye: (x) => Math.abs(x.gazeX) >= 0.005 && x.lidGap <= ok.lidGap * 0.9,
  burnout: (x) => x.shine <= 0.002 && x.lidGap >= 0.04 && x.lidGap <= ok.lidGap * 0.85 && x.gazeY < 0 && x.mouthCorner <= -0.006,
  ok: (x) => x.mouthCorner >= 0.01 && x.lidGap >= 0.08,
  questioning: (x) => x.browLift >= 0.006 && x.lidGap >= ok.lidGap && Math.abs(x.mouthCorner) <= 0.006,
  tired: (x) => x.lidGap <= ok.lidGap * 0.75 && x.browTilt >= 0.006 && x.gazeY < 0,
  worried: (x) => x.browTilt >= 0.012 && x.mouthOpen <= ok.mouthOpen && x.mouthCorner <= 0 && x.lidGap >= ok.lidGap * 0.95 && Math.abs(x.gazeX) >= 0.004,
  relieved: (x) => x.lidGap <= 0.03 && x.shine <= 0.002 && x.mouthCorner >= 0.01 && x.mouthOpen >= 0.018 && x.browTilt >= 0.006,
  frustrated: (x) => x.browTilt <= -0.012 && x.mouthCorner <= -0.01 && x.mouthOpen <= ok.mouthOpen && x.lidGap <= ok.lidGap * 0.95,
  proud: (x) => x.mouthCorner >= ok.mouthCorner + 0.004 && x.mouthOpen <= ok.mouthOpen && x.lidGap <= ok.lidGap * 0.8 && x.browLift >= 0.01,
  awed: (x) => x.mouthOpen >= 0.025 && x.lidGap >= ok.lidGap * 1.05 && x.browLift >= 0.01 && x.gazeY >= 0.005,
  sheepish: (x) => x.mouthCorner >= 0.004 && x.browTilt >= 0.01 && x.gazeY < 0 && Math.abs(x.gazeX) >= 0.004,
  // Rolled up: the eye sits higher than in any other face by ROLL_CLEAR (see below), with no catchlight.
  // The white under it has a test of its own.
  eyeroll: (x) => x.lidGap <= ok.lidGap * 0.9 && x.shine <= 0.002 && x.mouthCorner <= 0 && x.browLift >= 0.006,
};
const ROLL_CLEAR = 0.008;
// proud is the level-up face, shown often: it has to stand clear of the resting face.
const PROUD_FROM_OK = 0.025;

describe('face', () => {
  it('has a rule for every expression, and each one passes', () => {
    expect(Object.keys(RULES).sort()).toEqual(Object.keys(EXPRESSIONS).sort());
    for (const [name, rule] of Object.entries(RULES)) expect([name, rule(m(name))]).toEqual([name, true]);
  });

  // Two expressions closer than this over the measures (mm) read as one face at default zoom.
  // flat is coasting's alias.
  it('keeps every expression apart from its nearest neighbour', () => {
    const keys = ['mouthCorner', 'mouthOpen', 'browTilt', 'browLift', 'lidGap', 'gazeX', 'gazeY', 'shine'];
    const names = Object.keys(EXPRESSIONS).filter((n) => n !== 'flat');
    const all = Object.fromEntries(names.map((n) => [n, m(n)]));
    for (const a of names) for (const b of names) {
      if (a >= b) continue;
      const d = Math.hypot(...keys.map((k) => (all[a][k] - all[b][k]) * 1000));
      expect([a, b, d >= 10]).toEqual([a, b, true]);
    }
  });

  it('rolls the eyes higher than any other face looks up, and keeps proud well clear of ok', () => {
    const roll = m('eyeroll').gazeY;
    for (const n of Object.keys(EXPRESSIONS)) if (n !== 'eyeroll') expect([n, roll - m(n).gazeY >= ROLL_CLEAR]).toEqual([n, true]);
    const keys = ['mouthCorner', 'mouthOpen', 'browTilt', 'browLift', 'lidGap', 'gazeX', 'gazeY', 'shine'];
    const p = m('proud');
    expect(Math.hypot(...keys.map((k) => p[k] - ok[k]))).toBeGreaterThanOrEqual(PROUD_FROM_OK);
  });

  // A blink reads as a blink in every face: each closes to the resting face's closed line.
  it('closes every expression\'s eyes to the same line', () => {
    const shut = (n) => faceMetrics(geo, closeEyes(faceWeights(n))).lidGap;
    const rest = shut('ok');
    for (const n of Object.keys(EXPRESSIONS)) expect([n, Math.abs(shut(n) - rest) <= 0.002]).toEqual([n, true]);
    for (const k of EYE_SHAPES) expect(MORPHS).toContain(k);
  });

  // The dark inside of the mouth and the teeth: out where a strong face opens it, else under the skin.
  it('shows teeth and the inside of the mouth only in the open-mouthed faces', () => {
    const [a, c, b] = [0.218, 0.2, 0.196];   // the plain head's half-axes, and 0.22 its centre
    const lift = (name, part, extra = {}) => {
      const w = faceWeights(name), [from, to] = geo.userData.ranges[part];
      for (const [k, v] of Object.entries(extra)) w[MORPHS.indexOf(k)] = v;
      const p = bakeFace(geo, w).attributes.position.array, out = [];
      for (let i = from; i < to; i++) out.push(Math.hypot(p[i * 3] / a, (p[i * 3 + 1] - 0.22) / b, p[i * 3 + 2] / c) - 1);
      return out;
    };
    const parts = ['throatTop', 'throatLow', 'teethTop', 'teethLow'];
    const opens = (n) => Object.keys(EXPRESSIONS[n]).some((k) => OPEN_MOUTHS[k]);
    expect(Object.keys(EXPRESSIONS).filter(opens).sort()).toEqual(['beaming', 'delighted', 'gritted', 'panicked', 'shocked']);
    for (const n of Object.keys(EXPRESSIONS)) for (const part of parts) {
      if (opens(n)) expect([n, part, Math.min(...lift(n, part)) > 0]).toEqual([n, part, true]);
      else for (const talk of [0, 1]) expect([n, part, talk, Math.max(...lift(n, part, { talk })) < 0]).toEqual([n, part, talk, true]);
    }
  });

  // A day's beard is a patch on the skin all round the mouth: an open mouth has to lie over it.
  it('keeps an open or talking mouth in front of a day\'s beard', () => {
    const colors = { ink: { color: new THREE.Color(0.1, 0.1, 0.1) }, shine: { color: new THREE.Color(1, 1, 1) } };
    const g = createFaceGeometry(colors, null, { beard: 'stubble' }), { ranges } = g.userData;
    const partAt = (i) => Object.keys(ranges).find((k) => i >= ranges[k][0] && i < ranges[k][1]);
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), ahead = new THREE.Vector3(0, 0, -1);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const n of Object.keys(EXPRESSIONS)) for (const talk of [0.3, 0.6, 1]) {
      const w = faceWeights(n);
      w[MORPHS.indexOf('talk')] = talk;
      const head = new THREE.Mesh(bakeFace(g, w), material), p = head.geometry.attributes.position, covered = [];
      // Down each column of the mouth, clear of its corners.
      for (let i = ranges.mouth[0] + 4; i < ranges.mouth[1] - 4; i += 2) for (const k of [0.25, 0.5, 0.75]) {
        from.set(p.getX(i), p.getY(i) + (p.getY(i + 1) - p.getY(i)) * k, 1);
        ray.set(from, ahead);
        const part = partAt(ray.intersectObject(head)[0]?.face.a);
        if (!/^(mouth|throat|teeth)/.test(part)) covered.push(part);
      }
      expect([n, talk, covered]).toEqual([n, talk, []]);
    }
  });

  it('names only known morphs in every expression', () => {
    for (const e of Object.values(EXPRESSIONS)) for (const k of Object.keys(e)) expect(MORPHS).toContain(k);
  });

  it('keeps every morph the same length as the basis, so blends stay in step', () => {
    const n = geo.attributes.position.count * 3;
    expect(geo.morphAttributes.position).toHaveLength(MORPHS.length);
    for (const a of geo.morphAttributes.position) expect(a.array.length).toBe(n);
  });

  it('bakes a fixed face equal to the blended one (Low quality)', () => {
    const w = faceWeights('shocked');
    const baked = bakeFace(geo, w);
    const morphed = geo.attributes.position.array.slice();
    geo.morphAttributes.position.forEach((a, k) => { for (let i = 0; i < morphed.length; i++) morphed[i] += a.array[i] * w[k]; });
    const b = baked.attributes.position.array;
    let worst = 0;
    for (let i = 0; i < b.length; i++) worst = Math.max(worst, Math.abs(b[i] - morphed[i]));
    expect(worst).toBeLessThan(1e-6);
  });

  // The rules above hold for the plain face; every other eye, brow and age has to keep the ones that
  // tell a mood apart: open against shut, wide against heavy-lidded, and brows up against down.
  it('keeps moods apart on every kind of face', () => {
    const colors = { ink: { color: new THREE.Color(0.1, 0.1, 0.1) }, shine: { color: new THREE.Color(1, 1, 1) } };
    for (const eyes of EYES) for (const brow of BROWS) for (const age of AGES) {
      const g = createFaceGeometry(colors, null, { eyes, brow, age, marks: 'freckles', beard: 'stubble' });
      const of = (n) => faceMetrics(g, faceWeights(n)), who = `${eyes} ${brow} ${age}`, rest = of('ok');
      const shut = faceMetrics(g, closeEyes(faceWeights('ok'))).lidGap;
      expect([who, 'shut', shut < rest.lidGap * 0.35]).toEqual([who, 'shut', true]);
      expect([who, 'heavy', of('coasting').lidGap < rest.lidGap * 0.92]).toEqual([who, 'heavy', true]);
      expect([who, 'wide', of('shocked').lidGap > rest.lidGap * 1.08]).toEqual([who, 'wide', true]);
      expect([who, 'angry', of('gritted').browTilt < rest.browTilt - 0.01]).toEqual([who, 'angry', true]);
      expect([who, 'sad', of('sad').browTilt > rest.browTilt + 0.01]).toEqual([who, 'sad', true]);
    }
  });

  // The contrast of two colours (1: none), as for text.
  const Y = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b + 0.05, contrast = (a, b) => Math.max(Y(a), Y(b)) / Math.min(Y(a), Y(b));
  it('has eyes that stand off every skin in every eye colour, and never one dark patch', () => {
    const ink = new THREE.Color(PALETTE.eye);
    // Plain light, then an outage's red light by day and by night, on the side of a face toward the sun.
    const l = createLighting(new THREE.Scene()), sh = { uniforms: {}, vertexShader: '', fragmentShader: '' }, half = new THREE.Color();
    bakedMaterial().onBeforeCompile(sh);
    l.setAlarm(1);
    const red = (t) => { l.setTimeOfDay(t); half.copy(l.hemi.color).lerp(l.hemi.groundColor, 0.5).multiplyScalar(l.hemi.intensity); return l.sun.color.clone().multiplyScalar(l.sun.intensity * 0.6).add(half).add(sh.uniforms.uLeast.value).multiplyScalar(1 / Math.PI); };
    const LIGHTS = { plain: new THREE.Color(1, 1, 1), 'red day': red(0.5), 'red night': red(0.95) };
    expect(LIGHTS['red night'].r).toBeGreaterThan(LIGHTS['red night'].g * 1.8);
    const softer = [];
    for (const s of SKINS) for (const k of IRIS) for (const [light, by] of Object.entries(LIGHTS)) {
      const skin = new THREE.Color(s), own = new THREE.Color(PALETTE[k]), { iris, ring, white } = eyeColors(skin, own), who = `${s} ${k} ${light}`;
      const seen = (a, b) => contrast(a.clone().multiply(by), b.clone().multiply(by));
      // White, iris and dark eye are three separate things on everybody.
      expect(seen(iris, white), who).toBeGreaterThan(1.7);
      expect(seen(iris, ink), who).toBeGreaterThan(light === 'plain' ? 1.5 : 1.2);
      if (!ring) {
        // The ring is as dark as the eye, and the skin is light enough for it.
        expect(seen(ink, skin), who).toBeGreaterThan(3.5);
        expect(iris, who).toBe(own);
        continue;
      }
      softer.push(s);
      expect(seen(white, ring), who).toBeGreaterThan(2.5);
      expect(seen(skin, ring), who).toBeGreaterThan(1);
      if (Y(skin) < 0.2) expect(seen(iris, skin), who).toBeGreaterThan(light === 'plain' ? 1.7 : 1.3);
    }
    expect([...new Set(softer)]).toEqual(SKINS.slice(2));
  });

  it('shows the white round the eye, never through a shut lid, and draws a light eye the same size', () => {
    const c = (v) => ({ color: new THREE.Color(v, v, v) }), plain = { ink: c(0.1), shine: c(1), white: c(0.8), ring: c(0.05) };
    const g = createFaceGeometry(plain, null, { light: true }), of = (geo, id) => geo.userData.ranges[id];
    expect(g.index.count).toBeLessThan(geo.index.count);
    const size = (geo) => { const [a, b] = of(geo, 'eye1'), box = new THREE.Box3(); for (let i = a; i < b; i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(geo.attributes.position, i)); return box.getSize(new THREE.Vector3()).toArray(); };
    expect(size(g)).toEqual(size(geo));
    const depth = (w) => { const p = bakeFace(g, w).attributes.position, mid = (id) => { const [a, b] = of(g, id); let z = -9; for (let i = a; i < b; i++) z = Math.max(z, p.getZ(i)); return z; }; return mid('white1') - mid('eye1'); };
    expect(depth(closeEyes(faceWeights('ok')))).toBeLessThan(-0.005);
    expect(depth(faceWeights('delighted'))).toBeLessThan(-0.005);
  });

  // Two dark ovals would sink into a dark skin: the white has to fill the lower part of a rolled eye.
  it('shows the dark of a rolled eye over a broad white, in every kind of eye, detailed or light', () => {
    const colors = { ink: { color: new THREE.Color(0.1, 0.1, 0.1) }, shine: { color: new THREE.Color(1, 1, 1) } };
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), ahead = new THREE.Vector3(0, 0, -1);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const light of [false, true]) for (const eyes of EYES) for (const age of AGES) for (const s of [-1, 1]) {
      const g = createFaceGeometry(colors, null, { eyes, age, light }), { ranges } = g.userData, who = `${eyes} ${age} ${light} ${s}`;
      const partAt = (i) => Object.keys(ranges).find((k) => i >= ranges[k][0] && i < ranges[k][1]);
      const face = new THREE.Mesh(bakeFace(g, faceWeights('eyeroll')), material), box = new THREE.Box3();
      const [a, b] = ranges[`eye${s}`];
      for (let i = a; i < b; i++) box.expandByPoint(from.fromBufferAttribute(face.geometry.attributes.position, i));
      // What shows down the middle of the eye, from its top to its lower rim.
      const seen = [];
      for (let k = 1; k < 40; k++) {
        from.set((box.min.x + box.max.x) / 2, box.max.y + (box.min.y - box.max.y) * (k / 40), 1);
        ray.set(from, ahead);
        const part = partAt(ray.intersectObject(face)[0]?.face.a);
        seen.push(part === `white${s}` ? 'w' : 'd');
      }
      expect([who, seen.join('')]).toEqual([who, expect.stringMatching(/^d{12,27}w{11,26}d{0,3}$/)]);
    }
  });

  it('stays on the front of the head and above its surface', () => {
    const p = geo.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) expect(p[i + 2]).toBeGreaterThan(0.1);
  });
});
