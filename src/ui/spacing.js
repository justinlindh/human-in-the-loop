// Keeps pausing popups apart: after one closes, the next non-urgent one (launch results, unlock
// and milestone cards) waits for GAP_MS of unpaused play, or MAX_WEEKS game weeks, whichever comes
// first, so at high speed a launch result is never many weeks late. Decisions come from the sim, which spaces
// them itself; they count as pausing popups here, so a card never lands right after one.
// Play time only runs while the game is running, so a paused player never finds a queue waiting.
export const GAP_MS = 30000;
export const MAX_WEEKS = 4;

// With the ask queue on, `attention` (a function returning the attention clock, or null) owns the
// spacing: a card waits out the same quiet an ask does. The clock sees every open modal itself.
export function createSpacing({ gap = GAP_MS, maxWeeks = MAX_WEEKS, attention = null } = {}) {
  let playMs = 0;
  let lastClose = -Infinity; // playMs when the last pausing popup closed
  let week = 0, closeWeek = -Infinity; // the game week now, and when the last one closed
  let wasOpen = false;
  let first = true; // the game's very first popup is never held

  return {
    // Once a frame: how long the frame was, whether the game ran, and whether a pausing popup is up.
    tick(dtMs, running, anyOpen, gameWeek = week) {
      week = gameWeek;
      if (running && !anyOpen) playMs += dtMs;
      if (wasOpen && !anyOpen) { lastClose = playMs; closeWeek = week; }
      if (anyOpen) first = false;
      wasOpen = anyOpen;
    },
    // True when a non-urgent popup may open now.
    // Never on a frame that still had a popup up: the close is only counted on the next tick.
    ready() {
      const clock = attention?.();
      if (clock) return !wasOpen && clock.quietOk();
      return !wasOpen && (first || playMs - lastClose >= gap || week - closeWeek >= maxWeeks); },
    // True when no popup was up on the last frame. A launch result uses this alone: it is the news of the moment,
    // so it is not held for the quiet other cards wait out.
    clear() { return !wasOpen; },
    // Seconds of play still to wait (for debugging and tests).
    get waitMs() { return first || week - closeWeek >= maxWeeks ? 0 : Math.max(0, gap - (playMs - lastClose)); },
    get playMs() { return playMs; },
    reset() { playMs = 0; lastClose = -Infinity; closeWeek = -Infinity; week = 0; wasOpen = false; first = true; },
  };
}
