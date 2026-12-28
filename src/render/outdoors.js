import * as THREE from 'three';
import { Soup, Pools, OUT, APRON, seeded, hasPiece, sceneryMaterial, apronMaterial, poolMaterial, blobMaterial, createSunMap } from './outdoors-bake.js';
import { ALL_TURNS, TURNS, ROAD, PAINT, OWN_TOP, freshPaint } from './outdoors-layout.js';

// The world outside the office as meshes, from a layout (outdoors-stages.js): the still scenery, its
// sun shadow, light on the ground at night, and the parts that move: cars, passers-by, birds. The
// office's windows show a picture of this same scenery.

const UNDERSIDES = 0.7;            // moving pieces stand on the ground: no underside below this shows
const BLOCK = { high: 12, low: 8 };   // metres of ground drawn, or skipped, together
export const APRON_OUT = [10, 34];       // metres past the board where the extra ground starts to thin, and ends
const pieces = new Map();
// A kit piece in given colours as geometry of its own, for things that move.
function pieceGeometry(name, slots) {
  const key = `${name}|${JSON.stringify(slots)}`;
  let g = pieces.get(key);
  if (!g) { const s = new Soup(2048, UNDERSIDES); s.kit(name, 0, 0, 0, { slots }); g = s.geometry(); pieces.set(key, g); }
  return g;
}
function movingPiece(name, slots, lite) {
  const o = new THREE.Mesh(pieceGeometry(name, slots), sceneryMaterial(lite));
  o.userData.noAO = true;
  return o;
}

const CARS = ['car_hatch', 'car_sedan', 'car_van', 'car_hatch', 'car_pickup', 'car_sedan', 'shuttle'];
let beam = null;
// A car for the street, picked by a roll in 0..1, in a paint no car in `taken` wears. Suburban streets
// see no shuttle bus.
export function streetCar(roll, lite, inTown = true, taken = []) {
  if (!beam) { const p = new Pools(); p.add(2.3, 0.03, 0, 1.6, 0.75, 'out_headlight', 0.55); beam = p.geometry(); }
  const n = Math.floor(roll * 997), name = CARS[n % (inTown ? 7 : 6)], bus = name === 'shuttle';
  const g = new THREE.Group(), lights = new THREE.Mesh(beam, poolMaterial());
  lights.renderOrder = 3;
  lights.userData.noAO = true;
  const paint = bus ? 'fabric_teal' : freshPaint(Math.floor(n / 7) % PAINT.length, taken);
  g.add(movingPiece(name, { paint, cloth: 'laminate', cloth2: 'pot_cream' }, lite), lights);
  g.userData.paint = paint;
  g.userData.len = bus ? 3.64 : 2.28;
  g.userData.noAO = true;
  return g;
}

// Passers-by wear long coats in colours the staff never do.
const COATS = [['out_yellow', 'out_blue_pale'], ['out_blossom', 'paper'], ['out_clay', 'ink'], ['out_window', 'fabric_mustard']];   // coat, and hat or umbrella
const LEGS = ['metal_dark', 'slab_edge', 'out_grille'], HAIR = ['wood_walnut', 'ink', 'out_brick_red', 'wood_honey'];
const DOGS = ['wood_dark', 'wood_light', 'pot_cream'];
const DOG_SIDE = 0.2, DOG_AHEAD = 0.75, MOVER_BLOBS = 40;

// What the office's windows look out on: where the view stands past the wall and what it looks at.
const VIEWS = [
  ({ hd, plot }) => (plot ? [[-0.5, 1.5, -hd - 0.6], [-5, 0.9, -hd - 8]] : [[1.6, 1.5, -hd - 0.6], [0.6, 0.75, -hd - 8]]),
  ({ hw, hd }) => [[-hw - 0.4, 2.4, 0], [-hw - 9, -3.6, hd + 3]],
  ({ hd, plot }) => (plot ? [[-2.5, 2.2, -hd - 0.4], [-7, 0.9, -hd - 12]] : [[-3, 2.2, -hd - 0.4], [1.5, 0.9, -hd - 12]]),
];
const AIR_DAY = new THREE.Color(0.8, 0.88, 0.92), AIR_NIGHT = new THREE.Color(0.03, 0.045, 0.1);

const sunMap = createSunMap();
const tmp = new THREE.Vector3(), grey = new THREE.Color(), m4 = new THREE.Matrix4();

function blobMesh() {
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), uv = g.attributes.uv, at = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) { at[i * 2] = uv.getX(i) * 2 - 1; at[i * 2 + 1] = uv.getY(i) * 2 - 1; }
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 2));
  g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(uv.count * 3).fill(0.04), 3));
  const blobs = new THREE.InstancedMesh(g, blobMaterial(), MOVER_BLOBS);
  blobs.frustumCulled = false; blobs.renderOrder = 1; blobs.count = 0; blobs.userData.noAO = true;
  return blobs;
}

// parent: the group it is built into; scene and root: the whole scene and the surroundings' own
// group, which is all the window picture shows.
// from: the size { W, D } of the old office still standing here while the new one is on its way, or null.
export function buildOutdoors(lay, { parent, scene, root, from = null }) {
  const { gy, lite, ext } = lay, group = new THREE.Group(), owned = [], sides = [], casters = [];
  group.name = 'outdoors';
  OUT.uHome.value.set(lay.hw, lay.hd, lay.up ? 0 : 0.7);   // upstairs, the glow stays above the street
  const add = (geometry, material = sceneryMaterial(lite)) => {
    const o = new THREE.Mesh(geometry, material);
    o.frustumCulled = false; o.matrixAutoUpdate = false; o.userData.noAO = true;
    owned.push(geometry);
    group.add(o);
    return o;
  };
  // Drawn after the office and nearest first (applyYaw), the ground last and its top layer first, so
  // what something else covers is never shaded.
  add(lay.ground.geometry(true)).renderOrder = 3;
  const blocks = [];
  let topY = 4;
  for (const [mask, soup] of lay.groups) {
    if (!soup.n) continue;
    for (const geometry of soup.geometries(...(lite ? [BLOCK.low, 600] : [BLOCK.high]))) {
      const o = add(geometry);
      o.userData.mask = mask;
      o.frustumCulled = true;
      geometry.computeBoundingBox();
      topY = Math.max(topY, geometry.boundingBox.max.y);
      blocks.push({ o, mid: geometry.boundingBox.getCenter(new THREE.Vector3()) });
      if (mask !== ALL_TURNS) sides.push(o);
      casters.push({ geometry, of: o });
    }
  }
  // The office itself, so its shadow falls on the ground outside. Until a new one lands the old, smaller
  // one casts it, or the ground it stands on would lie in the shadow of an office that isn't there yet.
  const home = { visible: !from }, old = { visible: !!from };
  const block = (w, d, y0, y1, of) => {
    const geometry = new THREE.BoxGeometry(w, y1 - y0, d).translate(0, (y0 + y1) / 2, 0);
    owned.push(geometry);
    casters.push({ geometry, of });
  };
  block(2 * lay.hw, 2 * lay.hd, gy, gy + lay.up + 2.6, home);
  if (from) {
    block(from.W, from.D, gy, 2.6, old);
    if (lay.up) block(2 * lay.hw, 2 * lay.hd, gy, gy + lay.up - OWN_TOP, old);
  }
  sunMap.set(casters, new THREE.Box3(new THREE.Vector3(ext.x0, gy, ext.z0), new THREE.Vector3(ext.x1, Math.min(topY, 16), ext.z1)), lite ? 1024 : 4096, lite ? 1200 : 6000);
  const pools = add(lay.pools.geometry(), poolMaterial());
  pools.renderOrder = 2;

  const roll = seeded(31), live = (name, slots) => { const o = movingPiece(name, slots, lite); group.add(o); return o; };
  const people = lay.walks.flatMap((way, w) => {
    const segs = way.pts.slice(1).map((b, i) => { const a = way.pts[i]; return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; }), len = segs.reduce((sum, s) => sum + s.len, 0);
    return Array.from({ length: way.n }, (_, i) => {
      const k = (w * 3 + i * 5) % 4, [coat, hat] = COATS[(k + w) % 4];
      const slots = { coat, hat, skin: `skin_${Math.floor(roll() * 6)}`, hair: HAIR[(w + i) % 4], legs: LEGS[(w + i) % 3], flower: 'out_pink' };
      return {
        segs, len, at: ((i + roll() * 0.6) / way.n) * len, speed: 0.62 + roll() * 0.25, dir: i % 2 ? -1 : 1, side: i % 2 ? 0.22 : -0.22,
        mesh: live(`walker_${'abcd'[k]}`, slots), dog: way.dog && i === 0 ? live('dog', { hair: DOGS[w % 3] }) : null,
      };
    });
  });
  const birds = !lite && hasPiece('bird') ? [0, 1, 2, 3, 4].map(() => live('bird', {})) : [];
  const blobs = blobMesh();
  owned.push(blobs.geometry);
  group.add(blobs);
  parent.add(group);

  // ---- the windows' picture, redrawn only when the light changes

  const view = new THREE.WebGLRenderTarget(lite ? 256 : 512, lite ? 208 : 416, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
  view.texture.anisotropy = 4;
  view.texture.repeat.y = -1; view.texture.offset.y = 1;   // the window panes' UVs run top down
  const eye = new THREE.PerspectiveCamera(46, 1.23, 0.1, 120);
  { const [at, to] = VIEWS[lay.stage](lay); eye.position.set(...at); eye.lookAt(...to); eye.updateMatrixWorld(); }
  let viewKey = '';
  function drawView(renderer, night, windows) {
    const key = `${Math.round(night * 12)}|${windows}`;
    if (key === viewKey) return;
    viewKey = key;
    const was = new Map(), show = (o, on) => { if (!was.has(o)) was.set(o, o.visible); o.visible = on; };
    for (const o of scene.children) if (o !== root && !o.isLight) show(o, false);
    for (const o of [blobs, ...birds, ...people.flatMap((p) => [p.mesh, p.dog])]) if (o) show(o, false);
    for (const o of sides) show(o, true);
    if (lite) show(pools, false);   // drawing them into the picture takes a shader of its own
    const target = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(view);
    renderer.clear();
    grey.copy(AIR_DAY).lerp(AIR_NIGHT, night);
    OUT.uAir.value.set(grey.r, grey.g, grey.b, 0.26);
    renderer.render(scene, eye);
    OUT.uAir.value.w = 0;
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = auto;
    for (const [o, on] of was) o.visible = on;
  }

  // ---- each frame

  // Outside, the sun is a little weaker and less orange than in the office and the sky fills more, so
  // the ground keeps its own colours and the office stays the warmest, brightest thing.
  function light({ sun, hemi }, night, windows) {
    OUT.uNight.value = night;
    OUT.uWin.value = windows;
    OUT.uCloud.value = lite ? 0 : 0.3 * (1 - night);
    OUT.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    const l = sun.color.r * 0.3 + sun.color.g * 0.55 + sun.color.b * 0.15;
    OUT.uSunColor.value.copy(sun.color).lerp(grey.setScalar(l), 0.3).multiplyScalar(sun.intensity * (0.9 + 0.3 * night));
    OUT.uSky.value.copy(hemi.color).lerp(grey.setScalar(0.85), 0.45 * (1 - night)).multiplyScalar(hemi.intensity * (1.3 + 1.1 * night));
    OUT.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity * (0.95 + 0.85 * night));
  }

  let time = 0, flock = -6, n = 0, undrawn = 0;
  const now = { night: 0, windows: 1 };   // as of the last update
  const blob = (x, y, z, rx, rz, ry = 0) => { if (n < MOVER_BLOBS) blobs.setMatrixAt(n++, m4.makeRotationY(ry).scale(tmp.set(rx, 1, rz)).setPosition(x, y, z)); };

  // Passers-by walk their way from end to end and start again, growing in and out at its ends; a dog
  // keeps to its walker's side.
  function stroll(p, dt) {
    p.at = (p.at + p.speed * p.dir * dt + p.len) % p.len;
    let s = p.at, i = 0;
    while (i < p.segs.length - 1 && s > p.segs[i].len) s -= p.segs[i++].len;
    const { a, b, len } = p.segs[i], ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, k = Math.max(0.001, Math.min(1, p.at / 0.5, (p.len - p.at) / 0.5));
    const x = a[0] + ux * s - uz * p.side, z = a[1] + uz * s + ux * p.side, ry = Math.atan2(-uz * p.dir, ux * p.dir);
    const place = (o, px, py, pz) => { o.position.set(px, py, pz); o.rotation.y = ry; o.scale.setScalar(k); };
    place(p.mesh, x, gy + 0.02 + Math.abs(Math.sin((x + z) * 7)) * 0.02, z);
    blob(x, gy + 0.05, z, 0.75 * k, 0.75 * k);
    if (!p.dog) return;
    const dx = x + ux * p.dir * DOG_AHEAD + uz * DOG_SIDE, dz = z + uz * p.dir * DOG_AHEAD - ux * DOG_SIDE;
    place(p.dog, dx, gy + 0.02, dz);
    blob(dx, gy + 0.05, dz, 0.8 * k, 0.5 * k, ry);
  }

  // A few birds cross the sky behind the office now and then, by day.
  function fly(dt, night, yaw) {
    flock += dt * 1.9;
    if (flock > 60) flock = -26;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    birds.forEach((o, i) => {
      const u = flock - 14 - Math.abs(i - 2) * 0.7, v = lay.hd + 3.5 + (i - 2) * 0.75;
      o.visible = night < 0.5 && Math.abs(u) < 26;
      o.position.set(-sin * v + cos * u, 5.6 + Math.sin(u * 0.4 + i) * 0.3, -cos * v - sin * u);
      o.rotation.y = yaw;
      o.scale.set(1.3, 1.3 * (0.4 + 2.2 * Math.sin(time * 9 + i * 1.7)), 1.3);
    });
  }

  // More ground past the board's edges, for a view so wide that they show: from 0, there but clear, to 1,
  // and null takes it away. Built when first asked for. The garage is too small to need it, and its trees
  // stand better against the sky.
  let apron = null;
  function reach(k) {
    if (k !== null && !apron && lay.stage > 0) {
      apron = add(lay.ground.apron(ext, APRON_OUT[1], gy - ROAD - 0.01).geometry(true), apronMaterial(lite));
      apron.renderOrder = 4;
      APRON.uBoard.value.set(ext.x0, ext.x1, ext.z0, ext.z1);
      APRON.uThin.value.set(...APRON_OUT);
    }
    APRON.uShown.value = k ?? 0;
    if (apron) apron.visible = k !== null;
  }

  return {
    group, view: view.texture, reach,
    // Shows what stands clear of the office from this yaw: between two turns, only what both allow.
    // `all` shows everything, for a camera inside the office.
    applyYaw(yaw, all = false) {
      const near = TURNS.map(([dx, dz], k) => [dx * Math.sin(yaw) + dz * Math.cos(yaw), k]).sort((a, b) => b[0] - a[0]);
      const need = (1 << near[0][1]) | (near[0][0] > 0.985 ? 0 : 1 << near[1][1]);
      for (const o of sides) o.visible = all || (o.userData.mask & need) === need;
      const toward = ({ mid }) => mid.x * Math.sin(yaw) + mid.z * Math.cos(yaw) + mid.y * 0.7;
      blocks.sort((a, b) => toward(b) - toward(a)).forEach(({ o }, i) => { o.renderOrder = 1 + i / blocks.length; });
    },
    // Moves everything and submits nothing to the GPU: a frame can be updated and never drawn.
    update(dt, night, { lighting, yaw, windows = 1, vehicles = [] }) {
      time += dt;
      OUT.uTime.value = time;
      light(lighting, night, windows);
      Object.assign(now, { night, windows });
      undrawn++;
      n = 0;
      for (const v of vehicles) { const k = v.scale.x; if (k > 0.05) blob(v.position.x, gy - ROAD + 0.016, v.position.z, (v.userData.len ?? 1.4) * 1.3 * k, 1.75 * k, v.rotation.y); }
      for (const p of people) stroll(p, dt);
      blobs.count = n;
      blobs.visible = n > 0;
      blobs.instanceMatrix.needsUpdate = true;
      fly(dt, night, yaw);
    },
    // The sun's shadow and the windows' picture, before a frame that is drawn. After frames that
    // weren't, the shadow catches up at once instead of over the next few.
    draw(renderer) {
      sunMap.draw(renderer, OUT.uSunDir.value, undrawn > 1);
      undrawn = 0;
      drawView(renderer, now.night, now.windows);
    },
    // The new office is down.
    landed() { home.visible = true; old.visible = false; },
    dispose() { parent.remove(group); view.dispose(); sunMap.clear(); blobs.dispose(); for (const g of owned) g.dispose(); },
  };
}
