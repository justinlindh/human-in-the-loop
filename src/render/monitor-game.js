// Someone at their desk playing a game instead of working (#170): they lean in, one hand on the
// mouse, and their monitor shows the factory game (factory-screen.js). When a colleague walks up
// past them they snap back to work: the screen flips to their work, they sit up typing, glance at
// whoever came by with a sheepish face and a sweat drop. Render only; it borrows r.temp like the
// other moments.
//
// createMonitorGame({ office, recs, emote, deskKind }) -> { start(r, seconds), update(dt), playing(id), reset() }
//   deskKind(deskId) -> the screen kind the desk shows when nobody plays at it ('work', 'gray', ...)

export const GAME = {
  snapR: 1.8,       // a walker nearer than this, and closing in, catches the player
  snapS: 1.8,       // seconds the snap-back beat lasts
  turnS: 0.5,       // seconds into the snap the glance at the walker ends
};

export function createMonitorGame({ office, recs, emote, deskKind }) {
  const players = new Map();   // id -> { r, desk, near: Map(walker id -> last distance) }

  const screen = (p, kind) => { if (p.desk != null) office.setDeskScreen(p.desk, kind ?? deskKind(p.desk)); };

  // Starts r playing for `seconds` at their own desk. Only someone seated there and free can.
  function start(r, seconds) {
    if (!r || r.hidden || r.temp || r.path.length || !r.goal?.seated || r.seat == null || players.has(r.id)) return false;
    const p = { r, desk: r.seat, near: new Map() };
    players.set(r.id, p);
    r.temp = {
      anim: 'gamesit', t: seconds, keepPos: true, moment: 'game',
      stage: { beat: 'play', role: 'player', target: office.deskById(r.seat)?.screen ?? null },
    };
    screen(p, 'factory');
    return true;
  }

  function snap(p, by) {
    const { r } = p;
    p.snapped = true;
    screen(p);
    r.char.express('sheepish', { hold: GAME.snapS });
    r.char.lookAt(by.char.head, { hold: GAME.snapS });
    emote(r, 'sweat', GAME.snapS);
    r.temp = { anim: 'typing', t: GAME.snapS, keepPos: true, moment: 'game', stage: { beat: 'snap', role: 'player', target: by.char.root } };
  }

  function end(p) {
    players.delete(p.r.id);
    if (!p.snapped) screen(p);
  }

  function update() {
    for (const p of players.values()) {
      const { r } = p;
      // The moment ended (its time ran out) or something else took them over.
      if (r.temp?.moment !== 'game' || r.hidden) { end(p); continue; }
      if (p.snapped) continue;
      for (const o of recs.values()) {
        if (o === r || o.hidden || !o.path.length) { p.near.delete(o.id); continue; }
        const d = Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z);
        const was = p.near.get(o.id);
        p.near.set(o.id, d);
        if (d < GAME.snapR && was != null && d < was) { snap(p, o); break; }
      }
    }
  }

  return {
    start, update,
    playing: (id) => players.has(id) && !players.get(id).snapped,
    reset() { for (const p of players.values()) end(p); players.clear(); },
  };
}
