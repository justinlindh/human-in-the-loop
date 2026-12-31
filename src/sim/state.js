import { B } from './balance.js';
import { createRng } from './rng.js';
import { START_YEAR, newId } from './util.js';
import { generateStaff, refreshCandidates } from './staff.js';
import { CATEGORIES } from '../data/categories.js';
import { ANGLES } from '../data/angles.js';
import { MODELS } from '../data/models.js';
import { INCUMBENTS } from '../data/incumbents.js';
import { TRENDS } from '../data/trends.js';
import { GOALS } from '../data/goals.js';
import { ARCHETYPES, DEFAULT_FOUNDERS } from '../data/founders.js';
import { FUNDING } from '../data/funding.js';
import { rollEraSchedule } from './eras.js';
import { FACING_ROTS, findSpot, assignSeats } from './office.js';
import { applyEraStart } from './era-start.js';
import { startEraId } from '../data/era-modes.js';
import { buildTakeover } from './takeover.js';
import { takeFunding } from './funding.js';
import { tasteFor } from './radio.js';
import { holdClock } from './clock.js';
import { addTrainingFields, bigTrainingOn } from './learning.js';
import { addLeadFields, leadsOn } from './squads.js';
import { addBigFields, bigOn } from './big-questions.js';
import { foundingPacks } from '../data/packs.js';

export const FUNCTIONS = ['engineering', 'support', 'sales', 'marketing', 'qa', 'ops'];
// state.robot from the week an office robot is placed.
export const newRobot = () => ({ status: 'ok', cause: null, since: null, breakdowns: 0, sabotages: 0, calmUntil: null, googly: false });
export const SAVE_VERSION = 2;

// What the company remembers about training: conference and course returns since the last breakthrough, the weeks
// of the last breakthrough and the last product idea, and how often each program has landed.
export const noTraining = () => ({ sinceBreakthrough: 0, lastBreakthroughWeek: null, lastIdeaWeek: null, landed: {} });

// The two founders asked for, or the default pair when the request is missing or invalid.
function founderPair(founders) {
  const ok = Array.isArray(founders) && founders.length === 2 && founders[0] !== founders[1] && founders.every((id) => ARCHETYPES[id]);
  return ok ? [...founders] : [...DEFAULT_FOUNDERS];
}

export function createGame({ seed = 1, companyName = 'Loopworks', logoColor = '#ffb020', tagline = '', founders, funding = 'bootstrapped', startEra = 'classic', startMode = 'garage', packs, clock = null } = {}) {
  const opts = { seed, companyName, logoColor, tagline, founders, funding, startEra, packs };
  // A company taken over was funded long ago, so it never asks.
  const state = startMode === 'takeover' ? buildTakeover({ ...opts, funding: funding === 'ask' ? 'bootstrapped' : funding }) : buildGarage(opts);
  // Tastes are set here rather than on the first tick, so a week-0 save reloads equal to the game it saved.
  if (B.boombox.enabled) for (const p of state.staff) p.taste ??= tasteFor(state, p.id);
  if (bigTrainingOn()) addTrainingFields(state);
  if (leadsOn()) addLeadFields(state);
  if (bigOn()) addBigFields(state);
  // A company taken over has been running for years, so its clock never waits.
  if (clock === 'firstProduct' && startMode !== 'takeover') holdClock(state);
  return state;
}

function buildGarage({ seed, companyName, logoColor, tagline, founders, funding, startEra, packs }) {
  const pair = founderPair(founders);
  const state = {
    version: SAVE_VERSION, seed, rng: createRng(seed), companyName, week: 0, nextId: 1,
    cash: B.funding.bootstrapped.cash, brand: B.startBrand, institutionalKnowledge: 60, comprehensionDebt: 0,
    debtFlow: { work: 0, automation: 0, products: 0, lowKnowledge: 0, seniors: 0, maintenance: 0, reviews: 0, oneOff: 0, net: 0 },
    officeStage: 0,
    staff: [], candidates: [], candidatesWeek: 0,
    projects: [], products: [],
    automation: Object.fromEntries(FUNCTIONS.map((fn) => [fn, { level: 0, model: 'chatgbt' }])),
    policies: {},
    campaigns: [],
    security: { auditBoost: 0, tooling: false },
    ops: { supportShortfall: 0, maintenanceShortfall: 0, maintenanceCapacity: 0, oversightRequired: 0, oversightProvided: 0, noc: null, nocSince: null },
    robot: null,
    radio: { on: false, station: null },
    market: {
      categories: Object.fromEntries(INCUMBENTS.map((i) => [i.category, { incumbentStrength: i.strength, clones: 0 }])),
      trend: 'steady', trendWeeksLeft: TRENDS.steady.weeks,
      unlockedCategories: Object.values(CATEGORIES).filter((c) => c.unlockYear <= START_YEAR).map((c) => c.id),
      unlockedAngles: Object.values(ANGLES).filter((a) => a.era === 'classic').map((a) => a.id),
      forSale: [],
    },
    models: Object.fromEntries(Object.values(MODELS).map((m) => [m.id, {
      version: 1, capability: m.capability, costMult: 1, available: false, deprecated: false,
    }])),
    era: { id: 'classic', since: 0 },
    eraSchedule: {},
    unlocks: {},
    goals: Object.fromEntries(GOALS.filter((g) => !g.startEras || g.startEras.includes(startEraId(startEra))).map((g) => [g.id, { done: false, week: null }])),
    office: { stage: 0, placed: [], expansion: 0, props: [] },
    fame: 0,
    lockdown: null, workPolicy: null, squads: [], pets: [], rival: null, purpose: null,
    founding: { founders: pair, funding: null, logoColor: String(logoColor), tagline: String(tagline).slice(0, 80), packs: foundingPacks(packs) },
    research: { done: [] },
    modifiers: [],
    scheduled: [],
    chatLog: [],
    chatPrompts: [],
    mail: [],
    asks: [],
    firstAsksSeen: [],
    asksSeen: [],
    officeLog: [],
    leftBehind: [],
    needsLeft: {},
    tipsSeen: {},
    advisors: { dismissed: {}, pushed: {}, lastPushWeek: null, noticed: {} },
    discoveredCombos: {},
    comboIdeas: {},
    training: noTraining(),
    outage: null,
    incidentLog: [],
    lowCashWeeks: 0,
    pendingDecision: null,
    droughtPending: false,
    flags: { releasedWeek: {}, launchedIn: {} },
    stats: { hires: 0, juniorsHired: 0, resignations: 0, incidents: 0, caught: 0, breaches: 0, launches: 0, awards: 0, peakMrr: 0 },
    history: [],
    gameOver: null,
  };
  // A side stream keeps era timing independent of the people and events drawn by the main stream.
  state.eraSchedule = rollEraSchedule(createRng(seed * 7919 + 13), B.eraJitterWeeks);
  applyEraStart(state, startEra);
  // Classic's own office dates and prices, and its exit bar (see officeStage and exitMrr). A save without this keeps
  // the shared ones it was played with.
  if (!state.founding.startEra) state.founding.earlyOffices = true;
  for (const id of pair) {
    const arch = ARCHETYPES[id];
    let p = generateStaff(state, { role: arch.role, seniority: arch.seniority });
    const taken = state.staff.map((f) => f.name.split(' ')[0]);
    while (taken.includes(p.name.split(' ')[0])) p = generateStaff(state, { role: arch.role, seniority: arch.seniority });
    for (const st of arch.strengths) p.skills[st] = Math.min(100, p.skills[st] + B.founderStrengthBonus);
    Object.assign(p, {
      meaning: 85, founder: true, archetype: id, traits: [arch.trait],
      hiredWeek: 0, assignment: { type: 'idle', targetId: null },
    });
    state.staff.push(p);
  }
  // The kit includes a desk for each founder and may leave free desks for hiring.
  for (let i = 0; i < B.eraStarts[startEraId(startEra)].desks; i++) {
    const spot = findSpot(state.officeStage, state.office.placed, 'desk', FACING_ROTS);
    state.office.placed.push({ id: newId(state, 'f'), itemId: 'desk', level: 1, x: spot.x, y: spot.y, rot: spot.rot });
  }
  assignSeats(state);
  refreshCandidates(state);
  if (funding !== 'ask') takeFunding(state, FUNDING[funding] ? funding : 'bootstrapped');
  return state;
}
