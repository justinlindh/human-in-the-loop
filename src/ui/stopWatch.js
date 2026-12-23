// Tells the renderer when the clock is about to run again after a question, a launch card or a menu had
// stopped it (window event hitl:stopOver), and which career path was picked while it stood
// (hitl:pathPicked { staffId, pathId }, sent first). A scene that wants the clock takes it inside these calls,
// so `check` is called from the question the game asks before it lets time run.
export function createStopWatch({ getState, getSpeed = () => 1, win = window } = {}) {
  let owed = false, picked = null;
  const send = (name, detail) => win.dispatchEvent(new CustomEvent(name, { detail }));

  return {
    pathPicked: (staffId, pathId) => { picked = { staffId, pathId }; },
    check(busy) {
      const s = getState();
      if (!s || s.gameOver) return;
      if (busy || s.pendingDecision) { owed = true; return; }
      // While the player has paused, the clock isn't about to run.
      if ((!owed && !picked) || getSpeed() === 0) return;
      const path = picked, over = owed;
      owed = false; picked = null;
      if (path) send('hitl:pathPicked', path);
      if (over) send('hitl:stopOver', {});
    },
    reset: () => { owed = false; picked = null; },
  };
}
