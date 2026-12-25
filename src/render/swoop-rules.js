// Which big moments get a swoop (swoop.js). Each plays in full in every game.
//
// createSwoopRules() -> { setGame(id), tick(dt), want(kind), played(kind), scene() }
//   setGame  the game being played, by its seed.
//   tick     seconds of play: the limits count play, not time spent in menus.
//   want     false: the ordinary zoom plays instead.
//   scene    a big scene is on, filmed or not (a staged moment, an incident): called for as long as it
//            lasts.
// quiet: seconds of play since the last big scene. after: seconds of play since each of these kinds.

export const SWOOP_GAP_S = 600;   // at least this much play between two swoops
export const SCENE_GAP_S = 60;    // and between a swoop and a training scene, either way round
export const SWOOP_KINDS = {
  // Each new office is a new place, so every move swoops, whatever played just before.
  office_move: { everyTime: true, unlimited: true },
  printer_jam: { after: { training: SCENE_GAP_S, growth_scene: SCENE_GAP_S } },
  launch: { unlimited: true },
  // A later launch's short shot: outside the limit both ways, but never on the heels of a big moment.
  launch_again: { everyTime: true, unlimited: true, uncounted: true, quiet: 60, after: { launch: 300, launch_again: 300 } },
  // The first person to leave after years at the company (goodbye.js): never on the heels of anything big.
  goodbye: { quiet: SCENE_GAP_S, after: { training: SCENE_GAP_S, growth_scene: SCENE_GAP_S } },
  // The first incident of the worst kind (first-alarm.js). A later one gets the ordinary zoom.
  first_alarm: { after: { training: SCENE_GAP_S, growth_scene: SCENE_GAP_S } },
  // The last seconds of 1999 (y2k.js), once a game, so nothing holds it back.
  y2k: { unlimited: true },
  // The closing scene of what the company is for (ambition-scene.js), once for each answer.
  ambition: { everyTime: true, unlimited: true },
  // Someone back from a course (training.js), which plays without the close camera when it can't have it.
  training: {
    everyTime: true, unlimited: true, uncounted: true,
    after: { office_move: SCENE_GAP_S, printer_jam: SCENE_GAP_S, launch: SCENE_GAP_S, launch_again: SCENE_GAP_S, goodbye: SCENE_GAP_S, first_alarm: SCENE_GAP_S, growth_scene: SCENE_GAP_S },
  },
  // A career path just picked, or a new legend (growth-scene.js, which says when one is due).
  growth_scene: {
    everyTime: true, unlimited: true, uncounted: true,
    after: { office_move: SCENE_GAP_S, printer_jam: SCENE_GAP_S, launch: SCENE_GAP_S, launch_again: SCENE_GAP_S, goodbye: SCENE_GAP_S, first_alarm: SCENE_GAP_S, training: SCENE_GAP_S, growth_scene: SCENE_GAP_S },
  },
};

export function createSwoopRules() {
  let game = null, t = 0, last = -Infinity, lastScene = -Infinity;
  const seen = new Map();   // the kinds this game has had, and when the last of each was

  function setGame(id) {
    if (id === game) return;
    game = id;
    last = lastScene = -Infinity;
    seen.clear();
  }
  function want(kind) {
    const rule = SWOOP_KINDS[kind];
    return !!rule && (!!rule.unlimited || t - last >= SWOOP_GAP_S) && (!!rule.everyTime || !seen.has(kind))
      && t - lastScene >= (rule.quiet ?? 0)
      && Object.entries(rule.after ?? {}).every(([k, gap]) => t - (seen.get(k) ?? -Infinity) >= gap);
  }
  function played(kind) {
    if (!SWOOP_KINDS[kind]?.uncounted) last = t;
    seen.set(kind, t);
  }
  return { setGame, want, played, scene() { lastScene = t; }, tick(dt) { t += dt; } };
}
