// Audio entry: runs the pure director and plays its commands through the mixer. It reads the
// routed sim events and state (it never dispatches), listens for UI cues ('hitl:sfx') and
// character clicks ('hitl:characterClick'), and stays silent until the first user gesture.
// Without WebAudio every call is a no-op.

import { createDirector } from './director.js';
import { createMixer } from './mixer.js';
import { createLoader, shortSounds, ALERTS } from './loader.js';

// How late a one-shot may still play, in seconds, when its file was not decoded in time.
const LATE_S = { effect: 0.6, voice: 1, alert: 3 };
import { createLoops } from './loops.js';
import { createDucked } from './ducked.js';
import { createFrameClock, lateOffset } from './frameclock.js';
import { voiceDetail } from './voiceevent.js';
import { isPhone, deviceTraits } from '../quality.js';

const KEEP_COMMANDS = 60;

export function createAudio({ quality = 'high' } = {}) {
  const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  const director = createDirector({ seed: 7, quality, phone: isPhone(deviceTraits()) });
  let ctx = null, mix = null, loader = null;
  let lastState = null;
  // Until the host passes state, read it from the dev hook so music and group cheers still work.
  const stateNow = () => lastState ?? (typeof window !== 'undefined' ? window.__HITL?.state ?? null : null);
  let lastCtx = { running: true, title: false };
  let lastUpdateAt = 0;
  let q = quality;
  const user = { master: 0.7, muted: false };
  const busUser = {};
  const log = [];
  let music = null; // { src, gain, era }
  let loops = null;
  let danceBus = null; // the music night track's level node, into the sfx bus
  let ducked = null;
  let lastDance = null;
  const openHolds = {}; // duck key -> hold ids opened by 'duck' commands, oldest first

  function unlock() {
    if (!AC) return;
    if (ctx) { if (ctx.state === 'suspended' && !document.hidden) ctx.resume().catch(() => {}); return; }
    try {
      ctx = new AC();
      mix = createMixer(ctx);
      loader = createLoader(ctx);
      loops = createLoops(ctx, loader, (b) => mix.bus[b] ?? mix.bus.ambience);
      danceBus = ctx.createGain();
      danceBus.connect(mix.bus.sfx);
      ducked = createDucked(ctx, loader, { mix, out: (c) => (c.op === 'dance' || c.op === 'moment' ? danceBus : mix.bus[c.bus] ?? mix.bus.sfx), run: (cmds) => run(cmds) });
      mix.setUser('master', user.master);
      mix.setUser('muted', user.muted);
      for (const [b, v] of Object.entries(busUser)) mix.setUser(b, v);
      // Small sounds decode up front; music and voice banks load on first use.
      loader.preload([...shortSounds(), 'stingers/launch', 'stingers/launch_short', 'stingers/era', 'stingers/office', 'stingers/waffle', 'stingers/win', 'stingers/gameover', 'voice/crowd', 'ambience/typing']);
      // iOS wants a sound started inside the gesture.
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, 22050);
      s.connect(ctx.destination); s.start();
    } catch {
      ctx = null;
    }
  }
  if (AC) {
    // iOS Safari counts only some events as a user gesture for audio (pointerup, touchend, click
    // on touch), so every one of them tries: unlock is idempotent and just resumes once running.
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });
    // A hidden tab goes silent at once (frames stop there, so nothing else would). On return, sound
    // resumes only if the game is running or the title is up; after an auto-pause it waits for the
    // player's next click or key (unlock resumes it).
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) { ctx.suspend().catch(() => {}); return; }
      const h = hostCtx();
      if (h.title || (h.running && !window.__HITL?.controls?.awayPaused)) ctx.resume().catch(() => {});
    });
  }

  // The director runs on frame time; context time only places sounds.
  const clock = createFrameClock();
  const now = () => clock.now;
  const runD = (cmds) => run(clock.mapCommands(cmds));
  // Pause and title state from the page when the host does not pass them (the menu pause flag and title screen).
  function hostCtx() {
    const h = typeof window !== 'undefined' ? window.__HITL : null;
    const busy = h?.clock?.busy === true;
    const s = h?.state;
    return { menuPause: busy, decision: !!s?.pendingDecision, title: h ? !h.playing : false, speed: h?.clock?.speed ?? 1, running: (h?.clock?.speed ?? 1) > 0, over: !!s?.gameOver };
  }
  const ready = () => ctx && ctx.state === 'running';

  function playBuffer(buf, bus, gain, at, { offset = 0, duration, rate = 1 } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(mix.bus[bus] ?? mix.bus.sfx);
    src.start(Math.max(ctx.currentTime, at), offset, duration);
    return src;
  }

  // Sources of tagged plays still sounding or scheduled, for a 'stop' command.
  const taggedSources = new Map(); // source -> tag
  function keepTagged(src, tag) {
    if (!tag) return;
    taggedSources.set(src, tag);
    src.onended = () => taggedSources.delete(src);
  }

  // One-shots waiting for their file to decode, so a 'stop' reaches them too.
  const waiting = new Set();
  // Plays fn now, or once the file for id decodes if that takes no more than `late` seconds.
  function soon(id, tag, late, fn) {
    if (!loader.meta(id)?.file || loader.ready(id)) { fn(); return; }
    const asked = ctx.currentTime, w = { tag };
    waiting.add(w);
    loader.whenReady(id, (ok) => {
      if (!waiting.delete(w) || !ok || ctx.currentTime - asked > late) return;
      try { fn(); } catch { /* a failed sound never breaks the game */ }
    });
  }

  // A bark from its bank's takes, or the synthesized one for a bank with no file.
  function bark(c) {
    const meta = loader.meta(c.file);
    const takes = meta?.emotions?.[c.emotion] ?? meta?.emotions?.happy;
    const at = Math.max(c.at, ctx.currentTime);
    let dur, played = { emotion: c.emotion, takeIndex: null };
    if (loader.ready(c.file) && takes?.length) {
      // A cheer passes a take index so voices sharing an emotion say different lines.
      const ti = Number.isInteger(c.take) ? c.take % takes.length : 0;
      const [off, d] = takes[ti];
      keepTagged(playBuffer(loader.get(c.file), 'voice', c.gain, at, { offset: off, duration: d }), c.tag);
      dur = d;
      played = { emotion: meta.emotions[c.emotion] ? c.emotion : 'happy', takeIndex: ti };
    } else {
      const buf = loader.get(`${c.file}#${c.emotion}`);
      keepTagged(playBuffer(buf, 'voice', c.gain, at), c.tag);
      dur = buf.duration;
    }
    // A single bark ducks the music while it sounds.
    if (c.duckKey === 'voice') mix.hold('voice', at, at + dur);
    // Faces follow the voice: one event per bark that plays, with its loudness envelope.
    dispatchEvent(new CustomEvent('hitl:voice', { detail: voiceDetail(c, { ...played, seconds: dur, startsIn: at - ctx.currentTime }) }));
  }

  let musicAsk = 0; // the latest music command, so a bed that decodes late never replaces a newer one
  function startMusic(cmd) {
    const id = `music/${cmd.bed}`;
    const ask = ++musicAsk;
    // A delivered bed that is still decoding starts when it has; until then whatever plays stays.
    if (loader.meta(id)?.file && !loader.ready(id)) {
      loader.whenReady(id, (ok) => { if (ok && ask === musicAsk && director.musicState.bed === cmd.bed) startMusic(cmd); });
      return;
    }
    const buf = loader.get(id);
    const meta = loader.ready(id) ? loader.meta(id) : null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (meta?.loopEnd) { const sr = loader.sampleRate(); src.loopStart = (meta.loopStart ?? 0) / sr; src.loopEnd = meta.loopEnd / sr; }
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    src.connect(g).connect(mix.musicIn);
    // A playlist switch is scheduled on a bar line (cmd.at); an era change starts now.
    const t = Math.max(ctx.currentTime, cmd.at ?? 0);
    src.start(t);
    director.musicStarted(cmd.bed, t);
    g.gain.setTargetAtTime(1, t, cmd.fade / 3);
    if (music) {
      const old = music;
      old.gain.gain.setTargetAtTime(0.0001, t, cmd.fade / 3);
      old.src.stop(t + cmd.fade * 2);
    }
    music = { src, gain: g, era: cmd.era };
    // Only the starting bed stays decoded: the fading one keeps its own reference until it stops,
    // and the director preloads the next bed shortly before its switch.
    loader.release((id) => id.startsWith('music/') && id !== `music/${cmd.bed}`);
  }

  function run(cmds) {
    if (!cmds.length) return;
    for (const c of cmds) { log.push(c); if (log.length > KEEP_COMMANDS) log.shift(); }
    if (!ready()) return;
    for (const c of cmds) {
      try {
        if (c.op === 'play') {
          if (c.cue === 'voice.bark') {
            soon(c.file, c.tag, LATE_S.voice, () => bark(c));
          } else if (c.sync) {
            // It keeps its place in the picture: one that decodes late joins that far into itself.
            soon(c.file, c.tag, Infinity, () => {
              const buf = loader.get(c.file), offset = lateOffset(c.at, ctx.currentTime, buf.duration);
              if (offset !== null) keepTagged(playBuffer(buf, c.bus, c.gain, c.at, { offset, rate: c.rate }), c.tag);
            });
          } else if (c.duck) {
            ducked.play(c, { wait: true });
          } else {
            const late = ALERTS.includes(c.file) ? LATE_S.alert : LATE_S.effect;
            soon(c.file, c.tag, late, () => keepTagged(playBuffer(loader.get(c.file), c.bus, c.gain, c.at, { rate: c.rate }), c.tag));
          }
        } else if (c.op === 'stop') {
          for (const w of waiting) if (w.tag === c.tag) waiting.delete(w);
          ducked.stop((x) => x.tag === c.tag);
          for (const [src, tag] of taggedSources) if (tag === c.tag) { taggedSources.delete(src); src.stop(); }
        } else if (c.op === 'music') startMusic(c);
        else if (c.op === 'loop') loops.set(c);
        else if (c.op === 'dance') ducked.play(c, { wait: true, pausable: true, onStart: (src) => {
          lastDance = { file: c.file, real: loader.ready(c.file), duration: src.buffer.duration, startAt: src.startAt };
          // The playing track holds its buffer through pauses, so every night track can leave the cache.
          loader.release((id) => id.startsWith('musicNight/'));
          // The renderer fits the dance to the track's length and lead from the director (the
          // manifest), not the decoded buffer or the context clock, so it is the same on every machine.
          dispatchEvent(new CustomEvent('hitl:musicTrack', { detail: { genre: c.genre, seconds: c.expect, startsIn: c.startsIn } }));
        } });
        else if (c.op === 'moment') {
          // Timed to the staging from its first frame: a cue still decoding is skipped, not late.
          if (loader.ready(c.file)) ducked.play(c, { pausable: true });
          else loader.preload([c.file]);
        } else if (c.op === 'momentSync') ducked.seek((x) => x.op === 'moment' && x.id === c.id, c.to, 0.05);
        else if (c.op === 'momentStop') ducked.stop((x) => x.op === 'moment' && x.id === c.id);
        else if (c.op === 'dancePause') { if (c.paused) ducked.pause(); else ducked.resume(); }
        else if (c.op === 'preload') loader.preload(c.ids);
        else if (c.op === 'musicMix') mix.musicMix(c);
        else if (c.op === 'duck') {
          // An 'on' opens a hold at its time; the matching 'off' closes the oldest open hold of that key.
          const at = Math.max(ctx.currentTime, c.at ?? ctx.currentTime);
          if (c.on) (openHolds[c.key] ??= []).push(mix.hold(c.key, at));
          else { const id = openHolds[c.key]?.shift(); if (id) mix.endHold(id, at); }
        }
      } catch { /* a failed sound never breaks the game */ }
    }
  }

  // UI cues and character clicks arrive as window events, so the UI needs no reference to audio.
  if (typeof window !== 'undefined') {
    addEventListener('hitl:sfx', (e) => runD(director.cue(e.detail, now())));
    addEventListener('hitl:propUse', (e) => runD(director.prop(e.detail?.itemId, now())));
    addEventListener('hitl:moment', (e) => runD(director.moment(e.detail, now())));
    addEventListener('hitl:dealBell', (e) => runD(director.dealBell(e.detail, now())));
    addEventListener('hitl:beads', (e) => runD(director.beads(e.detail, now())));
    addEventListener('hitl:fridge', (e) => runD(director.fridge(e.detail, now())));
    addEventListener('hitl:agents', (e) => runD(director.agents(e.detail, now())));
    addEventListener('hitl:training', (e) => runD(director.training(e.detail, now())));
    addEventListener('hitl:trainingCard', (e) => runD(director.trainingCard(e.detail, stateNow(), now())));
    addEventListener('hitl:officeLanded', () => runD(director.officeLanded(now())));
    addEventListener('hitl:ending', (e) => runD(director.ending(e.detail)));
    addEventListener('hitl:firstAlarm', (e) => runD(director.firstAlarm(e.detail, now())));
    addEventListener('hitl:launchScene', (e) => runD(director.launchScene(e.detail, now())));
    addEventListener('hitl:spotlight', (e) => runD(director.sceneChange(e.detail, now())));
    addEventListener('hitl:ambitionScene', (e) => runD(director.ambitionScene(e.detail, now())));
    addEventListener('hitl:ambitionStep', (e) => runD(director.ambitionStep(e.detail, now())));
    addEventListener('hitl:ambitionCheer', (e) => runD(director.ambitionCheer(e.detail, stateNow(), now())));
    addEventListener('hitl:characterClick', (e) => runD(director.poke(e.detail?.staffId, stateNow(), now())));
    addEventListener('hitl:audioSettings', (e) => {
      const d = e.detail ?? {};
      if (Number.isFinite(d.master)) api.setVolume(d.master);
      api.setMuted(!!d.muted);
      for (const [b, v] of Object.entries(d.bus ?? {})) api.setBus(b, v);
    });
  }

  function update(state, dt, c = {}) {
    lastState = state;
    lastCtx = c;
    lastUpdateAt = performance.now();
    clock.advance(dt, ctx?.currentTime);
    if (ready()) runD(director.update(state, now(), { ...c, effects: effectsOn(), audioT: ctx.currentTime }));
  }
  const effectsOn = () => Number(busUser.sfx ?? 1) > 0;

  // Until the host calls update() every frame, keep music and ambient barks going from the last state seen.
  if (typeof window !== 'undefined' && typeof requestAnimationFrame === 'function') {
    let lastTickAt = performance.now();
    const tick = () => {
      const s = stateNow();
      const t = performance.now();
      const idle = t - lastUpdateAt > 500;
      // With no host updates, frame time follows the animation frames.
      if (idle) clock.advance((t - lastTickAt) / 1000, ctx?.currentTime);
      lastTickAt = t;
      if (ready()) ducked?.pump();
      if (ready() && s && idle) runD(director.update(s, now(), { ...lastCtx, ...hostCtx(), effects: effectsOn(), audioT: ctx.currentTime }));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const api = {
    unlock,
    onEvents(events, state) {
      if (state) lastState = state;
      if (!events?.length) return;
      runD(director.events(events, state ?? stateNow(), now(), { speed: lastCtx.speed ?? 1 }));
    },
    update,
    cue(name) { runD(director.cue(name, now())); },
    play(name) { runD(director.cue(name, now())); },
    setVolume(v) { user.master = Math.max(0, Math.min(1, Number(v) || 0)); mix?.setUser('master', user.master); },
    setBus(bus, v) {
      if (bus === 'master') { api.setVolume(v); return; }
      busUser[bus] = v;
      mix?.setUser(bus, v);
    },
    setMuted(m) { user.muted = !!m; mix?.setUser('muted', user.muted); },
    // Low trims in the director (fewer voices, no ambient loops); the crowd bed under a cheer stays.
    setQuality(v) { q = v === 'low' ? 'low' : 'high'; director.setQuality(q); },
    setMusic() {},
    get commands() { return log.slice(); },
    loopState: (id) => loops?.state(id) ?? null,
    // The last music night track started: whether it was the delivered file, its length and start time.
    get lastDance() { return lastDance; },
    get musicDuck() { return mix?.duckLevel ?? 1; },
    // Moment cues playing now: their moment id, position in the track (s), and whether paused.
    get moments() { return ducked ? ducked.positions((c) => c.op === 'moment').map((m) => ({ id: m.c.id, at: m.at, paused: m.paused })) : []; },
    // Decoded audio held by the loader: total bytes and the delivered ids.
    get memory() { return loader ? { bytes: loader.bytes(), ids: loader.loaded() } : null; },
    // A MediaStream of the final mix, for capture tools.
    tap() { if (!ctx) return null; const d = ctx.createMediaStreamDestination(); mix.output.connect(d); return d.stream; },
    get state() { return { unlocked: !!ctx, running: !!ready(), music: director.musicState }; },
  };
  if (typeof window !== 'undefined') window.__HITL_AUDIO = api;
  return api;
}
