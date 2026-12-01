// Someone at their desk playing Throughput (factory-screen.js) instead of working. They lean in, a
// hand on the mouse, and the factory on their monitor grows over the session. Someone burnt out
// stares at it instead: hands still, nothing built, the line jams. A founder walking within 2
// tiles cuts it short: the screen snaps back to work, and they sit up typing with a sheepish face,
// a startled mark and then a sweat drop. Render only; it borrows r.temp like the other moments.
//
// Sessions run one at a time, on running wall-clock time: none for GAME.quietS after the last
// one ends, then one starts at a random moment with a mean wait of GAME.waitS. Waits, the pick and
// the length come from a mulberry stream seeded by the game seed and the week, so a capture
// repeats. A session also ends when its player can no longer play, a decision opens or a staged
// moment starts.
//
// createMonitorGame({ office, recs, emote, deskKind, busy, forced })
//   deskKind(deskId) -> the screen kind the desk shows when nobody plays at it ('work', 'gray', ...)
//   busy() -> true while a staged moment runs (no session starts, a running one ends)
//   forced() -> null, or { id, stall } from the debug switch: start one as soon as anyone can play
// -> { start(r, seconds, opts), update(dt, state), playing(id), reset(), session, schedule }

export const GAME = {
  snapR: 2,           // metres (2 tiles): a founder walking this near catches the player
  snapS: 1.8,         // seconds the snap-back beat lasts
  startS: 0.6,        // seconds of it the startled mark shows before the sweat drop
  quietS: 300,        // seconds with no session after one ends
  waitS: 180,         // mean wait for the next session once the quiet is over
  minS: 20, maxS: 40, // session length
  weights: { coasting: 2, burnout: 1, idle: 1 },
};

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Who may start a session, and how likely: idle, coasting or burnt out; never a founder.
export function gameWeight(staff) {
  if (!staff || staff.founder || staff.remote || staff.mood === 'away') return 0;
  if (staff.assignment?.type === 'sabbatical' || staff.sabbaticalWeeksLeft > 0) return 0;
  if (staff.mood === 'coasting') return GAME.weights.coasting;
  if (staff.mood === 'burnout') return GAME.weights.burnout;
  return staff.assignment?.type === 'idle' ? GAME.weights.idle : 0;
}

const seated = (r) => !r.hidden && !r.temp && !r.path.length && !!r.goal?.seated && r.seat != null;

// Whether the camera sees the front of the monitor r sits at: it looks over their shoulder, the
// way they face (within about 78 deg).
export function screenShows(r, camera) {
  if (!camera || r?.goal?.yaw == null) return true;
  const e = camera.matrixWorld.elements;
  const dx = -e[8], dz = -e[10], n = Math.hypot(dx, dz) || 1;
  return (Math.sin(r.goal.yaw) * dx + Math.cos(r.goal.yaw) * dz) / n > 0.2;
}

export function createMonitorGame({ office, recs, emote, deskKind, busy = () => false, forced = () => null, getCamera = () => null }) {
  let session = null;      // { r, desk, stall, snapped }
  let quiet = GAME.quietS;
  let wait = null;         // seconds until the next session, once drawn
  let rng = null, drawn = 0;

  const screen = (s, kind) => { if (s.desk != null) office.setDeskScreen(s.desk, kind ?? deskKind(s.desk)); };

  // Starts r playing for `seconds` at their own desk. Only someone seated there and free can.
  // keep: play on even if their mood or assignment says they wouldn't (checks and the debug switch).
  function start(r, seconds, { stall = r?.staff?.mood === 'burnout', keep = false } = {}) {
    if (!r || session || !seated(r)) return false;
    session = { r, desk: r.seat, stall, keep };
    r.temp = {
      anim: stall ? 'gamestare' : 'gamesit', t: seconds, keepPos: true, moment: 'game',
      stage: { beat: stall ? 'stare' : 'play', role: 'player', target: office.deskById(r.seat)?.screen ?? null },
    };
    if (stall) r.char.express('burnout', { hold: seconds });
    office.startDeskGame(r.seat, { stall });
    screen(session, 'factory');
    return true;
  }

  function snap(s, by) {
    const { r } = s;
    s.snapped = true;
    screen(s);
    r.char.express('sheepish', { hold: GAME.snapS });
    r.char.lookAt(by.char.head, { hold: GAME.snapS });
    // Startled first, then the sweat drop.
    emote(r, 'exclamation', GAME.startS);
    s.since = 0;
    r.temp = { anim: 'typing', t: GAME.snapS, keepPos: true, moment: 'game', stage: { beat: 'snap', role: 'player', target: by.char.root } };
  }

  function end(clear) {
    const s = session;
    session = null;
    quiet = GAME.quietS;
    wait = null;
    if (!s) return;
    if (!s.snapped) screen(s);
    if (clear && s.r.temp?.moment === 'game') s.r.temp = null;
  }

  // The next draw from this week's stream (a new week reseeds it).
  function draw(state) {
    const key = `${state?.seed ?? 0}:${state?.week ?? 0}`;
    if (rng?.key !== key) { rng = mulberry(((state?.seed ?? 0) * 2654435761 + (state?.week ?? 0) * 40503 + 0x9e37) >>> 0); rng.key = key; }
    drawn++;
    return rng();
  }

  function pick(state) {
    // Players whose screen the camera can see first: the game on it is the joke.
    const all = [...recs.values()].filter((r) => seated(r) && gameWeight(r.staff) > 0)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const shown = all.filter((r) => screenShows(r, getCamera()));
    const pool = shown.length ? shown : all;
    let u = draw(state) * pool.reduce((a, r) => a + gameWeight(r.staff), 0);
    for (const r of pool) if ((u -= gameWeight(r.staff)) < 0) return r;
    return null;
  }

  // The debug switch: the named person, else anyone who could play, else anyone seated but a founder.
  function pickForced(f, state) {
    const free = [...recs.values()].filter((r) => seated(r) && !r.staff?.founder);
    if (f.id) return free.find((r) => r.id === f.id) ?? null;
    return pick(state) ?? free.find((r) => screenShows(r, getCamera())) ?? free[0] ?? null;
  }

  const length = (state) => GAME.minS + draw(state) * (GAME.maxS - GAME.minS);

  function schedule(dt, state) {
    if (state?.pendingDecision || busy()) return;
    const f = forced();
    if (f) {
      const r = pickForced(f, state);
      if (r) start(r, length(state), { stall: f.stall ?? r.staff?.mood === 'burnout', keep: true });
      return;
    }
    if (quiet > 0) { quiet -= dt; return; }
    if (wait == null) wait = -GAME.waitS * Math.log(1 - draw(state));
    if ((wait -= dt) > 0) return;
    const r = pick(state);
    if (r) start(r, length(state));
    else wait = null;
  }

  function update(dt, state) {
    const s = session;
    if (!s) { schedule(dt, state); return; }
    const { r } = s;
    // The moment ran out, or something else took the player over.
    if (r.temp?.moment !== 'game' || r.hidden || !recs.has(r.id)) { end(false); return; }
    if (s.snapped) {
      if (s.since < GAME.startS && (s.since += dt) >= GAME.startS) emote(r, 'sweat', GAME.snapS - GAME.startS);
      return;
    }
    if (state?.pendingDecision || busy() || (!s.keep && gameWeight(r.staff) === 0)) { end(true); return; }
    for (const o of recs.values()) {
      if (o === r || o.hidden || !o.staff?.founder || !o.path.length) continue;
      if (Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) < GAME.snapR) { snap(s, o); break; }
    }
  }

  return {
    start, update,
    playing: (id) => session?.r.id === id && !session.snapped,
    reset() { end(false); },
    shows: (id) => screenShows(recs.get(id), getCamera()),
    get session() { return session && { id: session.r.id, desk: session.desk, stall: session.stall, snapped: !!session.snapped }; },
    get schedule() { return { quiet: +Math.max(0, quiet).toFixed(1), wait: wait == null ? null : +wait.toFixed(1), drawn }; },
  };
}
