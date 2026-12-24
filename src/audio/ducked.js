// A sound that holds a music duck for exactly as long as its buffer plays: stingers and the music
// night track. The hold starts when the command arrives and ends at the start time plus the length
// of the buffer that actually plays, all on the audio clock. With `wait`, a delivered file that is
// still decoding gets up to WAIT_MS before the placeholder plays.
//
// `after` commands (the dancers' cheer) are timed from the end, each `at` measured from it. They
// wait in a queue that pump() releases shortly before they are due, so a pause can hold them.
// A pausable sound (the dance track) stops on pause() and resumes from the same spot on resume();
// its duck holds through the pause and its queued `after` moves with it.

const WAIT_MS = 3000;
const STEP_MS = 250;
const SEEK_FADE = 0.02;
const LOOKAHEAD = 0.2;   // s before an `after` command is due that it gets scheduled

export function createDucked(ctx, loader, { mix, out, run, later = setTimeout }) {
  const active = new Set();   // pausable playbacks: { c, holdId, buffer, startAt, offset, src, paused, end }
  let queue = [];             // { at, cmds, owner }
  let paused = false;

  function startSource(pb, at) {
    const src = ctx.createBufferSource();
    src.buffer = pb.buffer;
    const g = ctx.createGain();
    g.gain.value = pb.c.gain;
    src.connect(g).connect(out(pb.c));
    pb.gain = g.gain;
    src.startAt = at;
    src.start(at, pb.offset);
    pb.src = src;
    pb.startAt = at;
    pb.end = at + pb.buffer.duration - pb.offset;
    mix.endHold(pb.holdId, pb.silent ? at : pb.end);
    if (pb.c.after?.length) queue.push({ at: pb.end, cmds: pb.c.after, owner: pb });
    if (!pb.started) { pb.started = true; pb.onStart?.(src); }
    return src;
  }

  function play(c, { wait = false, pausable = false, onStart = null } = {}, waited = 0, holdId = null) {
    const id = holdId ?? mix.hold(c.duck, ctx.currentTime);
    if (wait && loader.meta(c.file)?.file && !loader.ready(c.file) && waited < WAIT_MS) {
      loader.preload([c.file]);
      later(() => play(c, { wait, pausable, onStart }, waited + STEP_MS, id), STEP_MS);
      return null;
    }
    try {
      let buffer = loader.get(c.file);
      // A file that never came: a sound with nothing timed to it is dropped. One that has (the dance
      // and its cheer) runs silently to its expected length, and leaves the music up.
      const silent = !buffer;
      if (silent) {
        if (!c.after?.length && !onStart) { mix.endHold(id, ctx.currentTime); return null; }
        buffer = ctx.createBuffer(1, Math.ceil(8000 * (c.expect ?? 0.1)), 8000);
      }
      const pb = { c, holdId: id, buffer, silent, offset: 0, paused: false, pausable, onStart, started: false };
      // A tagged playback is tracked so stop() can reach it; only a pausable one pauses.
      if (pausable || c.tag) active.add(pb);
      const at = Math.max(ctx.currentTime, c.at + waited / 1000);
      if (pausable && paused) { pb.paused = true; pb.startAt = at; mix.endHold(id, Infinity); return null; }
      return startSource(pb, at);
    } catch {
      mix.endHold(id, ctx.currentTime);
      return null;
    }
  }

  return {
    play,
    // Releases queued `after` commands that are nearly due, with absolute times. Call every frame.
    pump() {
      const now = ctx.currentTime;
      const due = queue.filter((q) => q.at - now <= LOOKAHEAD);
      if (!due.length) return;
      queue = queue.filter((q) => !due.includes(q));
      for (const q of due) {
        if (q.owner) active.delete(q.owner);
        run(q.cmds.map((x) => ({ ...x, at: Math.max(now, q.at) + x.at })));
      }
      for (const pb of active) if (!pb.paused && pb.end <= now) active.delete(pb);
    },
    pause() {
      if (paused) return;
      paused = true;
      const now = ctx.currentTime;
      for (const pb of active) {
        if (!pb.pausable || pb.paused || !pb.src) continue;
        pb.offset = Math.min(pb.buffer.duration, pb.offset + Math.max(0, now - pb.startAt));
        try { pb.src.stop(now); } catch { /* not started yet */ }
        pb.src = null;
        pb.paused = true;
        mix.endHold(pb.holdId, Infinity);
        queue = queue.filter((q) => q.owner !== pb);
      }
    },
    resume() {
      if (!paused) return;
      paused = false;
      for (const pb of active) {
        if (!pb.paused) continue;
        pb.paused = false;
        startSource(pb, Math.max(ctx.currentTime, pb.startAt));
      }
    },
    // Stops pausable playbacks whose command matches, now, and ends their ducks.
    stop(match) {
      const now = ctx.currentTime;
      for (const pb of [...active]) {
        if (!match(pb.c)) continue;
        try { pb.src?.stop(now); } catch { /* not started yet */ }
        mix.endHold(pb.holdId, now);
        queue = queue.filter((q) => q.owner !== pb);
        active.delete(pb);
      }
    },
    // Moves a sounding playback to `to` seconds into its buffer when it is more than `tolerance` off,
    // over a short crossfade.
    seek(match, to, tolerance) {
      const now = ctx.currentTime;
      for (const pb of active) {
        if (!pb.src || pb.paused || !match(pb.c) || to >= pb.buffer.duration) continue;
        if (Math.abs(pb.offset + Math.max(0, now - pb.startAt) - to) <= tolerance) continue;
        const old = { src: pb.src, gain: pb.gain };
        pb.offset = to;
        startSource(pb, now);
        old.gain.setValueAtTime?.(pb.c.gain, now);
        old.gain.linearRampToValueAtTime?.(0, now + SEEK_FADE);
        pb.gain.setValueAtTime?.(0, now);
        pb.gain.linearRampToValueAtTime?.(pb.c.gain, now + SEEK_FADE);
        try { old.src.stop(now + SEEK_FADE); } catch { /* already ended */ }
      }
    },
    // Where each matching pausable playback is in its buffer, in seconds, and whether it is paused.
    positions(match) {
      const now = ctx.currentTime;
      return [...active].filter((pb) => match(pb.c)).map((pb) => ({ c: pb.c, paused: pb.paused, at: pb.paused || !pb.src ? pb.offset : pb.offset + Math.max(0, now - pb.startAt) }));
    },
    get paused() { return paused; },
  };
}
