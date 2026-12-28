// The camera going to a person, as when the player presses their name in the chat.
//
// createGoTo(rig, positionOf) -> { go(id), stop(), step(dt) }
//   stop   the camera has been asked to go somewhere else
//
// It never goes further out than the player already is, and comes close enough to recognise somebody
// on any window. The person's own panel opens over the scene at the same moment, so for a short while
// the shot looks for the part of the window that is still free and puts them there, whole. While the chat
// itself still covers the window there is no such part, so it waits for that to close. It lets go as
// soon as the player moves the camera.

import { clearShot } from './clear-shot.js';

const ZOOM = 1.9;
const METRE_PX = 52;                 // at least this many CSS px to a metre
const ROOM = { w: 1.4, h: 1.7 };     // metres of the picture to keep free around them
const FOLLOW_S = 1;                  // how long it keeps looking: a panel has opened by then
const LOOK_S = 0.1;                  // how often it looks at the panels
const PANELS = ':not(.hud-label)';   // a label over a desk moves with the picture, so there is no keeping clear of it

const within = (v, room, size) => Math.min(Math.max(v, room / 2), Math.max(room / 2, size - room / 2));

export function createGoTo(rig, positionOf) {
  let on = null;                     // { id, at, left, look, shot }

  function go(id) {
    const p = positionOf(id);
    if (!p) return;
    on = { id, at: performance.now(), left: FOLLOW_S, look: 0, shot: null };
    rig.closeUp({ x: p.x, y: 0.6, z: p.z }, ZOOM, METRE_PX);
  }

  function step(dt) {
    if (!on) return;
    const p = positionOf(on.id);
    if (!p || on.left <= 0 || rig.lastInput > on.at) { on = null; return; }
    on.look -= dt;
    if (on.look > 0) return;
    on.look = LOOK_S;
    const { w, h, home, wpp } = rig.windowAt(rig.zoomGoal);
    const panels = rig.panels(PANELS);
    if (panels.some((q) => q.left <= 0 && q.top <= 0 && q.right >= w && q.bottom >= h)) return;
    on.left -= LOOK_S;
    const size = { w: ROOM.w / wpp, h: ROOM.h / wpp };
    on.shot = clearShot({ w, h, home, size, panels, now: on.shot, whole: true });
    const x = within(on.shot.x, size.w, w), y = within(on.shot.y, size.h, h);
    rig.focus(rig.lookFor({ x: p.x, y: 0.6, z: p.z }, x - home.x, y - home.y, rig.zoomGoal));
  }

  return { go, stop() { on = null; }, step };
}
