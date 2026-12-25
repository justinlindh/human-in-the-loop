import * as THREE from 'three';

// Staging probe (#350): how a character reads on screen this frame, measured from the scene.
// Shared by the readability checks (blender/checks/stage.mjs) and the scene sweep (#352).
//
// createProbe({ scene, camera, office, charOf, stagingOf }) -> { measure(id), seen(root, views), film(id, camera) }
//   charOf(id)     -> the character (character.js) for an actor id (a staff id, or a moment's own
//                     actor such as 'visitor:0'), or null
//   stagingOf(id)  -> what a moment says about them now (moments.js stage record), or null:
//                     { moment, beat, target: Vector3 | Object3D, held: Object3D, source: Object3D }
//
// measure(id) -> {
//   anim, beat, moment,
//   eyes: [x, y, z], forward: [x, y, z], headY,
//   gaze: { hit: 'held' | '<prop id>' | '<item id>' | 'furniture' | 'floor' | 'wall' | 'nothing', dist },
//                          // 'nothing': the line of sight meets nothing within GAZE_M
//   targetAngle,            // degrees between the face's direction and the direction to the target
//   faceCam,                // degrees between the face's direction and the direction to the camera
//   visible,                // share of sample points on the body the camera sees unblocked (0..1)
//   occluder,               // what hides most of the blocked points ('s12', 'f40 plant', 'prop
//                           // stapler', 'column', 'wall'), or null when nothing does
//   fadeOver,               // columns drawn faded over the character's screen box
//   hands: [[x, y, z], [x, y, z]], handsRel: hands relative to the eyes, in the face's heading
//   handsCam: [a, b],       // metres each hand sits nearer the camera than the eyes
//   handsSide: [a, b],      // metres each hand sits from the eyes across the view
//   held: { dist, ahead, up, cam } | null,   // held prop: distance from the eyes; angle off the face's
//                           // direction; metres above the eyes; metres nearer the camera than the eyes
//   lean,                   // metres the head sits ahead of the feet toward the target (negative: away)
//   between,                // sprites of the moment's source (smoke) near the line from eyes to target
// }
//
// seen(root, views = [0]) -> [{ view, visible, occluder, blocked: { label: points } }] for any object
// (a prop, a character): view n is the camera turned n quarter turns, as the E key does. The game
// cuts away the walls on the camera's side, so in a turned view the shell's walls never count, and
// only what stands within NEAR_M in front of the object can hide it.
//
// film(id, camera) -> { visible, framed, fadeOver, occluder, faceCam }: the same person through a close
// camera (a swoop's): the share of their points it sees unblocked, and the share inside its frame.

const tmp = new THREE.Vector3();
const NEAR_M = 3;
const Y = new THREE.Vector3(0, 1, 0);
const GAZE_M = 6;        // how far along the line of sight the probe looks

export function createProbe({ scene, camera, office, charOf, stagingOf = () => null }) {
  const ray = new THREE.Raycaster();
  const visCache = new Map();

  const targetPoint = (t) => (!t ? null : t.isVector3 ? t.clone() : new THREE.Box3().setFromObject(t).getCenter(new THREE.Vector3()));

  // What owns a hit mesh: the held prop, a staged prop, a placed item, or the shell.
  // (Furniture merged into the idle batch has lost which item it was: 'furniture'.)
  function labelOf(o, held) {
    for (let x = o; x; x = x.parent) {
      if (x === held) return 'held';
      if (x.userData.propId) return x.userData.propId;
      if (x.userData.placedId) return x.userData.itemId ?? x.userData.placedId;
      if (x === office.current?.furniture) return 'furniture';
    }
    return null;
  }

  // Who a blocking mesh belongs to: a person, a staged prop, a placed item (furniture drawn as a
  // merged batch is found again from the point it was hit at), a column, or the shell.
  function occluderOf(h) {
    for (let x = h.object; x; x = x.parent) {
      if (x.userData.staffId !== undefined) return String(x.userData.staffId);
      // A character's baked parts sit under its root; the staff id is on a part below it.
      if (x.name === 'character') { let id = null; x.traverse((c) => { if (c.userData.staffId !== undefined) id = c.userData.staffId; }); return id != null ? String(id) : 'visitor'; }
      if (x.userData.propId) return `prop ${x.userData.propId}`;
      if (x.userData.placedId) return `${x.userData.placedId} ${x.userData.itemId ?? ''}`.trim();
      if (x === office.current?.furniture) {
        for (const e of office.placed?.values() ?? []) if (new THREE.Box3().setFromObject(e.obj).expandByScalar(0.01).containsPoint(h.point)) return `${e.id} ${e.itemId}`;
        return 'furniture';
      }
    }
    const col = (office.current?.columns ?? []).find((c) => Math.hypot(c.x - h.point.x, c.z - h.point.z) < 0.4);
    return col ? 'column' : 'wall';
  }

  // Sample points on an object's meshes: a few per mesh, in world space.
  function samplePoints(root) {
    root.updateMatrixWorld(true);
    const pts = [];
    root.traverse((o) => {
      if (!o.isMesh || !(o.visible || o.userData.drawnByBatch) || !o.geometry?.attributes?.position || o.userData.pickProxy) return;
      const pos = o.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 6));
      for (let i = 0; i < pos.count; i += step) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    });
    return pts;
  }

  function seen(root, views = [0], pts = samplePoints(root)) {
    const camDir = camera.getWorldDirection(new THREE.Vector3());
    return views.map((view) => {
      const dir = camDir.clone().applyAxisAngle(Y, (view * Math.PI) / 2);
      const back = dir.clone().negate();
      const blocked = {};
      let n = 0;
      for (const q of pts) {
        const from = q.clone().addScaledVector(back, 40);
        const first = opaqueHits(from, dir, 40.5, new Set()).find((h) => {
          if (h.distance >= 40 - 0.03 || ownerRoot(h.object, root)) return true;
          if (view === 0) return true;
          return h.distance > 40 - NEAR_M && occluderOf(h) !== 'wall';
        });
        if (!first || first.distance >= 40 - 0.03 || ownerRoot(first.object, root)) { n++; continue; }
        const who = occluderOf(first);
        blocked[who] = (blocked[who] ?? 0) + 1;
      }
      const top = Object.entries(blocked).sort((a, b) => b[1] - a[1])[0];
      return { view, visible: pts.length ? +(n / pts.length).toFixed(3) : 0, occluder: top ? top[0] : null, blocked };
    });
  }

  // skip: objects (and their subtrees) to ignore; allow: a subtree kept even inside a skipped one.
  function opaqueHits(from, dir, far, skip, allow = null) {
    ray.set(from, dir);
    ray.far = far;
    ray.camera = camera;
    // The backdrop (surroundings.js) stands outside the office and never hides anyone in it.
    return ray.intersectObjects(scene.children.filter((o) => o.name !== 'surroundings'), true).filter((h) => {
      const m = h.object;
      if (!m.visible || m.isSprite || m.isPoints || m.isLine) return false;
      if ([].concat(m.material).some((x) => x?.transparent && x.opacity < 0.5)) return false;
      // A column faded in front of someone carries its own opacity (office.js makeColumns).
      if (h.instanceId !== undefined && m.geometry.attributes.aOpacity?.getX(h.instanceId) < 0.5) return false;
      for (let x = m; x; x = x.parent) { if (x === allow) break; if (skip.has(x) || !x.visible) return false; }
      return true;
    });
  }

  function measure(id) {
    const c = charOf(id);
    if (!c) return null;
    const st = stagingOf(id) ?? {};
    const p = c.probe();
    const target = targetPoint(st.target);
    const camDir = camera.getWorldDirection(new THREE.Vector3());
    const toCam = camDir.clone().negate();
    const deg = (a, b) => THREE.MathUtils.radToDeg(a.angleTo(b));

    // Gaze: what the line of sight from the eyes meets first (not the character's own body).
    const self = new Set([c.root]);
    const hits = opaqueHits(p.eyes, p.forward, GAZE_M, self).filter((h) => h.distance > 0.02);
    let gaze = { hit: 'nothing', dist: null };
    const heldHit = st.held && opaqueHits(p.eyes, p.forward, GAZE_M, self, st.held)
      .find((h) => labelOf(h.object, st.held) === 'held');
    if (heldHit && (!hits.length || heldHit.distance <= hits[0].distance + 1e-3)) gaze = { hit: 'held', dist: +heldHit.distance.toFixed(3) };
    else if (hits.length) {
      const h = hits[0];
      gaze = { hit: labelOf(h.object, st.held) ?? (h.point.y < 0.03 ? 'floor' : 'wall'), dist: +h.distance.toFixed(3) };
    } else if (p.forward.y < -0.01 && p.eyes.y / -p.forward.y <= GAZE_M) {
      gaze = { hit: 'floor', dist: +(p.eyes.y / -p.forward.y).toFixed(3) };
    }

    // Visibility: body sample points the camera reaches before anything else. The costliest measure,
    // so it is refreshed every third call per character.
    const vc = visCache.get(id) ?? { n: 0, v: 0, occluder: null };
    visCache.set(id, vc);
    if (vc.n++ % 3 === 0) {
      const pts = samplePoints(c.root);
      if (pts.length) { const [v0] = seen(c.root, [0], pts); vc.v = v0.visible; vc.occluder = v0.occluder; }
    }
    const visible = vc.v;
    // A staged object target (an envelope, a prop): how much of it the camera reaches, refreshed with
    // the body's visibility, and its larger screen side against the person's screen height, which
    // does not depend on the zoom.
    let targetVisible = null, targetScale = null;
    // A target the office batch draws in its place (a desk's monitor) counts as shown.
    if (st.target?.isObject3D && (st.target.visible || st.target.userData.drawnByBatch)) {
      if (vc.n % 3 === 1 || vc.target !== st.target) {
        const tp = samplePoints(st.target);
        vc.target = st.target;
        vc.tv = tp.length ? seen(st.target, [0], tp)[0].visible : 0;
      }
      targetVisible = vc.tv;
    }

    const box = new THREE.Box3().setFromObject(c.root);
    const sb = screenBox(box, camera);
    if (targetVisible !== null) {
      const tb = screenBox(new THREE.Box3().setFromObject(st.target), camera);
      const aspect = camera.isOrthographicCamera ? (camera.right - camera.left) / (camera.top - camera.bottom) : camera.aspect;
      targetScale = +(Math.max((tb.x1 - tb.x0) * aspect, tb.y1 - tb.y0) / Math.max(1e-6, sb.y1 - sb.y0)).toFixed(3);
    }
    const fadeOver = fadedOver(c.root, camera);

    // Hands relative to the eyes in the face's heading (x right, y up, z ahead), so walking and
    // turning drop out of the motion measures.
    const yaw = Math.atan2(p.forward.x, p.forward.z);
    const handsRel = p.hands.map((h) => h.clone().sub(p.eyes).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw));
    // Metres each hand sits nearer the camera than the eyes (negative: behind the head).
    const handsCam = p.hands.map((h) => +h.clone().sub(p.eyes).dot(toCam).toFixed(3));
    // Metres each hand sits from the eyes across the view (the part of the offset the camera sees).
    const handsSide = p.hands.map((h) => { const d = h.clone().sub(p.eyes); return +d.sub(toCam.clone().multiplyScalar(d.dot(toCam))).length().toFixed(3); });

    let held = null;
    if (st.held) {
      const hc = targetPoint(st.held);
      held = { dist: +hc.distanceTo(p.eyes).toFixed(3), ahead: +deg(p.forward, hc.clone().sub(p.eyes)).toFixed(1), up: +(hc.y - p.eyes.y).toFixed(3), cam: +hc.clone().sub(p.eyes).dot(toCam).toFixed(3) };
    }

    const root = c.root.position;
    let lean = null, targetAngle = null, targetDist = null, between = null;
    if (target) {
      targetAngle = +deg(p.forward, target.clone().sub(p.eyes)).toFixed(1);
      targetDist = +Math.hypot(target.x - root.x, target.z - root.z).toFixed(3);
      const flat = tmp.set(target.x - root.x, 0, target.z - root.z).normalize();
      lean = +((p.head.x - root.x) * flat.x + (p.head.z - root.z) * flat.z).toFixed(3);
      if (st.source) {
        between = 0;
        const seg = new THREE.Line3(p.eyes, target), cp = new THREE.Vector3();
        st.source.traverse((o) => {
          if (!o.isSprite || !o.visible || (o.material.opacity ?? 1) < 0.15) return;
          const w = o.getWorldPosition(new THREE.Vector3());
          seg.closestPointToPoint(w, true, cp);
          if (cp.distanceTo(w) < 0.4) between++;
        });
      }
    }

    const r3 = (v) => v.toArray().map((x) => +x.toFixed(3));
    return {
      anim: p.anim, moment: st.moment ?? null, beat: st.beat ?? null, face: c.face?.name ?? null, talk: c.face?.weights?.talk ?? 0, emote: c.emote ?? null,
      eyes: r3(p.eyes), forward: r3(p.forward), headY: +p.head.y.toFixed(3),
      gaze, targetAngle, targetDist, targetVisible, targetScale, faceCam: +deg(p.forward, toCam).toFixed(1), visible: +visible.toFixed(3), occluder: vc.occluder, fadeOver,
      hands: p.hands.map(r3), handsRel: handsRel.map(r3), handsCam, handsSide, held, lean, between,
    };
  }

  // Faded columns in front of a character (nearer the camera) whose screen box meets theirs, inside the picture.
  function fadedOver(root, cam) {
    const sb = screenBox(new THREE.Box3().setFromObject(root), cam);
    const own = cam.position.distanceTo(tmp.set(root.position.x, 0.5, root.position.z));
    let n = 0;
    for (const col of office.current?.columns ?? []) {
      if (col.fade >= 0.99 || cam.position.distanceTo(tmp.set(col.x, 0.5, col.z)) >= own) continue;
      // What stands behind a close camera projects into its picture too.
      if (tmp.applyMatrix4(cam.matrixWorldInverse).z >= 0) continue;
      const cb = screenBox(new THREE.Box3(new THREE.Vector3(col.x - 0.3, 0, col.z - 0.3), new THREE.Vector3(col.x + 0.3, col.h, col.z + 0.3)), cam);
      if (Math.max(cb.x0, sb.x0, -1) < Math.min(cb.x1, sb.x1, 1) && Math.max(cb.y0, sb.y0, -1) < Math.min(cb.y1, sb.y1, 1)) n++;
    }
    return n;
  }

  function film(id, cam) {
    const c = charOf(id);
    if (!c) return null;
    cam.updateMatrixWorld(true);
    const pts = samplePoints(c.root), from = cam.getWorldPosition(new THREE.Vector3()), p = c.probe();
    const blocked = {}, v = new THREE.Vector3();
    let n = 0, framed = 0;
    for (const q of pts) {
      v.copy(q).project(cam);
      if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1) framed++;
      const dir = q.clone().sub(from), far = dir.length(), first = opaqueHits(from, dir.normalize(), far + 0.5, new Set())[0];
      if (!first || first.distance >= far - 0.03 || ownerRoot(first.object, c.root)) { n++; continue; }
      const who = occluderOf(first);
      blocked[who] = (blocked[who] ?? 0) + 1;
    }
    const share = (k) => (pts.length ? +(k / pts.length).toFixed(3) : 0);
    return { visible: share(n), framed: share(framed), fadeOver: fadedOver(c.root, cam), occluder: Object.entries(blocked).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      faceCam: +THREE.MathUtils.radToDeg(p.forward.angleTo(from.sub(p.eyes))).toFixed(1) };
  }

  return { measure, seen, film };
}

function ownerRoot(o, root) {
  for (let x = o; x; x = x.parent) if (x === root) return root;
  return null;
}

function screenBox(box, camera) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
  }
  return { x0, y0, x1, y1 };
}
