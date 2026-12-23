import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PALETTE } from './palette.js';
import * as THREE from 'three';
import { KIND, OUT, Soup, createSunMap, mix, pane, readMaterial, rgb } from './outdoors-bake.js';

// The JSON chunk of a .glb: a 12-byte header, then the chunk's length and type, then the text.
function glb(name) {
  const file = readFileSync(resolve(__dirname, `../../public/models/${name}.glb`));
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
}

// Each triangle's corners and the normal its vertices carry.
function triangles(soup) {
  const at = (i) => Array.from(soup.pos.subarray(i * 3, i * 3 + 3));
  return Array.from({ length: soup.n / 3 }, (_, t) => ({ p: [0, 1, 2].map((k) => at(t * 3 + k)), n: Array.from(soup.nor.subarray(t * 12, t * 12 + 3)).map((v) => v / 127) }));
}
function windsOutward({ p: [a, b, c], n }) {
  const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
  return (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2] > 0;
}

describe('the outdoors kit', () => {
  const kit = glb('out_kit'), names = kit.materials.map((m) => m.name);

  it('colours every material from the palette, a slot or a window group', () => {
    const kinds = Object.values(KIND);
    for (const name of names) {
      const m = readMaterial(name);
      if (m.type === 'c' || m.type === 'g') expect(PALETTE[m.key], name).toBeTruthy();
      expect(kinds, name).toContain(m.kind % 32);
    }
  });

  it('stands every piece on its own origin, so a layout can put it anywhere', () => {
    expect(kit.nodes.length).toBeGreaterThan(50);
    for (const node of kit.nodes) expect(node.translation ?? [0, 0, 0], node.name).toEqual([0, 0, 0]);
  });

  it('refuses a material name it cannot read', () => {
    for (const name of ['pal_leaf', 'c:leaf-tail', 'x:leaf']) expect(() => readMaterial(name), name).toThrow();
    expect(readMaterial('g:lamp_warm:18')).toEqual({ type: 'g', key: 'lamp_warm', at: 0.18, kind: 0 });
    expect(readMaterial('s:coat-armr')).toMatchObject({ type: 's', key: 'coat', kind: 32 * 4 });
  });
});

describe('the scenery soup', () => {
  it('faces every side of a box and a skirt outward, however it is turned', () => {
    for (const ry of [0, 0.7, Math.PI / 2, 4]) {
      const s = new Soup(4);
      s.box(3, 0, -2, 2, 1, 1, 'leaf', { ry });
      const all = triangles(s);
      expect(all).toHaveLength(10);
      for (const t of all) {
        expect(windsOutward(t)).toBe(true);
        const mid = [0, 1, 2].map((i) => t.p.reduce((a, q) => a + q[i], 0) / 3 - [3, 0.5, -2][i]);
        expect(mid.reduce((a, v, i) => a + v * t.n[i], 0)).toBeGreaterThan(0);
      }
    }
    const s = new Soup(4), ring = [[4, 4], [6, 4], [6, 7], [4, 7]];
    s.skirt([...ring].reverse(), 0, 1, 'leaf');
    for (const t of triangles(s)) {
      const mid = [0, 2].map((i) => t.p.reduce((a, q) => a + q[i], 0) / 3);
      expect((mid[0] - 5) * t.n[0] + (mid[1] - 5.5) * t.n[2]).toBeGreaterThan(0);
    }
  });

  it('splits into blocks of ground that hold every triangle once', () => {
    const s = new Soup(3), cell = 10;
    for (let i = 0; i < 12; i++) for (let k = 0; k <= i; k++) s.rect(i * 4 - 20, i * 4 - 19, k, k + 1, 0, 'leaf');
    const parts = s.geometries(cell, 30), corners = (g) => { const p = g.attributes.position; return Array.from({ length: p.count }, (_, i) => `${p.getX(i)},${p.getZ(i)}`); };
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.flatMap(corners).sort()).toEqual(corners(s.geometry()).sort());
    for (const g of parts.slice(0, -1)) {
      g.computeBoundingBox();
      expect(g.boundingBox.max.x - g.boundingBox.min.x).toBeLessThan(cell + 1);
    }
  });

  it('carries the ground on past the edges of its board, corners included, in the same colours', () => {
    const s = new Soup(3), by = 5;
    s.rect(-5, 5, -5, 1, 0, 'leaf', KIND.grass);
    s.rect(-5, 5, 1, 5, 0, 'leaf_dark');
    s.rect(-5, 5, -5, 5, -3, 'leaf_dark');  // under the board: not ground anybody sees
    s.box(0, 0, 0, 2, 1, 1, 'leaf');        // well inside: reaches no edge
    const more = s.apron({ x0: -5, x1: 5, z0: -5, z1: 5 }, by, -1), all = triangles(more);
    let area = 0;
    for (const t of all) {
      expect(windsOutward(t)).toBe(true);
      const [a, b, c] = t.p, mid = [0, 2].map((i) => (a[i] + b[i] + c[i]) / 3);
      expect(t.p.every((p) => p[1] === 0)).toBe(true);
      expect(Math.max(Math.abs(mid[0]), Math.abs(mid[1]))).toBeGreaterThan(5);
      area += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
    }
    expect(area).toBeCloseTo((10 + 2 * by) ** 2 - 10 ** 2, 3);
    // Out along x, each strip keeps its own colour.
    for (const [z, color] of [[-2, 'leaf'], [3, 'leaf_dark']]) {
      const i = all.findIndex((t) => t.p.every((p) => p[0] >= 5 && Math.abs(p[2]) <= 5) && t.p.some((p) => (p[2] - 1) * (z - 1) > 0));
      expect(Array.from(more.col.subarray(i * 12, i * 12 + 3))).toEqual([...rgb(color)]);
    }
  });

  it('keeps what it holds when it grows', () => {
    const s = new Soup(3);
    for (let i = 0; i < 5; i++) s.rect(i, i + 1, 0, 1, i, 'leaf', KIND.grass);
    const g = s.geometry();
    expect(g.attributes.position.count).toBe(30);
    expect(g.attributes.position.getY(29)).toBe(4);
    expect(Array.from(g.attributes.aCol.array.subarray(0, 4))).toEqual([...rgb('leaf'), KIND.grass]);
  });
});

describe('the sun map', () => {
  // Counts what each update draws, and into which target.
  function setup(most) {
    const drawn = [], parts = Array.from({ length: 6 }, () => ({ geometry: new THREE.BoxGeometry(1, 1, 1), of: { visible: true } }));
    let into = null;
    const renderer = { autoClear: true, getRenderTarget: () => null, setRenderTarget: (t) => { into = t ?? into; }, clear() {}, render: (scene) => drawn.push({ n: scene.children.filter((c) => c.visible).length, into }) };
    const map = createSunMap();
    map.set(parts, new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 3, 5)), 64, most);
    return { map, renderer, drawn, parts };
  }
  const SUN = [new THREE.Vector3(0.2, 0.9, 0.3), new THREE.Vector3(0.4, 0.8, 0.3)];

  it('draws a moved sun over several frames, and shows it only when it is whole', () => {
    const { map, renderer, drawn, parts } = setup(20);
    map.draw(renderer, SUN[0]);
    expect(drawn.map((d) => d.n)).toEqual([6]);
    const shown = OUT.uSunMap.value;
    map.draw(renderer, SUN[1]);
    map.draw(renderer, SUN[1]);
    expect(OUT.uSunMap.value).toBe(shown);
    map.draw(renderer, SUN[1]);
    expect(drawn.map((d) => d.n)).toEqual([6, 2, 2, 2]);
    expect(OUT.uSunMap.value).not.toBe(shown);
    expect(OUT.uSunMap.value).toBe(drawn.at(-1).into.depthTexture);
    map.draw(renderer, SUN[1]);
    expect(drawn).toHaveLength(4);
    parts[0].of.visible = false;            // a turned view: at once
    map.draw(renderer, SUN[1]);
    expect(drawn.at(-1).n).toBe(5);
  });

  it('draws it in one go when nothing limits it, or when it is asked for whole', () => {
    const { map, renderer, drawn } = setup();
    for (const s of SUN) map.draw(renderer, s);
    expect(drawn.map((d) => d.n)).toEqual([6, 6]);
    const some = setup(20);
    some.map.draw(some.renderer, SUN[0]);
    some.map.draw(some.renderer, SUN[1]);        // part way through one sun when another is wanted whole
    some.map.draw(some.renderer, SUN[0], true);
    expect(some.drawn.map((d) => d.n)).toEqual([6, 2, 6]);
    expect(OUT.uSunMap.value).toBe(some.drawn.at(-1).into.depthTexture);
  });
});

describe('outdoor colours', () => {
  it('mix palette keys and refuse unknown ones', () => {
    expect(mix('leaf', 'soil', 0)).toBe(PALETTE.leaf);
    expect(mix('leaf', 'soil', 1)).toBe(PALETTE.soil);
    expect(() => rgb('no_such_colour')).toThrow();
  });

  it('light about the asked share of windows, and none at zero', () => {
    const lit = (share) => Array.from({ length: 2000 }, (_, i) => pane(i % 40, i, share)).filter((w) => w.glow[3] < 255).length / 2000;
    expect(lit(0)).toBe(0);
    expect(lit(0.5)).toBeGreaterThan(0.44);
    expect(lit(0.5)).toBeLessThan(0.56);
  });
});
