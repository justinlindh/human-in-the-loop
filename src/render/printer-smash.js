import * as THREE from 'three';
import { strikePrinter } from './printer.js';

// The printer being smashed, from where it stands to the wreck it leaves. Its parts come loose where
// things are thrown about (loose.js); elsewhere it stays whole until the last blow leaves the wreck. A
// player can switch to Low or to reduced motion between any two blows, or while the last pieces fall.
//
// createPrinterSmash({ loose, obj, pieces, wreck, leave }) -> { strike(i, from, lens), keep(), end(), kept }
//   obj, pieces   the printer in parts, on its own (printerInParts).
//   wreck         the wreck prop; its item's userData.remains is the wreck as it stands when nobody saw it made.
//   leave(places) what the smash left, in one piece, from where each part lies.
//   strike        lands blow i.
//   keep          the last blow is in: the pieces become part of the wreck, in place of its own, and go
//                 when it goes. Where there are none the wreck shows its own.
//   end           the scene is over: a printer that never became the wreck goes.

export function createPrinterSmash({ loose, obj, pieces, wreck, leave }) {
  const { meshes, boxes, spec } = pieces, reach = new THREE.Box3().setFromObject(wreck);
  let kept = false, remains = null;
  let parts = loose?.takeApart({
    root: obj, meshes, boxes, spec,
    // What lies further off than the wreck reaches would be walked through, so it does not stay.
    near: (x, z) => x > reach.min.x && x < reach.max.x && z > reach.min.z && z < reach.max.z,
    busy: () => !kept,
    rested,
  }) ?? null;

  // Nothing moves them any more. Cut short before the last blow, the printer is whole again; after it,
  // the wreck's own remains stand in for pieces caught in the air (places is null).
  function rested(places) {
    parts = null;
    if (!kept) {
      for (const m of Object.values(meshes)) { m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.setScalar(1); }
      return;
    }
    if (places) {
      const left = leave(places);
      obj.parent.add(left);
      left.position.copy(obj.position); left.quaternion.copy(obj.quaternion); left.scale.copy(obj.scale);
    } else remains.visible = true;
    obj.removeFromParent();
  }

  return {
    strike(i, from, lens) { if (parts) strikePrinter(parts, obj, i, from, lens); },
    keep() {
      const item = wreck.children[0];
      remains = item?.userData.remains;
      if (!parts || !remains) { obj.visible = false; return; }
      remains.visible = false;
      item.attach(obj);
      kept = true;
    },
    end() { if (!kept) obj.removeFromParent(); },
    get kept() { return kept; },
  };
}
