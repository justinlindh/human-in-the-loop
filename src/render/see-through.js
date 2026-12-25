import * as THREE from 'three';
import { mat, color } from './materials.js';

// What stands between the camera and somebody turns see-through: the stage's columns (office.js
// makeColumns), boards with people at work behind them, and the big screens at the back of an item.

export const SEEN_THROUGH = 0.25;     // opacity of a thing standing in front of someone

// `base` with an opacity per instance (attribute aOpacity).
export function seeThrough(base) {
  const m = base.clone();
  m.transparent = true;
  m.depthWrite = false;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aOpacity;\nvarying float vOpacity;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpacity = aOpacity;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpacity;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vOpacity;');
  };
  m.customProgramCacheKey = () => 'hitl-column-fade';
  return m;
}

// A rolling board keeps its frame and its stand; a wall board, whose back is one sheet of wood, only
// the legs it stands on.
const STAYS = /_(wood_honey|wood_dark|plastic_charcoal)$/;
const INSIDE = /^fridge_(lunch|iou)/;
// The size of an item, or of a part of one, in its own frame, wherever it stands.
export function ownBox(obj) {
  const box = new THREE.Box3(), part = new THREE.Box3(), back = new THREE.Matrix4(), own = new THREE.Matrix4();
  obj.updateMatrixWorld(true);
  back.copy(obj.matrixWorld).invert();
  obj.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    box.union(part.copy(m.geometry.boundingBox).applyMatrix4(own.multiplyMatrices(back, m.matrixWorld)));
  });
  return box;
}
const REACH = 2.4;                   // metres behind a board that people at it stand within
const BODY_Y = [0.6, 0.95, 1.15];     // heights that should show: working hands, face, brow
const HALF = 0.14;                    // metres past the board's edge at which it still covers part of a face
const OVER = 0.08;                    // the same above its top, for what a thick one hides there
const WAIT_IN = 0.35, WAIT_OUT = 0.6; // seconds somebody is hidden, or nobody is, before it changes

// The part of a board that gives way: { meshes, box (in the item's own frame), color, fade, loose, whole }.
// `standing`: the board's stand is a separate piece (e.legs), so all of `obj` is board. Null for other items.
// A fridge gives way whole, but for what fridge.js shows and hides inside it.
export function boardPanel(obj, itemId, kind, standing) {
  if (kind === 'fridge') {
    const meshes = [];
    obj.traverse((m) => { if (m.isMesh && !INSIDE.test(m.name) && !INSIDE.test(m.parent.name)) meshes.push(m); });
    return { meshes, box: ownBox(obj), color: color('paper'), fade: 1, t: 0, whole: true, loose: false };
  }
  if (kind !== 'whiteboard' && itemId !== 'whiteboard_wall') return null;
  const meshes = obj.children.filter((m) => m.isMesh && (standing || !STAYS.test(m.material.name)));
  const sheet = meshes.filter((m) => /_(whiteboard|wood_honey)$/.test(m.material.name));
  if (!sheet.length) return null;
  const box = new THREE.Box3();
  for (const m of sheet) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
  return { meshes, box, color: color(standing ? 'wood_honey' : 'whiteboard'), fade: 1, t: 0, whole: true, loose: false };
}

// The big screens at the back of an item (`meshes`): they give way whole, posts and all, and what they stand
// behind stays. The sheet is as large as the panel that carries them, without a lamp on top. The NOC's own
// lamp is left to noc.js, which lights it only during an alert.
export function screenPanel(meshes) {
  const slab = ['noc_panel', 'plastic_charcoal'].map((name) => meshes.find((m) => m.material.name === `pal_${name}`)).find(Boolean);
  if (!slab) return null;
  slab.geometry.computeBoundingBox();
  return { meshes: meshes.filter((m) => m.name !== 'noc_beacon_led'), box: slab.geometry.boundingBox.clone(), color: color(slab.material.name.slice(4)), reach: Infinity, edged: true, fade: 1, t: 0, whole: true, loose: false };
}

// Whether `box` stands between the camera and somebody at the board. `obj`: the item. `people`: floor
// positions of whoever is standing there. reach: metres from the box within which they count.
const toCam = new THREE.Vector3(), at = new THREE.Vector3(), turn = new THREE.Quaternion();
export function hidesSomeone(box, obj, camera, people, reach = REACH) {
  const midZ = (box.min.z + box.max.z) / 2;
  turn.copy(obj.quaternion).invert();
  for (const pos of people) {
    for (const h of BODY_Y) {
      at.set(pos.x - obj.position.x, h, pos.z - obj.position.z);
      if (camera.isOrthographicCamera) camera.getWorldDirection(toCam).negate();
      else toCam.set(camera.position.x - pos.x, camera.position.y - h, camera.position.z - pos.z);
      at.applyQuaternion(turn);
      toCam.applyQuaternion(turn);
      const off = midZ - at.z;
      if (Math.abs(off) > reach) break;
      const k = off / toCam.z;
      if (!(k > 0) || (!camera.isOrthographicCamera && k > 1)) continue;
      const x = at.x + toCam.x * k, y = at.y + toCam.y * k;
      if (x > box.min.x - HALF && x < box.max.x + HALF && y > box.min.y && y < box.max.y + OVER) return true;
    }
  }
  return false;
}

// Moves a panel's opacity toward see-through while `hides`, and back. True while it is less than whole.
export function stepPanel(p, hides, dt) {
  const going = p.goal ?? 1, want = hides ? SEEN_THROUGH : 1;
  p.t = want === going ? 0 : p.t + dt;
  if (p.t > (hides ? WAIT_IN : WAIT_OUT)) { p.goal = want; p.t = 0; }
  p.fade += ((p.goal ?? 1) - p.fade) * (1 - Math.exp(-dt * 10));
  if ((p.goal ?? 1) === 1 && p.fade > 0.99) p.fade = 1;
  return p.fade < 1;
}

// The see-through sheets of the boards that have given way. Always in the scene, empty or not, so its
// shader is built with the office rather than when the first board gives way.
// A dark sheet on a floor is hardly there, so big screens keep a thin edge round the top and sides.
const MOST = 12;
const EDGE = 0.05, EDGE_FADE = 0.7;   // metres across, and its opacity
export function createBoardSheets() {
  const material = seeThrough(mat('whiteboard'));
  material.color.set(0xffffff);
  const room = MOST * 4;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, room);
  const opacity = new THREE.InstancedBufferAttribute(new Float32Array(room).fill(1), 1);
  opacity.setUsage(THREE.DynamicDrawUsage);
  mesh.geometry.setAttribute('aOpacity', opacity);
  mesh.setColorAt(0, material.color);
  mesh.name = 'board_sheets';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.raycast = () => {};            // nothing to click, and nothing that blocks a view
  const m4 = new THREE.Matrix4(), size = new THREE.Vector3(), mid = new THREE.Vector3(), edge = new THREE.Box3();
  const put = (obj, box, tint, fade) => {
    box.getSize(size); box.getCenter(mid);
    m4.compose(mid.applyQuaternion(obj.quaternion).add(obj.position), obj.quaternion, size);
    mesh.setMatrixAt(mesh.count, m4);
    mesh.setColorAt(mesh.count, tint);
    opacity.setX(mesh.count++, fade);
  };
  return {
    mesh, most: MOST,
    // entries: the placed items whose panel is less than whole.
    show(entries) {
      mesh.count = 0;
      if (!entries.length) return;
      for (const { obj, panel } of entries.slice(0, MOST)) {
        const { box, color: tint, fade } = panel;
        put(obj, box, tint, fade);
        if (!panel.edged) continue;
        const thin = Math.max(fade, EDGE_FADE);
        edge.copy(box).min.y = box.max.y - EDGE;
        put(obj, edge, tint, thin);
        edge.copy(box).max.set(box.min.x + EDGE, box.max.y - EDGE, box.max.z);
        put(obj, edge, tint, thin);
        edge.min.x = box.max.x - EDGE; edge.max.x = box.max.x;
        put(obj, edge, tint, thin);
      }
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = opacity.needsUpdate = true;
    },
    dispose() { mesh.geometry.dispose(); material.dispose(); mesh.dispose(); },
  };
}
