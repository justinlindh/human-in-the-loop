// How long an incident plays and what comes after what, in real seconds at every speed. Who does what,
// and where, is sync.js's part (updateResponders).
//
// createIncidentScene({ free, manned, hold, release, on }) -> { land, resume, tick, cut, reset, active, kind, phase, t, outage, lights, watch, skipped }
//   free()        nothing else is being filmed.
//   manned()      somebody is in the office to film. With everyone at home an outage is a 'short' one.
//   hold(run)     the game clock stops for the scene: returns a key that release(key) takes.
//   on(beat, run) 'alarm' as it starts, 'groan' when the first fix fails, 'stuck' when nobody can fix it,
//                 'clear' at the all-clear, 'done' once it is over.
//   land          an incident: { outage, caught, severity }. True when it starts a scene of its own;
//                 false when people are at it already, or one is waiting to start.
//   resume        an outage that was on already when the game was loaded: people are at it, with no alarm.
//   tick(dt, { outage, arrived, gone })   every frame of play. outage: the game's own (null once it is
//                 over). arrived: somebody has reached the place. gone: its product was shut down.
//   cut           the player skipped it: straight to how it ends.
//
// Kinds: 'full' an outage with the clock waiting; 'short' an outage soon after a full one; 'through' an
// incident that took nothing down; 'caught' one stopped early.
// Phases: queued (something else is being filmed), run, work, stuck (nobody can fix it), hold (an outage
// goes on until the game says it is over), clear.

export const SCENE = {
  run: 5,                                             // the work starts by now, whoever has arrived
  work: { full: 12, short: 8, through: 8, caught: 6 },
  worst: 15, worstSeverity: 5,                        // a full one this severe takes this long
  hold: 20,                                           // the clock waits this long at most for the run and the work ...
  stuck: 2,                                           // ... and then for the shaking of heads
  cheer: 3.5, relief: 2,                              // after an outage, and after anything else
  again: 300,                                         // seconds of play from one full scene to the next
  queue: 12,                                          // a wait longer than this gives up the full scene
  // The false hope, as a share of the work, then its length: the lights go out, blink green, turn red.
  hope: 0.45, dark: 0.7, flicker: 0.8, groan: 1.8,
};

export function createIncidentScene({ free = () => true, manned = () => true, hold = () => null, release = () => {}, on = () => {} } = {}) {
  let run = null, played = 0, lastFull = -Infinity, key = null, held = 0, now = null;

  const workS = () => (run.kind === 'full' && run.severity >= SCENE.worstSeverity ? SCENE.worst : SCENE.work[run.kind]);
  function letGo() { if (key != null) { const k = key; key = null; release(k); } }
  function enter(phase) { run.phase = phase; run.t = 0; }
  const outageKind = () => (played - lastFull >= SCENE.again && (run?.waited ?? 0) < SCENE.queue && manned() ? 'full' : 'short');
  const kindOf = ({ outage, caught }) => (outage ? outageKind() : caught ? 'caught' : 'through');
  function film() { lastFull = played; held = 0; run.cut = false; key = hold(run); }
  function start() {
    run.kind = kindOf(run);
    enter('run');
    if (run.kind === 'full') film();
    on('alarm', run);
  }
  function clear() { letGo(); enter('clear'); on('clear', run); }
  function finish() { const r = run; letGo(); run = null; if (r) on('done', r); }
  // The time to watch is up: how it ends depends on whether the product is still down.
  function worked() {
    if (!run.outage || !now) { clear(); return; }
    if (now.unrecoverable && !run.stuck) { run.stuck = true; enter('stuck'); on('stuck', run); return; }
    letGo();
    enter('hold');
  }

  function land({ outage = false, caught = false, severity = 3 }) {
    if (outage) now ??= { unrecoverable: false };
    if (run && run.phase !== 'clear') {
      const worse = outage && !run.outage;
      run.severity = Math.max(run.severity, severity);
      run.outage ||= outage;
      run.caught &&= caught;
      if (run.phase === 'queued' || (run.again && !worse)) return false;
      run.again = true;
      const kind = run.kind;
      run.kind = worse ? outageKind() : !run.outage && !run.caught ? 'through' : kind;
      if (worse && run.kind === 'full') film();
      if (run.phase !== 'run') { enter('work'); run.hoped = false; }
      return false;
    }
    if (run) finish();
    run = { outage, caught, severity, kind: null, phase: 'queued', t: 0, waited: 0, stuck: false, again: false, hoped: false };
    if (free()) start();
    return true;
  }
  function resume(severity = 3) {
    run = { outage: true, caught: false, severity, kind: 'short', phase: 'hold', t: 0, waited: 0, stuck: true, again: true, hoped: true };
  }

  function tick(dt, { outage = null, arrived = false, gone = false } = {}) {
    played += dt;
    now = outage;
    if (!run) return;
    if (gone && run.outage && !outage) { finish(); return; }
    run.t += dt;
    if (key != null) { held += dt; if (held >= SCENE.hold && run.phase !== 'stuck') letGo(); }
    if (run.phase === 'queued') {
      run.waited += dt;
      if (run.outage && !outage) finish();
      else if (free() || run.waited >= SCENE.queue) start();
    } else if (run.phase === 'run') {
      if (arrived || run.t >= SCENE.run) enter('work');
    } else if (run.phase === 'work') {
      if (run.outage && !run.hoped && run.t >= hopeAt() + SCENE.dark + SCENE.flicker) { run.hoped = true; on('groan', run); }
      if (run.t >= workS()) worked();
    } else if (run.phase === 'stuck') {
      if (run.t >= SCENE.stuck) worked();
    } else if (run.phase === 'hold') {
      if (!outage || (outage.unrecoverable && !run.stuck)) worked();
    } else if (run.t >= (run.outage ? SCENE.cheer : SCENE.relief)) finish();
  }

  const hopeAt = () => workS() * SCENE.hope;
  // What the machines show, or null when they show what they always do.
  function lights() {
    if (!run || run.phase === 'queued') return null;
    if (run.phase === 'clear') return run.t < 1.4 ? 'green' : null;
    if (!run.outage) return null;
    const t = run.phase === 'work' ? run.t - hopeAt() : -1;
    if (t < 0 || t >= SCENE.dark + SCENE.flicker) return 'red';
    return t < SCENE.dark ? 'dark' : 'flicker';
  }

  return {
    land, resume, tick, lights,
    // The hold is gone with the spotlight the player skipped.
    cut() { key = null; if (run) run.cut = true; if (run && (run.phase === 'run' || run.phase === 'work')) worked(); },
    kindOf,
    // The kind there is still to watch, from landing (the kind it will be, while it waits its turn) until
    // the time to watch is up or the player skips it; else null.
    get watch() {
      if (!run || run.cut) return null;
      if (run.phase === 'queued') return kindOf(run);
      return ['run', 'work', 'stuck'].includes(run.phase) ? run.kind : null;
    },
    // moved: the same game in another office, so what played lately still counts.
    reset({ moved = false } = {}) { letGo(); run = null; now = null; if (!moved) { played = 0; lastFull = -Infinity; } },
    // Whether the first fix is being tried, or has just failed.
    get beat() {
      if (run?.phase !== 'work' || !run.outage) return null;
      const t = run.t - hopeAt();
      return t < 0 || t >= SCENE.dark + SCENE.flicker + SCENE.groan ? null : t < SCENE.dark + SCENE.flicker ? 'hope' : 'groan';
    },
    get active() { return !!run && run.phase !== 'queued'; },
    get waiting() { return run?.phase === 'queued'; },
    get skipped() { return !!run?.cut; },
    get kind() { return run?.kind ?? null; },
    get phase() { return run?.phase ?? null; },
    get t() { return run?.t ?? 0; },
    get severity() { return run?.severity ?? 0; },
    get outage() { return !!run?.outage; },
    get holding() { return key != null; },
  };
}
