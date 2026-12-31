// Which big moments get a swoop (swoop.js). Each plays in full in every game.
//
// createSwoopRules() -> { setGame(id), tick(dt), want(kind, sooner), why(kind, sooner), played(kind), scene(staged) }
//   setGame  the game being played, by its seed.
//   tick     seconds of play: the limits count play, not time spent in menus.
//   want     false: the ordinary zoom plays instead. why: what says no, or null. sooner: { kind: seconds }, for
//            a shot that may follow these sooner than the others of its kind (BIG_SOONER).
//   scene    something big is on, filmed or not (a staged moment, an incident): called for as long as it
//            lasts. staged: its spotlight's kind, for a scene the clock waits for, not an incident that people
//            just deal with.
// quiet: seconds of play since the last big scene. staged: since the last staged one of another kind, because
// a scene may ask for its close-up when it is well under way.
// after: seconds of play since each of these kinds.

export const SWOOP_GAP_S = 600;   // at least this much play between two swoops
export const SCENE_GAP_S = 60;    // and between a swoop and a training scene, either way round
// People back from a big training (training.js), twice a year at most: a later launch's few seconds don't
// hold them at the door for longer than this.
export const BIG_SOONER = { launch_again: 12 };
export const SWOOP_KINDS = {
  // Each new office is a new place, so every move swoops, whatever played just before.
  office_move: { everyTime: true, unlimited: true },
  // The printer smashed out back (moments.js). It comes within a year of the move to the office floor, which
  // has a film of its own, so it waits only until the last shot or staged scene is well over.
  printer_jam: {
    unlimited: true, staged: SCENE_GAP_S,
    after: { y2k: SCENE_GAP_S, office_move: SCENE_GAP_S, launch: SCENE_GAP_S, launch_again: SCENE_GAP_S, goodbye: SCENE_GAP_S, first_alarm: SCENE_GAP_S, ambition: SCENE_GAP_S, training: SCENE_GAP_S, growth_scene: SCENE_GAP_S },
  },
  launch: { unlimited: true },
  // A later launch's short shot: outside the limit both ways, but never on the heels of a big moment.
  launch_again: { everyTime: true, unlimited: true, uncounted: true, quiet: 60, after: { launch: 300, launch_again: 300 } },
  // The first person to leave after years at the company (goodbye.js): never on the heels of a staged scene.
  goodbye: { staged: SCENE_GAP_S, after: { training: SCENE_GAP_S, growth_scene: SCENE_GAP_S } },
  // The first incident of the worst kind (first-alarm.js). A later one gets the ordinary zoom. It comes when
  // it comes, often in a new office, after a launch or among smaller incidents, so it waits only until the
  // last shot or staged scene is well over.
  first_alarm: {
    unlimited: true, staged: SCENE_GAP_S,
    after: { y2k: SCENE_GAP_S, office_move: SCENE_GAP_S, printer_jam: SCENE_GAP_S, launch: SCENE_GAP_S, launch_again: SCENE_GAP_S, goodbye: SCENE_GAP_S, ambition: SCENE_GAP_S, training: SCENE_GAP_S, growth_scene: SCENE_GAP_S },
  },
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
  let game = null, t = 0, last = -Infinity, lastKind = null, lastScene = -Infinity;
  const seen = new Map();     // the kinds this game has had, and when the last of each was
  const stagedAt = new Map(); // the same for staged scenes, filmed or not

  function setGame(id) {
    if (id === game) return;
    game = id;
    last = lastScene = -Infinity;
    seen.clear();
    stagedAt.clear();
  }
  const sinceStaged = (kind) => t - Math.max(-Infinity, ...[...stagedAt].map(([k, at]) => (k === kind ? -Infinity : at)));
  function why(kind, sooner = null) {
    const rule = SWOOP_KINDS[kind];
    if (!rule) return 'no such swoop';
    if (!rule.everyTime && seen.has(kind)) return 'had it';
    if (!rule.unlimited && t - last < SWOOP_GAP_S) return `soon after ${lastKind}`;
    if (t - lastScene < (rule.quiet ?? 0) || sinceStaged(kind) < (rule.staged ?? 0)) return 'soon after a scene';
    const [k] = Object.entries(rule.after ?? {}).find(([other, gap]) => t - (seen.get(other) ?? -Infinity) < (sooner?.[other] ?? gap)) ?? [];
    return k ? `soon after ${k}` : null;
  }
  const want = (kind, sooner) => !why(kind, sooner);
  function played(kind) {
    if (!SWOOP_KINDS[kind]?.uncounted) { last = t; lastKind = kind; }
    seen.set(kind, t);
  }
  function scene(staged = null) {
    lastScene = t;
    if (staged) stagedAt.set(staged, t);
  }
  return { setGame, want, why, played, scene, tick(dt) { t += dt; } };
}
