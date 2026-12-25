// What each furniture picture shows, and the item as the game builds it: the same call the office makes
// for a placed item, on the studio engine, flattened to one group of plain meshes. Used by items.mjs (to
// render the pictures) and its test (to tell when a picture is older than its model).
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { PALETTE } from '../../src/render/palette.js';

// The level pictured is the simplest one that looks like the item's name: a nap pod is a beanbag at level
// 1. `era` picks the look where eras differ (the classic monitoring wall is an old TV on a stand).
const L1 = { level: 1, era: 'classic' }, L2 = { level: 2, era: 'classic' };
export const PICTURES = {
  desk: L1, meeting_table: L1, whiteboard: L1, water_cooler: L1, plant: L1, bookshelf: L1, couch: L1, foosball: L1, ping_pong_table: L1,
  disk_duplicator: L1, espresso: L1, arcade: L1, server_rack: L1, office_robot: L1, boombox: L1, fridge: L1,
  retail_shelf: L2, plant_wall: L2, standing_desk: L2, whiteboard_wall: L2, library: L2, trophy_case: L2,
  noc: { level: 2, era: 'agents' }, monitoring_wall: { level: 3, era: 'agents' }, nap_pod: { level: 3, era: 'agents' },
};

// What the company is for (src/render/ambition.js): ambition.<id>.<stage>, one for each stage. The heart turns to
// the camera, as it does in the game: PIECE_YAW is that of VIEW in render_items.py, in degrees.
export const PIECES = ['craft', 'people', 'trust', 'growth'].flatMap((id) => [1, 2, 3].map((stage) => `ambition.${id}.${stage}`));
const PIECE_YAW = 40;

// The robot itself parks on its dock, without the parts it only shows when something is wrong.
const ROBOT = { at: [0, 0.03, 0.1], drop: ['robot_cable', 'robot_can', 'robot_note', 'robot_googly', 'traffic_cone'] };
const SEED = 3, STAGE = 1;

let game = null;
async function load() {
  if (game) return game;
  const { createRuntime } = await import('../../scripts/studio/runtime.mjs');
  await createRuntime({ mock: 'floor', quality: 'high', initialSync: true });
  const { buildPlacedModel } = await import('../../src/render/office.js');
  const { getModel, loadModels } = await import('../../src/render/models.js');
  const { PIECE, ambitionModels, movePiece } = await import('../../src/render/ambition.js');
  // One stage of what the company is for, turned to the camera.
  const piece = async (id, stage) => {
    await loadModels(ambitionModels({ ambition: { id, stage } }));
    const g = buildPlacedModel({ id: 'picture', itemId: PIECE, level: 1, x: 0, y: 0, rot: 0, look: { id, stage } }, STAGE);
    movePiece(g, 0, PIECE_YAW * Math.PI / 180);
    // The game writes on the lighthouse's sign; pictured, it has lines for a number and the words under it.
    const face = g.getObjectByName('stage1_sign_front_screen');
    if (face) for (const [w, h, y] of [[0.2, 0.12, 0.06], [0.44, 0.03, -0.055], [0.36, 0.03, -0.11]]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), new THREE.MeshStandardMaterial({ color: PALETTE.ink, name: 'pal_ink' }));
      face.updateWorldMatrix(true, false);
      g.add(line);
      line.position.copy(new THREE.Box3().setFromObject(face).getCenter(new THREE.Vector3())).add(new THREE.Vector3(0, y, 0.003));
    }
    return g;
  };
  return (game = { buildPlacedModel, getModel, piece });
}

const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
// Floor mats, floor glows and dimmed floor are the office's, not the item's.
const onFloor = (o, mats) => mats.some((m) => m.name === 'surface_mat' || (m.transparent && (o.geometry.type === 'PlaneGeometry' || m.blending === THREE.AdditiveBlending)));

// A group of meshes in the item's own frame, each with a plain material that keeps its name and colour.
export async function itemMeshes(id) {
  const { buildPlacedModel, getModel, piece } = await load(), { level, era } = PICTURES[id] ?? {}, [, kind, stage] = id.split('.');
  const g = PIECES.includes(id) ? await piece(kind, +stage) : buildPlacedModel({ id: 'picture', itemId: id, level, x: 0, y: 0, rot: 0 }, STAGE, null, SEED, era, 'classic');
  g.position.set(0, 0, 0);
  // A wall board is pictured hung, without the legs it stands on away from a wall.
  g.getObjectByName(`${g.userData.model}_legs`)?.removeFromParent();
  // The second sheet on a fridge door goes up later (src/render/fridge.js).
  g.getObjectByName('fridge_log_screen')?.removeFromParent();
  if (id === 'office_robot') {
    const robot = getModel('robot');
    for (const name of ROBOT.drop) robot.getObjectByName(name)?.removeFromParent();
    robot.position.set(...ROBOT.at);
    g.add(robot);
  }
  g.updateMatrixWorld(true);
  const flat = new THREE.Group();
  g.traverse((o) => {
    if (!o.isMesh || !shown(o)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (onFloor(o, mats)) return;
    const geo = o.geometry.clone();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    geo.morphAttributes = {};
    const plain = mats.map((m) => {
      const n = new THREE.MeshStandardMaterial({ color: m.color ?? '#888888', roughness: 0.7, transparent: m.transparent, opacity: m.opacity });
      if (m.emissive && m.emissiveIntensity) n.emissive.copy(m.emissive);
      n.name = m.name ||(m.isMeshBasicMaterial ? 'screen_basic' : 'plain');
      return n;
    });
    const mesh = new THREE.Mesh(geo, Array.isArray(o.material) ? plain : plain[0]);
    mesh.applyMatrix4(o.matrixWorld);
    mesh.name = o.name || 'part';
    flat.add(mesh);
  });
  return flat;
}

// A short hash of an item's shape and colours: every vertex to a tenth of a millimetre, and each
// material's name and colour, whatever order the meshes come in.
export function fingerprint(flat) {
  flat.updateMatrixWorld(true);
  const v = new THREE.Vector3(), parts = flat.children.map((m) => {
    const h = createHash('sha256'), p = m.geometry.attributes.position, at = new Int32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); at.set([Math.round(v.x * 1e4), Math.round(v.y * 1e4), Math.round(v.z * 1e4)], i * 3); }
    h.update(at);
    for (const k of Array.isArray(m.material) ? m.material : [m.material]) h.update(`${k.name}|${k.color.getHexString()}|${k.transparent ? k.opacity : 1}`);
    return h.digest('hex');
  });
  return createHash('sha256').update(parts.sort().join()).digest('hex').slice(0, 16);
}
