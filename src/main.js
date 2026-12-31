import { createYakPacer } from './yak-pacing.js';
import { createMockSim } from './dev/mockSim.js';
import { createPacer, createFrameClock, createAttention, outsideClock, markPressing,createFramePacer, createFrameGuard, createWeekGuard, startFrames,frameCapOn, speedOnStart, MAX_CATCHUP, MAX_STEP, INPUT_GRACE } from './pacing.js';
import { B } from './sim/balance.js';
import { autoQuality, deviceTraits, glRendererName } from './quality.js';
import { registerPwa } from './dev/pwa.js';
import { quietNewLaunch } from './ui/launchCard.js';

// Optional layers: each lane's worktree renders whatever layers exist there.
const renderMods = import.meta.glob('./render/index.js');
const uiMods = import.meta.glob('./ui/index.js');
const audioMods = import.meta.glob('./audio/audio.js');
const simMods = import.meta.glob('./sim/index.js');
const saveMods = import.meta.glob('./save/save.js');
const askMods = import.meta.glob('./sim/asks.js');

const params = new URLSearchParams(location.search);
const mockScenario = params.get('mock');
const isSnap = params.has('snap');
// ?seed or ?weeks skips the title and plays immediately (tests, snapshots, reproducible runs).
const directPlay = !!mockScenario || params.has('seed') || params.has('weeks');
// Ambient day/night runs on real time so higher game speeds never strobe the scene.
const DAY_SECONDS = 120;
const AUTOSAVE_WEEKS = 4;
// Longest a spotlight may hold the clock before the hold lets go on its own: its expected length
// (renderer.spotlight().expectedSeconds) with some slack, or SPOTLIGHT_MAX_S when it gives none.
const SPOTLIGHT_MAX_S = 60;
const SPOTLIGHT_SLACK = 1.25;
const SPOTLIGHT_EXTRA_S = 10;
// A hard ceiling, so a wrong expectedSeconds (milliseconds by mistake, say) can't hold the clock for long.
const SPOTLIGHT_CEILING_S = 180;
const spotlightCap = (s) => (Number(s?.expectedSeconds) > 0 ? Math.min(s.expectedSeconds * SPOTLIGHT_SLACK + SPOTLIGHT_EXTRA_S, SPOTLIGHT_CEILING_S) : SPOTLIGHT_MAX_S);

async function loadOptional(mods) {
  const loader = Object.values(mods)[0];
  return loader ? loader() : null;
}

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

async function boot() {
  const [renderMod, uiMod, audioMod, simMod, saveMod] = await Promise.all([
    loadOptional(renderMods), loadOptional(uiMods), loadOptional(audioMods),
    mockScenario ? null : loadOptional(simMods), mockScenario ? null : loadOptional(saveMods),
  ]);
  const realSim = !!simMod && !mockScenario;
  // Loaded after the sim's entry point, so the sim's modules evaluate in their own order.
  const askMod = realSim ? await loadOptional(askMods) : null;

  let sim;
  let playing = false;
  let autoPause = true;
  let awayPaused = false;

  function useState(state) {
    sim = { state, tick: () => simMod.tick(state), dispatch: (a) => simMod.dispatch(state, a) };
  }
  if (!realSim) {
    const m = createMockSim({ scenario: mockScenario ?? 'floor', seed: Number(params.get('seed') ?? 7) });
    sim = { state: m.state, tick: () => m.tick(), dispatch: (a) => m.dispatch(a) };
  } else {
    useState(simMod.createGame({ seed: Number(params.get('seed') ?? randomSeed()) }));
  }

  let speed = Number(params.get('speed') ?? (isSnap ? 0 : 1));
  // An explicit ?quality= wins for the whole session (tools and tests rely on it); otherwise the
  // saved setting, which ui applies through controls.setQuality at startup. 'auto' (and the boot
  // value) is Low on software GL, High otherwise.
  const urlQuality = params.get('quality');
  const detectedQuality = autoQuality(glRendererName(), deviceTraits());
  const quality = urlQuality ?? detectedQuality;
  let activeQuality = quality;
  const forcedTime = params.get('time') ?? (sim.state.flags?.mockTime ?? null);

  const renderer = renderMod?.createRenderer({
    canvas: document.getElementById('scene'),
    labelsEl: document.getElementById('labels'),
    quality,
  }) ?? null;
  const audio = audioMod?.createAudio({ quality, renderer }) ?? null;
  renderer?.setSpeed?.(speed);

  const yakPacer = createYakPacer();
  // Game seconds a tool has stepped the Yak pacer by hand (yakStep below); 0 in normal play.
  let simT = 0;
  const guard = createFrameGuard();
  const present = (events, state) => {
    if (!events?.length) return;
    guard.run('drawing events', () => renderer?.handleEvents(events, state));
    // A driver that plays through the page (scripts/pace-browser.js) sets window.__hitlHooks before load:
    // origin() names who caused the call ('player' or not), playerEvents(events) tags a dispatch's events,
    // uiEvents(events, state, ui) wraps the interface's handling. Without it the page behaves as always.
    guard.run('interface events', () => {
      if (window.__hitlHooks?.uiEvents) window.__hitlHooks.uiEvents(events, state, ui);
      else ui?.handleEvents(events, state);
    });
    guard.run('sound events', () => audio?.onEvents(events, state));
  };

  const route = (events, state, direct = false) => {
    if (!events?.length) return;
    if (events.some((e) => e.type === 'askPresented')) attention.asked();
    // A new product that launches without a card still keeps questions back as closing a card does.
    if (events.some((e) => quietNewLaunch(e, state))) attention.beat();
    if (window.__hitlHooks?.origin?.() === 'player') direct = true;
    const urgentIds = new Set((state.chatPrompts ?? []).filter(p => !p.resolved).map(p => p.chatId));
    if (direct) for (const e of events) if (e.type === 'chat') urgentIds.add(e.id);
    present(yakPacer.enqueue(events, { urgentIds, state, gameTime: pacer.gameT + simT }), state);
    present(events.filter(e => e.type !== 'chat'), state);
  };

  // A tick's non-urgent events trickle out over the week instead of arriving in one frame.
  const pacer = createPacer();
  // The attention clock: when the sim's queued asks reach the player, and when staged moments may hold the clock.
  const attention = createAttention({ ...(simMod?.attentionSizes?.() ?? B.attention), needsAnswer: askMod?.needsAnswer, opensEarly: askMod?.opensEarly, isDated: simMod?.isDated,
    unseen: (a) => simMod?.unseen?.(sim.state, a), rank: (a, smallDue) => simMod?.askRank?.(sim.state, a, smallDue),
    askTurn: (a) => simMod?.askTurn?.(sim.state, a) });
  const askQueueOn = () => !!B.pacing?.askQueue;
  const dispatch = (action) => {
    const res = sim.dispatch(action);
    window.__hitlHooks?.playerEvents?.(res.events);
    route(res.events, sim.state, true);
    return res;
  };

  const canSave = () => realSim && !!saveMod && !isSnap;
  // Headless tools (?snap) never write saves but may load one: an indexed moment's snapshot.
  const canLoad = () => realSim && !!saveMod;
  // Each company writes its own save slot. A finished run is saved too, so it stays listed (as over)
  // and its ending can be revisited or, for the anniversary, played on.
  function save() {
    // Null, not false: nothing is wrong with saving, so leaving for the title still goes ahead.
    if (weeks.failed) return null;
    if (!canSave() || !playing) return false;
    return saveMod.saveGame(sim.state);
  }

  // A week that throws is never saved or played on: the clock stops until another game is started or
  // loaded, so the company's last save stays as it was.
  const weeks = createWeekGuard();
  let speedBeforeFailure = null;
  const tellWeekFailed = () => present([{ type: 'toast', tone: 'bad', text: sim.state.flags?.saveSlot
    ? 'Something went wrong. Your last save is safe: reload the page and continue.'
    : 'Something went wrong. Reload the page to start again.' }], sim.state);
  function playWeek() {
    const events = weeks.play(() => sim.tick());
    if (weeks.failed && speedBeforeFailure === null) {
      speedBeforeFailure = speed;
      speed = 0;
      renderer?.setSpeed?.(0);
      tellWeekFailed();
    }
    return events;
  }
  function clearFailedWeek() {
    if (speedBeforeFailure === null) return;
    weeks.reset();
    speed = speedBeforeFailure;
    speedBeforeFailure = null;
    renderer?.setSpeed?.(speed);
  }

  // Set once the UI is built, below; startPlaying may run before that (the harness) or after.
  let ui = null;
  // A company playing whose time has not started: it has no weeks and no speed to choose.
  const clockWaits = () => realSim && playing && !!simMod.clockHeld?.(sim.state);
  let waited = false;

  function startPlaying(state, { fresh = false } = {}) {
    clearFailedWeek();
    pacer.reset();
    attention.reset();
    yakPacer.reset(); simT = 0;
    if (realSim) useState(state);
    playing = true;
    waited = clockWaits();
    if (!isSnap) {
      const wanted = speedOnStart(speed, { waiting: waited, fresh });
      if (wanted !== speed) { speed = wanted; renderer?.setSpeed?.(wanted); }
    }
    // A load started from code (the dev harness loading a snapshot) has no title button to close it.
    ui?.hideTitle?.();
  }

  function showTitle() {
    clearFailedWeek();
    playing = false;
    pacer.reset();
    attention.reset();
    yakPacer.reset(); simT = 0;
    if (realSim) useState(simMod.createGame({ seed: randomSeed() }));
    ui?.showTitle();
  }

  // Founding options (logoColor, tagline, founders, funding) pass straight through to the sim. The preview
  // and the new game both build from this, so the founders shown are the founders played.
  const founding = (opts) => ({
    ...opts,
    seed: Number.isFinite(opts.seed) ? opts.seed : randomSeed(),
    companyName: opts.companyName || 'Loopworks',
  });

  const controls = {
    setSpeed: (k) => { if (clockWaits()) return; if (weeks.failed) { if (k > 0) tellWeekFailed(); return; } speed = k; if (k > 0) awayPaused = false; renderer?.setSpeed?.(k); },
    getSpeed: () => speed,
    // True while a spotlight holds the clock (the UI holds its toasts and cards with it). A filming swoop
    // counts from its first frame, before the clock's hold has caught up, so no card opens over it.
    spotlightHeld: () => !!spot || !!renderer?.spotlight?.()?.holds,
    // The attention clock while asks are queued (null otherwise): the UI spaces its cards by it.
    get attention() { return askQueueOn() ? attention : null; },
    // Seconds of running play before a shown prompt or letter ({ kind, id }) closes itself, or null.
    openLeft: (kind, id) => attention.openLeft(kind, id),
    // Auto-pause when focus leaves the page (a setting; ui stores it and calls setAutoPause).
    setAutoPause: (on) => { autoPause = on !== false; },
    getAutoPause: () => autoPause,
    setPauseOnBlur: (on) => { autoPause = on !== false; },
    getPauseOnBlur: () => autoPause,
    // True after an auto-pause until the player picks a speed again (for a "paused while away" hint).
    get awayPaused() { return awayPaused; },
    // No options means "back to the title" (the game-over screen's New Game).
    newGame: (opts, preparedState) => {
      if (!opts) { showTitle(); return; }
      // A fresh state has no slot yet; its first save takes a new one, so earlier companies stay.
      // The takeover review hands off its prepared state to avoid running the predecessor again.
      startPlaying(realSim ? preparedState ?? simMod.createGame(founding(opts)) : sim.state, { fresh: true });
    },
    // Title screen only: puts a company in the office behind it, from founding options or { saveId },
    // and returns its state. null goes back to the title's own scene. It never saves or runs the clock.
    // Returns null, leaving the scene alone, while playing or when the slot will not load.
    previewScene: (what) => {
      if (playing || !realSim) return null;
      let state;
      if (what?.saveId != null) {
        state = controls.peekSave(what.saveId);
        if (!state) return null;
      } else {
        state = simMod.createGame(what ? founding(what) : { seed: randomSeed() });
      }
      pacer.reset();
      attention.reset();
      yakPacer.reset(); simT = 0;
      useState(state);
      return state;
    },
    // Loads a slot by id (default: the last one written).
    continueGame: (id) => {
      if (!canLoad()) return { ok: false, reason: 'No save found' };
      const res = saveMod.loadGame(undefined, id);
      if (res.ok) startPlaying(res.state);
      // Everything the save module reports (reason, notice, any failure code) except the state.
      const { state: _state, ...result } = res;
      return result;
    },
    // A copy of a slot's state (default: the last one written) without starting it, or null. It runs the
    // load checks, a trial week included, so call it once per screen rather than per frame.
    peekSave: (id) => {
      if (!canLoad()) return null;
      const res = saveMod.loadGame(undefined, id);
      return res.ok ? res.state : null;
    },
    // The raw text of a save slot, even one this build cannot load; null without storage.
    exportSave: (id) => (canSave() && saveMod.exportSave ? saveMod.exportSave(undefined, id) ?? null : null),
    // Stores a save file's text as a slot: { ok, id, meta } or { ok: false, reason, full? }.
    importSave: (text, opts) => {
      if (!canSave() || !saveMod.importSave) return { ok: false, reason: 'Saving is off' };
      return saveMod.importSave(undefined, text, opts);
    },
    // The save slots' metadata, newest first, plus ok and reason from a trial load so a slot that
    // will not load is listed with its reason instead of dropped.
    listSaves: () => {
      if (!canSave() || !saveMod.listSaves) return [];
      return saveMod.listSaves().map((m) => {
        const { state: _state, ...res } = saveMod.loadGame(undefined, m.id);
        return { ...m, ...res };
      });
    },
    deleteSave: (id) => {
      if (!canSave() || !saveMod.deleteSave) return { ok: false, reason: 'No save found' };
      saveMod.deleteSave(undefined, id);
      return { ok: true };
    },
    loadStatus: () => {
      if (!canSave()) return { ok: false, reason: 'No save found' };
      const res = saveMod.loadGame();
      // meta labels the title's Continue row.
      const meta = res.ok ? { companyName: res.state.companyName, week: res.state.week, logoColor: res.state.founding?.logoColor ?? null } : null;
      return { ok: res.ok, reason: res.reason, meta };
    },
    save,
    setQuality: (q) => {
      if (urlQuality) return;
      activeQuality = q === 'auto' ? detectedQuality : q;
      renderer?.setQuality(activeQuality);
      audio?.setQuality?.(activeQuality);
    },
    getQuality: () => activeQuality,
    autoQuality: detectedQuality,
    setTiltShift: (on) => renderer?.setTiltShift(on),
    setVolume: (v) => audio?.setVolume(v),
    // Per-bus volume (music, ambience, sfx, ui, voice) and mute, from the Settings panel.
    setBus: (bus, v) => audio?.setBus?.(bus, v),
    setMuted: (m) => audio?.setMuted?.(m),
    focusStaff: (id) => renderer?.focusStaff(id),
    // Build mode and other renderer hooks (setBuildMode, pickTile) for the UI; null without a renderer.
    renderer,
  };
  ui = uiMod?.createUI({ root: document.getElementById('ui'), getState: () => sim.state, dispatch, controls }) ?? null;

  if (directPlay || !ui) {
    playing = true;
    const weeks = Number(params.get('weeks') ?? 0);
    for (let i = 0; i < weeks; i++) {
      if (sim.state.pendingDecision) sim.dispatch({ type: 'resolveDecision', choice: 0 });
      if (sim.state.gameOver) break;
      sim.tick();
    }
  } else {
    showTitle();
  }

  window.__HITL = {
    version: __HITL_VERSION__,
    get state() { return sim.state; },
    get playing() { return playing; },
    get titleShown() { return !!document.querySelector('.title-mode'); },
    get clock() { return { acc: pacer.acc, queued: pacer.queued, speed, frames: frameCount, draws: drawCount, busy: ui?.isBusy?.() ?? null, dayClock, frozen, spotlight: spot }; },
    dispatch,
    setSpeed: controls.setSpeed,
    tickN: (n) => { for (let i = 0; i < n; i++) route(playWeek(), sim.state); },
    // Advances the game clocks (pacer, Yak pacer, day, spotlight hold) by `seconds` of real time in fixed
    // logic steps, without drawing: the same clock a frame runs, for checks that drive time by hand.
    // Returns the number of steps taken.
    step: (seconds) => {
      let steps = 0;
      for (let left = Math.max(0, Number(seconds) || 0); left > 0; left -= MAX_CATCHUP) steps += stepClocks(Math.min(left, MAX_CATCHUP));
      return steps;
    },
    // Steps only the Yak pacer by `dt` game seconds, for a tool that holds the page's live frames (the sweep):
    // queued chat is released by simulated time, as the frame loop would.
    yakStep: (dt) => {
      simT += dt;
      present(yakPacer.step(dt, true, { gameTime: pacer.gameT + simT, state: sim.state }), sim.state);
    },
    // Presents events as if the sim had emitted them (capture scenarios, playtests).
    emit: (events) => route(events, sim.state),
    controls,
  };

  if (renderer) addEventListener('resize', () => renderer.resize());
  // Save whenever the page may be going away: tab hidden (mobile browsers often kill it after this),
  // navigation or close, and the bfcache.
  addEventListener('beforeunload', () => { save(); });
  addEventListener('pagehide', () => { save(); });
  // Leaving the page (another window, another tab) pauses like the pause button and saves. Nothing
  // resumes on return; the player does.
  function leftPage() {
    if (autoPause && playing && !isSnap && speed > 0 && !sim.state.gameOver && !clockWaits()) {
      controls.setSpeed(0);
      awayPaused = true;
    }
    save();
  }
  addEventListener('blur', leftPage);
  // Coming back to the page starts the clock afresh: the time it was hidden is not replayed.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leftPage();
    else { last = lastDraw = performance.now(); frameClock.reset(); }
  });

  let last = performance.now();
  let lastDraw = last;
  let dayClock = 0.35;
  let firstFrame = true;
  let frameCount = 0;
  let drawCount = 0;
  let frozen = false;

  // The frame caps (pacing.js): game frames spaced by the display's refresh, at most FRAME_CAP a
  // second where none shows, and the scene drawn about IDLE_CAP a second while its picture holds
  // still. The clocks step by wall time, so neither changes game time.
  const capped = frameCapOn(params.get('framecap'));
  const framePacer = createFramePacer();
  let inputAt = -Infinity;
  // Whether the last frame's picture held still, so the pacer spaces the next game frame for it.
  // Input ends that at once, so it is answered by the next refresh, not the next slow still frame.
  let stillPicture = false;
  const noteInput = () => {
    inputAt = performance.now();
    stillPicture = false;
    framePacer.wake();
  };
  // A resize counts too: it clears the canvas, so the next frame draws.
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove', 'resize']) {
    addEventListener(type, noteInput, { capture: true, passive: true });
  }
  let lastView = '';
  // Whether the scene may be moving although the clock is stopped: a staged moment, the first-person
  // or flying camera, a camera swoop, or the overhead camera still on its way somewhere.
  function sceneMoving(held) {
    if (held || renderer.swoop?.active || renderer.flying || (renderer.firstPerson?.mode() ?? 'off') !== 'off') return true;
    // A decision over a running game holds the office but plays the moment it stages.
    if (sim.state.pendingDecision && speed > 0
      && (renderer.moments?.active.length || renderer.moments?.extras().length || renderer.incentives?.party || renderer.incentives?.dance)) return true;
    const v = renderer.view?.();
    const view = v ? [v.x, v.y, v.z, v.zoom, ...(v.frame ?? [])].map((n) => n.toFixed(3)).join() : '';
    const moved = view !== lastView;
    lastView = view;
    return moved;
  }
  // Spotlight hold: while the renderer plays a spotlight moment (renderer.spotlight() returns it),
  // no sim ticks run, queued events wait and the day doesn't turn, but the office keeps moving: the
  // hold stops the clock, it doesn't freeze the renderer. It composes with the decision freeze (a
  // spotlight behind its card keeps the clock stopped until the moment ends), and one that holds it
  // alone for longer than its cap (spotlightCap) is let go. Only frames where nothing else stops the clock
  // (a card, pause, a hidden tab) count toward that, so reading a card never costs the moment. Opening a
  // menu lets the moment go at once: it plays on, and the clock is the menu's to stop or not.
  // While a swoop films a moment (s.holds), the clock stops whatever the window or the cap say; if they
  // had let the moment go, it runs again on the first frame after the swoop.
  let spot = null;          // { key, kind, heldFor } while a hold is on
  let spotStuck = null;     // the key of a moment let go (it ran too long, or a menu opened)
  let spotBegun = null;     // the key last counted as a staged moment
  function spotlightHold(dt, alone, menuOpen = false) {
    const s = renderer?.spotlight?.() ?? null;
    if (!s || (s.key === spotStuck && !s.holds)) { spot = null; if (!s) spotStuck = null; return false; }
    // The player opened a menu: the moment plays on, but it no longer holds the clock.
    if (menuOpen) { spotStuck = s.key; spot = null; return false; }
    // A moment holds the clock only when the 5 min window allows one, and music night never holds it;
    // the rest of the moment plays without stopping play.
    if (spot?.key !== s.key && s.key !== spotBegun) {
      if (s.kind === 'music_night' || !attention.momentReady()) {
        spotStuck = s.key;
        if (!s.holds) { spot = null; return false; }
      }
      spotBegun = s.key;
      attention.momentBegun(s.window);
    }
    const add = alone ? dt : 0;
    if (spot?.key !== s.key && Number(s.expectedSeconds) * SPOTLIGHT_SLACK + SPOTLIGHT_EXTRA_S > SPOTLIGHT_CEILING_S) {
      console.warn(`[hitl] spotlight ${s.kind ?? ''} ${s.key} expects ${s.expectedSeconds}s; holding the clock ${SPOTLIGHT_CEILING_S}s at most`);
    }
    spot = spot?.key === s.key ? { ...spot, heldFor: spot.heldFor + add } : { key: s.key, kind: s.kind, heldFor: add };
    const cap = Math.min(spotlightCap(s), attention.momentCap);
    if (spot.heldFor > cap && !s.holds) {
      console.warn(`[hitl] spotlight ${s.kind ?? ''} ${s.key} held the clock over ${cap}s; letting go`);
      spotStuck = s.key; spot = null; return false;
    }
    return true;
  }
  // The game's clocks advance in fixed logic steps (createFrameClock), so game time follows the wall
  // clock whatever the frame rate: a frame that took 500 ms runs its 30 steps instead of losing them.
  // Everything that reads the clock lives in logicStep; a frame draws once with its real elapsed time.
  const frameClock = createFrameClock();
  let logic = { menuPause: false, running: false, held: false };
  // Runs the attention clock for one step: opens the ask it picks, expires the ones that waited too
  // long, and reports a drought.
  function runAttention(dt, running, held, waiting) {
    const s = sim.state;
    const week = s.week;
    // The clock always runs (staged moments are paced by it); asks reach it only while the queue is on.
    // While a company's time has not started, nothing is asked, expires or counts towards a drought.
    const queued = askQueueOn() && !s.gameOver && !waiting;
    const asks = queued ? (s.asks ?? []).filter((a) => a.expiresWeek == null || week < a.expiresWeek) : [];
    const aside = outsideClock(s.pendingDecision);
    const decision = !!s.pendingDecision && !aside;
    const askOpen = decision || (s.chatPrompts ?? []).some((p) => !p.resolved)
      || (s.mail ?? []).some((m) => m.options?.length && !m.resolved && !m.archived);
    // An incident being shown: an outage that has stopped the clock, or one the renderer asks to have
    // questions wait for.
    const filming = renderer?.spotlight?.()?.kind === 'outage';
    // Only decisions and the game's own cards are beats; the player's own menus pause the clock but do not start a quiet.
    const out = attention.tick(dt, {
      scene: { on: filming || renderer?.askHold?.() === true, filming },
      running, held, speed, asks: markPressing(s, asks), askOpen, aside, decisionOpen: decision, savedAttack: s.flags?.lastAskAttackId ?? null,
      modal: decision || !!ui?.beatOpen?.(),
      // With "Pause in menus" off the clock runs under a panel, and the question still waits for it to close.
      panel: ui?.playerMenu?.() === true,
      expiry: queued && !!B.pacing?.askExpiry,
      openExpiry: !!B.pacing?.shownExpiry && !s.gameOver && !waiting,
      // A state without the drought flag (a mock game) reads as already waiting.
      drought: B.pacing?.droughtRule && !s.gameOver && !waiting ? { pending: s.droughtPending !== false, queued: askQueueOn() } : null,
      shown: [
        ...(s.chatPrompts ?? []).filter((p) => p.shownWeek != null && !p.resolved).map((p) => ({ kind: 'prompt', id: p.id })),
        ...(s.mail ?? []).filter((m) => m.shownWeek != null && m.options?.length && !m.resolved && !m.archived).map((m) => ({ kind: 'letter', id: m.id })),
      ],
    });
    // The clock's own actions are the game's, not the player's: they route as game events.
    const act = (action) => route(sim.dispatch(action).events, sim.state);
    for (const x of out.expireOpen) act({ type: 'expireOpen', kind: x.kind, id: x.id });
    for (const askId of out.expire) act({ type: 'expireAsk', askId });
    if (out.present) act({ type: 'presentAsk', askId: out.present });
    if (out.drought) act({ type: 'drought' });
  }
  function logicStep(dt) {
    // The UI reports busy while a panel or modal is open (auto-pause for menus).
    const menuPause = ui?.isBusy?.() === true;
    const free = playing && !menuPause && !sim.state.pendingDecision && !sim.state.gameOver && !document.hidden;
    // Whether the player has a menu open, which may not stop the clock ("Pause in menus" off).
    const menuOpen = playing && (ui?.playerMenu ? ui.playerMenu() : menuPause);
    renderer?.setMenuOpen?.(menuOpen);
    const held = spotlightHold(dt, free && speed > 0, menuOpen);
    const running = free && !held;
    const waiting = clockWaits();
    // Week 1 starts from nothing: no wait, quiet or gap counted before it carries over.
    if (waited && !waiting) attention.reset();
    waited = waiting;
    if (playing) runAttention(dt, running, held, waiting);
    if (pacer.step(dt, { speed, running, waiting })) {
      const events = playWeek();
      if (events) route(pacer.schedule(events), sim.state);
      pacer.takeDropped();
      if (sim.state.gameOver || sim.state.week % AUTOSAVE_WEEKS === 0) save();
    }
    // Paused in any way (the pause button, a menu, a decision, the title): the office holds still.
    // The renderer freezes, the day does not turn, and queued events wait for play to resume.
    frozen = speed === 0 || menuPause || !!sim.state.pendingDecision || !playing;
    if (running) route(pacer.due(), sim.state);
    present(yakPacer.step(dt, playing && speed > 0 && !menuPause && !held && !document.hidden,
      { gameTime: pacer.gameT + simT, state: sim.state }), sim.state);
    if (!frozen && !held && !waiting) dayClock = (dayClock + dt / DAY_SECONDS) % 1;
    logic = { menuPause, running, held };
  }
  // Advances the game clocks by `seconds` of real time in fixed steps, with no drawing; a frame with
  // no whole step due still reads the pause picture once (a zero-length step).
  function stepClocks(seconds) {
    const n = frameClock.advance(seconds);
    for (let i = 0; i < n; i++) logicStep(frameClock.step);
    if (n === 0) logicStep(0);
    return n;
  }
  // A scene that can't be drawn may hold the clock or the camera for good, so after this many drawn
  // frames fail in a row it is let go, as the Skip control would.
  const DRAW_GIVE_UP = 10;
  function letSceneGo() {
    const s = renderer.spotlight?.();
    if (s) spotStuck = s.key;
    spot = null;
    if (!renderer.endSpotlight?.() && renderer.swoop?.active && renderer.swoop.kind !== 'ending') renderer.swoop.cancel();
  }
  function frame(now) {
    // Low is the weak-device path: an even share of the display's refresh that stays at 60 or under,
    // following the setting.
    framePacer.low = activeQuality === 'low';
    framePacer.holding = stillPicture;
    if (capped && !framePacer.due(now)) return;
    frameCount++;
    const real = (now - last) / 1000;
    last = now;
    // Each part runs on its own, so a fault in one leaves the others going.
    guard.run('clocks', () => stepClocks(real));
    // The frame's own step, capped so a stalled tab doesn't make the animation jump.
    const dt = Math.min(MAX_STEP, real);
    const { menuPause, running, held } = logic;
    if (renderer) {
      let still = false;
      guard.run('scene', () => {
        renderer.setPaused?.(frozen);
        renderer.setPlaying?.(playing);
        still = capped && frozen && !sceneMoving(held) && now - inputAt > INPUT_GRACE * 1000;
      });
      stillPicture = still;
      if (framePacer.draws(still)) {
        drawCount++;
        guard.run('drawing', () => {
          renderer.setTimeOfDay(forcedTime === 'night' ? 0.95 : forcedTime === 'day' ? 0.45 : dayClock);
          renderer.sync(sim.state);
          // The animation step covers the time since the scene last drew, which skipped frames stretch.
          renderer.render(Math.min(MAX_STEP, (now - lastDraw) / 1000));
          lastDraw = now;
        });
      }
    }
    guard.run('interface', () => ui?.update(sim.state));
    // State-driven music and ambience; the same pause picture the renderer gets.
    // A spotlight stops the clock, not the sound: audio hears it as running, with the spotlight
    // ({ kind, key }) so it keeps that scene's own cues.
    guard.run('sound', () => {
      const audible = running || (held && playing && !menuPause && !sim.state.gameOver && !document.hidden);
      audio?.update?.(sim.state, dt, { speed, running: audible, spotlight: held && spot ? { kind: spot.kind, key: spot.key } : null, menuPause, decision: !!sim.state.pendingDecision, title: !playing, over: !!sim.state.gameOver });
    });
    if (guard.failedInARow('drawing') >= DRAW_GIVE_UP) guard.run('letting the scene go', letSceneGo);
    if (firstFrame) {
      firstFrame = false;
      requestAnimationFrame(() => { window.__HITL_READY = true; });
    }
  }
  startFrames((cb) => requestAnimationFrame(cb), frame);

  if (!renderer && !ui) {
    const s = sim.state;
    const pre = document.createElement('pre');
    pre.style.cssText = 'margin:24px;font:14px JetBrains Mono,monospace;color:#2a2630';
    pre.textContent = `Human in the Loop (${mockScenario ? `mock: ${mockScenario}` : 'real sim'})\nweek ${s.week}  stage ${s.officeStage}  staff ${s.staff.length}  products ${s.products.length}`;
    document.getElementById('ui').appendChild(pre);
  }
}

const bootFailed = (e) => {
  console.error(e);
  // Ready stays true so a waiting check doesn't hang; the error says the game never came up.
  window.__HITL_BOOT_ERROR = String(e?.message || e);
  window.__HITL_READY = true;
};

// ?speedtest opens the speed test in place of the game.
if (params.has('speedtest')) import('./dev/speedtest.js').then((m) => m.runSpeedTest()).catch(bootFailed);
else {
  // The speed test's frames start no offline download: it would run while they are timed.
  if (!params.has('speedframe')) registerPwa();
  boot().catch(bootFailed);
}
