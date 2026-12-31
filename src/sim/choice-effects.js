// What each open choice would do, as data the interface can show before the player takes it (choiceEffects).
// Everything landing now is applied to a copy of the state and compared, so what is shown is what would really
// change: a nearly full meter gains only the room it has left, and a full one shows 0. What lands later is read
// from the data. Nothing here changes the given state.
import { B } from './balance.js';
import { FUNCTIONS } from './state.js';
import { makeCtx } from './registry.js';
import { weeklyCosts } from './economy.js';
import { STATS } from './staff.js';
import { equityKept, fundingKept } from './endgame.js';
import { applyEffects, brandOver, checkCondition, freeMentor } from './effects.js';
import { answersOf } from './big-answers.js';
import { scaled } from './question-prices.js';
import { firstTestDone } from './first-test.js';
import { moonshotStatus } from './moonshot.js';
import { promptChoices } from './prompts.js';
import { mailChoices } from './mail.js';
import { EVENTS } from '../data/events.js';
import { ITEMS } from '../data/items.js';
import { MODIFIER_KEYS } from '../data/modifiers.js';

// Points added to a meter that runs from 0 to 100, kept in `field` (the effect's own key when absent). sign -1:
// the label runs the other way from the effect (strain up is Energy down). Listed in the order applyEffects
// applies them, which matters when two of them meet a full or empty meter.
const POINTS = {
  brand: { label: 'Brand', who: 'company' },
  ik: { label: 'Know-how', who: 'company', field: 'institutionalKnowledge' },
  debt: { label: 'Messy code', who: 'company', field: 'comprehensionDebt', goodWhen: 'down' },
  fame: { label: 'Fame', who: 'company' },
  teamMeaning: { label: 'Meaning', who: 'team', field: 'meaning' },
  meaning: { label: 'Meaning', who: 'person' },
  strain: { label: 'Energy', who: 'person', sign: -1 },
  teamStrain: { label: 'Energy', who: 'team', field: 'strain', sign: -1 },
  hype: { label: 'Hype', who: 'product' },
  health: { label: '', who: 'product' }, // part() words it
};
const MODIFIER_LABELS = { output: 'Work speed' };
const TEAM_MODIFIERS = ['output', 'meaningRecovery', 'meaningDrain', 'staminaDrain', 'xp', 'oversight', 'attrition'];
// A delayed change to one of these shows which way it goes, never how much.
const SIZE_HIDDEN_LATER = ['meaning', 'teamMeaning', 'brand', 'hype', 'customersPct'];
// What a gamble must own up to when one of its outcomes costs it.
const DANGERS = ['cash', 'resign', 'closes', 'customers', 'score'];
const ASSIGN_LABELS = { hardProblem: 'Moves to a hard problem', sabbatical: 'Goes on sabbatical' };
const CANDIDATES = { single: 1 };

// Effects worked out in code: what to say about each in words, and whether that helps. Their cash, brand,
// automation, people and products are measured. null: the measured numbers say it all.
export const MEASURED = {
  consultants: ['The outage ends', true], clearOutage: ['The outage ends', true], postmortem: ['Written up', true],
  ransom: null, backupRestore: ['Restore from backups', null], summit: null, agentAudit: null, agentInvoice: null,
  setAutomation: null, automationBump: null, agentCap: null, rivalMerge: null, rivalFate: (v) => (v === 'dead' ? ['The rival shuts down', true] : null), rivalHit: ['The rival takes a hit', true],
  acquireBest: null, expandNow: ['A bigger office', true], buyItem: null, upgradeItem: null, purpose: null,
  pivot: ['A new product gets started', true], startCraft: ['A craft project starts', true], migrateOff: ['Products must change model', false],
  modelBoost: null, workPolicy: ['The work policy changes', null], nocMode: ['Who watches the systems changes', null],
  mission: ['Your mission is set', null], adoptPet: ['A pet joins the office', true], win: ['The game ends', null],
  openOffer: ['An offer to buy the company opens', null], efficiencyCuts: null, dotcom: null, preinternet: null,
  moonshot: null, lastBet: null, aiInterview: null, legacyPolish: null, resign: null, funding: null, renew: null, letOut: null,
  userTest: (v, state) => ({ watch: ['A week later, with better reviews', null],
    skip: [firstTestDone(state) ? 'Launches right away' : 'Launches about a week sooner', true] }[v] ?? null),
};
// The share of the final score left after equity given away and the company's funding.
const scoreKept = (state) => equityKept(state) * fundingKept(state);
// Measured effects whose result is drawn at random or kept from the player (whether a candidate is an AI): only
// the cash they cost and who joins is certain, and the rest shows as a gamble.
const RANDOM = { moonshot: ['resolve'], lastBet: ['moonshot'], aiInterview: ['hire', 'reject'], priceHike: null, vendorOutage: null, counterOffer: null, recruiterBack: null };
const isRandom = (k, v) => k in RANDOM && (RANDOM[k] === null || RANDOM[k].includes(v));
// Jokes and bookkeeping, with nothing to show beyond the hint.
export const SILENT = ['chat', 'musicNight', 'robot', 'ownerFlag', 'deskPromise', 'gpuShortageWeeks'];
// Everything choicePart reads itself.
export const PLAIN = [...Object.keys(POINTS), 'cash', 'flag', 'customersPct', 'salaryPct', 'teamSalaryPct', 'xp', 'awayWeeks', 'assign',
  'candidates', 'clones', 'modifier', 'later', 'followUp', 'cond', 'gamble'];

const round = (n) => Math.round(n * 100) / 100;

export function part(key, label, { amount = null, unit = null, who = 'company', whoIds = [], weeks = null, inWeeks = 0, goodWhen = 'up', good, direction, vague = false }) {
  const dir = direction ?? (amount ? (amount > 0 ? 'up' : 'down') : null);
  const money = unit === 'cash' || unit === 'cashPerWeek';
  const out = { key, label, amount: vague || amount === null ? null : money ? Math.round(amount) : round(amount), unit: vague ? null : unit, direction: dir, vague, who, whoIds, weeks, inWeeks,
    good: good !== undefined ? good : dir === null || amount === 0 ? null : dir === goodWhen };
  // Health is a number the player never sees, so its change is words alone.
  if (key === 'health') Object.assign(out, { label: dir === 'down' ? 'Breaks more often' : amount === 0 ? 'Already never breaks' : 'Breaks less often', amount: null, unit: null });
  return out;
}

function targets(state, subjectId) {
  const person = state.staff.find((p) => p.id === subjectId) ?? null;
  const live = state.products.filter((p) => !p.killed);
  const product = live.find((p) => p.id === subjectId) ?? live.at(-1) ?? null;
  return { person: person ? [person.id] : [], team: state.staff.map((p) => p.id), product: product ? [product.id] : [] };
}

// Which ids an effect on `who` touches, or null when there is nobody or nothing for it to touch.
function touches(on, who) {
  if (who === 'company') return { who, whoIds: [] };
  if (!on[who].length) return null;
  return { who: who === 'product' ? 'product' : 'people', whoIds: on[who] };
}

function modifierPart(m, on, inWeeks) {
  const k = MODIFIER_KEYS[m.key];
  if (!k) return null;
  return part(m.key, MODIFIER_LABELS[m.key] ?? k.label, { ...touches(on, TEAM_MODIFIERS.includes(m.key) ? 'team' : 'company'),
    amount: k.format === 'flat' ? m.value : m.value * 100, unit: k.format === 'flat' ? 'points' : 'pct', weeks: m.weeks, inWeeks, goodWhen: k.goodWhen });
}

const payroll = (state) => state.staff.reduce((a, p) => a + p.salary, 0);
const runningCosts = (state) => Object.values(weeklyCosts(state)).reduce((a, v) => a + v, 0);

// One part per different change in `read` across `list`, each naming who it changes. Someone a full or empty
// meter leaves unchanged gets amount 0 when `wanted` says which way it would have gone.
function changes(key, label, list, read, { sign = 1, unit = 'points', wanted = null, ...more }) {
  const by = new Map();
  for (const x of list) {
    const d = round(read(x) * sign);
    if (d || wanted) by.set(d, [...(by.get(d) ?? []), x.id]);
  }
  return [...by].map(([amount, whoIds]) => part(key, label, { amount, unit, whoIds, ...more, ...(amount ? {} : { direction: wanted }) }));
}

// A copy deep enough for the plain effects, which only set numbers on the state, its people and its products.
const fork = (s) => ({ ...s, flags: { ...s.flags }, staff: s.staff.map((p) => ({ ...p })), products: s.products.map((p) => ({ ...p })) });
const way = (n) => (n > 0 ? 'up' : 'down');

// Meters from 0 to 100 that effects worked out in code can move.
const METERS = [
  ['brand', 'Brand', (s) => s.brand, (s, v) => { s.brand = v; }],
  ['fame', 'Fame', (s) => s.fame ?? 0, (s, v) => { s.fame = v; }],
  ['debt', 'Messy code', (s) => s.comprehensionDebt, (s, v) => { s.comprehensionDebt = v; }, 'down'],
  ['purpose', 'Purpose', (s) => s.purpose?.value ?? null, (s, v) => { if (s.purpose) s.purpose.value = v; }],
];
const atEnd = (v) => v !== null && (v <= 0 || v >= 100);

// The meters `fx` pushes against a full or empty end, so nothing moves: applied again with those at the middle.
function blockedMeters(state, after, run) {
  const stuck = METERS.filter(([, , read]) => atEnd(read(state)) && read(after) === read(state));
  if (!stuck.length) return [];
  const mid = structuredClone(state);
  for (const [, , , write] of stuck) write(mid, 50);
  run(mid);
  return stuck.filter(([, , read]) => read(mid) !== 50).map(([key, label, read]) => part(key, label, { amount: 0, unit: 'points', direction: way(read(mid) - 50) }));
}

// The parts of effects worked out in code: `fx` applied to a copy of `cur.s`, then compared with it. The copy
// becomes `cur.s` unless something in `fx` is random.
function measure(cur, fx, subjectId, source, vars, inWeeks) {
  const out = [];
  const state = cur.s;
  const after = structuredClone(state);
  const run = (s) => applyEffects(makeCtx(s), fx, subjectId, source, vars);
  run(after);
  const add = (key, label, amount, unit, more = {}) => { if (Math.abs(amount) >= (unit.startsWith('cash') ? 0.5 : 0.005)) out.push(part(key, label, { amount, unit, inWeeks, ...more })); };
  add('cash', 'Cash', after.cash - state.cash, 'cash');
  const now = new Map(after.staff.map((p) => [p.id, p]));
  const left = state.staff.filter((p) => !now.has(p.id)).map((p) => p.id);
  add('staff', 'People', after.staff.length - (state.staff.length - left.length), 'count');
  const certain = Object.entries(fx).filter(([k, v]) => !isRandom(k, v));
  if (!certain.length) return out;
  if (certain.length === Object.keys(fx).length && !inWeeks) cur.s = after;

  for (const [key, label, read, , goodWhen] of METERS) if (read(state) !== null) add(key, label, read(after) - read(state), 'points', { goodWhen });
  if (!inWeeks) out.push(...blockedMeters(state, after, run));
  add('score', 'Final score', (scoreKept(after) / scoreKept(state) - 1) * 100, 'pct');
  for (const fn of FUNCTIONS) {
    add('automation', `${fn === 'qa' ? 'QA' : fn[0].toUpperCase() + fn.slice(1)} automation`, (after.automation[fn].level - state.automation[fn].level) * 100, 'pct', { good: null });
  }
  add('costs', 'Weekly costs', runningCosts(after) - runningCosts(state), 'cashPerWeek', { goodWhen: 'down' });
  const mods = new Set(state.modifiers.map((m) => m.id));
  const on = targets(state, subjectId);
  for (const m of after.modifiers) if (!mods.has(m.id)) out.push(modifierPart({ ...m, weeks: m.untilWeek - state.week }, on, inWeeks));

  // People: who leaves, who applies, and one part per different change in meaning or experience.
  if (left.length) out.push(part('resign', 'Leaves the company', { who: 'people', whoIds: left, inWeeks, good: false }));
  add('candidates', 'Candidates', after.candidates.length - state.candidates.length, 'count');
  const staying = state.staff.filter((p) => now.has(p.id));
  for (const [key, label] of [['meaning', 'Meaning'], ['xp', 'Experience']]) {
    out.push(...changes(key, label, staying, (p) => now.get(p.id)[key] - p[key], { who: 'people', inWeeks }));
  }

  // The office: what is bought, and what goes up a level.
  const items = new Map(state.office.placed.map((p) => [p.id, p]));
  for (const p of after.office.placed) {
    const had = items.get(p.id);
    if (!had) add('item', ITEMS[p.itemId].name, 1, 'count');
    else if (p.level !== had.level) add('item', `${ITEMS[p.itemId].name} level`, p.level - had.level, 'count');
  }

  // Products: which close, how many arrive, how good each one is, and the customers it gains or loses.
  const products = new Map(after.products.map((p) => [p.id, p]));
  const live = state.products.filter((p) => !p.killed);
  const closed = live.filter((p) => products.get(p.id)?.killed !== false && products.get(p.id)?.killed !== undefined).map((p) => p.id);
  if (closed.length) out.push(part('closes', 'Closes', { who: 'product', whoIds: closed, inWeeks, good: false }));
  add('products', 'Products', after.products.length - state.products.length, 'count');
  const kept = live.filter((p) => !closed.includes(p.id) && products.has(p.id));
  for (const st of STATS) {
    out.push(...changes(st, st[0].toUpperCase() + st.slice(1), kept, (p) => products.get(p.id).stats[st] - p.stats[st], { who: 'product', inWeeks }));
  }
  out.push(...changes('health', '', kept, (p) => Math.sign(products.get(p.id).health - p.health), { who: 'product', inWeeks }));
  const share = (p) => (p.customers > 0 ? Math.round((products.get(p.id).customers / p.customers - 1) * 100) : 0);
  out.push(...changes('customers', 'Customers', kept, share, { unit: 'pct', who: 'product', inWeeks }));
  if (after.flags.preinternet?.cdCredit && !state.flags.preinternet?.cdCredit) add('batch', 'Copies in the next batch', B.preinternet.cdCapacity * 100, 'pct');

  for (const [k, v] of certain) {
    const words = typeof MEASURED[k] === 'function' ? MEASURED[k](v, state) : MEASURED[k];
    if (words) out.push(part(k, words[0], { inWeeks, good: words[1] }));
  }
  const weekly = after.flags.moonshot?.weekly;
  // Keeping a lab going between its check-ins changes nothing.
  const asBefore = fx.moonshot === 'continue' && moonshotStatus(state)?.waiting === false;
  if (weekly && !asBefore && (fx.moonshot === 'start' || fx.moonshot === 'continue')) {
    out.push(part('moonshot', 'Moonshot', { amount: -weekly, unit: 'cashPerWeek', weeks: B.moonshotCheckinWeeks, inWeeks }));
  }
  return out;
}

// The parts of `fx`. `cur.s` is a working copy that each effect landing now is applied to in turn, so two
// effects on one meter share the room it has left.
function partsOf(cur, fx, subjectId, source, vars, inWeeks = 0, depth = 0) {
  if (!fx || depth > 3) return [];
  const state = cur.s;
  const on = targets(state, subjectId);
  const out = [];
  const apply = (one) => applyEffects(makeCtx(cur.s), one, subjectId, source, vars);
  const put = (key, label, who, more) => { const t = touches(on, who); if (t) out.push(part(key, label, { ...t, inWeeks, ...more })); };
  const vague = (key) => inWeeks > 0 && SIZE_HIDDEN_LATER.includes(key);

  if (fx.cash) {
    if (!inWeeks) apply({ cash: fx.cash });
    put('cash', 'Cash', 'company', { amount: scaled(fx.cash, vars?.priceScale), unit: 'cash' });
  }
  for (const [key, k] of Object.entries(POINTS)) {
    if (!fx[key]) continue;
    const sign = k.sign ?? 1;
    const wanted = way(fx[key] * sign);
    if (inWeeks) { put(key, k.label, k.who, { amount: fx[key] * sign, unit: 'points', goodWhen: k.goodWhen, vague: vague(key) }); continue; }
    if (k.who === 'company') {
      const was = cur.s[k.field ?? key] ?? 0;
      const over = key === 'brand' && vars?.big ? brandOver(cur.s, fx.brand) : 0;
      apply({ [key]: fx[key] });
      const amount = round(((cur.s[k.field ?? key] ?? 0) - was) * sign);
      put(key, k.label, 'company', { amount, unit: 'points', goodWhen: k.goodWhen, ...(amount ? {} : { direction: wanted }) });
      const live = cur.s.products.filter((p) => !p.killed).map((p) => p.id);
      if (over && live.length) out.push(part('customers', 'Customers', { amount: over * B.bigQuestions.brandCustomers * 100, unit: 'pct', who: 'product', whoIds: live }));
      continue;
    }
    const t = touches(on, k.who);
    if (!t) continue;
    const list = k.who === 'product' ? 'products' : 'staff';
    const read = (id) => cur.s[list].find((x) => x.id === id)[k.field ?? key] ?? 0;
    const was = new Map(t.whoIds.map((id) => [id, read(id)]));
    apply({ [key]: fx[key] });
    out.push(...changes(key, k.label, t.whoIds.map((id) => ({ id })), ({ id }) => read(id) - was.get(id), { sign, wanted, goodWhen: k.goodWhen, who: t.who }));
  }
  if (fx.customersPct) {
    const none = !inWeeks && on.product.length > 0 && !(cur.s.products.find((p) => p.id === on.product[0]).customers > 0);
    put('customers', 'Customers', 'product', { amount: none ? 0 : fx.customersPct, unit: 'pct', vague: vague('customersPct'), direction: way(fx.customersPct) });
  }
  if (fx.flag && !inWeeks) {
    const was = equityKept(cur.s);
    apply({ flag: fx.flag });
    const amount = round((equityKept(cur.s) / was - 1) * 100);
    if (amount) put('score', 'Final score', 'company', { amount, unit: 'pct' });
  }
  for (const [pct, who] of [[fx.salaryPct, 'person'], [fx.teamSalaryPct, 'team']]) {
    if (!pct || !on[who].length) continue;
    const was = payroll(cur.s);
    apply(who === 'team' ? { teamSalaryPct: pct } : { salaryPct: pct });
    put('salary', 'Pay', who, { amount: pct, unit: 'pct' });
    put('payroll', 'Payroll', 'company', { amount: payroll(cur.s) - was, unit: 'cashPerWeek', goodWhen: 'down' });
  }
  if (fx.xp) put('xp', 'Experience', 'person', { amount: fx.xp, unit: 'points' });
  if (fx.awayWeeks) put('awayWeeks', 'Time off', 'person', { weeks: fx.awayWeeks });
  if (fx.assign) {
    const person = state.staff.find((p) => p.id === subjectId);
    const mentor = fx.assign.type === 'mentor' && person ? freeMentor(state, person) : null;
    if (mentor) out.push(part('assign', 'Becomes a mentor', { who: 'people', whoIds: [mentor.id], inWeeks }));
    else if (ASSIGN_LABELS[fx.assign.type]) put('assign', ASSIGN_LABELS[fx.assign.type], 'person', {});
  }
  if (fx.candidates) put('candidates', 'Candidates', 'company', { amount: CANDIDATES[fx.candidates] ?? 3, unit: 'count' });
  if (fx.clones) put('clones', 'Copycats', 'company', { amount: fx.clones, unit: 'count', goodWhen: 'down' });
  for (const m of [fx.modifier].flat().filter(Boolean)) out.push(modifierPart(m, on, inWeeks));

  const coded = Object.fromEntries(Object.entries(fx).filter(([k, v]) => v && (k in MEASURED || k in RANDOM)));
  if (Object.keys(coded).length) out.push(...measure(cur, coded, subjectId, source, vars, inWeeks));
  if (fx.cond) out.push(...partsOf(cur, checkCondition(cur.s, fx.cond.test, subjectId, vars?.priceScale) ? fx.cond.then : fx.cond.else, subjectId, source, vars, inWeeks, depth + 1));
  for (const l of fx.later ?? []) out.push(...partsOf(cur, l.effects, subjectId, source, vars, inWeeks + l.inWeeks, depth + 1));
  if (fx.followUp && !fx.followUp.maybe) out.push(part('followUp', 'Comes back', { inWeeks: inWeeks + fx.followUp.inWeeks }));
  // A gamble keeps its odds and outcomes to itself, except that it says when it could cost one of DANGERS.
  const risks = new Map();
  for (const o of [fx.gamble?.effects, fx.gamble?.else]) {
    for (const p of partsOf({ s: fork(cur.s) }, o, subjectId, source, vars, inWeeks, depth + 1)) {
      if (DANGERS.includes(p.key) && p.good === false) risks.set(p.key, { ...p, amount: null, unit: null, direction: 'down', vague: true });
    }
  }
  // Any watched candidate could be an AI, which leaves some weeks later and takes cash with it.
  if (fx.aiInterview === 'hire') {
    const risk = { direction: 'down', good: false, vague: true, inWeeks: inWeeks + B.aiInterviews.exposeWeeks[0] };
    risks.set('cash', part('cash', 'Cash', risk));
    risks.set('resign', part('resign', 'Leaves the company', { ...risk, who: 'people', whoIds: [subjectId] }));
  }
  if (fx.counterOffer) risks.set('resign', part('resign', 'Leaves the company', { direction: 'down', good: false, vague: true, inWeeks: inWeeks + 1, who: 'people', whoIds: on.person }));
  out.push(...risks.values());
  if (fx.gamble || Object.entries(fx).some(([k, v]) => v && isRandom(k, v))) out.push(part('surprise', 'The rest', { vague: true, inWeeks }));
  return out.filter(Boolean);
}

// The open choices of a decision, a Yak prompt or a letter, each as [effects, subjectId] pairs, the source
// name and the placeholder values its effects may read.
function choicesOf(state, source) {
  if (source?.eventId) {
    const ev = EVENTS[source.eventId];
    return (ev?.choices ? answersOf(state, ev, source.subjectId ?? null, source.vars) : []).map((c) => ({ choice: c, on: [[c.effects, source.subjectId ?? null]], source: source.eventId, vars: source.vars ?? null }));
  }
  return (state.chatPrompts ?? []).some((p) => p.id === source?.id) ? promptChoices(state, source) : mailChoices(state, source);
}

// Hiring a watched candidate who has left the list since can't happen, so there is nothing to work out.
const gone = (state, [fx, subjectId]) => fx?.aiInterview === 'hire' && !state.candidates.some((c) => c.id === subjectId);

// The parts of one choice: its [effects, subjectId] pairs, and the item `choice` places in the office, if any.
export function choiceParts(state, { choice = null, on, source, vars = null }) {
  if (on.some((pair) => gone(state, pair))) return [];
  const cur = { s: fork(state) };
  const parts = on.flatMap(([fx, subjectId]) => partsOf(cur, fx, subjectId, source, vars));
  if (choice?.grant) {
    const item = ITEMS[choice.grant.item];
    if (!(choice.effects?.cash < 0)) parts.push(part('cash', 'Cash', { amount: -item.costs[0], unit: 'cash' }));
    parts.push(part('item', item.name, { amount: 1, unit: 'count' }));
  }
  return parts;
}

export const choiceEffects = (state, source) => choicesOf(state, source).map((one) => choiceParts(state, one));

// A part that moves nothing: a meter already full or empty, or a question that only comes back later.
export const changesNothing = (p) => p.amount === 0 || p.key === 'followUp' || (p.key === 'health' && p.good === null);
