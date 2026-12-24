// Looping beds (the typing ambience). A loop whose delivered recording is still loading starts when
// it has decoded, at the level asked for by then.

const LATE_FADE = 1.0; // s

export function createLoops(ctx, loader, busOf) {
  const loops = new Map(); // id -> { src, gain, level, real }; no src while the file loads

  function start(id, l, bus) {
    const real = loader.ready(id);
    const src = ctx.createBufferSource();
    src.buffer = loader.get(id);
    src.loop = true;
    const meta = real ? loader.meta(id) : null;
    if (meta?.loopEnd) { const sr = loader.sampleRate(); src.loopStart = (meta.loopStart ?? 0) / sr; src.loopEnd = meta.loopEnd / sr; }
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    src.connect(gain).connect(busOf(bus));
    src.start();
    Object.assign(l, { src, gain, real });
  }
  const level = (l, fade) => l.gain?.gain.setTargetAtTime(Math.max(0.0001, l.level), ctx.currentTime, fade / 3);

  return {
    set({ id, bus = 'ambience', gain, fade = 1 }) {
      let l = loops.get(id);
      if (!l) {
        if (gain <= 0) return;
        l = { src: null, gain: null, level: gain, real: false };
        loops.set(id, l);
        if (loader.ready(id) || !loader.meta(id)?.file) start(id, l, bus);
        else loader.whenReady(id, (ok) => { if (ok) { start(id, l, bus); level(l, LATE_FADE); } });
      }
      l.level = gain;
      level(l, fade);
    },
    state: (id) => { const l = loops.get(id); return l ? { real: l.real, level: l.level } : null; },
  };
}
