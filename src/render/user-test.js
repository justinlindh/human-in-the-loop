// How long each part of the first user test plays, in real seconds at every speed, when the stranger
// gets stuck on a real problem (project.userTest). Who does what, and where, is moments.js's part.
//
// createUserTest({ on }) -> { tick(dt), arrive(), skip(), answer(choice), waiting, phase, beat, t, stuckT, left }
//   on(beat)   each part as it starts: 'arrive', 'stuck', 'flinch', 'leave', 'result', 'run', 'show', 'bye',
//              then 'over'.
//   arrive     the stranger sits at the screen.
//   skip       the player skipped: before the card it opens the card, after it the scene is over.
//   answer     the choice: 0 watch, 1 explain, anything else skip the test.
//   waiting    the card stays closed.
//   beat       the part playing now; t: seconds into the phase; stuckT: seconds the stranger has been stuck.
//   left       seconds of the scene still to play, the wait for an answer left out.
//
// Phases: 'before' the card, 'card' (it is open, the stranger goes on trying), then 'watch', 'explain' or
// 'skip', then 'over'. 'result' always comes, once, whichever way the scene ends.

export const TEST = {
  before: 8,
  watch: [['stuck', 4], ['flinch', 2], ['leave', 2], ['result', 2]],
  explain: [['run', 2], ['show', 4], ['bye', 1]],
  skip: [['bye', 3]],
};
const PHASES = ['watch', 'explain', 'skip'];
const lengthOf = (parts) => parts.reduce((n, [, s]) => n + s, 0);
export const TEST_S = TEST.before + Math.max(...PHASES.map((p) => lengthOf(TEST[p])));

export function createUserTest({ on = () => {} } = {}) {
  let phase = 'before', beat = 'arrive', t = 0, stuckT = 0, shut = true, arrived = false, shown = false;

  function play(next) {
    if (next === beat) return;
    beat = next;
    on(beat);
  }
  function result() { if (!shown) { shown = true; on('result'); } }
  function over() {
    if (phase === 'over') return;
    result();
    phase = 'over';
    beat = 'over';
    on('over');
  }

  return {
    arrive() { arrived = true; if (phase === 'before' || phase === 'card') play('stuck'); },
    skip() { shut = false; if (PHASES.includes(phase)) over(); else phase = 'card'; },
    answer(choice) {
      if (phase !== 'before' && phase !== 'card') return;
      shut = false; arrived = true;
      phase = PHASES[choice] ?? 'skip';
      t = 0;
      play(TEST[phase][0][0]);
    },
    tick(dt) {
      if (phase === 'over') return;
      t += dt;
      if (arrived) stuckT += dt;
      if (phase === 'before' && t >= TEST.before) { shut = false; phase = 'card'; }
      if (!PHASES.includes(phase)) return;
      let from = 0;
      for (const [name, s] of TEST[phase]) {
        if (t < from + s) { if (name === 'result') { beat = name; result(); } else play(name); return; }
        from += s;
      }
      over();
    },
    get waiting() { return shut; },
    get phase() { return phase; },
    get beat() { return beat; },
    get t() { return t; },
    get stuckT() { return stuckT; },
    get left() { return phase === 'over' ? 0 : PHASES.includes(phase) ? lengthOf(TEST[phase]) - t : TEST_S - TEST.before + Math.max(0, TEST.before - t); },
  };
}
