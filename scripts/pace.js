// Wall-clock pacing simulator: plays the real sim through src/pacing.js with a simulated player
// and reports what a person would see, and when, in real time. Not real time itself: frames are
// stepped as fast as the machine allows.
//
// node scripts/pace.js [--seed 1] [--speed 1] [--bot sensible] [--minutes 30 | --weeks 200]
//                 [--week-seconds 5] [--player batch|eager|both] [--milestones] [--timeline] [--json] [--frame 0.0333]
//
// --milestones prints only the one-line milestone timeline; --player both runs each player.
// --check tests the milestone line against PACING_TARGETS and exits non-zero on a miss; run it
// with --weeks 400 or more so the HQ window can be reached.
//
// Players: 'batch' opens menus every few weeks, or sooner when something needs attention (a
// decision, an unlock, a launch, cash below zero), and the bot's changes wait for that session.
// 'eager' acts every week exactly like the balance harness, so the game matches runBot.
// --browser observes the real browser loop instead, with a player reading at human speed
// ([--wpm 200] [--choose 4] [--menu-seconds 10], or --flat for the old bot timing) from a seeded,
// [--era <id>] or [--load <save>] start; --query 'k=v' adds URL parameters. See docs/toolkit/pace.md for its player policy, record
// schema, sampling limits and screenshot evidence.
import { MOMENT_KINDS } from '../src/render/spotlight-kinds.js';
import { createGrowthMoments } from '../src/render/growth-moments.js';
import * as simApi from '../src/sim/index.js';
import * as bots from '../src/sim/bots.js';
import { needsAnswer, opensEarly } from '../src/sim/asks.js';
const { createGame, tick, dispatch } = simApi;
import { EVENTS } from '../src/data/events.js';
import { createPacer, createAttention, outsideClock, markPressing,WEEK_SECONDS, readSeconds } from '../src/pacing.js';
import { B } from '../src/sim/balance.js';
import { speechMax } from '../src/render/speech-budget.js';
import { createYakPacer, importantChat } from '../src/yak-pacing.js';
import { PIP_SYSTEMS } from '../src/ui/unlockPips.js';
import { quietNewLaunch } from '../src/ui/launchCard.js';
import { productCauses } from '../src/sim/causes.js';
import { guardCrash } from './studio/crash-retry.mjs';

// Modelled human time, in real seconds. Each range is [min, max], drawn uniformly.
const HUMAN = {
  decision: [6, 12],       // read a decision popup and pick (the sim waits)
  menuBase: [3, 5],        // open menus for the week's actions (the UI auto-pauses)
  menuPerAction: [1.5, 2.5],
  batchWeeks: [3, 6],      // weeks between menu sessions for a batching player
  launch: [4, 6],          // read the launch results popup
  eraCard: [5, 8],         // the era announcement card
  unlockCard: [2, 4],      // the first-time explainer for a newly unlocked system
};
// Mirrors of UI and renderer constants the presentation depends on.
const UI = {
  toastBudget: 3,          // info and good toasts per game week; warn and bad always show
  toastDedupSeconds: 0.8,
  bubbleFade: 0.25,         // seconds; a bubble cut shorter than this still reads as whole
  standupGather: 3.5,       // seconds for the first speaker to walk in, at any speed
  standupLeaveGap: 0.2,     // seconds between one person leaving a staged standup and the next
  standupLeaveMax: 2.5,     // and the most all of them take to leave
  standupStageGap: 165,    // real seconds of unpaused play between staged standups (never at 4x)
  standupMaxLines: 3,       // lines spoken at a staged standup
  standupLineGap: 0.3,      // seconds between staged lines
  standupSilentBeat: 1.3,   // seconds for a line that is silence
  standupNod: 0.5,          // seconds to close a staged standup
};
// Every bubble stays up for readSeconds(text, speed), the shared rule the renderer follows.

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
    else { out[a.slice(2)] = next; i++; }
  }
  return out;
}

// The player's own randomness, separate from the sim's so modelled time never changes the game.
function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The bots' decision choice (bots.js keeps its own copy private).
function pickDecision(s, scorer) {
  const d = s.pendingDecision;
  const ev = EVENTS[d.eventId];
  let best = null;
  d.choices.forEach((c, i) => {
    if (c.available === false) return;
    const v = scorer(s, d, ev?.choices[i]?.effects ?? {}, i);
    if (!best || v > best.v) best = { i, v };
  });
  return best?.i ?? 0;
}

// Bots dispatch internally, so the week's player actions are counted from what changed.
function fingerprint(s) {
  return {
    staff: new Map(s.staff.map((p) => [p.id, `${p.assignment.type}:${p.assignment.targetId}:${p.path}`])),
    automation: JSON.stringify(s.automation),
    policies: new Set(Object.keys(s.policies).filter((k) => s.policies[k])),
    projects: new Set(s.projects.map((j) => j.id)),
    campaigns: new Set(s.campaigns.map((c) => c.id)),
    stage: s.officeStage,
    placed: JSON.stringify(s.office?.placed ?? s.items ?? []),
    tooling: s.security.tooling,
    audit: s.security.auditBoost,
    cash: s.cash,
  };
}

function countActions(a, b) {
  let n = 0;
  const newStaff = [];
  for (const [id, v] of b.staff) {
    if (!a.staff.has(id)) newStaff.push(id);
    else if (a.staff.get(id) !== v) n++;
  }
  for (const id of a.staff.keys()) if (!b.staff.has(id)) n++;
  n += newStaff.length;
  if (a.automation !== b.automation) {
    const x = JSON.parse(a.automation), y = JSON.parse(b.automation);
    for (const fn of Object.keys(y)) if (JSON.stringify(x[fn]) !== JSON.stringify(y[fn])) n++;
  }
  for (const k of b.policies) if (!a.policies.has(k)) n++;
  for (const k of a.policies) if (!b.policies.has(k)) n++;
  for (const id of b.projects) if (!a.projects.has(id)) n++;
  for (const id of b.campaigns) if (!a.campaigns.has(id)) n++;
  if (a.stage !== b.stage) n++;
  if (a.placed !== b.placed) n++;
  if (a.tooling !== b.tooling) n++;
  if (b.audit > a.audit) n++;
  return { n, newStaff };
}

function sessionCount(timeline) {
  const out = { total: 0 };
  for (const e of timeline) {
    if (e.kind !== 'menu') continue;
    out.total++;
    const why = e.text.split(', ')[2] ?? 'weekly';
    out[why] = (out[why] ?? 0) + 1;
  }
  return out;
}

// Timeline kinds that count as something presented to the player (ambient chat and bubbles do not).
const NOTABLE = new Set(['decision', 'choice', 'toast', 'launch', 'incident', 'era', 'unlock', 'goal', 'gameOver', 'menu']);

const STAGE_NAMES = ['garage', 'floor', 'hq'];

// One line: minute and label of each milestone in order, unlocks marked with +.
const milestoneLine = (m) => (m.milestones.length ? m.milestones.map((x) => `${x.minute} ${x.label}`).join(' | ') : 'none');

// The spacing and quiet rules are in real time at 1x.
const PACING_TARGETS = { maxUnlocksPerMinute: 2, maxQuietAfterTenMinutes: 45, maxImportantWaitSeconds: 90, maxImportantQueuedAtEnd: 15 };

// An ask less than this many running seconds after the last one belongs to the same interruption.
const BACK_TO_BACK = 20;

// Pass or fail per target. Unlocks that arrive with an era do not count toward the per-minute cap.
function checkTargets(m) {
  const weekOf = (label) => m.milestones.find((x) => x.label === label)?.week ?? null;
  const eraMinutes = new Set(m.milestones.filter((x) => x.label.startsWith('era ')).map((x) => x.minute));
  const perMinute = new Map();
  for (const x of m.milestones) {
    if (!x.label.startsWith('+') || eraMinutes.has(x.minute)) continue;
    const k = Math.floor(x.minute);
    perMinute.set(k, (perMinute.get(k) ?? 0) + 1);
  }
  const worst = [...perMinute.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return [
    // Office moves are reported, not checked: one game's dates vary too widely. The balance test judges the middle of many.
    ...['floor', 'hq'].map((stage) => ({ target: `${stage} move (report only)`, ok: true, info: true, got: weekOf(stage) === null ? 'none' : `week ${weekOf(stage)}` })),
    { target: `at most ${PACING_TARGETS.maxUnlocksPerMinute} unlocks in any minute outside eras`, ok: worst[1] <= PACING_TARGETS.maxUnlocksPerMinute, got: worst[0] === null ? 0 : `${worst[1]} in minute ${worst[0]}` },
    { target: `no quiet stretch over ${PACING_TARGETS.maxQuietAfterTenMinutes}s after minute 10`, ok: m.longestQuiet.afterTenMinutes <= PACING_TARGETS.maxQuietAfterTenMinutes, got: `${m.longestQuiet.afterTenMinutes}s` },
    { target: `important Yak posts wait at most ${PACING_TARGETS.maxImportantWaitSeconds}s`, ok: m.chat.important.longestWaitSeconds <= PACING_TARGETS.maxImportantWaitSeconds, got: `${m.chat.important.longestWaitSeconds}s` },
    { target: `at most ${PACING_TARGETS.maxImportantQueuedAtEnd} important Yak posts still queued at the end`, ok: m.chat.important.queuedAtEnd <= PACING_TARGETS.maxImportantQueuedAtEnd, got: m.chat.important.queuedAtEnd },
    // The opening is reported, not checked: it is content work, not clock work.
    { target: 'longest quiet stretch overall (report only)', ok: true, info: true, got: `${m.longestQuiet.seconds}s from minute ${m.longestQuiet.fromMinute}` },
  ];
}

const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] : null);
const r1 = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
const r2 = (x) => (x === null || x === undefined ? null : Math.round(x * 100) / 100);

// Updates started per hour of play by how many products were live, with what each cost in the menus.
function updateStats({ started, offeredAfterWeeks, anyAfterWeeks, cardsOffered, seconds }) {
  const sizeOf = (n) => (n <= 4 ? 'up to 4' : n <= 12 ? '5 to 12' : '13 or more');
  const bySize = Object.fromEntries(Object.entries(seconds).map(([size, s]) => {
    const list = started.filter((u) => sizeOf(u.products) === size);
    const hours = s / 3600;
    const per = (n) => (hours > 0 ? r1(n / hours) : null);
    return [size, {
      minutes: r1(s / 60), updates: list.length, perHour: per(list.length),
      opensPerHour: per(list.reduce((a, u) => a + u.opens, 0)), pressesPerHour: per(list.reduce((a, u) => a + u.presses, 0)),
    }];
  }));
  const spread = (list) => {
    const s = [...list].sort((a, b) => a - b);
    return s.length ? { min: s[0], median: pct(s, 0.5), releases: s.length } : null;
  };
  return {
    started: started.length, by: Object.fromEntries(['card', 'stale', 'bot'].map((k) => [k, started.filter((u) => u.by === k).length])),
    cardsOffered, feelsOldAfterWeeks: spread(offeredAfterWeeks), updateItAfterWeeks: spread(anyAfterWeeks), bySize,
  };
}

// Threads of two lines or more by kind: how many the sim sent, how many had a line shown and how many
// were shown whole, and the lengths of those sent.
function threadStats(threads) {
  return Object.fromEntries(['ordinary', 'priority', 'motto'].map((kind) => {
    const list = threads.filter((x) => x.kind === kind && x.lines > 1);
    const byLines = {};
    for (const x of list) byLines[x.lines] = (byLines[x.lines] ?? 0) + 1;
    return [kind, { sent: list.length, opened: list.filter((x) => x.shown > 0).length, whole: list.filter((x) => x.shown >= x.lines).length, byLines }];
  }));
}

// Questions per hour by era against what the office settled, and the longest stretches with none.
function choiceStats(choices, asked, settled, eraSeconds, total) {
  const byEra = Object.fromEntries(Object.entries(eraSeconds).map(([era, s]) => [era, {
    minutes: r1(s / 60), asked: asked[era] ?? 0, settled: settled[era] ?? 0,
    askedPerHour: r1((asked[era] ?? 0) / (s / 3600)), settledPerHour: r1((settled[era] ?? 0) / (s / 3600)),
  }]));
  const ends = [{ t: 0, week: 0, era: 'classic' }, ...choices, { t: total }];
  const gaps = ends.slice(1).map((c, i) => ({ seconds: r1(c.t - ends[i].t), fromWeek: ends[i].week, era: ends[i].era }));
  return { byEra, longestGaps: gaps.sort((a, b) => b.seconds - a.seconds).slice(0, 3) };
}

export function simulatePacing({ seed = 1, speed = 1, bot = 'sensible', player = 'batch', minutes = null, weeks = null, frame = 1 / 30, weekSeconds = WEEK_SECONDS, spotlights = true, startEra, updates = false, releaseStats = false, tagline = '' } = {}) {
  if (!['batch', 'eager'].includes(player)) throw new Error(`Unknown player "${player}". Players: batch, eager`);
  if (!bots.BOTS[bot]) throw new Error(`Unknown bot "${bot}". Bots: ${Object.keys(bots.BOTS).join(', ')}`);
  if (![false, 'hints', 'all'].includes(updates)) throw new Error(`Unknown --updates "${updates}". Values: hints, all`);
  const limitSeconds = minutes !== null ? minutes * 60 : weeks === null ? 30 * 60 : Infinity;
  const limitWeeks = weeks ?? Infinity;
  const state = createGame({ seed, companyName: `Pace ${bot}`, startEra, tagline });
  const chooser = bots.CHOOSERS[bot];
  // With the sim's event sink (botTurn, botDecide) the player's own events are presented too.
  const sinkApi = typeof bots.botTurn === 'function' && typeof bots.botDecide === 'function';
  const rand = mulberry(seed ^ 0x9e3779b9);
  const draw = ([a, b]) => a + rand() * (b - a);
  const pacer = createPacer({ weekSeconds });
  const yakPacer = createYakPacer();
  // With the ask queue on, decisions open only when the attention clock presents them, as in the page.
  const clock = createAttention({ ...(simApi.attentionSizes?.() ?? B.attention), needsAnswer,opensEarly, isDated: simApi.isDated,
    unseen: (a) => simApi.unseen?.(state, a), rank: (a, smallDue) => simApi.askRank?.(state, a, smallDue),
    askTurn: (a) => simApi.askTurn?.(state, a) });
  const urgentChats = new WeakSet();
  // When each queued important Yak post entered the queue, and the longest wait before one showed, in
  // seconds the Yak pacer was running (menus and spotlights freeze it).
  const importantAt = new Map();
  let importantWait = 0, yakT = 0, importantIn = 0, importantShown = 0;
  // Each Yak thread the sim sent, by its first line's id, and the thread every line belongs to.
  const threads = new Map(), threadOf = new Map();

  let t = 0; // real seconds
  const timeline = [];
  // The longest real stretch with nothing notable presented and the player not in a menu or popup.
  let lastActive = 0;
  let dead = { seconds: 0, from: 0, week: 0 };
  let deadLater = 0; // longest quiet stretch starting after the opening ten minutes
  let quietOver45 = 0;
  let quietOver300 = 0;
  const touch = () => {
    const gap = t - lastActive;
    if (gap > dead.seconds) dead = { seconds: gap, from: lastActive, week: state.week };
    if (lastActive >= 600) deadLater = Math.max(deadLater, gap);
    if (gap > 45) quietOver45++;
    if (gap > 300) quietOver300++;
    lastActive = t;
  };
  const log = (kind, text, extra = {}) => {
    timeline.push({ t, week: state.week, kind, text, ...extra });
    if (NOTABLE.has(kind)) touch();
  };

  // Player activity: at most one of these at a time.
  let reading = null; // { until } while reading a decision (the sim holds time itself)
  let menu = null; // { until, kind } while a menu, launch popup, or card is open (the UI auto-pauses)
  const cards = []; // queued modal cards: { kind, seconds, text }
  const launchQueue = [];
  let launchClosed = -Infinity;
  let unanswerable = 0, longUnasked = 0;
  let botDue = true;
  let nextSession = 0; // batch player: the week of the next routine menu session
  let attention = null; // batch player: why the next session comes early

  // Toasts as the UI shows them.
  let toastWeek = null, shownThisWeek = 0, lastToast = { text: '', t: -1e9 };
  const toastStats = { shown: 0, held: 0, byTone: { info: 0, good: 0, warn: 0, bad: 0 } };
  function toast(text, tone = 'info', action = false) {
    if (!text) return;
    if (state.week !== toastWeek) { toastWeek = state.week; shownThisWeek = 0; }
    const tn = ['info', 'good', 'warn', 'bad'].includes(tone) ? tone : 'info';
    if (tn !== 'warn' && tn !== 'bad' && !action && shownThisWeek >= UI.toastBudget) {
      toastStats.held++;
      log('toast-held', text, { tone: tn });
      return;
    }
    shownThisWeek++;
    if (text === lastToast.text && t - lastToast.t < UI.toastDedupSeconds) return;
    lastToast = { text, t };
    toastStats.shown++;
    toastStats.byTone[tn]++;
    log('toast', text, { tone: tn });
  }

  // Speech bubbles as the renderer shows them.
  const bubbles = []; // { who, start, end }
  const bubbleStats = { shown: 0, dropped: 0, overlaps: [], maxConcurrent: 0 };
  const onScreen = (at) => bubbles.filter((b) => b.start <= at && b.end > at);
  function bubble(who, text, start, seconds, source) {
    const live = onScreen(start);
    const mine = live.find((b) => b.who === who);
    // A trim shorter than the bubble's fade-out is not visible, so only longer cuts count.
    if (mine && mine.end - start > UI.bubbleFade) {
      bubbleStats.overlaps.push({ t: start, week: state.week, who, text, cutShort: r2(mine.end - start), source });
      mine.end = start;
    } else if (mine) {
      mine.end = start;
    } else if ((source === 'say' || source === 'standup-desk') && live.length >= speechMax(state.staff.length)) {
      bubbleStats.dropped++;
      return;
    }
    bubbles.push({ who, start, end: start + seconds, want: seconds });
    bubbleStats.shown++;
    bubbleStats.maxConcurrent = Math.max(bubbleStats.maxConcurrent, onScreen(start).length);
  }

  const present = new Set();
  const refreshPresent = () => {
    present.clear();
    for (const p of state.staff) if (p.mood !== 'away' && p.assignment?.type !== 'sabbatical') present.add(p.id);
  };

  const firsts = { launch: null, era: {}, goal: {}, unlock: {} };
  const milestones = []; // { minute, week, label } for first launch, office stages, eras, unlocks
  const milestone = (label) => milestones.push({ minute: r1(t / 60), week: state.week, label });
  const decisions = [];
  // Asks with little running play between them interrupt the player once.
  let presented = 0, interruptions = 0, lastAskPlayT = -Infinity;
  const interruptedBy = {}; // interruptions by the event, prompt or letter that started each
  const askName = (e) => {
    if (e.promptId) return state.chatPrompts?.find((p) => p.id === e.promptId)?.kind ?? e.kind;
    if (e.mailId) return state.mail?.find((m) => m.id === e.mailId)?.kind ?? e.kind;
    return state.pendingDecision?.eventId ?? e.kind;
  };
  const bigAsks = [];
  let lastStaged = -Infinity; // play time of the last staged standup
  let stagedUntil = -Infinity; // real time a staged standup finishes talking
  let stagedSeconds = 0;
  let playT = 0; // real seconds while the game is running (the renderer's play clock)
  const counts = { chat: 0, chatBot: 0, chatIn: 0, sayDropped: 0, says: 0, standupsStaged: 0, incidents: 0, launches: 0, launchPopups: 0, standups: 0 };

  const spotlight = { model: 'estimated presentation durations; excludes manual skips and camera travel', count: 0, skipped: 0, addedSeconds: 0, byKind: {} };
  const activeSpots = new Map(), stagedSpots = new Set();
  const growth = createGrowthMoments();
  growth.sync(state);
  function beginSpotlight(kind, key) {
    const spec = MOMENT_KINDS[kind];
    if (!spec?.spotlight || stagedSpots.has(key)) return;
    stagedSpots.add(key);
    spotlight.count++;
    spotlight.byKind[kind] = (spotlight.byKind[kind] ?? 0) + 1;
    if (speed >= 4) { spotlight.skipped++; return; }
    if (spotlights) activeSpots.set(key, spec.seconds);
    log('spotlight', kind);
  }
  const propKind = { envelope: 'letter', envelope_thick: 'letter', smoke_puff: 'fumes', rack_hot: 'fumes', pizza_boxes: 'pizza', pet_carrier: 'carrier', screens_red: 'screen', screens_skull: 'screen', visitor_chair: 'first_user_test' };
  function stageSpotlight(d, key) {
    const kind = d?.eventId ?? d?.kind;
    const mapped = propKind[d?.stage?.prop];
    if (mapped) beginSpotlight(kind === 'efficiency_consultants' ? kind : mapped, key);
  }
  // Updates started, the questions that reach the player and the ones the office settles.
  const upd = { started: [], offeredAfterWeeks: [], anyAfterWeeks: [], cardsOffered: 0, seconds: { 'up to 4': 0, '5 to 12': 0, '13 or more': 0 } };
  const eraSeconds = {};
  const choices = []; // { t, week, era }: a decision opened, or a letter or prompt put forward
  const settled = {}; // era id -> questions the office settled or that ran out unanswered
  const asked = {};   // era id -> questions that reached the player
  const eraId = () => state.era?.id ?? 'classic';
  const liveCount = () => state.products.filter((p) => !p.killed).length;
  const sizeOf = (n) => (n <= 4 ? 'up to 4' : n <= 12 ? '5 to 12' : '13 or more');
  const released = new Map(); // product id -> { week, seen } for its latest release
  const teams = new Map();    // product or project name -> the people last seen on it
  const updating = () => new Set(state.projects.filter((j) => j.kind === 'update').map((j) => j.id));
  function choiceMade() {
    if (choices.at(-1)?.t === t) return;
    choices.push({ t, week: state.week, era: eraId() });
    asked[eraId()] = (asked[eraId()] ?? 0) + 1;
  }
  // Starts an update as the interface's button does, staffed with whichever of `ids` are free.
  function startUpdate(productId, ids, by, pressesBefore, opens) {
    const res = dispatch(state, { type: 'startProject', kind: 'update', productId });
    if (!res.ok) return null;
    route(res.events, true);
    const job = state.projects.find((j) => j.kind === 'update' && j.productId === productId);
    let people = 0;
    for (const id of ids) {
      const p = state.staff.find((x) => x.id === id);
      if (!job || !p || p.assignment?.type === 'project') continue;
      if (dispatch(state, { type: 'assign', staffId: id, assignment: { type: 'project', targetId: job.id } }).ok) people++;
    }
    // The card staffs the same team by itself; from the product's page each person is two presses.
    const presses = pressesBefore + (by === 'card' ? 0 : 2 * people);
    upd.started.push({ week: state.week, by, products: liveCount(), presses, opens, people });
    return { presses, people };
  }
  // The product page offers "Update it" under a cause an update answers, such as "It feels old".
  // Reading a product's causes is costly, so it happens only for --updates or for a release still waiting on an offer.
  function followStale() {
    if (!updates && !releaseStats) return;
    for (const p of state.products) {
      if (p.killed) continue;
      const seen = released.get(p.id);
      if (!updates && (!seen || (seen.seenAny && seen.seenOld))) continue;
      const causes = productCauses(state, p.id).filter((c) => c.fix === 'update');
      if (!causes.length) continue;
      const old = causes.some((c) => c.key === 'age');
      const rel = released.get(p.id);
      if (rel && !rel.seenAny) { rel.seenAny = true; upd.anyAfterWeeks.push(state.week - rel.week); }
      if (rel && old && !rel.seenOld) { rel.seenOld = true; upd.offeredAfterWeeks.push(state.week - rel.week); }
      if (!(updates === 'all' || (updates === 'hints' && old)) || menu || state.projects.some((j) => j.productId === p.id)) continue;
      const idle = state.staff.filter((x) => x.mood !== 'away' && x.assignment?.type === 'idle' && ['engineer', 'designer'].includes(x.role)).slice(0, 2);
      // Open Products, press Update, close.
      const done = startUpdate(p.id, idle.map((x) => x.id), 'stale', 3, 1);
      if (!done) continue;
      const seconds = draw(HUMAN.menuBase) + done.presses * draw(HUMAN.menuPerAction);
      menu = { until: t + seconds, kind: 'menu' };
      log('menu', `update ${p.name}, ${r1(seconds)}s, update`);
    }
  }

  function trackThread(e, urgent) {
    const root = e.replyTo ? threadOf.get(e.replyTo) : e.id;
    if (root === undefined) return;
    threadOf.set(e.id, root);
    // Ordinary: nothing in it jumps the queue. Motto jokes are counted apart.
    if (!e.replyTo) threads.set(root, { kind: String(e.id).startsWith('motto-') ? 'motto' : urgent || importantChat(e) ? 'priority' : 'ordinary', lines: 1, shown: 0 });
    else threads.get(root).lines++;
  }

  // As in main.js: Yak chats wait in the Yak pacer unless they carry an open prompt or come from the player's own action.
  function route(events, direct = false) {
    if (!events?.length) return show(events);
    for (const e of events) {
      if (e.type === 'quietEvent' || e.type === 'askExpired') settled[eraId()] = (settled[eraId()] ?? 0) + 1;
      if (e.type === 'askPresented' || e.type === 'decision') choiceMade();
      if (e.type === 'launch') released.set(e.productId, { week: state.week });
      if (e.type !== 'askPresented') continue;
      clock.asked();
      // Cards, letters and prompts the clock puts forward, counted singly and as interruptions.
      presented++;
      if (playT - lastAskPlayT >= BACK_TO_BACK) {
        interruptions++;
        const name = askName(e);
        interruptedBy[name] = (interruptedBy[name] ?? 0) + 1;
      }
      lastAskPlayT = playT;
    }
    const urgentIds = new Set((state.chatPrompts ?? []).filter((p) => !p.resolved).map((p) => p.chatId));
    for (const e of events) if (e.type === 'chat') { counts.chatIn++; if (direct) urgentIds.add(e.id); }
    const urgent = yakPacer.enqueue(events, { urgentIds, state, gameTime: pacer.gameT });
    for (const e of urgent) urgentChats.add(e);
    for (const e of events) if (e.type === 'chat') trackThread(e, urgentChats.has(e));
    for (const e of events) if (e.type === 'chat' && importantChat(e) && !urgentChats.has(e)) { importantAt.set(e, yakT); importantIn++; }
    show(urgent);
    show(events.filter((e) => e.type !== 'chat'));
  }
  function show(events) {
    growth.sync(state);
    if (!events?.length) return;
    refreshPresent();
    for (const e of events) {
      if (e.type === 'decision') stageSpotlight(state.pendingDecision, `decision:${state.week}:${state.pendingDecision?.eventId}`);
      if (e.type === 'chatPrompt') stageSpotlight(state.chatPrompts.find((p) => p.id === e.promptId), `prompt:${e.promptId}`);
      // As the page does: a prompt on screen is marked shown, and a letter with a choice is read.
      if (e.type === 'chatPrompt' && B.pacing?.shownExpiry) dispatch(state, { type: 'promptShown', promptId: e.promptId });
      if (e.type === 'mail' && B.pacing?.shownExpiry && state.mail.find((m) => m.id === e.mailId)?.options?.length) dispatch(state, { type: 'readMail', mailId: e.mailId });
      if (e.type === 'decisionResolved' || e.type === 'chatPromptResolved') {
        const d = e.type === 'decisionResolved' ? e : { ...e, eventId: state.chatPrompts.find((p) => p.id === e.promptId)?.kind };
        if (d.eventId === 'printer_jam' && d.choice === 0) beginSpotlight('printer_jam', `printer:${state.week}`);
        if (d.eventId === 'open_plan_office' && d.choice === 0) beginSpotlight('open_plan_office', `hammer:${state.week}`);
      }
      if (e.type === 'incentive') beginSpotlight(e.reward, `reward:${state.week}:${e.staffId}:${e.reward}`);
      if (e.type === 'launch' || e.type === 'award' || (e.type === 'celebrate' && !e.staffId)) beginSpotlight('company_party', `party:${state.week}`);
      switch (e.type) {
        case 'toast': toast(e.text, e.tone, /ready to choose a career path/.test(e.text)); break;
        case 'hire': {
          const p = state.staff.find((x) => x.id === e.staffId);
          if (p) toast(`${p.name} joined the team!`, 'good');
          break;
        }
        case 'award': toast(e.text, 'good'); break;
        case 'officeUpgrade': milestone(STAGE_NAMES[e.stage] ?? `stage ${e.stage}`); toast('Moved into a bigger office!', 'good'); break;
        case 'incident': {
          counts.incidents++;
          const p = state.products.find((x) => x.id === e.productId);
          log('incident', `${e.kind}${p ? ` on ${p.name}` : ''}${e.caught ? ' (caught)' : ` SEV${6 - e.severity}`}`);
          toast(e.caught ? 'An overseer caught an incident!' : 'Incident', e.caught ? 'good' : 'bad');
          break;
        }
        case 'launch': {
          counts.launches++;
          const p = state.products.find((x) => x.id === e.productId);
          // As in the page: the sim says which launches get a card.
          const popup = e.card;
          if (quietNewLaunch(e, state)) clock.beat();
          if (p?.version === 1 && firsts.launch === null) { firsts.launch = t; milestone('first launch'); }
          log('launch', `${p?.name ?? e.productId} v${p?.version ?? '?'} score ${p ? r1(p.score) : '?'}${popup ? '' : ' (no popup)'}`);
          if (popup) launchQueue.push(e.productId);
          attention ??= 'launch';
          break;
        }
        case 'decision': {
          const d = state.pendingDecision;
          log('decision', d ? d.title : '(decision)');
          decisions.push(t);
          break;
        }
        case 'era': if (firsts.era[e.eraId] === undefined) milestone(`era ${e.eraId}`); firsts.era[e.eraId] ??= t; log('era', e.eraId); cards.push({ kind: 'era', seconds: draw(HUMAN.eraCard), text: e.eraId }); break;
        case 'unlock': attention ??= 'unlock'; if (firsts.unlock[e.key] === undefined) milestone(`+${e.key}`); firsts.unlock[e.key] ??= t; log('unlock', e.key);
          // As in the page: a card of its own only for a whole new system; an era's card lists its unlocks.
          if (PIP_SYSTEMS.has(e.key) && !events.some((x) => x.type === 'era')) cards.push({ kind: 'unlock', seconds: draw(HUMAN.unlockCard), text: e.key });
          break;
        case 'goal': firsts.goal[e.goalId] ??= t; log('goal', e.goalId); break;
        case 'chat': {
          counts.chat++;
          if (threadOf.has(e.id)) threads.get(threadOf.get(e.id)).shown++;
          if (!e.fromId) counts.chatBot++;
          log('chat', `#${e.channel} ${e.from}: ${e.text}`, { reply: !!e.replyTo, urgent: urgentChats.has(e) });
          if (importantAt.has(e)) { importantWait = Math.max(importantWait, yakT - importantAt.get(e)); importantAt.delete(e); importantShown++; }
          break;
        }
        case 'say': {
          if (e.dropped) { counts.sayDropped++; log('say-drop', `${e.staffId}: ${e.text}`); break; }
          counts.says++;
          log('say', `${e.staffId}${e.toId ? ` to ${e.toId}` : ''}: ${e.text}`, { reply: !!e.replyTo });
          if (e.text && present.has(e.staffId)) bubble(e.staffId, e.text, t, readSeconds(e.text, speed), 'say');
          break;
        }
        case 'standup': {
          counts.standups++;
          log('standup', `${e.mode}, ${e.lines.length} lines`);
          // The renderer stages an in-person standup at most once per standupStageGap of play; other
          // weeks get desk emotes and the shortest line as one bubble, silent while a staged one talks.
          const talking = t < stagedUntil;
          const staged = e.mode === 'daily' && speed < 4 && !talking && playT - lastStaged >= UI.standupStageGap;
          if (e.mode === 'daily' && !staged && speed < 4 && !talking) {
            const line = e.lines.filter((l) => l.text && present.has(l.staffId)).sort((a, b) => a.text.length - b.text.length)[0];
            if (line) bubble(line.staffId, line.text, t, readSeconds(line.text, speed), 'standup-desk');
          }
          if (staged && e.lines.some((l) => present.has(l.staffId))) {
            lastStaged = playT;
            counts.standupsStaged++;
            const k = speed >= 2 ? 2 : 1;
            let at = t + UI.standupGather + 0.2 / k;
            for (const l of e.lines.filter((x) => present.has(x.staffId)).slice(0, UI.standupMaxLines)) {
              const beat = l.text ? readSeconds(l.text, speed) : UI.standupSilentBeat / k;
              if (l.text) bubble(l.staffId, l.text, at, beat, 'standup');
              at += beat + UI.standupLineGap / k;
            }
            at += UI.standupNod / k;
            const n = e.lines.filter((x) => present.has(x.staffId)).length;
            at += Math.min(UI.standupLeaveGap, UI.standupLeaveMax / n) * (n - 1);
            stagedSeconds += at - t;
            stagedUntil = at;
          }
          break;
        }
        case 'gameOver': log('gameOver', state.gameOver ? `${state.gameOver.won ? 'won' : 'lost'}: ${state.gameOver.reason}` : ''); break;
        default: break;
      }
    }
  }

  const paused = { decision: 0, menu: 0, sessions: 0 };
  let lastEra = state.era?.id ?? null;

  while (t < limitSeconds && state.week < limitWeeks && !state.gameOver) {
    // The player: a decision first (the popup is on top), then cards, launch results, the week's menus.
    if (!menu && state.pendingDecision) {
      if (!reading) reading = { until: t + draw(HUMAN.decision) };
      else if (t >= reading.until) {
        attention ??= 'decision';
        const title = state.pendingDecision.title;
        if (sinkApi) {
          const out = [];
          bots.botDecide(bot, state, { onEvents: (ev) => out.push(...ev) });
          log('choice', title);
          route(out, true);
        } else {
          const choice = pickDecision(state, chooser);
          const res = dispatch(state, { type: 'resolveDecision', choice });
          log('choice', `${title}: ${state.pendingDecision ? '(still pending)' : `choice ${choice}`}`);
          route(res.events, true);
          if (!res.ok) for (let c = 0; c < 4 && state.pendingDecision; c++) route(dispatch(state, { type: 'resolveDecision', choice: c }).events, true);
        }
        reading = null;
      }
    } else if (!menu && !activeSpots.size && cards.length) {
      const c = cards.shift();
      menu = { until: t + c.seconds, kind: `${c.kind} card` };
    } else if (!menu && !activeSpots.size && launchQueue.length && clock.playSeconds - launchClosed >= (speed > 1 ? B.attention.launchGapFast : B.attention.launchGap)) {
      // As in the page: launch results wait the launch gap, and all that are waiting share one card.
      const onCard = launchQueue.splice(0);
      counts.launchPopups++;
      menu = { until: t + draw(HUMAN.launch), kind: 'launch', products: onCard };
      upd.cardsOffered += onCard.length;
    } else if (!menu && botDue && !state.pendingDecision && (player === 'eager' || attention || state.week >= nextSession)) {
      botDue = false;
      const why = player === 'eager' ? '' : attention ? `, ${attention}` : ', routine';
      if (player === 'batch') { nextSession = state.week + Math.round(draw(HUMAN.batchWeeks)); attention = null; }
      const before = fingerprint(state);
      const out = [];
      const had = updating();
      if (sinkApi) bots.botTurn(bot, state, { onEvents: (ev) => out.push(...ev) });
      else for (const a of bots.BOTS[bot](state) ?? []) dispatch(state, a);
      // The bot's own updates: the Update button, then its people.
      for (const id of updating()) {
        if (had.has(id)) continue;
        const people = state.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === id).length;
        upd.started.push({ week: state.week, by: 'bot', products: liveCount(), presses: 3 + 2 * people, opens: 1, people });
      }
      const { n, newStaff } = countActions(before, fingerprint(state));
      // Without the sink the bot's events are lost; hires are the ones the diff can recover.
      route(sinkApi ? out : newStaff.map((staffId) => ({ type: 'hire', staffId })), true);
      if (n > 0) {
        const seconds = draw(HUMAN.menuBase) + n * draw(HUMAN.menuPerAction);
        menu = { until: t + seconds, kind: 'menu' };
        log('menu', `${n} action${n === 1 ? '' : 's'}, ${r1(seconds)}s${why}`);
      }
    }
    if (menu && t >= menu.until) {
      if (menu.kind === 'launch') {
        launchClosed = clock.playSeconds;
        // "Start v2 with the same team", one press on the card itself.
        if (updates) for (const id of menu.products) startUpdate(id, teams.get(state.products.find((p) => p.id === id)?.name) ?? [], 'card', 1, 0);
      }
      menu = null;
    }

    // One frame of main.js.
    const menuPause = !!menu;
    const free = !menuPause && !state.pendingDecision && !state.gameOver;
    if (free && !activeSpots.size) {
      const g = growth.take(() => true);
      if (g) beginSpotlight(g.kind, `growth:${g.staffId}:${g.kind}`);
    }
    const held = activeSpots.size > 0;
    const running = free && !held;
    if (free && held) { spotlight.addedSeconds += frame; touch(); }
    if (!menuPause) for (const [key, left] of activeSpots) {
      if (left <= frame) activeSpots.delete(key); else activeSpots.set(key, left - frame);
    }
    if (menuPause || state.pendingDecision) touch();
    // The clock always runs; it is fed only while the game is on, and asks reach it only with the queue on.
    if (!state.gameOver) {
      const queued = !!B.pacing?.askQueue;
      const asks = queued ? (state.asks ?? []).filter((a) => a.expiresWeek == null || state.week < a.expiresWeek) : [];
      const aside = outsideClock(state.pendingDecision);
      const decision = !!state.pendingDecision && !aside;
      const out = clock.tick(frame, {
        aside,
        running, held, speed, asks: markPressing(state, asks), expiry: queued && !!B.pacing?.askExpiry,
        openExpiry: !!B.pacing?.shownExpiry,
        drought: B.pacing?.droughtRule ? { pending: !!state.droughtPending, queued } : null,
        shown: [
          ...state.chatPrompts.filter((p) => p.shownWeek != null && !p.resolved).map((p) => ({ kind: 'prompt', id: p.id })),
          ...(state.mail ?? []).filter((m) => m.shownWeek != null && m.options?.length && !m.resolved && !m.archived).map((m) => ({ kind: 'letter', id: m.id })),
        ],
        askOpen: decision || state.chatPrompts.some((p) => !p.resolved)
          || (state.mail ?? []).some((m) => m.options?.length && !m.resolved && !m.archived),
        decisionOpen: decision, savedAttack: state.flags?.lastAskAttackId ?? null,
        modal: decision || (!!menu && menu.kind !== 'menu'),
      });
      for (const x of out.expireOpen) route(dispatch(state, { type: 'expireOpen', kind: x.kind, id: x.id }).events);
      for (const askId of out.expire) route(dispatch(state, { type: 'expireAsk', askId }).events);
      if (out.present) {
        // Weeks each question that waits for its answer spent in the queue.
        const ask = state.asks.find((a) => a.id === out.present);
        if (ask && needsAnswer(ask)) bigAsks.push({ eventId: ask.ref.eventId, waitedWeeks: state.week - ask.week });
        route(dispatch(state, { type: 'presentAsk', askId: out.present }).events);
      }
      if (out.drought) route(dispatch(state, { type: 'drought' }).events);
    }
    if (running) {
      playT += frame;
      // Running play with no decision, letter or prompt open to answer.
      const open = !!state.pendingDecision || state.chatPrompts.some((p) => !p.resolved)
        || (state.mail ?? []).some((m) => m.options?.length && !m.resolved && !m.archived);
      if (open) unanswerable = 0;
      else if (unanswerable < 300 && unanswerable + frame >= 300) { unanswerable += frame; longUnasked++; }
      else unanswerable += frame;
    }
    if (menuPause) { paused.menu += frame; if (menu.kind === 'menu') paused.sessions += frame; }
    else if (state.pendingDecision) paused.decision += frame;
    upd.seconds[sizeOf(liveCount())] += frame;
    eraSeconds[eraId()] = (eraSeconds[eraId()] ?? 0) + frame;
    if (pacer.step(frame, { speed, running })) {
      for (const j of state.projects) {
        const crew = state.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === j.id).map((p) => p.id);
        if (crew.length) teams.set(j.name.replace(/ v\d+$/, ''), crew);
      }
      route(pacer.schedule(tick(state)));
      followStale();
      // main.js discards dropped events; pace.js presents dropped says to count them, and never shows a dropped chat.
      show(pacer.takeDropped().filter((e) => e.type !== 'chat').map((e) => ({ ...e, dropped: true })));
      botDue = true;
      if (state.cash < 0) attention ??= 'cash';
      if (state.era && state.era.id !== lastEra) {
        lastEra = state.era.id;
        if (firsts.era[lastEra] === undefined) milestone(`era ${lastEra}`);
        firsts.era[lastEra] ??= t;
      }
    }
    if (running) route(pacer.due());
    const yakRunning = !menuPause && !held && !state.gameOver;
    if (yakRunning) yakT += frame;
    show(yakPacer.step(frame, yakRunning, { gameTime: pacer.gameT, state }));
    t += frame;
  }

  touch();

  // Bubble density, sampled every 0.1 real seconds.
  let covered = 0, integral = 0, samples = 0;
  for (let x = 0; x < t; x += 0.1) {
    const n = onScreen(x).length;
    integral += n;
    if (n > 0) covered++;
    samples++;
  }
  const importantQueued = yakPacer.pending.filter((e) => importantAt.has(e));
  const minutesPlayed = t / 60;
  const gaps = decisions.slice(1).map((x, i) => x - decisions[i]).sort((a, b) => a - b);
  const popups = decisions.length + counts.launchPopups + timeline.filter((e) => e.kind === 'era' || e.kind === 'unlock').length;
  const perMin = (n) => r2(n / Math.max(1e-9, minutesPlayed));
  const toMin = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, r1(v / 60)]));

  const metrics = {
    seed, speed, bot, player, playerEvents: sinkApi ? 'all' : 'hires only', weekSeconds: weekSeconds / speed,
    minutesPerYear: r1((t / 60) / Math.max(1e-9, state.week / 52)),
    realMinutes: r1(minutesPlayed), weeks: state.week, gameOver: state.gameOver ? { won: state.gameOver.won, reason: state.gameOver.reason } : null,
    spotlight: { ...spotlight, addedSeconds: r1(spotlight.addedSeconds), addedMinutes: r2(spotlight.addedSeconds / 60) },
    pausedShare: { spotlight: r2(spotlight.addedSeconds / t), decision: r2(paused.decision / t), menu: r2(paused.menu / t), menuSessions: r2(paused.sessions / t) },
    menuSessions: sessionCount(timeline),
    popupsPerMinute: perMin(popups),
    bigAsks,
    // Rates are per minute of running play, not of all elapsed time.
    asks: {
      count: presented, interruptions, runningMinutes: r1(playT / 60),
      perMinute: r2(presented / Math.max(1e-9, playT / 60)), interruptionsPerMinute: r2(interruptions / Math.max(1e-9, playT / 60)),
      over300sWithNothingOpen: longUnasked, byKind: interruptedBy,
    },
    decisions: {
      count: decisions.length, perMinute: perMin(decisions.length),
      gapSeconds: gaps.length ? { min: r1(gaps[0]), p10: r1(pct(gaps, 0.1)), p25: r1(pct(gaps, 0.25)), median: r1(pct(gaps, 0.5)), p75: r1(pct(gaps, 0.75)), p90: r1(pct(gaps, 0.9)), max: r1(gaps.at(-1)), mean: r1(gaps.reduce((a, b) => a + b, 0) / gaps.length) } : null,
    },
    toasts: { shownPerMinute: perMin(toastStats.shown), heldPerMinute: perMin(toastStats.held), ...toastStats },
    chat: { linesPerMinute: perMin(counts.chat), lines: counts.chat, botLines: counts.chatBot, omitted: counts.chatIn - counts.chat - yakPacer.queued, queued: yakPacer.queued,
      important: { longestWaitSeconds: r1(Math.max(importantWait, ...importantQueued.map((e) => yakT - importantAt.get(e)))), queuedAtEnd: importantQueued.length, queued: importantIn, shown: importantShown },
      conversations: threadStats([...threads.values()]) },
    say: { linesPerMinute: perMin(counts.says), lines: counts.says, droppedStale: counts.sayDropped },
    standups: { count: counts.standups, staged: counts.standupsStaged, stagedShare: r2(stagedSeconds / Math.max(1e-9, t)), minutesBetweenStaged: counts.standupsStaged ? r1(minutesPlayed / counts.standupsStaged) : null },
    bubbles: {
      perMinute: perMin(bubbleStats.shown), meanOnScreen: r2(integral / Math.max(1, samples)), shareOfTimeAny: r2(covered / Math.max(1, samples)),
      maxConcurrent: bubbleStats.maxConcurrent, dropped: bubbleStats.dropped, overlaps: bubbleStats.overlaps.length,
      // On-screen time against each bubble's reading time.
      readRatio: bubbles.length ? r2(bubbles.reduce((a, b) => a + (b.end - b.start) / b.want, 0) / bubbles.length) : null,
      cutShort: bubbles.filter((b) => b.end - b.start < b.want - UI.bubbleFade).length,
    },
    launches: { count: counts.launches, popups: counts.launchPopups },
    incidents: counts.incidents,
    updates: updateStats(upd),
    choices: choiceStats(choices, asked, settled, eraSeconds, t),
    minutesTo: {
      firstLaunch: firsts.launch === null ? null : r1(firsts.launch / 60),
      era: toMin(firsts.era), goal: toMin(firsts.goal), unlock: toMin(firsts.unlock),
    },
    milestones,
    longestQuiet: { seconds: r1(dead.seconds), fromMinute: r1(dead.from / 60), week: dead.week, afterTenMinutes: r1(deadLater), over45s: quietOver45, over300s: quietOver300 },
  };
  return { metrics, timeline, overlaps: bubbleStats.overlaps, state };
}

function printSummary(m, overlaps) {
  const L = (k, v) => console.log(`${k.padEnd(28)}${v}`);
  console.log(`pacing: seed ${m.seed}, bot ${m.bot}, ${m.player} player, ${m.speed}x (${m.weekSeconds}s per week); player's own events: ${m.playerEvents}`);
  L('played', `${m.realMinutes} real min, ${m.weeks} weeks${m.gameOver ? `, game over (${m.gameOver.won ? 'won' : 'lost'}: ${m.gameOver.reason})` : ''}`);
  L('time paused', `decisions ${Math.round(m.pausedShare.decision * 100)}%, menus and popups ${Math.round(m.pausedShare.menu * 100)}% (menu sessions alone ${Math.round(m.pausedShare.menuSessions * 100)}%)`);
  L('spotlights (estimated)', `${m.spotlight.count} scenes, ${m.spotlight.skipped} skipped; ${m.spotlight.addedSeconds}s (${m.spotlight.addedMinutes} min) added outside cards and menus`);
  L('menu sessions (w/ changes)', Object.entries(m.menuSessions).map(([k, v]) => `${k} ${v}`).join('  '));
  L('real minutes per game year', m.minutesPerYear);
  L('longest quiet stretch', `${m.longestQuiet.seconds}s from minute ${m.longestQuiet.fromMinute} (week ${m.longestQuiet.week}); after minute 10: ${m.longestQuiet.afterTenMinutes}s; stretches over 45s: ${m.longestQuiet.over45s}, over 300s: ${m.longestQuiet.over300s}`);
  L('popups per minute', m.popupsPerMinute);
  L('decisions', `${m.decisions.count} (${m.decisions.perMinute}/min)`);
  L('asks put forward', `${m.asks.count} (${m.asks.perMinute}/min of ${m.asks.runningMinutes} running)`);
  L('interruptions', `${m.asks.interruptions} (${m.asks.interruptionsPerMinute}/min, asks back to back counted once)`);
  L('big questions (weeks waited)', m.bigAsks.length ? m.bigAsks.map((a) => `${a.eventId} ${a.waitedWeeks}`).join(', ') : 'none presented');
  L('  over 300s with none open', m.asks.over300sWithNothingOpen);
  if (m.decisions.gapSeconds) {
    const g = m.decisions.gapSeconds;
    L('  gap between (real s)', `min ${g.min}  p10 ${g.p10}  p25 ${g.p25}  median ${g.median}  p75 ${g.p75}  p90 ${g.p90}  max ${g.max}  mean ${g.mean}`);
  }
  L('toasts per minute', `${m.toasts.shownPerMinute} shown, ${m.toasts.heldPerMinute} held by the budget`);
  L('  shown by tone', Object.entries(m.toasts.byTone).map(([k, v]) => `${k} ${v}`).join('  '));
  L('Yak lines per minute', `${m.chat.linesPerMinute} (${m.chat.lines} lines, ${m.chat.botLines} from bots, ${m.chat.omitted} omitted by the Yak pacer)`);
  L('  important posts', `${m.chat.important.shown} of ${m.chat.important.queued} shown, longest wait ${m.chat.important.longestWaitSeconds}s, ${m.chat.important.queuedAtEnd} still queued at the end`);
  L('spoken lines per minute', `${m.say.linesPerMinute} (${m.say.lines} lines, ${m.say.droppedStale} dropped stale while the speaker talked)`);
  L('standups', `${m.standups.count} (${m.standups.staged} staged in person, one per ${m.standups.minutesBetweenStaged ?? '-'} min, ${Math.round(m.standups.stagedShare * 100)}% of real time)`);
  L('speech bubbles', `${m.bubbles.perMinute}/min, mean ${m.bubbles.meanOnScreen} on screen, any up ${Math.round(m.bubbles.shareOfTimeAny * 100)}% of the time, max ${m.bubbles.maxConcurrent}`);
  L('  shown vs reading time', m.bubbles.readRatio === null ? 'no bubbles' : `${Math.round(m.bubbles.readRatio * 100)}% on average; ${m.bubbles.cutShort} cut short of readSeconds`);
  L('  dropped at the cap', m.bubbles.dropped);
  L('  same-speaker overlaps', m.bubbles.overlaps);
  for (const o of overlaps.slice(0, 5)) console.log(`    ${mmss(o.t)} w${o.week} ${o.source} ${o.who} cut the last bubble ${o.cutShort}s short: ${o.text.slice(0, 60)}`);
  L('launches and updates', `${m.launches.count} (${m.launches.popups} popups), incidents ${m.incidents}`);
  const u = m.updates, old = u.feelsOldAfterWeeks;
  L('updates started', `${u.started} (${u.by.card} from the launch card, ${u.by.stale} from "It feels old", ${u.by.bot} by the bot); ${u.cardsOffered} launch cards offered one`);
  L('  "It feels old" after', old ? `${old.median} weeks, median of ${old.releases} releases (soonest ${old.min})` : 'never');
  const any = u.updateItAfterWeeks;
  L('  any "Update it" after', any ? `${any.median} weeks, median of ${any.releases} releases (soonest ${any.min})` : 'never');
  for (const [size, x] of Object.entries(u.bySize)) if (x.minutes) L(`  ${size} products`, `${x.minutes} min: ${x.updates} updates, ${x.perHour}/h, ${x.opensPerHour} menu openings/h, ${x.pressesPerHour} presses/h`);
  for (const [era, x] of Object.entries(m.choices.byEra)) L(`questions, ${era}`, `${x.minutes} min: ${x.asked} reached the player (${x.askedPerHour}/h), ${x.settled} settled without them (${x.settledPerHour}/h)`);
  L('longest with no question', m.choices.longestGaps.map((g) => `${g.seconds}s from week ${g.fromWeek} (${g.era})`).join(', '));
  L('milestones (real min)', milestoneLine(m));
  L('minutes to first launch', m.minutesTo.firstLaunch ?? 'never');
  for (const kind of ['era', 'unlock', 'goal']) {
    const e = Object.entries(m.minutesTo[kind]);
    L(`minutes to each ${kind}`, e.length ? e.map(([k, v]) => `${k} ${v}`).join(', ') : 'none presented');
  }
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  await guardCrash('pace');
  const a = parseArgs(process.argv.slice(2));
  if (a.browser) {
    const { runBrowserPacing } = await import('./pace-browser.js');
    await runBrowserPacing(a);
  } else {
  if (a.demands || a.sessions) throw new Error('pace: --demands and --sessions need --browser');
  const num = (k) => (a[k] === undefined || a[k] === true ? null : Number(a[k]));
  const players = a.player === 'both' ? ['batch', 'eager'] : [typeof a.player === 'string' ? a.player : 'batch'];
  const runs = players.map((player) => simulatePacing({
    spotlights: !a['no-spotlights'], seed: num('seed') ?? 1, speed: num('speed') ?? 1, bot: typeof a.bot === 'string' ? a.bot : 'sensible', player,
    minutes: num('minutes'), weeks: num('weeks'), frame: num('frame') ?? 1 / 30, weekSeconds: num('week-seconds') ?? WEEK_SECONDS,
    updates: a.updates ?? false, releaseStats: true,
  }));
  if (a.check) {
    let failed = false;
    for (const { metrics: m } of runs) {
      console.log(`${m.bot} ${m.player} ${m.speed}x seed ${m.seed}: ${milestoneLine(m)}`);
      for (const c of checkTargets(m)) {
        failed ||= !c.ok;
        console.log(`  ${c.info ? 'info' : c.ok ? 'ok  ' : 'MISS'} ${c.target}: ${c.got ?? 'never'}`);
      }
    }
    if (runs[0].metrics.speed !== 1) console.log('note: the real-time targets are for 1x');
    process.exitCode = failed ? 1 : 0;
  } else if (a.json) {
    const out = runs.map((res) => ({ metrics: res.metrics, overlaps: res.overlaps, ...(a.timeline ? { timeline: res.timeline } : {}) }));
    console.log(JSON.stringify(out.length === 1 ? out[0] : out, null, 2));
  } else if (a.milestones) {
    for (const { metrics: m } of runs) console.log(`${m.bot} ${m.player} ${m.speed}x seed ${m.seed} (${m.realMinutes} min, ${m.weeks} wk): ${milestoneLine(m)}`);
  } else {
    runs.forEach((res, i) => {
      if (i) console.log('');
      if (a.timeline) {
        for (const e of res.timeline) console.log(`${mmss(e.t)}  w${String(e.week).padStart(3)}  ${e.kind.padEnd(10)} ${e.text}`);
        console.log('');
      }
      printSummary(res.metrics, res.overlaps);
    });
  }
  }
}
