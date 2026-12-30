// The pure audio director: sim events, UI cues, clicks and state in; a list of commands out.
// No DOM, no WebAudio, no Math.random: variation comes from its own seeded rng, so a fixed input
// gives the same commands (and it runs headless in Node). Every `t` and `at` is host frame time,
// never AudioContext time: the host maps `at` to context time only when it schedules playback.
//
// Commands:
//   { op: 'play', cue, file, bus, gain, at, priority, voiceKey?, duck?, sync? }  duck: hold it while the buffer
//                                                    plays. sync: a file that decodes late joins at its place
//   { op: 'music', era, bed, at, fade }              crossfade to a bed at time `at`
//   { op: 'musicMix', level, lowpass, fade }         music level and filter
//   { op: 'duck', key, on }                          hold or release a music duck
//   { op: 'dance', file, gain, at, duck, expect, after }  a music night track (see musicNight)
//   { op: 'dancePause', paused }                   stop or resume the dance track and its cheer
//   { op: 'stop', tag }                            stop every play carrying this tag, sounding or scheduled
//   { op: 'preload', ids }                         start loading assets that will be needed soon
//   { op: 'moment', file, id, gain, at, duck }     a staged moment's cue; pauses with the dance track
//   { op: 'momentStop', id }                       its moment ended or was cut short
//   { op: 'momentSync', id, to }                   its scene is `to` seconds in: line the cue up with it
//   { op: 'stopAll', bus }

import { ASSETS, entryFor } from './loader.js';
import { BUSES, CUES, ON_EVENT, UI_CUES, MUSIC, ROTATE_BEDS, ERA_EXTRAS, DEAL_CUES, DEAL_BOX, DEAL_GAP_S, musicKey, radioKey, isRadioKey, CROSSFADE_BARS, PAUSE_LOWPASS, PAUSE_GAIN, MOOD,
  VOICE_VARIANTS, VOICE, GROUP_CUES, isFirstLaunch, resignReason, isWarmExit, WORLD, PROP_CUES,
  MUSIC_NIGHT, MUSIC_NIGHT_SECONDS, isMusicNightDecision, MUSIC_BARS, PLAYLIST_MIN_S, PLAYLIST_LOOKAHEAD_S, PLAYLIST_PRELOAD_S, MOMENT_CUES, MOMENT_HITS, MOMENT_SCENES, SILENT_MOMENTS, AFTER_STINGERS, FOCUS_KEEP, SPOTLIGHT_KEEP, SPOTLIGHT_DEFAULT, OFFICE_PROP_CUES, OFFICE_PROP_LOOPS, FRIDGE_HUM, AGENTS, TRAINING, OFFICE_LANDING_MAX_S, LAUNCH_END_SLACK_S, LAUNCH_STING_AFTER_S, BEADS, RED, OUTAGE_ALARM_S, SCENE_CUES, STEP_CHEER, GROUP_CHEER } from './manifest.js';
import { B } from '../sim/balance.js';
import { ROCKET_BEATS, TREE_BEATS, HEART_BEATS, TRUST_BEATS } from '../render/ambition-beats.js';

const SCENE_BEATS = { growth: ROCKET_BEATS, people: TREE_BEATS, craft: HEART_BEATS, trust: TRUST_BEATS };
const sceneFiles = (id) => SCENE_CUES[id].flatMap(([, , cue]) => CUES[cue].files);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function voiceBank(person) {
  const v = person?.voice;
  const set = v?.set === 'masc' ? 'masc' : 'fem';
  // The delivered cast (assets.json voiceVariants) wins over the placeholder list.
  const list = ASSETS.voiceVariants?.[set]?.length ? ASSETS.voiceVariants[set] : VOICE_VARIANTS[set];
  const i = Number.isFinite(v?.variant) ? Math.abs(Math.floor(v.variant)) % list.length : 0;
  return `${set}_${list[i]}`;
}

// A person's emotion for a poke or an ambient bark, from their state.
export function moodEmotion(p, rng) {
  if (p.mood === 'burnout' || (p.strain ?? 0) >= 60) return rng() < 0.5 ? 'tired' : 'sighing';
  if ((p.meaning ?? 100) < 35 || p.mood === 'coasting') return 'annoyed';
  return rng() < 0.6 ? 'happy' : 'questioning';
}

const present = (s) => (s?.staff ?? []).filter((p) => p.mood !== 'away' && !p.remote);

// An era's beds: the delivered ones (assets.json music.<era>.beds) when there are any, else the
// manifest's list. Ids are '<era>/<bed>'.
function erasBeds(era, override) {
  if (override?.[era]?.length) return override[era];
  const got = ASSETS.music?.[era]?.beds?.map((b) => `${era}/${b.id}`) ?? [];
  return got.length ? got : MUSIC[era]?.beds ?? [];
}
// One pass of a bed in seconds: its loop region when delivered, else the placeholder's bars.
export function bedSeconds(era, bed) {
  const id = bed.split('/')[1];
  const full = ASSETS.music?.[era]?.beds?.find((b) => b.id === id)?.stems?.full;
  const sr = ASSETS.sampleRate ?? 48000;
  if (full?.loopEnd) return (full.loopEnd - (full.loopStart ?? 0)) / sr;
  if (full?.duration) return full.duration;
  return MUSIC_BARS * (60 / (MUSIC[era]?.bpm ?? 100)) * 4;
}

export function createDirector({ seed = 1, quality = 'high', phone = false, beds: bedOverride = null } = {}) {
  const rng = mulberry32(seed);
  let q = quality;
  const lastCue = new Map();      // cue id -> t
  const lastPoke = new Map();     // staffId -> t
  const lastVoiceMoment = { t: -1e9 };
  let lastCheer = -1e9;
  let speedNow = 1;
  let nextAmbient = null;
  let playing = [];               // { bus, priority, until, t }
  const moods = new Map();        // staffId -> last mood
  let hadOutage = null;
  let nextPet = null, nextCoffee = null, nextCooler = null;
  let typing = 0;
  const music = { era: null, eraSeen: null, bed: null, pendingEra: null, level: null, lowpass: undefined, paused: null, title: null, dancePaused: false, preloaded: false, lastBed: {} };

  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  // Office props seen last update, by prop name, and each loop's level.
  let propsSeen = null;
  const loopLevel = {};
  let fridgeOpen = false;
  // Agents at work (hitl:agents), when their recent sounds played, and whether the count was told since
  // the last update: a loaded office tells it before its state is first seen here.
  let agentsRunning = 0, agentsTold = false, agentSounds = [];
  const momentsOn = new Set();
  let synced = null;   // the moment whose sound follows its scene's clock
  let lastStateRef = null;
  let lastDeal = null; // when a deal sound last played
  let dealEra = null; // the era id of the latest state, for sounds that follow a renderer event
  let stingerEnd = 0; // when every stinger played so far has finished
  let beadEnd = -1e9; // when the last bead knock scheduled so far lands
  let beadTake = 0;
  const landedWeek = new Map(); // staff id -> the week their training last landed
  // The launch being filmed (hitl:launchScene): what its own launch event would have sounded is held
  // here until the hand lands on the button and the arms go up.
  let launch = null;
  // The closing scene while it plays (hitl:ambitionScene): which, when it began, and how many of its
  // sounds have played. Each waits for its beat on frame time, which the scene runs on too.
  let scene = null;
  // The level of the latest step's sounds: its cheers follow it. And the recordings its cheers have used.
  let stepGain = 1;
  const cheered = new Set();
  let closingFor = null; // the ambition whose closing scene's sounds have been asked for
  // The end of a run being filmed (hitl:ending): the score screen waits for the shot and sounds its own
  // fanfare or game over as it opens, so the gameOver event stays quiet.
  let ending = false;
  // The first worst-level incident being filmed (hitl:firstAlarm): its alarm and the voice with it are
  // held until a screen turns red in the shot. `held` is the state its incident event arrived with.
  let alarm = null;
  let danceEnd = 0; // when the last music night track is over
  let repeat = null; // a sting's second pass still to come: { at, and stingerEnd with it and without }
  const REPEAT_TAG = 'stingerAgain';
  // Losing weeks left in the red -> ticks on the playing bed's beat grid, scheduled a little ahead.
  function redPulse(state, ta, quiet) {
    const left = quiet ? null : Math.max(1, B.runwayLoseWeeks - (state.lowCashWeeks ?? 0));
    const step = RED.pulse[left];
    if (!step || !music.bed) {
      if (music.pulsed === undefined) return [];
      music.pulsed = undefined;
      return [{ op: 'stop', tag: 'redPulse' }];
    }
    const [beats, gain] = step;
    const bars = ASSETS.music?.[music.era]?.beds?.find((b) => music.bed.endsWith(`/${b.id}`))?.bars;
    const len = bedSeconds(music.era, music.bed);
    const gap = beats * (bars && len > 0 ? len / (bars * 4) : 60 / (MUSIC[music.era]?.bpm ?? 100));
    const out = [];
    // The next grid point that is still ahead and not yet scheduled.
    const from = Math.max(ta, (music.pulsed ?? -1e9) + gap / 2);
    for (let k = Math.ceil((from - music.bedAt) / gap); music.bedAt + k * gap < ta + RED.lookahead; k++) {
      const at = music.bedAt + k * gap;
      out.push({ op: 'play', cue: 'sfx.red_tick', file: RED.files[Math.abs(k) % 2], bus: 'music', gain, at, priority: 3, tag: 'redPulse' });
      music.pulsed = at;
    }
    return out;
  }
  // The incident that opens an outage sounds the whole alarm instead of the short piece of it, and one
  // that arrives on top of that alarm adds nothing.
  function incidentCue(state, t) {
    const since = t - (lastCue.get('sfx.outage') ?? -1e9);
    if (since < OUTAGE_ALARM_S) return null;
    if (state?.outage && hadOutage === false && since >= CUES['sfx.outage'].cooldown && allowed('sfx.outage')) return 'sfx.outage';
    return 'sfx.incident';
  }
  function sceneDue(t) {
    const out = [];
    const cues = scene ? SCENE_CUES[scene.id] : [];
    for (; scene && scene.next < cues.length; scene.next++) {
      const [beat, lead, id] = cues[scene.next];
      if (t < scene.at + SCENE_BEATS[scene.id][beat] + lead) break;
      // The scene's own sounds, so its spotlight never holds them off.
      out.push(...playCue(id, t, { inMoment: true }).map((c) => ({ ...c, tag: 'scene', sync: true })));
    }
    return out;
  }
  const tagged = (cmds) =>cmds.map((c) => (c.op === 'play' ? { ...c, tag: 'launch' } : c));
  function launchDue(state, t) {
    if (!launch) return [];
    const out = [];
    if (!launch.live && t >= launch.pressAt) {
      launch.live = true;
      // These are the scene's own sounds, so its spotlight never holds them off.
      const after = t + LAUNCH_STING_AFTER_S;
      out.push(...playCue('sfx.launch_press', t, { inMoment: true }));
      out.push(...playCue(launch.sting, after));
      if (launch.extra) out.push(...playCue(launch.extra.cue, after + launch.extra.delay, { inMoment: true }));
    }
    if (!launch.cheered && t >= launch.cheerAt) {
      launch.cheered = true;
      // Arms go up on screen, so this cheer sounds whatever cheered just before.
      out.push(...cheer('launch', state, t, null, { force: true }));
    }
    return tagged(out);
  }
  function officeProps(state, t, quiet) {
    const out = [];
    const now = new Set((state?.office?.props ?? []).map((x) => x.prop));
    if (propsSeen) {
      for (const [prop, c] of Object.entries(OFFICE_PROP_CUES)) {
        const was = propsSeen.has(prop), is = now.has(prop);
        if (!was && is && c.on && !(c.lowOnly && q !== 'low')) out.push(...playCue(c.on, t));
        if (was && !is && c.off) out.push(...playCue(c.off, t));
      }
    }
    propsSeen = now;
    for (const [prop, l] of Object.entries(OFFICE_PROP_LOOPS)) {
      if (!entryFor(l.id)?.file) continue;
      const g = now.has(prop) && !quiet && !momentsOn.size ? l.gain : 0;
      if (g !== (loopLevel[l.id] ?? 0)) { loopLevel[l.id] = g; out.push({ op: 'loop', id: l.id, bus: l.bus, gain: g, fade: 0.4 }); }
    }
    const { id, bus, gain } = FRIDGE_HUM;
    const hum = fridgeOpen && !quiet && !momentsOn.size && entryFor(id)?.file ? gain : 0;
    if (hum !== (loopLevel[id] ?? 0)) { loopLevel[id] = hum; out.push({ op: 'loop', id, bus, gain: hum, fade: 0.3 }); }
    const k = AGENTS.typing;
    const busy = agentsRunning > 0 && q !== 'low' && !quiet && !momentsOn.size && entryFor(k.id)?.file;
    const typed = busy ? Math.round((k.min + (k.max - k.min) * Math.min(1, (agentsRunning - 1) / (k.full - 1))) * 100) / 100 : 0;
    if (typed !== (loopLevel[k.id] ?? 0)) { loopLevel[k.id] = typed; out.push({ op: 'loop', id: k.id, bus: k.bus, gain: typed, fade: 0.8 }); }
    return out;
  }
  // The playlist's next bed is chosen when the current one starts. It is preloaded PLAYLIST_PRELOAD_S
  // before the projected switch, so only one decoded bed is held for most of a bed's run.
  function pickNext(beds) {
    const others = beds.filter((b) => b !== music.bed);
    music.nextBed = others.length ? pick(others) : null;
    music.nextLoading = false;
    return [];
  }
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [arr[i], arr[k]] = [arr[k], arr[i]]; } return arr; };

  // Voice allocation: a full bus accepts a new cue only by stealing a lower-priority voice.
  function admit(bus, priority, t, dur) {
    playing = playing.filter((v) => v.until > t);
    const limit = q === 'low' && bus === 'sfx' ? 3 : BUSES[bus]?.limit ?? 4;
    const onBus = playing.filter((v) => v.bus === bus);
    if (onBus.length >= limit) {
      const victim = onBus.filter((v) => v.priority < priority).sort((a, b) => a.priority - b.priority || a.t - b.t)[0];
      if (!victim) return false;
      playing = playing.filter((v) => v !== victim);
    }
    playing.push({ bus, priority, until: t + dur, t });
    return true;
  }

  // A moment or spotlight is playing: other one-shots hold off so the scene is heard alone.
  // spotlight: null, or what the host says is playing ({ kind } or just true).
  let spotlight = null;
  const keepOf = () => (spotlight ? SPOTLIGHT_KEEP[spotlight.kind] ?? SPOTLIGHT_DEFAULT : null);
  const focused = () => !!spotlight || momentsOn.size > 0;
  // Whether a one-shot may sound now: always outside a focus, else only the scene's own sounds.
  function allowed(id) {
    if (!focused() || FOCUS_KEEP.has(id)) return true;
    if (momentsOn.size) return false;
    const k = keepOf();
    return k.cues.includes(id) || (!!k.stingers && id.startsWith('stinger.'));
  }
  function playCue(id, t, { speed = 1, gain = 1, inMoment = false } = {}) {
    const c = CUES[id];
    if (!c) return [];
    if (!inMoment && !allowed(id)) return [];
    if (c.delivered && !c.files.some((f) => entryFor(f)?.file)) return [];
    if (q === 'low' && c.priority <= 1) return [];
    if (speed >= 4 && c.priority <= 1) return [];
    const cd = (c.cooldown ?? 0.05) * (c.scaleWithSpeed ? Math.max(1, speed) : 1);
    if (t - (lastCue.get(id) ?? -1e9) < cd) return [];
    if (!admit(c.bus, c.priority ?? 5, t, 1.2)) return [];
    lastCue.set(id, t);
    const j = c.jitter?.gain ? 1 - c.jitter.gain * rng() : 1;
    // A ducking cue carries its duck key; the host holds it for the buffer's actual length.
    const cmd = { op: 'play', cue: id, file: pick(c.files), bus: c.bus, gain: gain * j * (c.gain ?? 1), at: t, priority: c.priority ?? 5 };
    if (c.duck) cmd.duck = c.duck;
    const once = Math.max(stingerEnd, t + (entryFor(cmd.file)?.duration ?? 0));
    if (id.startsWith('stinger.')) stingerEnd = c.again ? Math.max(stingerEnd, once + c.again) : once;
    if (!c.again) return [cmd];
    repeat = { at: t + c.again, once, both: stingerEnd };
    return [cmd, { ...cmd, at: repeat.at, tag: REPEAT_TAG }];
  }
  // A second pass still to come goes with its party: one that ends before the pass starts, or a
  // company left behind, drops it. Once started it plays out.
  function dropRepeat() {
    if (stingerEnd === repeat.both) stingerEnd = repeat.once;
    repeat = null;
    return [{ op: 'stop', tag: REPEAT_TAG }];
  }

  function bark(person, emotion, t, { gain = 1, priority = 7, key = 'voice', take = null, inScene = false } = {}) {
    if (!person) return [];
    // In a focus only a spotlight's own crowd may cheer; moments and single barks stay quiet, but for
    // a voice that is part of the scene being shown.
    if (!inScene && focused() && (momentsOn.size || key !== 'cheer' || !keepOf()?.cheers)) return [];
    // Single barks (not a cheer) never stack beyond VOICE.maxSingle at once.
    if (key === 'voice' && playing.filter((v) => v.bus === 'voice' && v.single && v.until > t).length >= VOICE.maxSingle) return [];
    if (!admit('voice', priority, t, 1.5)) return [];
    if (key === 'voice') playing[playing.length - 1].single = true;
    // Every bark carries its take, so the host never draws its own; refused barks draw nothing.
    if (take === null) take = Math.floor(rng() * 8);
    return [{ op: 'play', cue: 'voice.bark', file: `voice/${voiceBank(person)}`, emotion, bus: 'voice', gain, at: t, priority, voiceKey: person.id, duckKey: key, take }];
  }

  // A group cheer: several present people, staggered, quieter each, over a crowd bed.
  function cheer(kind, s, t, leadId = null, { force = false } = {}) {
    const g = GROUP_CUES[kind];
    if (!g) return [];
    // Cheers are rare: at most one per cooldown of real time, longer at higher game speed.
    if (!force && t - lastCheer < VOICE.cheerCooldown * Math.max(1, speedNow)) return [];
    const here = present(s);
    if (!here.length) return [];
    if (g.file) {
      // Only a spotlight's own crowd may cheer in a focus, and never over a moment.
      if (focused() && (momentsOn.size || !keepOf()?.cheers)) return [];
      lastVoiceMoment.t = lastCheer = t;
      return [{ op: 'duck', key: g.duck, on: true, at: t },
        { op: 'play', cue: 'voice.cheer', file: g.file, bus: 'voice', gain: g.gain, at: t, priority: 8 },
        { op: 'duck', key: g.duck, on: false, at: t + g.seconds }];
    }
    const n = Math.min(q === 'low' ? g.lowMaxVoices : g.maxVoices, here.length);
    const lead = here.find((p) => p.id === leadId);
    const rest = here.filter((p) => p !== lead);
    for (let i = rest.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [rest[i], rest[k]] = [rest[k], rest[i]]; }
    const who = (lead ? [lead, ...rest] : rest).slice(0, n);
    const base = g.groupGain;
    const deck = [...g.emotions];
    const takeBase = Math.floor(rng() * 8);
    const out = [{ op: 'duck', key: g.duck, on: true, at: t }];
    let at = t;
    who.forEach((p, i) => {
      if (i > 0) at += g.stagger[0] + rng() * (g.stagger[1] - g.stagger[0]);
      const [lo, hi] = g.gainSpreadDb;
      const spread = 10 ** ((lo + rng() * (hi - lo)) / 20);
      // Emotions are dealt from a shuffled deck, and voices sharing an emotion take turns on its takes.
      if (i % deck.length === 0) shuffle(deck);
      const emotion = deck[i % deck.length];
      out.push(...bark(p, emotion, at, { gain: base * spread, priority: 8, key: 'cheer', take: takeBase + Math.floor(i / deck.length) }));
    });
    if (g.crowdBed > 0) out.push({ op: 'play', cue: 'voice.crowd', file: 'voice/crowd', bus: 'ambience', gain: g.crowdBed, at: t, priority: 4 });
    out.push({ op: 'duck', key: g.duck, on: false, at: at + 1.5 });
    lastVoiceMoment.t = at;
    lastCheer = t;
    return out;
  }

  // A dance break: one 'dance' command. The host holds the dance duck from now, starts the genre's
  // track (waiting briefly for the real file), releases the duck when the buffer actually ends, and
  // then plays `after` (a small cheer from the dancers) with each `at` measured from that end.
  // Each genre alternates between its tracks, starting from a seeded pick. The next one is chosen
  // at the genre pick, so only it is preloaded.
  const nightNext = {};
  const nightTracks = (genre) => ASSETS.musicNight?.[genre]?.tracks?.length ?? 1;
  const nextNight = (genre) => (nightNext[genre] ??= Math.floor(rng() * nightTracks(genre)) % nightTracks(genre));
  function musicNight(e, s, t) {
    const genre = MUSIC_NIGHT[e.genre] ? e.genre : 'corporate_synthwave';
    const i = nextNight(genre);
    nightNext[genre] = (i + 1) % nightTracks(genre);
    const track = ASSETS.musicNight?.[genre]?.tracks?.[i] ?? ASSETS.musicNight?.[genre];
    const len = track?.duration ?? MUSIC_NIGHT_SECONDS;
    const end = t + 0.4 + len;
    danceEnd = end;
    const dancers = new Set([e.staffId, ...(e.dancers ?? [])].filter(Boolean));
    const crowd = dancers.size ? { ...s, staff: (s?.staff ?? []).filter((p) => dancers.has(p.id)) } : s;
    const after = cheer('musicNight', crowd, end + 0.2, e.staffId, { force: true }).map((c) => ({ ...c, at: c.at - end }));
    return [{ op: 'dance', cue: 'music.night', genre, file: `musicNight/${genre}/${i}`, bus: 'sfx', gain: 0.75, at: t + 0.4, duck: 'dance', expect: len, startsIn: 0.4, after }];
  }

  const voiceMomentOk = (t) => t - lastVoiceMoment.t >= VOICE.globalGap;
  // Somebody at their desk grumbles as an incident lands.
  function incidentBark(state, t, opts) {
    const here = present(state);
    if (!here.length) return [];
    lastVoiceMoment.t = t;
    return bark(pick(here), rng() < 0.5 ? 'annoyed' : 'sighing', t + 0.3, opts);
  }

  // A scene moment (MOMENT_SCENES): its bed loops from its start beat until a hit in stopLoopOn or the end, each
  // beat and hit plays its cue. The bed's gain going to 0 releases it; update() releases it too when a new
  // game clears the moment without an end.
  let sceneLoop = null;
  const stopSceneLoop = () => {
    if (!sceneLoop) return [];
    const l = sceneLoop; sceneLoop = null;
    return [{ op: 'loop', id: l.id, bus: l.bus, gain: 0, fade: 0.1 }];
  };
  function sceneMoment(scene, detail, t) {
    if (detail.phase === 'start') return [];
    if (detail.phase === 'end') return stopSceneLoop();
    const out = [];
    const l = scene.loop;
    if (detail.phase === 'beat' && l && detail.beat === l.startBeat && !sceneLoop && entryFor(l.id)?.file) {
      sceneLoop = { key: detail.key, ...l };
      out.push({ op: 'loop', id: l.id, bus: l.bus, gain: l.gain, fade: l.fade });
    }
    if (detail.phase === 'hit' && scene.stopLoopOn?.includes(detail.hit)) out.push(...stopSceneLoop());
    const cue = detail.phase === 'beat' ? scene.beats?.[detail.beat] : detail.phase === 'hit' ? scene.hits?.[detail.hit] : null;
    if (cue) out.push(...playCue(cue, t, { inMoment: true }));
    return out;
  }

  // A training scene's room loop: one at a time, released like the scene loop.
  let trainLoop = null;
  const stopTrainLoop = () => {
    if (!trainLoop) return [];
    const id = trainLoop; trainLoop = null;
    return [{ op: 'loop', id, bus: 'sfx', gain: 0, fade: TRAINING.fade }];
  };
  const trainTake = {}; // cue id -> the take played last
  let trainingPreloaded = false;
  const trainingFiles = () => [...Object.values(TRAINING.loops), ...Object.entries(CUES).filter(([id]) => id.startsWith('train.')).flatMap(([, c]) => c.files),
    ...[GROUP_CHEER.popper, ...Object.values(STEP_CHEER.ids).flat()].flatMap((id) => CUES[id].files)];
  let groupBack = null; // the landings of a group whose caps are still on
  // The recording this person cheers with: their variant's, or their voice set's other one once that is used.
  const cheerCue = (p, used) => {
    const ids = STEP_CHEER.ids[p.voice?.set === 'masc' ? 'masc' : 'fem'];
    const own = ids[Math.abs(Math.floor(p.voice?.variant ?? 0)) % ids.length];
    const id = [own, ...ids].find((x) => !used.has(x));
    if (id) used.add(id);
    return id;
  };

  return {
    setQuality(v) { q = v === 'low' ? 'low' : 'high'; },

    // hitl:training from the training scene (see TRAINING). These are the scene's own sounds, so a focus
    // never holds them off.
    training(detail, t) {
      const sound = detail?.sound;
      const quiet = speedNow >= 4 && !detail?.full;
      if (sound === 'loop') {
        const id = TRAINING.loops[detail.kind];
        if (!detail.on) return !id || id === trainLoop ? stopTrainLoop() : [];
        if (quiet || !id || id === trainLoop || !entryFor(id)?.file) return [];
        const out = stopTrainLoop();
        trainLoop = id;
        return [...out, { op: 'loop', id, bus: 'sfx', gain: 1, fade: TRAINING.fade }];
      }
      if (quiet || !TRAINING.sounds.includes(sound)) return [];
      const step = Math.max(1, Math.min(TRAINING.steps, Math.floor(detail.step) || 1));
      const id = `train.${sound}${sound === 'stat' ? step : ''}`;
      const out = playCue(id, t, { inMoment: true });
      // A take never follows itself.
      const { files } = CUES[id];
      for (const c of out) {
        const others = files.filter((f) => f !== trainTake[id]);
        c.file = others.length ? pick(others) : files[0];
        trainTake[id] = c.file;
      }
      return out;
    },

    // hitl:trainingCard: only a group's caps are heard from the card (see GROUP_CHEER).
    trainingCard(detail, state, t) {
      const phase = detail?.phase;
      if (phase === 'open') groupBack = detail.people?.length > 1 ? detail.people : null;
      if (phase === 'close' || phase === 'skip') groupBack = null;
      if (!groupBack || !(phase === 'means' || (phase === 'person' && detail.all))) return [];
      const people = groupBack;
      groupBack = null;
      if (speedNow >= 4 && detail.size !== 'full') return [];
      const used = new Set();
      const out = playCue(GROUP_CHEER.popper, t, { gain: GROUP_CHEER.popperGain, inMoment: true });
      people.forEach(({ staffId }, i) => {
        const p = state?.staff?.find((x) => x.id === staffId);
        const id = p && cheerCue(p, used);
        if (id) out.push(...playCue(id, t + GROUP_CHEER.at[i % GROUP_CHEER.at.length], { inMoment: true }));
      });
      return out;
    },

    // Sim events at real time t. Same-cue events in one batch play once.
    events(events, state, t, { speed = 1 } = {}) {
      speedNow = speed;
      if (state?.era?.id) dealEra = state.era.id;
      const out = [];
      const seen = new Set();
      const after = []; // cues that start once this batch's stingers, and any earlier one, have finished
      // A promotion follows the level-up that caused it in the same batch: that person gets the fanfare only.
      const promotedIds = new Set((events ?? []).filter((e) => e.type === 'promoted').map((e) => e.staffId));
      // One reaction per training landing: its scene covers that person's growth for the rest of the
      // week, whose events can arrive over several batches.
      for (const e of events ?? []) if (e.type === 'trainingLanded') landedWeek.set(e.staffId, state?.week);
      const covered = new Set(['skillTrained', 'levelUp', 'promoted', 'traitEarned']);
      for (const e of events ?? []) {
        if (covered.has(e.type) && landedWeek.has(e.staffId) && landedWeek.get(e.staffId) === state?.week) continue;
        if (e.type === 'levelUp' && promotedIds.has(e.staffId)) continue;
        if (e.type === 'launch' && launch && !launch.claimed && launch.productId === e.productId) {
          launch.claimed = true;
          launch.extra = ERA_EXTRAS.launch?.(e, state);
          continue;
        }
        if (e.type === 'gameOver' && ending) continue;
        if (e.type === 'incident' && !e.caught && alarm && !alarm.held) { alarm.held = { state }; continue; }
        const rule = ON_EVENT[e.type];
        let id = typeof rule === 'function' ? rule(e, state) : rule;
        if (id === 'sfx.incident') id = incidentCue(state, t);
        if (id && !seen.has(id)) { seen.add(id); if (AFTER_STINGERS.has(id)) after.push(id); else out.push(...playCue(id, t, { speed })); }
        // The office stinger is still to come (officeLanded): a cue waiting on stingers waits for it too.
        if (e.type === 'officeUpgrade') stingerEnd = Math.max(stingerEnd, t + OFFICE_LANDING_MAX_S + (entryFor(CUES['stinger.office'].files[0])?.duration ?? 0));
        const extra = ERA_EXTRAS[e.type]?.(e, state);
        if (extra && !seen.has(extra.cue)) { seen.add(extra.cue); out.push(...playCue(extra.cue, t + extra.delay, { speed })); }
        // A door under arrivals and departures.
        if ((e.type === 'hire' || (e.type === 'resign' && !e.fired)) && !seen.has('sfx.door')) { seen.add('sfx.door'); out.push(...playCue('sfx.door', t + 0.1, { speed })); }
        // Voice moments.
        if (e.type === 'launch') { if (isFirstLaunch(e, state)) out.push(...cheer('launch', state, t + 0.15)); }
        else if (e.type === 'incentive' && e.reward === 'waffle_party') out.push(...cheer('waffleParty', state, t + 0.2, e.staffId));
        else if (e.type === 'incentive' && e.reward === 'music_night') out.push(...musicNight(e, state, t));
        else if (e.type === 'era') music.pendingEra = e.eraId;
        else if (voiceMomentOk(t)) {
          const who = (id2) => state?.staff?.find((p) => p.id === id2);
          if (e.type === 'incident' && !e.caught) {
            out.push(...incidentBark(state, t));
          } else if (e.type === 'resign' && resignReason(e) !== 'fired') {
            // A burnout leaves with a sigh; a warm exit with a happy goodbye.
            const p = who(e.staffId) ?? { id: e.staffId, voice: e.voice };
            out.push(...bark(p, isWarmExit(e) ? 'happy' : 'sighing', t + 0.2)); lastVoiceMoment.t = t;
          } else if (e.type === 'hire') {
            out.push(...bark(who(e.staffId), 'happy', t + 0.4)); lastVoiceMoment.t = t;
          }
        }
      }
      for (const id of after) out.push(...playCue(id, Math.max(t, stingerEnd), { speed }));
      return out;
    },

    // A UI 'hitl:sfx' name. A cue that follows stingers waits for any still sounding, as it does from events().
    cue(name, t) {
      const id = UI_CUES[name] ?? name;
      if (id === UI_CUES.fanfare || id === UI_CUES.gameover) music.sung = true;
      return playCue(id, AFTER_STINGERS.has(id) ? Math.max(t, stingerEnd) : t);
    },

    // hitl:agents from the renderer: one switched on at a desk, a bot came or went, or an office
    // opened with its agents already in, which is silent.
    agents(detail, t) {
      if (!Number.isFinite(detail?.running)) return [];
      agentsRunning = detail.running;
      agentsTold = true;
      const cue = AGENTS.cues[detail.phase];
      agentSounds = agentSounds.filter((at) => t - at < AGENTS.window);
      if (!cue || agentSounds.length >= AGENTS.burst) return [];
      const out = playCue(cue, t);
      if (out.length) agentSounds.push(t);
      return out;
    },

    // hitl:fridge from the renderer: the door starts to open, or starts to shut.
    fridge(detail, t) {
      const open = !!detail?.open;
      if (open === fridgeOpen) return [];
      fridgeOpen = open;
      return playCue(open ? 'sfx.fridgeOpen' : 'sfx.fridgeClose', t);
    },

    // hitl:beads from the interface: a visible meter's beads are starting to slide. `count` beads move;
    // `together` means they fall at once and knock once; `kind: 'agree'` is a tried choice being agreed to
    // (BEADS.agree). A whole change is one sound: one voice, and the next is refused until BEADS.rest after
    // its last knock.
    beads(detail, t) {
      const n = Math.min(BEADS.most, Math.floor(detail?.count) || 0);
      if (n < 1) return [];
      const agree = detail.kind === 'agree';
      const together = !agree && !!detail.together;
      const id = together ? 'sfx.beadDrop' : 'sfx.bead';
      const c = CUES[id];
      // A weak phone (a phone on Low) slides its beads without the knock.
      if ((phone && q === 'low') || speedNow >= 4 ||!allowed(id) || !c.files.every((f) => entryFor(f)?.file)) return [];
      const slide = agree ? BEADS.agree.slide : together ? BEADS.drop : BEADS.slide;
      const start = t + slide;
      if (start - beadEnd < BEADS.rest) return [];
      const knocks = together ? 1 : n;
      const gap = knocks < 2 ? 0 : agree ? BEADS.agree.gap : Math.min(BEADS.gap, (BEADS.longest - slide) / (knocks - 1));
      const end = start + gap * (knocks - 1);
      if (!admit(c.bus, c.priority, t, end - t + 0.2)) return [];
      beadEnd = end;
      // A take never follows itself.
      beadTake += 1 + Math.floor(rng() * Math.max(1, c.files.length - 1));
      const [first, last] = BEADS.ramp;
      return Array.from({ length: knocks }, (_, i) => ({
        op: 'play', cue: id, file: c.files[(beadTake + i) % c.files.length], bus: c.bus, at: start + i * gap, priority: c.priority,
        gain: c.gain * (knocks > 1 ? first + (last - first) * (i / (knocks - 1)) : 1),
        rate: 2 ** ((i * BEADS.semitone) / 12),
      }));
    },

    // The renderer staged someone using a perk prop.
    prop(itemId, t) { return PROP_CUES[itemId] ? playCue(PROP_CUES[itemId], t) : []; },

    // The player clicked a person.
    poke(staffId, state, t) {
      const p = state?.staff?.find((x) => x.id === staffId);
      if (!p || t - (lastPoke.get(staffId) ?? -1e9) < VOICE.pokeCooldown) return [];
      lastPoke.set(staffId, t);
      lastVoiceMoment.t = t;
      return bark(p, moodEmotion(p, rng), t, { priority: 9 });
    },

    // Every frame: music state machine, pause filter, burnout barks, ambient barks.
    update(state, t, ctx = {}) {
      const out = [];
      // Music plays on the audio clock, so its start times and loop boundaries are kept on it
      // (ctx.audioT); everything else decides on frame time t.
      const ta = Number.isFinite(ctx.audioT) ? ctx.audioT : t;
      spotlight = ctx.spotlight ? (typeof ctx.spotlight === 'object' ? ctx.spotlight : { kind: typeof ctx.spotlight === 'string' ? ctx.spotlight : null }) : null;
      // Nor is the old company's fridge door still open.
      if (state && lastStateRef && state !== lastStateRef) { fridgeOpen = false; if (!agentsTold) agentsRunning = 0; }
      agentsTold = false;

      // A new or loaded game brings a new state object: no moment from the old one can still be playing.
      if (state?.era?.id) dealEra = state.era.id;
      if (state && state !== lastStateRef) { if (lastStateRef) { momentsOn.clear(); launch = null; alarm = null; lastDeal = null; out.push(...stopTrainLoop()); trainingPreloaded = false; if (repeat) out.push(...dropRepeat()); scene = null; out.push({ op: 'stop', tag: 'scene' }); } lastStateRef = state; }
      if (ctx.title) out.push(...stopTrainLoop());
      // Someone is away on training: decode the scene's sounds before they are wanted.
      if (!trainingPreloaded && state?.staff?.some((p) => p.training)) { trainingPreloaded = true; out.push({ op: 'preload', ids: trainingFiles() }); }
      // A closing scene is on its way (ambitionDone, or a save that carries one): its sounds load while
      // people are still walking to the piece.
      const closing = state?.ambition?.closing ? state.ambition.id : null;
      if (closing !== closingFor) { closingFor = closing; if (SCENE_CUES[closing]) out.push({ op: 'preload', ids: sceneFiles(closing) }); }
      if (sceneLoop && !momentsOn.has(sceneLoop.key)) out.push(...stopSceneLoop());
      out.push(...launchDue(state, t), ...sceneDue(t));
      if (Number.isFinite(ctx.speed)) speedNow = Math.max(1, ctx.speed);
      const hold = !!(ctx.menuPause || ctx.decision);
      // Music: title bed on the title screen, else the era's bed. An era change waits for its card.
      // A picked radio station replaces the era bed, but only once its beds are delivered.
      const radio = radioKey(state);
      const radioOn = radio && (bedOverride?.[radio]?.length || ASSETS.music?.[radio]?.beds?.length) ? radio : null;
      const want = ctx.title ? 'title' : (music.pendingEra && hold ? music.era : radioOn ?? musicKey(state));
      if (!hold && music.pendingEra && !ctx.title) music.pendingEra = null;
      if (want && want !== music.era && MUSIC[want]) {
        const m = MUSIC[want];
        const barLen = (60 / m.bpm) * 4;
        const list = erasBeds(want, bedOverride);
        const at = list.indexOf(music.lastBed[want]);
        const bed = ROTATE_BEDS.has(want) ? list[(at + 1) % list.length] : list[Math.floor(rng() * list.length) % list.length];
        const first = music.era === null;
        const fromTitle = music.era === 'title';
        const radioMove = isRadioKey(want) || isRadioKey(music.era);
        // Tuning between stations, a click on or off the radio (cues are added with the station files).
        if (!first && !fromTitle && radioMove) {
          const tune = isRadioKey(want) && isRadioKey(music.era) ? 'sfx.radio_tune' : 'sfx.radio_click';
          if (CUES[tune]) out.push(...playCue(tune, t));
        }
        music.era = want; music.bed = bed; music.lastBed[want] = bed; music.bedAt = ta; music.heard = 0;
        out.push({ op: 'music', era: want, bed, at: ta, fade: first ? 1.5 : CROSSFADE_BARS * barLen });
        out.push(...pickNext(list));
      }
      // The era itself, whatever bed plays (a radio station keeps playing through it): a real arrival cheers, and the
      // market turning is marked once when it happens in play. Neither fires for the first era seen, a load from the
      // title, or an era card still waiting to be dismissed; turning the radio off replays nothing.
      if (ctx.title) music.eraSeen = null;
      const eraNow = ctx.title ? null : music.pendingEra && hold ? music.eraSeen : musicKey(state);
      if (eraNow) {
        if (music.eraSeen && eraNow !== music.eraSeen) {
          if (eraNow === 'dotcom_bust') { if (music.eraSeen === 'dotcom') out.push(...playCue('stinger.dotcom_bust', t, { speed: speedNow })); }
          else if (voiceMomentOk(t)) out.push(...cheer('era', state, t + CROSSFADE_BARS * (60 / (MUSIC[music.era]?.bpm ?? 100)) * 4));
        }
        music.eraSeen = eraNow;
      }
      // In the red: at once when cash goes under, but not again straight after it came back.
      const under = !ctx.title && !ctx.over && state?.cash < 0;
      if (ctx.title) music.redGone = null;
      if (music.red && !under) music.redGone = ta;
      // A run that ends in the red keeps the song dark: it never opens up, and fades out once the score screen
      // sounds its own cue. Keep playing or a new game brings it back.
      const endedRed = !ctx.title && !!ctx.over && state?.cash < 0;
      if (!ctx.over) music.sung = false;
      const red = endedRed || under && (music.red || !(ta - music.redGone < RED.rejoin));
      if (red && !music.red) out.push({ op: 'preload', ids: RED.files });
      music.red = red;
      // Level and filter: paused holds get a lowpass and -6 dB; otherwise the state's mood rule.
      const rule = (red && (endedRed || !state.lockdown) ? RED.mix: MOOD.find((r) => r.when(state ?? {}))?.music) ?? { level: 1, lowpass: null };
      // Stopped: the host says so, or the speed is 0 (the Pause button, or an auto-pause on blur).
      const stopped = (ctx.running === false || ctx.speed === 0) && !ctx.title;
      let level = ctx.over ? 0.8 : hold || stopped ? rule.level * PAUSE_GAIN : rule.level;
      let lowpass = hold || stopped ? PAUSE_LOWPASS : rule.lowpass;
      const highpass = rule.highpass ?? null;
      if (endedRed) {
        level = music.sung ? 0 : Math.min(rule.level, music.level ?? rule.level);
        lowpass = Math.min(rule.lowpass, music.lowpass ?? rule.lowpass);
      }
      // With effects off there is nothing to make room for (ctx.effects false), so the music plays on.
      const hushed = ctx.effects !== false && [...momentsOn].some((k) => SILENT_MOMENTS.has(k));
      if (hushed) level = 0;
      const unhushed = music.hushed && !hushed;
      music.hushed = hushed;
      if (level !== music.level || lowpass !== music.lowpass || highpass !== (music.highpass ?? null)) {
        const fade = endedRed && !level ? RED.endFade : highpass && !music.highpass ? RED.fadeIn : !highpass && music.highpass ? RED.fadeOut : unhushed ? 2 : 0.4;
        music.level = level; music.lowpass = lowpass; music.highpass = highpass;
        out.push({ op: 'musicMix', level, lowpass, ...(highpass && { highpass }), fade });
      }
      // Playlist: with several beds, each plays for at least PLAYLIST_MIN_S of unpaused listening, then
      // the next (never the same one twice running) starts on the current bed's loop boundary, which
      // is a bar line, and crossfades over CROSSFADE_BARS. Paused time does not count.
      const beds = music.era ? erasBeds(music.era, bedOverride) : [];
      const dt = Number.isFinite(music.lastT) ? Math.max(0, Math.min(1, ta - music.lastT)) : 0;
      music.lastT = ta;
      if (beds.length > 1 && !hold && !stopped) {
        music.heard += dt;
        const len = bedSeconds(music.era, music.bed);
        // The switch lands on the first loop boundary after PLAYLIST_MIN_S of listening.
        if (len > 0 && music.nextBed && !music.nextLoading) {
          const reach = ta + Math.max(0, PLAYLIST_MIN_S - music.heard);
          const switchAt = music.bedAt + Math.ceil((reach - music.bedAt) / len) * len;
          if (switchAt - ta <= PLAYLIST_PRELOAD_S) { music.nextLoading = true; out.push({ op: 'preload', ids: [`music/${music.nextBed}`] }); }
        }
        if (music.heard >= PLAYLIST_MIN_S && len > 0) {
          const boundary = music.bedAt + Math.ceil((ta - music.bedAt) / len) * len;
          if (boundary - ta <= PLAYLIST_LOOKAHEAD_S) {
            const next = music.nextBed && music.nextBed !== music.bed ? music.nextBed : beds.find((b) => b !== music.bed);
            const barLen = (60 / (MUSIC[music.era]?.bpm ?? 100)) * 4;
            music.bed = next; music.lastBed[music.era] = next; music.bedAt = boundary; music.heard = 0;
            out.push({ op: 'music', era: music.era, bed: next, at: boundary, fade: CROSSFADE_BARS * barLen });
            out.push(...pickNext(beds));
          }
        }
      }
      // Time running out: ticks only over the music itself, never over a filmed moment, a stinger or a dance.
      const quiet = !red || endedRed || hold || stopped || ending || sceneLoop || launch || momentsOn.size > 0 || t < stingerEnd || t < danceEnd;
      out.push(...redPulse(state, ta, quiet));
      // A paused game pauses the dance track (and the dancers' cheer waits with it).
      const dp = !!(hold || stopped);
      if (dp !== music.dancePaused) { music.dancePaused = dp; out.push({ op: 'dancePause', paused: dp }); }
      // The scene's clock, mirrored: it advances by the same capped frame steps, counting the whole
      // step of the frame the moment started in, and holds while paused.
      if (synced && !momentsOn.has(synced.key)) synced = null;
      if (synced) {
        if (!dp) synced.at += t - synced.last;
        synced.last = t;
        if (synced.spans.some(([from, to]) => synced.at >= from && synced.at <= to)) out.push({ op: 'momentSync', id: synced.id, to: synced.at });
      }
      // The genre pick for a music night: start loading the tracks so the real one plays.
      // A cued moment that may be coming: load its cue ahead, say while the player reads the decision.
      const cue = Object.values(MOMENT_CUES).find((m) => (m.eventId ? m.eventId === state?.pendingDecision?.eventId : m.due(state)));
      if (cue && music.momentLoaded !== cue.file) { music.momentLoaded = cue.file; out.push({ op: 'preload', ids: [cue.file] }); }
      // Each music night's pick loads them again: the tracks leave memory once one has played.
      const nightPick = isMusicNightDecision(state?.pendingDecision);
      if (nightPick && !music.preloaded) out.push({ op: 'preload', ids: Object.keys(MUSIC_NIGHT).map((g) => `musicNight/${g}/${nextNight(g)}`) });
      music.preloaded = nightPick;
      // The typing bed: quiet, scaled by how many people are at their desks working; off while
      // paused, in lockdown, on the title, and on Low.
      const working = (state?.staff ?? []).filter((p) => p.mood !== 'away' && !p.remote && ['project', 'maintenance', 'support', 'security', 'sales', 'marketing'].includes(p.assignment?.type)).length;
      const total = Math.max(1, (state?.staff ?? []).length);
      const tg = q === 'low' || ctx.title || hold || stopped || hushed || state?.lockdown && state.week < (state.lockdown.until ?? Infinity) ? 0 : Math.round((WORLD.typingMax * Math.min(1, working / total)) * 20) / 20;
      if (tg !== typing) { typing = tg; out.push({ op: 'loop', id: 'ambience/typing', bus: 'ambience', gain: tg, fade: 1.5 }); }
      out.push(...officeProps(state, t, stopped || hold || !!ctx.title));
      if (!state?.staff || ctx.title) return out;
      // Outage start and end.
      const outage = !!state.outage;
      // A filmed first alarm sounds it itself, when the screen turns red.
      if (hadOutage !== null && outage !== hadOutage && !(outage && alarm)) out.push(...playCue(outage ? 'sfx.outage' : 'sfx.fixed', t));
      hadOutage = outage;
      // Burnout: once per episode, from last week's moods.
      for (const p of state.staff) {
        const before = moods.get(p.id);
        if (before && before !== 'burnout' && p.mood === 'burnout' && voiceMomentOk(t)) {
          out.push(...bark(p, 'tired', t)); lastVoiceMoment.t = t;
        }
        moods.set(p.id, p.mood);
      }
      // Ambient: rare, only while time runs and nothing holds the screen.
      const running = ctx.running !== false && (ctx.speed ?? 1) > 0 && !hold && !(state.lockdown && state.week < (state.lockdown.until ?? Infinity));
      if (nextPet === null) { nextPet = t + WORLD.petMinGap + rng() * WORLD.petSpread; nextCoffee = t + WORLD.coffeeMinGap + rng() * WORLD.coffeeSpread; nextCooler = t + WORLD.coolerMinGap + rng() * WORLD.coolerSpread; }
      if (running && t >= nextPet) {
        nextPet = t + WORLD.petMinGap + rng() * WORLD.petSpread;
        const here = new Set(present(state).map((p) => p.id));
        const pets = (state.pets ?? []).filter((p) => p.ownerId == null || here.has(p.ownerId));
        if (pets.length) out.push(...playCue(pick(pets).species === 'cat' ? 'sfx.cat' : 'sfx.dog', t));
      }
      if (running && t >= nextCoffee) {
        nextCoffee = t + WORLD.coffeeMinGap + rng() * WORLD.coffeeSpread;
        const hasCoffee = (state.office?.placed ?? []).some((p) => p.itemId === 'espresso');
        if (hasCoffee && present(state).length) out.push(...playCue('sfx.coffee', t));
      }
      if (running && t >= nextCooler) {
        nextCooler = t + WORLD.coolerMinGap + rng() * WORLD.coolerSpread;
        const hasCooler = (state.office?.placed ?? []).some((p) => p.itemId === 'water_cooler');
        if (hasCooler && present(state).length) out.push(...playCue('sfx.cooler', t));
      }
      if (nextAmbient === null) nextAmbient = t + VOICE.ambientMinGap + rng() * VOICE.ambientSpread;
      if (running && t >= nextAmbient) {
        nextAmbient = t + VOICE.ambientMinGap + rng() * VOICE.ambientSpread;
        if (t - lastVoiceMoment.t >= VOICE.ambientMinGap) {
          const here = present(state);
          if (here.length) { const p = pick(here); out.push(...bark(p, moodEmotion(p, rng), t, { priority: 3 })); lastVoiceMoment.t = t; }
        }
      }
      return out;
    },

    // hitl:moment from the renderer: a moment with a cue starts it, its end stops it.
    moment(detail, t) {
      if (detail?.key) { if (detail.phase === 'start') momentsOn.add(detail.key); else if (detail.phase === 'end') momentsOn.delete(detail.key); }
      const scene = MOMENT_SCENES[detail?.key];
      if (scene) return sceneMoment(scene, detail, t);
      // Each hit lands on the frame the renderer shows it, so pauses and late carries need no timing here.
      if (detail?.phase === 'hit') return MOMENT_HITS[detail.key] ? playCue(MOMENT_HITS[detail.key], t, { inMoment: true }) : [];
      const m = MOMENT_CUES[detail?.key];
      if (!m || !detail.id) return [];
      if (detail.phase === 'start' && m.sync) synced = { key: detail.key, id: detail.id, spans: m.sync, at: 0, last: t };
      if (detail.phase === 'start') return [{ op: 'moment', cue: `moment.${detail.key}`, file: m.file, id: detail.id, bus: 'sfx', gain: m.gain, at: t, duck: SILENT_MOMENTS.has(detail.key) ? null : 'dance' }];
      if (detail.phase === 'end') return [{ op: 'momentStop', id: detail.id }];
      return [];
    },

    // hitl:launchScene from the renderer. It starts before the launch event reaches events(); an end that
    // comes early is the player skipping, which stops what is sounding and drops what is still to come.
    launchScene(detail, t) {
      if (detail?.active) {
        const { productId, first, press, cheer: arms, seconds } = detail;
        const sting = first ? 'stinger.launch' : 'stinger.launch_short';
        launch = { productId, sting, pressAt: t + press, cheerAt: t + arms, endAt: t + seconds, stingerEndBefore: stingerEnd };
        // A cue waiting on stingers waits for the one still to come.
        stingerEnd = Math.max(stingerEnd, launch.pressAt + LAUNCH_STING_AFTER_S + (entryFor(CUES[sting].files[0])?.duration ?? 0));
        return [];
      }
      if (!launch) return [];
      const skipped = t < launch.endAt - LAUNCH_END_SLACK_S;
      // A skipped sting is no longer anything to wait for.
      if (skipped) stingerEnd = Math.max(t, launch.stingerEndBefore);
      launch = null;
      return skipped ? [{ op: 'stop', tag: 'launch' }] : [];
    },

    // hitl:ambitionStep from the renderer: the piece in the office grows. `inView` false: nobody is looking.
    ambitionStep(detail, t) {
      stepGain = detail?.inView === false ? STEP_CHEER.unseen : 1;
      cheered.clear();
      return playCue('sfx.step_pop', t, { gain: stepGain, inMoment: true });
    },

    // hitl:ambitionCheer from the renderer: one person's arms go up.
    ambitionCheer(detail, state, t) {
      const p = state?.staff?.find((x) => x.id === detail?.staffId);
      if (!p) return [];
      const id = cheerCue(p, cheered);
      return id ? playCue(id, t, { gain: stepGain, inMoment: true }) : [];
    },

    // hitl:ambitionScene from the renderer. `settled` comes when the last picture stands: at its own time,
    // or early because the player pressed past the scene, which stops what is sounding and drops the rest.
    // `end`, the ending answered, stops whatever still rings under it.
    ambitionScene(detail, t) {
      if (detail?.phase === 'start') {
        if (!SCENE_CUES[detail.id]) return [];
        scene = { id: detail.id, at: t, next: 0 };
        return [{ op: 'preload', ids: sceneFiles(detail.id) }];
      }
      if (detail?.phase === 'end') { scene = null; return [{ op: 'stop', tag: 'scene' }]; }
      if (!scene) return [];
      const skipped = t < scene.at + SCENE_BEATS[scene.id].settled - LAUNCH_END_SLACK_S;
      // Run through, a sound due with this very frame still plays.
      const due = skipped ? [] : sceneDue(t);
      scene = null;
      return skipped ? [{ op: 'stop', tag: 'scene' }] : due;
    },

    // hitl:spotlight from the renderer: a scene starting or ending, whether or not it holds the clock.
    sceneChange(detail, t) {
      if (detail?.active !== false || detail.kind !== 'waffle_party' || !repeat || t >= repeat.at) return [];
      return dropRepeat();
    },

    // hitl:officeLanded from the renderer: the new office has just touched down.
    officeLanded(t) { return playCue('stinger.office', t); },

    // hitl:firstAlarm from the renderer: `start` comes before the incident event reaches events(), and
    // `red` follows every start, at the skip if the player cuts the shot short.
    firstAlarm(detail, t) {
      if (detail?.phase === 'start') { alarm = { held: null }; return []; }
      if (detail?.phase !== 'red') return [];
      const held = alarm?.held;
      alarm = null;
      if (!held) return [];
      const full = held.state?.outage && t - (lastCue.get('sfx.outage') ?? -1e9) >= CUES['sfx.outage'].cooldown;
      const out = playCue(full ? 'sfx.outage' : ON_EVENT.incident({ type: 'incident', caught: false }, held.state), t, { speed: speedNow });
      // The shot is still up, so its spotlight must not hold off the grumble it is showing.
      if (voiceMomentOk(t)) out.push(...incidentBark(held.state, t, { inScene: spotlight?.kind === 'first_alarm' }));
      return out;
    },

    // hitl:ending from the renderer: `start` comes before the gameOver event reaches events().
    ending(detail) {
      if (detail?.phase === 'start') ending = true;
      else if (detail?.phase === 'end') ending = false;
      return [];
    },

    // hitl:dealBell from the renderer: the seller's deal beat is playing on screen. A boxed sale has its
    // own sound; otherwise the era's bell, or the handbell for an era without one.
    dealBell(detail, t) {
      if (lastDeal !== null && t - lastDeal < DEAL_GAP_S) return [];
      const cue = detail?.boxed ? DEAL_BOX : DEAL_CUES[dealEra] ?? 'sfx.deal_handbell';
      const out = playCue(cue, t);
      if (out.some((c) => c.op === 'play')) lastDeal = t;
      return out;
    },

    get musicState() { return { ...music }; },
    // The host reports when a bed really started (a delivered file may wait to decode), so the
    // playlist's loop boundaries follow the audio that is playing.
    musicStarted(bed, at) { if (bed === music.bed && Number.isFinite(at)) music.bedAt = at; },
  };
}
