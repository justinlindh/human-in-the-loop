// localStorage persistence for the sim state. storage defaults to globalThis.localStorage;
// tests pass any object with getItem/setItem/removeItem.
import { SAVE_VERSION, noTraining } from '../sim/state.js';
import { calendarDate } from '../sim/util.js';
import { EVENTS } from '../data/events.js';
import { RETIRED_BOXED_EVENTS } from '../data/preinternet.js';
import { foundingPacks } from '../data/packs.js';
import { MODELS } from '../data/models.js';
import { INCUMBENTS } from '../data/incumbents.js';
import { GOALS } from '../data/goals.js';
import { assignSeats } from '../sim/office.js';
import { defaultAssignment, mentorProblem, voiceFor } from '../sim/staff.js';
import { ensureRecord } from '../sim/record.js';
import { tasteFor } from '../sim/radio.js';
import { needsAnswer } from '../sim/asks.js';
import { waitsUntilSeen } from '../sim/first-asks.js';
import { resumeFirstTest } from '../sim/first-test.js';
import { B } from '../sim/balance.js';
import { tick } from '../sim/tick.js';
import { MENUS } from '../sim/menus.js';
import { addMillionGoal } from '../sim/goals.js';
import { testTitle } from '../sim/purpose.js';
import { addTrainingFields, bigTrainingOn } from '../sim/learning.js';
import { fallingOn } from '../sim/fade.js';
import { addFallingFields } from '../sim/falling.js';
import { addLeadFields, leadsOn } from '../sim/squads.js';
import { bigOf, bigOn } from '../sim/big-questions.js';
import { bringBigQuestions } from '../sim/big-saves.js';

export const SAVE_KEY = 'hitl.save.v1';

const REQUIRED_KEYS = [
  'version', 'seed', 'rng', 'companyName', 'week', 'nextId', 'cash', 'brand', 'institutionalKnowledge', 'comprehensionDebt',
  'officeStage', 'staff', 'candidates', 'candidatesWeek', 'projects', 'products', 'automation', 'policies', 'campaigns',
  'security', 'ops', 'market', 'models', 'discoveredCombos', 'outage', 'incidentLog', 'lowCashWeeks', 'pendingDecision',
  'flags', 'stats', 'history', 'gameOver', 'era', 'eraSchedule', 'unlocks', 'goals', 'office', 'founding',
];

const STATE_DEFAULTS = () => ({ training: noTraining(), comboIdeas: {}, droughtPending: false, research: { done: [] }, modifiers: [], scheduled: [], chatLog: [], chatPrompts: [], mail: [], asks: [], firstAsksSeen: [], asksSeen: [], officeLog: [], leftBehind: [], needsLeft: {}, radio: { on: false, station: null }, advisors: { dismissed: {}, pushed: {}, lastPushWeek: null, noticed: {} }, lockdown: null, workPolicy: null, squads: [], pets: [], rival: null, purpose: null,
  debtFlow: { work: 0, automation: 0, products: 0, lowKnowledge: 0, seniors: 0, maintenance: 0, reviews: 0, oneOff: 0, net: 0 } });
const STAFF_DEFAULTS = () => ({ path: null, pathPending: false, legend: false, record: { mentorWeeks: 0, catches: 0, hardProblemWeeks: 0 }, remote: false, call: null, strain: 0, growth: [], trainedWeek: null, training: null, menteeId: null });

const store = (storage) => storage ?? globalThis.localStorage;

// Save slots: each company saves to its own slot (its id lives in state.flags.saveSlot). An index keeps
// the slots' metadata for the title screen and remembers the last slot written. SAVE_KEY is the single
// save older builds wrote; it still loads when there are no slots.
export const INDEX_KEY = 'hitl.saves.v2';
export const MAX_SLOTS = 6;
const slotKey = (id) => `hitl.save.v2.${id}`;

function readIndex(storage) {
  try {
    const idx = JSON.parse(store(storage).getItem(INDEX_KEY) ?? 'null');
    return idx && typeof idx === 'object' && idx.slots && typeof idx.slots === 'object' ? idx : { last: null, slots: {} };
  } catch {
    return { last: null, slots: {} };
  }
}

const writeIndex = (storage, idx) => store(storage).setItem(INDEX_KEY, JSON.stringify(idx));

// What the title screen shows for a save.
export function saveMeta(state, id) {
  return {
    id, companyName: state.companyName, logoColor: state.founding?.logoColor ?? null, week: state.week,
    year: calendarDate(state).year, eraId: state.era?.id ?? 'classic', over: !!state.gameOver, savedAt: Date.now(), version: state.version,
  };
}

// A free slot id, or null when all are taken.
function freeSlot(idx) {
  for (let i = 1; i <= MAX_SLOTS; i++) if (!idx.slots[`s${i}`]) return `s${i}`;
  return null;
}

// A free slot id, or the oldest slot when all are taken.
const allocate = (idx) => freeSlot(idx) ?? Object.values(idx.slots).sort((a, b) => a.savedAt - b.savedAt)[0].id;

export function saveGame(state, storage, id = state.flags?.saveSlot) {
  try {
    const idx = readIndex(storage);
    const slot = id ?? allocate(idx);
    if (state.flags) state.flags.saveSlot = slot;
    store(storage).setItem(slotKey(slot), JSON.stringify(state));
    idx.slots[slot] = saveMeta(state, slot);
    idx.last = slot;
    writeIndex(storage, idx);
    return true;
  } catch {
    return false;
  }
}

// Every save slot's metadata, most recently saved first.
export function listSaves(storage) {
  return Object.values(readIndex(storage).slots).sort((a, b) => b.savedAt - a.savedAt);
}

export function hasSave(storage) {
  try {
    return listSaves(storage).length > 0 || store(storage).getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

export function deleteSave(storage, id) {
  try {
    const idx = readIndex(storage);
    store(storage).removeItem(slotKey(id));
    delete idx.slots[id];
    if (idx.last === id) idx.last = listSaves(storage).find((m) => m.id !== id)?.id ?? null;
    writeIndex(storage, idx);
  } catch {
    // Nothing to delete if storage is unavailable.
  }
}

// Removes a slot (by default the last one written) and the old single save.
export function clearSave(storage, id = readIndex(storage).last) {
  try {
    if (id) deleteSave(storage, id);
    store(storage).removeItem(SAVE_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arrayOfObjects = (v) => Array.isArray(v) && v.every(isObj);

function wellFormed(state) {
  const lists = ['staff', 'candidates', 'projects', 'products', 'campaigns', 'incidentLog', 'history'];
  if (!lists.every((k) => arrayOfObjects(state[k]))) return false;
  if (!isObj(state.office) || !arrayOfObjects(state.office.placed)) return false;
  if (['modifiers', 'scheduled', 'chatLog', 'chatPrompts', 'mail', 'officeLog', 'leftBehind'].some((k) => k in state && !arrayOfObjects(state[k]))) return false;
  if (![...state.staff, ...state.candidates].every((p) => isObj(p.assignment) && isObj(p.skills) && Array.isArray(p.traits))) return false;
  return ['rng', 'automation', 'market', 'models', 'stats', 'flags', 'ops', 'security', 'policies', 'era', 'eraSchedule', 'unlocks', 'goals'].every((k) => isObj(state[k]));
}

// Fills fields added after a save was written, so older saves of the same version keep loading.
function normalize(state) {
  for (const [k, v] of Object.entries(STATE_DEFAULTS())) if (!(k in state)) state[k] = v;
  // A save where people still have a speed is from before a company's size cost it anything: it grows into that from now.
  if ([...state.staff, ...state.candidates].some((p) => 'speed' in p)) state.flags.sizeEaseWeek ??= state.week;
  for (const list of [state.staff, state.candidates]) {
    for (const p of list) for (const [k, v] of Object.entries(STAFF_DEFAULTS())) if (!(k in p)) p[k] = v;
    for (const p of list) p.voice ??= voiceFor(p);
    for (const p of list) ensureRecord(p);
    // Older saves held a second tiredness meter that nothing reads; Energy comes from strain alone.
    for (const p of list) delete p.stamina;
    // Speed and know-how were numbers of their own; both come from the level.
    for (const p of list) { delete p.speed; delete p.knowledge; }
  }
  // Mentoring was a job, which someone away could be due to come back to. The mentor keeps their junior and goes to
  // their role's usual job.
  for (const p of state.staff) {
    const waiting = state.flags[`returnTo_${p.id}`];
    const old = [p.assignment, waiting].find((a) => a?.type === 'mentor');
    if (!old) continue;
    if (!mentorProblem(state, { ...p, mood: 'ok' }, old.targetId)) p.menteeId = old.targetId;
    if (p.assignment === old) p.assignment = defaultAssignment(p);
    else delete state.flags[`returnTo_${p.id}`];
  }
  if (B.boombox.enabled) for (const p of state.staff) p.taste ??= tasteFor(state, p.id);
  if (bigTrainingOn()) addTrainingFields(state);
  // Launch credit used to live in flags.shippedBy; it now lives on each person's record.
  if (state.flags.shippedBy) {
    for (const p of state.staff) p.record.launches = Math.max(p.record.launches, state.flags.shippedBy[p.id] ?? 0);
    delete state.flags.shippedBy;
  }
  // The job someone away comes back to was once only a project's id, and leave booked behind a workshop had its
  // own name for remembering it.
  for (const [k, v] of Object.entries(state.flags)) if (k.startsWith('returnTo_') && typeof v === 'string') state.flags[k] = { type: 'project', targetId: v };
  for (const leave of Object.values(state.flags.leaveBooked ?? {})) {
    leave.backToJob ??= !!leave.backToProject;
    delete leave.backToProject;
  }
  for (const j of state.projects) if (!('researchId' in j)) j.researchId = null;
  for (const j of state.projects) j.agentEffort ??= 0;
  for (const x of [...state.projects, ...state.products]) x.userTest ??= null;
  // A product saved before review bases were kept is measured from its score.
  for (const p of state.products) p.reviewBase ??= p.score;
  for (const p of state.products) { p.causeOrder ??= []; p.releaseFreshness ??= null; p.scoreReason ??= null; p.scoreParts ??= null; }
  for (const p of state.products) p.launchNote ??= false;
  // A product the company built starts its record of releases with what it has now; a bought one has none yet.
  for (const p of state.products) if (!('release' in p)) p.release = p.reviews?.length || p.scoreReason ? { week: null, version: p.version, score: p.score, stats: { ...p.stats }, before: null } : null;
  // Whoever a product is for is picked at its next release when nobody was asked.
  for (const x of [...state.projects, ...state.products]) x.audience ??= null;
  for (const j of state.projects) j.audienceCost ??= null;
  for (const p of state.products) p.audienceFit ??= null;
  for (const c of state.campaigns) { c.audience ??= null; c.name ??= null; c.strength ??= null; }
  // Without a record of the categories launched in, they are those of every product but the ones from before a takeover
  // and the ones bought with a company, which have no reviews and no reason for their score.
  const launched = (p) => (p.reviews?.length || p.scoreReason) && p.launchedWeek > (state.founding?.takeoverWeek ?? -1);
  state.flags.launchedIn ??= Object.fromEntries(state.products.filter(launched).map((p) => [p.category, true]));
  // A company saved before menus arrived one by one has them all, and shows no tips.
  if (!('tipsSeen' in state)) {
    state.tipsSeen = null;
    for (const menu of MENUS) state.unlocks[menu] = 0;
  }
  // Without a record of what shipped when, a product counts from its launch, and one that has had a new version
  // counts from now, since nothing says how long ago that was.
  state.flags.releasedWeek ??= Object.fromEntries(state.products.map((p) => [p.id, p.version > 1 ? state.week : p.launchedWeek]));
  // Installed copies include the launch release even when no patch has been mailed.
  for (const p of state.products) if (p.boxed) p.boxed.patchedVersion = Math.max(1, p.boxed.patchedVersion ?? 1);
  // Per-id maps gain an entry for every id the data knows, so lookups by id never miss.
  for (const m of Object.values(MODELS)) {
    state.models[m.id] ??= { version: 1, capability: m.capability, costMult: 1, available: false, deprecated: false };
  }
  for (const i of INCUMBENTS) state.market.categories[i.category] ??= { incumbentStrength: i.strength, clones: 0 };
  addMillionGoal(state);
  for (const g of GOALS) if ((!g.startEras || g.startEras.includes(state.founding?.startEra)) && (!g.requiredChapter || state.founding?.earlyChapters?.some((c) => c.id === g.requiredChapter))) state.goals[g.id] ??= { done: false, week: null };
  state.market.forSale ??= [];
  for (const sq of state.squads) { sq.crewIds ??= []; sq.postedWeek ??= sq.formedWeek; }
  for (const x of [...state.chatPrompts, ...state.mail]) x.shownWeek ??= null;
  // A card or prompt saved before decisions had sizes: an ordinary one that asks for no second press.
  for (const p of state.chatPrompts) p.size ??= null;
  if (state.pendingDecision) {
    state.pendingDecision.size ??= 'ordinary';
    for (const c of state.pendingDecision.choices ?? []) c.agree ??= false;
  }
  // Boxed launches and sell-outs raise no cards: a saved one is dropped, and the sell-out clock starts afresh.
  state.asks = state.asks.filter((a) => !RETIRED_BOXED_EVENTS.includes(a.ref?.eventId));
  for (const a of state.asks) { a.attackId ??= null; a.rush ??= false; if (needsAnswer(a) || waitsUntilSeen(state, EVENTS[a.ref?.eventId])) a.expiresWeek = null; }
  resumeFirstTest(state);
  // Someone always watches a NOC whose choice came up: people, unless the player handed it over or is still to be asked.
  const nocWaits = bigOf(EVENTS.noc_bet) && state.asks.some((a) => a.ref?.eventId === 'noc_bet');
  if (state.flags.nocBetAsked && !state.ops.noc && state.pendingDecision?.eventId !== 'noc_bet' && !nocWaits) {
    Object.assign(state.ops, { noc: 'humans', nocSince: null });
    state.asks = state.asks.filter((a) => a.ref?.eventId !== 'noc_bet');
  }
  // A waiting question whose event is a notice plays as one at the next tick, unless it is one for the player.
  const notices = state.asks.filter((a) => EVENTS[a.ref?.eventId]?.quiet === 'notice' && !bigOf(EVENTS[a.ref.eventId]));
  state.asks = state.asks.filter((a) => !notices.includes(a));
  for (const a of notices) state.scheduled.push({ id: `sch_${a.id}`, week: state.week, kind: 'event', payload: { eventId: a.ref.eventId, subjectId: a.ref.subjectId } });
  state.scheduled = state.scheduled.filter((x) => !RETIRED_BOXED_EVENTS.includes(x.payload?.eventId));
  if (RETIRED_BOXED_EVENTS.includes(state.pendingDecision?.eventId)) state.pendingDecision = null;
  for (const p of state.products) if (p.boxed) { p.boxed.soldOutWeek ??= null; p.boxed.unmet ??= 0; delete p.boxed.soldOutAsked; }
  // A Purpose test can hold an event's title with its {placeholders} still in it.
  for (const t of state.purpose?.tests ?? []) if (t.text?.includes('{')) t.text = testTitle(state, t.text);
  state.office.expansion ??= 0;
  state.office.props ??= [];
  // A company keeps the packs it was founded with; one saved before packs existed has the base packs.
  if (state.founding) state.founding.packs = foundingPacks(state.founding.packs);
  // The coffee corner became the water cooler, in the same spot.
  for (const p of state.office.placed) if (p.itemId === 'coffee_corner') p.itemId = 'water_cooler';
  state.fame ??= 0;
  state.ops.noc ??= null;
  state.ops.nocSince ??= null;
  state.robot ??= null;
  if (state.outage) {
    state.outage.misread ??= false;
    state.outage.responderIds ??= [];
    state.outage.etaWeeks ??= null;
    state.outage.cost ??= { cash: 0, brand: 0, customers: 0 };
    state.outage.cause ??= '';
  }
  // Saves from before sticky seats: seat everyone in staff order, at the desks they had.
  if (state.staff.some((p) => !('deskId' in p))) {
    for (const p of state.staff) p.deskId = null;
    assignSeats(state, { inOrder: true });
  }
  if (fallingOn()) addFallingFields(state);
  if (leadsOn()) addLeadFields(state);
  if (bigOn()) bringBigQuestions(state);
  return state;
}

function readRaw(storage, id) {
  try {
    return store(storage).getItem(id ? slotKey(id) : SAVE_KEY);
  } catch {
    return null;
  }
}

// The raw text of a slot (by default the last one written), even one that no longer loads, for export.
export function exportSave(storage, id = readIndex(storage).last) {
  return readRaw(storage, id);
}

// A trial week on a copy: a save written by an older build of the same version can still hold state this
// build cannot run.
function runs(raw) {
  try {
    const copy = normalize(JSON.parse(raw));
    copy.pendingDecision = null;
    copy.gameOver = null;
    tick(copy);
    return true;
  } catch {
    return false;
  }
}

// Loads a slot (by default the last one written, else the old single save). A successful result carries id.
// A save from another build fails with stale: true (and its version); the slot is kept, so exportSave still
// reads it.
export function loadGame(storage, id = readIndex(storage).last) {
  const raw = readRaw(storage, id);
  if (raw === null || raw === undefined) return { ok: false, reason: 'No save found' };
  const res = check(raw, 'Save is corrupted');
  if (!res.ok) return res.trial ? { ...withoutTrial(res), id: id ?? null } : res;
  const { state } = res;
  if (state.pendingDecision && !EVENTS[state.pendingDecision.eventId]) {
    state.pendingDecision = null;
    return { ok: true, id: id ?? null, state, notice: 'A decision from this save no longer exists and was skipped.' };
  }
  return { ok: true, id: id ?? null, state };
}

const withoutTrial = ({ trial, ...rest }) => rest;

// Parses and checks a save's text: the version, the required keys, the shape, and a trial week. A result
// that failed only the trial week carries trial: true. notJson is the reason given for text that is not a
// JSON object.
function check(raw, notJson) {
  let state;
  try {
    state = JSON.parse(raw);
  } catch {
    return { ok: false, reason: notJson };
  }
  if (!isObj(state)) return { ok: false, reason: notJson };
  if ('version' in state && state.version !== SAVE_VERSION) {
    const older = !(state.version > SAVE_VERSION);
    return { ok: false, reason: older ? 'Save is from an older build' : 'Save is from a newer build', stale: true, version: state.version };
  }
  if (REQUIRED_KEYS.some((k) => !(k in state)) || !wellFormed(state)) return { ok: false, reason: 'Save is corrupted' };
  try {
    normalize(state);
  } catch {
    return { ok: false, reason: 'Save is corrupted' };
  }
  if (!state.gameOver && !runs(raw)) return { ok: false, reason: 'Save is from an older build', stale: true, version: state.version, trial: true };
  return { ok: true, state };
}

// Imports a save file's text into a free slot, or into replaceId when given. It checks the text as loadGame
// does, never overwrites a slot it was not told to, and leaves the index's last slot alone.
export function importSave(storage, text, { replaceId = null } = {}) {
  const res = check(text, 'Not a save file');
  if (!res.ok) return withoutTrial(res);
  try {
    const idx = readIndex(storage);
    let id = replaceId;
    if (id !== null) {
      const n = Number(/^s(\d+)$/.exec(id)?.[1]);
      if (!idx.slots[id] && !(n >= 1 && n <= MAX_SLOTS)) return { ok: false, reason: 'No such save slot' };
    } else {
      id = freeSlot(idx);
      if (!id) return { ok: false, reason: 'All save slots are full', full: true };
    }
    const saved = JSON.parse(text);
    saved.flags.saveSlot = id;
    res.state.flags.saveSlot = id;
    store(storage).setItem(slotKey(id), JSON.stringify(saved));
    idx.slots[id] = saveMeta(res.state, id);
    writeIndex(storage, idx);
    return { ok: true, id, meta: idx.slots[id] };
  } catch {
    return { ok: false, reason: 'Could not write the save' };
  }
}
