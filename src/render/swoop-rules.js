// Which big moments get a swoop (swoop.js), and how long it is.
//
// createSwoopRules({ store }) -> { setGame(id), tick(dt), want(kind), played(kind) }
//   store    where what the player has already seen is kept between games (localStorage by default).
//   setGame  the game being played, by its seed.
//   tick     seconds of play: the limit counts play, not time spent in menus.
//   want     'full', 'short' (the player has seen this one in an earlier game) or null: the ordinary
//            zoom plays instead.
//   sceneReady, scenePlayed  a training scene (training.js) moves the camera in too: whether one may
//            now, and that one did. The two keep a minute of play apart, either way round.

export const SWOOP_GAP_S = 600;   // at least this much play between two swoops
export const SCENE_GAP_S = 60;    // and between a swoop and a training scene
export const SWOOP_KINDS = {
  // Each new office is a new place, so every move swoops, whatever played just before.
  office_move: { everyTime: true, unlimited: true },
  printer_jam: {},
};
const KEY = 'hitl.swoops';

// Reading window.localStorage throws where storage is blocked.
const localStore = () => { try { return window.localStorage ?? null; } catch { return null; } };

export function createSwoopRules({ store } = {}) {
  let game = null, t = 0, last = -Infinity, lastScene = -Infinity;
  const kept = () => (store === undefined ? localStore() : store);
  // { kind: { first, last } }: the first game it was seen in, and the latest.
  const read = () => { try { return JSON.parse(kept()?.getItem(KEY)) ?? {}; } catch { return {}; } };

  function setGame(id) {
    if (id === game) return;
    game = id;
    last = lastScene = -Infinity;
  }
  function want(kind) {
    const rule = SWOOP_KINDS[kind], seen = read()[kind];
    if (!rule) return null;
    if (!rule.unlimited && (t - last < SWOOP_GAP_S || t - lastScene < SCENE_GAP_S)) return null;
    if (seen && seen.last === game && !rule.everyTime) return null;
    return !seen || seen.first === game ? 'full' : 'short';
  }
  function played(kind) {
    last = t;
    const all = read();
    all[kind] = { first: all[kind]?.first ?? game, last: game };
    try { kept()?.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or off: it plays in full again */ }
  }
  return {
    setGame, want, played, tick(dt) { t += dt; },
    sceneReady: () => t - last >= SCENE_GAP_S,
    scenePlayed() { lastScene = t; },
  };
}
