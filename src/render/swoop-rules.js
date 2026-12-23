// Which big moments get a swoop (swoop.js). Each plays in full in every game.
//
// createSwoopRules() -> { setGame(id), tick(dt), want(kind), played(kind) }
//   setGame  the game being played, by its seed.
//   tick     seconds of play: the limit counts play, not time spent in menus.
//   want     false: the ordinary zoom plays instead.

export const SWOOP_GAP_S = 600;   // at least this much play between two swoops
export const SWOOP_KINDS = {
  // Each new office is a new place, so every move swoops, whatever played just before.
  office_move: { everyTime: true, unlimited: true },
  printer_jam: {},
  launch: { unlimited: true },
};

export function createSwoopRules() {
  let game = null, t = 0, last = -Infinity;
  const seen = new Set();   // the kinds this game has had

  function setGame(id) {
    if (id === game) return;
    game = id;
    last = -Infinity;
    seen.clear();
  }
  function want(kind) {
    const rule = SWOOP_KINDS[kind];
    return !!rule && (!!rule.unlimited || t - last >= SWOOP_GAP_S) && (!!rule.everyTime || !seen.has(kind));
  }
  function played(kind) { last = t; seen.add(kind); }
  return { setGame, want, played, tick(dt) { t += dt; } };
}
