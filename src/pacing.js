import { B } from './sim/balance.js';
import { awaitsFirstTest } from './sim/first-test.js';

// The game's real-time clock and event pacing. Pure (no DOM), shared by main.js and scripts/pace.js
// so the pacing simulator measures exactly what players experience.

// Real seconds per in-game week at 1x.
export const WEEK_SECONDS = 8.0;
// Paced events are released across this fraction of the week, leaving a quiet beat before the next tick.
export const SPREAD = 0.85;
// Events that land the moment they happen; everything else trickles out across the week.
export const IMMEDIATE = new Set(['decision', 'incident', 'launch', 'gameOver', 'officeUpgrade', 'standup', 'era', 'unlock', 'goal', 'incidentResolved', 'resign']);
// What training gives someone, and the growth events that tell the same news.
const LANDING = new Set(['trainingLanded', 'skillTrained', 'levelUp', 'promoted', 'traitEarned']);
// Seconds per logic step of the game loop (createFrameClock). Small enough that no step spans a pacer
// boundary that matters (a week is at least two seconds), large enough that a slow frame's catch-up
// stays a few dozen steps. A power of two, so the clocks sum it without rounding error and a week
// ends on the step that reaches it.
export const LOGIC_STEP = 1 / 64;
// The most real time one frame may replay. A stalled or hidden tab resumes with this much at most, so
// coming back to it cannot jump weeks; frame rates under 1 / MAX_CATCHUP per second lose the rest.
export const MAX_CATCHUP = 1;

// Turns real frame time into whole fixed logic steps, so game time follows the wall clock at any frame
// rate: a slow machine runs several steps per frame instead of losing the time.
export function createFrameClock({ step = LOGIC_STEP, maxCatchup = MAX_CATCHUP } = {}) {
  let acc = 0;
  return {
    step,
    // Adds a frame's real seconds; returns how many whole steps to run now.
    advance(realSeconds) {
      acc += Math.min(Math.max(Number(realSeconds) || 0, 0), maxCatchup);
      const n = Math.floor(acc / step + 1e-9);
      acc = Math.max(0, acc - n * step);
      return n;
    },
    // Drops the time not yet stepped (the page came back to view, a new game began).
    reset() { acc = 0; },
    get pending() { return acc; },
  };
}

// Frames the game aims to run a second on a faster display, and the most it runs where the callbacks
// show no display refresh (they arrive unevenly, or faster than any display, as with vsync off).
export const FRAME_CAP = 60;
// Frames the scene aims to draw a second while its picture holds still: paused, or a menu or card over
// it. Ambient scenery still moves then, so this stays high enough to look smooth.
export const IDLE_CAP = 30;
// The fastest callback rate taken for a display's refresh.
export const MAX_REFRESH = 500;
// Seconds after the player's last input during which the scene draws at FRAME_CAP: the camera eases on.
export const INPUT_GRACE = 1.5;
// A frame gate's tolerances, in intervals of its cap: how early a callback may arrive and still count
// as due; the most one frame carries into the next; and how far apart callbacks typically are when
// they arrive at about the cap, with the share each new gap has in that estimate.
const EARLY = 0.25;
const CARRY = 0.5;
const AT_CAP = 0.9;
const GAP_WEIGHT = 0.05;
// The refresh meter: the gaps in one reading, the share of them that must sit near their median for
// the callbacks to count as a display's, and how near that is, as a share of the median.
const METER_GAPS = 60;
const METER_STEADY = 0.9;
const METER_NEAR = 0.15;
// How early, in refreshes, a callback may arrive and still be the next game frame on a metered display.
const REFRESH_EARLY = 0.4;
// Leeway for a metered rate that reads just under a whole multiple.
const ROUNDING = 0.05;

// Whether the frame caps apply. They hold everywhere, automated browsers included; only ?framecap=off
// in the address lifts them.
export const frameCapOn = (param) => param !== 'off';

// Passes `fps` of the frame callbacks offered to it each second, or all of them when they typically
// arrive at about that rate or more slowly, so a display at about `fps` loses no frames to timer
// jitter or to a refresh rate just above it.
export function createFrameGate(fps) {
  const interval = 1000 / fps;
  let last = null;
  let credit = 0;
  let typical = 0;
  return {
    due(now) {
      if (last === null) { last = now; return true; }
      const gap = Math.max(0, now - last) / interval;
      last = now;
      // A long pause counts as a gap of two, so it hardly moves the estimate.
      typical += (Math.min(gap, 2) - typical) * GAP_WEIGHT;
      credit += gap;
      const due = typical >= AT_CAP || credit >= 1 - EARLY;
      // The carry is bounded, so a long pause earns no burst afterwards.
      if (due) credit = Math.min(Math.max(credit - 1, -EARLY), CARRY);
      return due;
    },
  };
}

// Reads the display's refresh from the times of the frame callbacks, a reading every METER_GAPS gaps.
// `hz` is null until a reading is steady and no faster than MAX_REFRESH. `rate` is the last reading's
// typical callbacks a second, steady or not (0 before the first).
export function createRefreshMeter() {
  const gaps = [];
  let last = null;
  let hz = null;
  let rate = 0;
  return {
    see(now) {
      if (last !== null && now > last) gaps.push(now - last);
      last = now;
      if (gaps.length < METER_GAPS) return;
      const median = [...gaps].sort((a, b) => a - b)[METER_GAPS >> 1];
      const near = gaps.filter((g) => Math.abs(g - median) <= median * METER_NEAR);
      rate = 1000 / median;
      hz = near.length >= METER_GAPS * METER_STEADY && rate <= MAX_REFRESH
        ? (1000 * near.length) / near.reduce((sum, g) => sum + g, 0)
        : null;
      gaps.length = 0;
    },
    get hz() { return hz; },
    get rate() { return rate; },
  };
}

// Refreshes per game frame on a display of `hz`: the most that still gives about FRAME_CAP frames a
// second or more, so frames are evenly spaced. A display under twice FRAME_CAP runs every refresh.
export const refreshStride = (hz) => Math.max(1, Math.floor(hz / FRAME_CAP + ROUNDING));

// Refreshes per game frame at `cap` frames a second or under: the fewest that keep frames there, so a
// display of `hz` runs at hz / evenStride(hz, cap), an even share that never passes `cap`.
export const evenStride = (hz, cap) => Math.max(1, Math.ceil(hz / cap - ROUNDING));

// Refreshes per game frame on Low quality: an even share at FRAME_CAP or under.
export const lowStride = (hz) => evenStride(hz, FRAME_CAP);

// Decides which frame callbacks are game frames (`due`, offered every callback) and which of those
// draw the scene (`draws`, asked once per game frame). On a metered display a game frame comes every
// refreshStride refreshes; otherwise at most FRAME_CAP a second. A still picture draws every few game
// frames, about IDLE_CAP a second. While `low` is set a metered display runs every lowStride
// refreshes instead, so frames never pass FRAME_CAP, and every evenStride(hz, IDLE_CAP) refreshes
// while `holding` is set (the picture is still), so the still rate is an even share at IDLE_CAP or
// under; an unmetered display is the same as without it. `wake` ends `holding` and makes the next
// callback a game frame at the moving rate, for the first input that arrives while the picture waits
// out a slow still frame. Without `holding` it does nothing, so a stream of input never adds frames.
export function createFramePacer() {
  const meter = createRefreshMeter();
  const unmetered = createFrameGate(FRAME_CAP);
  let passed = null;
  let sinceDraw = Infinity;
  let low = false;
  let holding = false;
  const stride = (hz) => {
    if (!low) return refreshStride(hz);
    return holding ? evenStride(hz, IDLE_CAP) : lowStride(hz);
  };
  return {
    get low() { return low; },
    set low(on) { low = !!on; },
    get holding() { return holding; },
    set holding(on) { holding = !!on; },
    wake() {
      if (!holding) return;
      holding = false;
      passed = null;
    },
    due(now) {
      meter.see(now);
      const spaced = unmetered.due(now);
      const { hz } = meter;
      const due = hz === null ? spaced
        : passed === null || now - passed >= ((stride(hz) - REFRESH_EARLY) * 1000) / hz;
      if (due) passed = now;
      return due;
    },
    draws(still) {
      const { rate, hz } = meter;
      const frames = hz === null ? Math.min(FRAME_CAP, rate || FRAME_CAP) : hz / stride(hz);
      sinceDraw++;
      const draw = !still || sinceDraw >= Math.max(1, Math.round(frames / IDLE_CAP + ROUNDING));
      if (draw) sinceDraw = 0;
      return draw;
    },
  };
}

// The page's frame loop: the next frame is asked for before this one runs, so nothing a frame throws
// can end the loop.
export function startFrames(requestFrame, frame) {
  const next = (now) => {
    requestFrame(next);
    frame(now);
  };
  requestFrame(next);
}

// Kinds of error reported one by one; any past these are counted together.
const ERROR_KINDS = 20;

// Keeps one error from stopping more than the part that threw it. `run` calls one part; what it throws
// is reported as an uncaught error (so a page's error listeners and the browser checks get it) the
// first time each kind shows up, then only counted, with a note at each tenfold count.
export function createFrameGuard({ report = (e) => reportError(e), note = (text) => console.warn(text) } = {}) {
  const counts = new Map();
  const inARow = new Map();
  return {
    run(part, fn) {
      try {
        fn();
        inARow.set(part, 0);
        return true;
      } catch (e) {
        inARow.set(part, (inARow.get(part) ?? 0) + 1);
        let kind = `${part}: ${e?.name}: ${e?.message ?? e}`;
        if (!counts.has(kind) && counts.size >= ERROR_KINDS) kind = 'other errors';
        const n = (counts.get(kind) ?? 0) + 1;
        counts.set(kind, n);
        if (n === 1) report(e);
        else if (Number.isInteger(Math.log10(n))) note(`[hitl] ${kind} (${n} times)`);
        return false;
      }
    },
    // How many times running `part` has thrown since it last got through.
    failedInARow: (part) => inARow.get(part) ?? 0,
  };
}

// A week that throws has only half happened: pay may have gone out and the rest not. `play` runs one
// week and returns its events, or null if it threw, and runs no further week until `reset`. The error
// is reported as uncaught, as the frame guard's are.
export function createWeekGuard({ report = (e) => reportError(e) } = {}) {
  let failed = false;
  return {
    get failed() { return failed; },
    play(tick) {
      if (failed) return null;
      try {
        return tick();
      } catch (e) {
        failed = true;
        report(e);
        return null;
      }
    },
    reset() { failed = false; },
  };
}

// Longest single pacer step honoured, so a stalled tab cannot jump weeks but slow machines keep real time.
export const MAX_STEP = 0.25;
// How long a speech bubble stays up, in real seconds: long enough to read at a relaxed pace. Faster
// game speeds shorten it a little, but never below the time it takes to read the line
// (readFloorSeconds + chars / readCharsPerSecond), since reading speed does not change with the game's.
// The renderer, the pacer, and the pacing simulator all use this.
const READ_SPEED_FACTOR = (speed) => (speed >= 4 ? B.readSpeedFactor4x : speed >= 2 ? B.readSpeedFactor2x : 1);
export function readSeconds(text, speed = 1) {
  const n = typeof text === 'string' ? text.length : 0;
  const at1x = Math.min(B.readMaxSeconds, Math.max(B.readMinimumSeconds, B.readBaseSeconds + B.readSecondsPerChar * n));
  const reading = Math.min(B.readMaxSeconds, B.readFloorSeconds + n / B.readCharsPerSecond);
  const words = typeof text === 'string' ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  return Math.max(at1x * READ_SPEED_FACTOR(speed), reading, B.readMinimumSeconds + B.readFadeSeconds, words * B.readSecondsPerWord + B.readFadeSeconds);
}

// Spoken lines (`say`) are paced as conversation; everything else is spread across the week.
const isSay = (e) => e.type === 'say';
const isReply = (e) => isSay(e) && !!e.replyTo;

// A company waiting for its time to start (clockHeld) has no speed buttons, so it must not sit paused:
// a new one runs at 1x, a loaded one at the speed last used.
export const speedOnStart = (speed, { waiting, fresh }) => (waiting && (fresh || !(speed > 0)) ? 1 : speed);

export function createPacer({ weekSeconds = WEEK_SECONDS } = {}) {
  let acc = 0;
  let gameT = 0; // game seconds since reset, only advancing while running
  let realT = 0; // real seconds since reset, always advancing
  let liveT = 0; // real seconds since reset while running; bubbles and conversations hold while paused
  let lastSpeed = 1;
  let paced = [];
  let dropped = []; // spoken lines that went stale waiting for their speaker
  const said = new Map(); // say id -> liveT when the line it answers may follow
  const speakerFree = new Map(); // staff id -> liveT when their bubble ends

  const busy = (e) => (speakerFree.get(e.staffId) ?? -Infinity) > liveT;

  // A spoken line goes out once its speaker's last bubble is gone and, for a reply, once the line
  // it answers has been up for its reading time.
  function sayReady(e) {
    if (busy(e)) return false;
    if (!isReply(e)) return true;
    if (paced.some((x) => x.e.id === e.replyTo)) return false;
    const readBy = said.get(e.replyTo);
    return readBy === undefined || liveT >= readBy;
  }

  function released(e) {
    if (!isSay(e)) return;
    const until = liveT + readSeconds(e.text, lastSpeed);
    said.set(e.id, until);
    if (e.text) speakerFree.set(e.staffId, until);
  }

  function prune() {
    const horizon = liveT - 2 * weekSeconds;
    for (const [k, v] of said) if (v < horizon) said.delete(k);
    for (const [k, v] of speakerFree) if (v < liveT) speakerFree.delete(k);
  }

  return {
    get acc() { return acc; },
    get progress() { return acc / weekSeconds; },
    get queued() { return paced.length; },
    get realT() { return realT; },
    get gameT() { return gameT; },
    get liveT() { return liveT; },

    reset() { acc = 0; gameT = 0; realT = 0; liveT = 0; paced = []; dropped = []; said.clear(); speakerFree.clear(); },

    // Advances the clocks by one frame. Returns true when a week is due (at most one per call).
    // `waiting` is a company whose time has not started: conversations and the office's clocks
    // run, and nothing adds up towards a week.
    step(dt, { speed, running, waiting = false }) {
      const d = Math.min(MAX_STEP, dt);
      realT += d;
      if (!running || speed <= 0) return false;
      liveT += d;
      lastSpeed = speed;
      gameT += d * speed;
      if (waiting) return false;
      acc += d * speed;
      if (acc < weekSeconds) return false;
      acc -= weekSeconds;
      return true;
    },

    // Takes a tick's events; returns what must be presented now (leftovers from last week first,
    // then this week's immediate events) and queues the rest across the week. A spoken line still
    // waiting carries into the new week once; after that it goes out with the leftovers, or is
    // dropped (see takeDropped) if its speaker is mid-bubble.
    schedule(events) {
      const now = [];
      const carried = [];
      for (const x of paced) {
        if (isSay(x.e) && (x.e.moment || !x.carried)) carried.push({ ...x, at: 0, carried: true });
        else if (isSay(x.e) && busy(x.e)) dropped.push(x.e);
        else { now.push(x.e); released(x.e); }
      }
      paced = carried;
      // The renderer paces moment dialogue while the decision or spotlight holds the sim clock.
      const later = [];
      // Someone back from training is shown as they walk in, with everything it brought them at once.
      const back = new Set(events.filter((e) => e.type === 'trainingLanded').map((e) => e.staffId));
      const landing = (e) => LANDING.has(e.type) && back.has(e.staffId);
      for (const e of events) (IMMEDIATE.has(e.type) || landing(e) || (isSay(e) && e.moment) ? now : later).push(e);
      // Replies wait on the line they answer, so only the rest take slots across the week.
      const slotted = later.filter((e) => !isReply(e));
      let k = 0;
      for (const e of later) {
        const at = isReply(e) ? 0 : slotted.length === 1 ? 0 : (k++ / slotted.length) * SPREAD;
        paced.push({ at, e });
      }
      prune();
      return now;
    },

    // Paced events whose moment has come.
    due() {
      const progress = acc / weekSeconds;
      const out = [];
      for (let i = 0; i < paced.length;) {
        const x = paced[i];
        if (x.at <= progress && (!isSay(x.e) || sayReady(x.e))) { paced.splice(i, 1); released(x.e); out.push(x.e); } else i++;
      }
      return out;
    },

    // Spoken lines dropped since the last call (nobody shows them; the pacing simulator counts them).
    takeDropped() {
      const out = dropped;
      dropped = [];
      return out;
    },
  };
}

// The attention clock. The sim proposes asks (state.asks); this decides, in running real seconds, when
// the player sees one. Pure: the caller feeds it frame time and what is open, dispatches what it
// returns (presentAsk for `present`, expireAsk for each id in `expire`, expireOpen for each of
// `expireOpen`, drought for `drought`), and calls asked() on every askPresented.
//
// Every number is in running play seconds, so a paused game or an open modal never spends them.
// `cfg.needsAnswer(ask)` is true for an ask the sim refuses to expire: it never goes into `expire`,
// waits until it can be presented, and goes ahead of everyday asks. `cfg.opensEarly(ask)` is true for
// one of those that may open after the 1x gap at higher speeds. `cfg.isDated(ask)` is true for a
// question tied to its date: it goes behind those that wait for an answer and ahead of everyday ones.
// `cfg.unseen(ask)` is true for one that must not run out because the player has never seen its kind.
// `cfg.rank(ask, smallDue)` puts the asks in an order of the sim's own, lowest first; null keeps the order above.
// `smallDue` is true once `cfg.smallTurn` play seconds have passed since the last `low` ask opened, or since reset().
// `cfg.askTurn(ask)` is true for a question that has waited long enough to go ahead of the other waiting ones,
// emergencies included.
export const ATTENTION_DEFAULTS = {
  gap: 90,            // least play seconds between one ask opening and the next
  quiet: 45,          // least play seconds after any modal or beat closes before an ask opens
  expiry: 180,        // play seconds a non-emergency ask may wait before it takes its default
  momentWindow: 300,  // one staged moment per this many play seconds
  momentCap: 25,      // longest a staged moment may hold the clock
  watchWindow: 600,   // every window holds a stretch with no ask and no beat ...
  watchStretch: 180,  // ... this long
  panelBreath: 5,     // running real seconds after a panel closes before a question opens ...
  panelBreathEmergency: 3, // ... or an emergency
  followUpGap: 5,       // play seconds after the last card closes before a follow-up opens
  launchBreath: 1,      // stands in for panelBreath and followUpGap while a launch waits for the ask
  bigWaitCap: 150,      // most extra play seconds the next everyday ask waits for big ones that came early
  sceneWait: 25,        // most play seconds questions wait for an incident scene that does not stop the clock
};
const RANK = { emergency: 0, normal: 1, low: 2 };

// A pending decision the clock treats as never having happened: no quiet, gap or beat follows it.
export const outsideClock = (decision) => decision?.eventId === 'founding_funding';

// The queued asks with `pressing` set on the one a finished launch is waiting for. A launch waits only a few
// weeks, so a menu or card closed late must not use them up.
export const markPressing = (state, asks) => (state.projects?.some((p) => awaitsFirstTest(state, p))
  ? asks.map((a) => (a.ref?.eventId === 'first_user_test' ? { ...a, pressing: true } : a))
  : asks);

export function createAttention(cfg = {}) {
  const c = { ...ATTENTION_DEFAULTS, ...cfg };
  let t, lastAsk, lastClose, lastEvent, nextMoment, wasModal, windowStart, watched, waited, shownFor;
  // When the last emergency opened, the running seconds since an ask reached the player, and whether a
  // decision was open at the last tick.
  let lastEmergency, unasked, wasDecision;
  // When the last `low` ask opened.
  let lastSmall;
  // Running real seconds since the last panel closed.
  let sincePanel;
  // Running play seconds since the last card closed, and the attack the last presented ask belongs to.
  let sinceCard, lastAttack;
  // Extra play seconds the next everyday ask waits, for big ones that opened inside the fast gap.
  let owed;
  // The attack asks that arrived while an incident scene was on, and how long questions have waited for
  // a scene that does not stop the clock.
  let sceneCards, sceneWaited;
  // Whether what is on screen was running out at the last tick.
  let expiring;
  function reset() {
    shownFor = new Map();
    sceneCards = new Set(); sceneWaited = 0;
    expiring = false;
    t = 0; lastAsk = -Infinity; lastClose = -Infinity; lastEvent = -Infinity; nextMoment = -Infinity;
    wasModal = false; windowStart = 0; watched = false; waited = new Map();
    lastEmergency = -Infinity; lastSmall = 0; unasked = 0; wasDecision = false; sincePanel = Infinity; sinceCard = Infinity; lastAttack = undefined; owed = 0;
  }
  reset();

  // Quiet play so far inside the current window.
  const stretch = () => t - Math.max(lastEvent, windowStart);
  const quietOver = () => t - lastClose >= c.quiet;

  return {
    config: c,
    reset,
    get playSeconds() { return t; },
    // True when a card or other non-urgent popup may open: nothing is open and the quiet is over.
    quietOk(modal = false) { return !modal && quietOver(); },
    // A beat (launch card, era, staged moment) opened or closed just now.
    beat() { lastEvent = t; lastClose = t; },
    // Staged moments: one per window. A moment may bring a shorter window of its own, which never cuts
    // short one already running.
    momentReady() { return t >= nextMoment; },
    momentBegun(window = c.momentWindow) { nextMoment = Math.max(nextMoment, t + window); this.beat(); },
    get momentCap() { return c.momentCap; },
    // An ask reached the player (an askPresented event): the drought count starts again.
    asked() { unasked = 0; },
    // Seconds of running play a shown prompt or letter has left before it closes itself, or null when the
    // clock is not counting it down.
    openLeft(kind, id) {
      const k = `${kind}:${id}`;
      return expiring && shownFor.has(k) && c.openExpiry != null ? Math.max(0, c.openExpiry - shownFor.get(k)) : null;
    },
    // One frame. `dt` real seconds (every gap is in real seconds at any speed); `running` the clock is
    // running; `speed` the game speed. `modal` a pausing
    // beat (a decision or one of the game's own cards) is up; the player's own menus are not beats.
    // `held` a staged moment holds the clock: time passes for the gaps, not for expiry. `askOpen` any ask
    // is open and `decisionOpen` a decision is; only a decision blocks an emergency. `asks` the
    // candidates ({ id, priority, attackId, rush }) in sim order; `expiry` expiry is on. `drought` is { pending, queued }
    // while the sim's drought rule is on: whether it already waits on one, and whether the ask queue is
    // on (off, no askPresented comes, and a decision opening counts as the ask).
    // `panel` the player has a panel open that questions wait behind: none opens, emergencies included, and
    // no ask's wait counts. After it closes, `panelBreath` running real seconds pass before one opens
    // (`panelBreathEmergency` for an emergency), and the wait still does not count.
    // A follow-up (an ask from the same attack as the last one presented, or a `rush` ask) opens
    // `followUpGap` after the last card closes, ahead of every other ask and past the gap and the quiet.
    // A `pressing` ask (markPressing) needs only `launchBreath` after a panel or a card.
    // `scene` is { on, filming } while an incident is being shown: no ask opens and none's wait counts.
    // When it ends, the attack's ask that arrived during it opens at once, ahead of a rush one. A scene
    // that is not `filming` (the clock runs) holds them for `sceneWait` play seconds at most.
    tick(dt, { running = true, held = false, speed = 1, modal = false, panel = false, askOpen = false, decisionOpen = false, asks = [], expiry = true, shown = [], openExpiry = false, drought = null, savedAttack = null, aside = false, scene = null } = {}) {
      // `aside`: only a card outside the clock is up, so this frame never happened. A beat over it still counts.
      if (aside && !modal) return { present: null, expire: [], expireOpen: [], drought: false };
      // Speed 0 is the player's pause: no ask opens by itself and no wait runs.
      if (speed === 0) running = false;
      // After a reset (a game just loaded) the save says which attack was last presented.
      if (lastAttack === undefined) lastAttack = savedAttack;
      if (running || held) t += dt;
      if (running) unasked += dt;
      if (drought && !drought.queued && decisionOpen && !wasDecision) unasked = 0;
      wasDecision = decisionOpen;
      if (modal && !wasModal) lastEvent = t;
      if (!modal && wasModal) { lastClose = t; sinceCard = 0; } else if (running) sinceCard += dt;
      wasModal = modal;
      // A held moment is a beat in progress: its quiet runs from the end of the hold, and it is not a watching stretch.
      if (modal || held) lastEvent = t;
      if (held) lastClose = t;

      // The watching stretch: a window rolls over once it has run its length.
      if (stretch() >= c.watchStretch) watched = true;
      if (t - windowStart >= c.watchWindow) { windowStart = t; watched = false; }

      const ids = new Set(asks.map((a) => a.id));
      for (const id of [...waited.keys()]) if (!ids.has(id)) waited.delete(id);
      const out = { present: null, expire: [], expireOpen: [], drought: false };
      // A long enough stretch with nothing to answer: the sim is asked to turn its next quiet event into a card.
      out.drought = !!drought && !drought.pending && !asks.length && !decisionOpen && unasked >= c.drought;
      // Prompts and letters the player can see ({ kind, id }) run out after openExpiry play seconds
      // from when they were first seen here; the clock counts only while the game runs.
      const keys = new Set(shown.map((x) => `${x.kind}:${x.id}`));
      for (const k of [...shownFor.keys()]) if (!keys.has(k)) shownFor.delete(k);
      expiring = openExpiry;
      for (const x of shown) {
        const k = `${x.kind}:${x.id}`;
        if (!shownFor.has(k)) shownFor.set(k, 0);
        if (running) shownFor.set(k, shownFor.get(k) + dt);
        // c.openExpiry comes from B.attention; the clock holds no number of its own for it.
        if (openExpiry && shownFor.get(k) >= c.openExpiry) out.expireOpen.push({ kind: x.kind, id: x.id });
      }
      if (panel) sincePanel = 0;
      else if (running) sincePanel += dt;
      const settling = panel || sincePanel < c.panelBreath;
      if (!scene?.on) sceneWaited = 0;
      else if (running && !scene.filming) sceneWaited += dt;
      const gaveUp = sceneWaited >= c.sceneWait;
      const sceneHolds = !!scene?.on && !gaveUp;
      if (gaveUp) sceneCards.clear();
      for (const id of [...sceneCards]) if (!ids.has(id)) sceneCards.delete(id);
      for (const a of asks) {
        if (!waited.has(a.id)) {
          waited.set(a.id, 0);
          if (sceneHolds && a.attackId) sceneCards.add(a.id);
        }
        if (a.priority === 'emergency') continue;
        if (running && !settling && !sceneHolds) waited.set(a.id, waited.get(a.id) + dt);
        if (expiry && waited.get(a.id) >= c.expiry && !c.needsAnswer?.(a) && !c.unseen?.(a)) out.expire.push(a.id);
      }
      if (!running || modal || decisionOpen || panel || sceneHolds || !asks.length) return out;
      const live = asks.filter((a) => !out.expire.includes(a.id));
      const settled = (a) => sincePanel >= (a.pressing ? c.launchBreath : a.priority === 'emergency' ? c.panelBreathEmergency : c.panelBreath);
      const present = (a) => {
        out.present = a.id;
        lastAsk = t; lastEvent = t; lastAttack = a.attackId ?? null;
        if (a.priority === 'emergency') lastEmergency = t;
        if (a.priority === 'low') lastSmall = t;
        return out;
      };
      // What the scene was showing comes straight after it: the attack's own ask, else the rush one.
      const shownByScene = live.filter((a) => sceneCards.has(a.id)).sort((a, b) => !!a.rush - !!b.rush)[0];
      if (shownByScene) {
        if (!settled(shownByScene)) return out;
        sceneCards.clear();
        return present(shownByScene);
      }
      // The same attack's ask first, then one that cannot wait. While it waits, nothing else goes ahead.
      const followUp = live.find((a) => a.attackId && a.attackId === lastAttack)
        ?? live.find((a) => a.pressing) ?? live.find((a) => a.rush);
      if (followUp) return sinceCard >= (followUp.pressing ? c.launchBreath : c.followUpGap) && settled(followUp) ? present(followUp) : out;
      if (!quietOver()) return out;
      // Questions that wait for an answer go ahead of everyday ones, oldest first; above 1x those that may
      // open early lead them. Dated ones come next, ahead of the rest. c.rank may replace all but the early ones.
      const dated = (a) => a.priority !== 'emergency' && !!c.isDated?.(a);
      const must = (a) => a.priority !== 'emergency' && !!c.needsAnswer?.(a);
      const big = (a) => speed > 1 && must(a) && !!c.opensEarly?.(a);
      const smallDue = c.smallTurn != null && t - lastSmall >= c.smallTurn;
      const rank = (a) => (big(a) ? 0.4 : c.rank?.(a, smallDue) ?? (must(a) ? 0.6 : dated(a) ? 0.8 : RANK[a.priority] ?? 1));
      // The oldest question whose turn has come, taken in the sim's order before the ranking.
      const due = live.find((a) => a.priority !== 'emergency' && c.askTurn?.(a));
      const head = live.sort((a, b) => rank(a) - rank(b))[0];
      if (!head) return out;
      // Above 1x the gap is gapFast, so the player is not asked as often per play second as the economy runs.
      const fast = speed > 1 ? c.gapFast ?? c.gap : c.gap;
      const since = t - lastAsk;
      const gapOver = () => since >= fast + (speed > 1 ? owed : 0);
      // The end of a window stays clear when it has had no watching stretch yet, except after a
      // drought: that long with nothing to answer has been watching enough, whatever beats broke it.
      const dry = !!drought && unasked >= c.drought;
      const keptClear = () => !dry && !watched && t - windowStart >= c.watchWindow - c.watchStretch && stretch() < c.watchStretch;
      // A question in its turn goes ahead of every other one here once the gap is over, without the time owed,
      // which would let emergencies keep restarting it. The turn restarts the gap, so they lead again. One that
      // may open early and already leads keeps its early opening.
      if (due && !askOpen && !(head === due && big(due))) {
        if (settled(due) && since >= fast && !keptClear()) return present(due);
        // Only an emergency goes ahead while the turn waits.
        if (head.priority !== 'emergency') return out;
      }
      if (!settled(head)) return out;
      if (head.priority === 'emergency') {
        // An emergency on the heels of another waits, still first in line: its share of the fast gap at
        // 1x, all of it at 2x and faster. emergencyGap, where set, stands in for the fast gap here.
        if (t - lastEmergency < (speed > 1 ? 1 : c.emergencyGapShare ?? 0) * (c.emergencyGap ?? c.gapFast ?? c.gap)) return out;
      } else {
        if (askOpen) return out;
        // A big ask opens after the 1x gap, and the next everyday one waits that much longer.
        if (big(head)) {
          if (since < c.gap) return out;
          owed = Math.min(c.bigWaitCap, owed + Math.max(0, fast - since));
          return present(head);
        }
        if (!gapOver() || keptClear()) return out;
        owed = 0;
      }
      return present(head);
    },
  };
}
