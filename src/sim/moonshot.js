import { B } from './balance.js';
import { getAction, registerAction, registerDecisionDetails, registerSystem } from './registry.js';
import { chance, pick } from './rng.js';
import { newId, clamp } from './util.js';
import { money, raiseDecision } from './events.js';
import { cardWaiting } from './asks.js';
import { runway } from './needs.js';
import { categoryPrice, paceOn } from './pace.js';
import { bigOn, held } from './big-questions.js';
import { fallingFields } from './fade.js';
import { liveProducts, noteRelease } from './projects.js';
import { announceLaunch } from './launch-note.js';
import { SKILLED } from './score-reason.js';
import { totalMrr } from './products.js';
import { moonshotWeekly } from './economy.js';
import { testPurpose } from './purpose.js';
import { emitChat } from './chat.js';
import { EVENTS } from '../data/events.js';
import { MOONSHOT_NAMES } from '../data/forsale.js';

// Whether every check-in asks the player and the lab waits for the answer.
const waits = () => paceOn() || bigOn();

const addFame = (state, n) => { state.fame = clamp((state.fame ?? 0) + n, 0, 100); };

const newLab = (state) => ({ name: MOONSHOT_NAMES[state.seed % MOONSHOT_NAMES.length], active: true, since: state.week, weekly: moonshotWeekly(state), checkins: 0, outcome: null });

// The moonshot lab: 'start' funds it at this week's rate; 'continue' and 'stop' answer a check-in;
// 'resolve' opens it after the last check-in.
export function moonshotEffect(ctx, step) {
  const { state, rng } = ctx;
  const m = state.flags.moonshot;
  if (step === 'start') {
    state.flags.moonshot = { ...newLab(state), ...(waits() ? { spent: 0 } : {}) };
  } else if (!m) {
    return;
  } else if (step === 'continue') {
    // Under B.pace the card can be opened between check-ins, and keeping going then changes nothing.
    if (paceOn() && !m.unveiling) return;
    m.checkins++;
    // More time asked for at the unveiling counts from the answer.
    if (m.unveiling) m.nextWeek = state.week + B.moonshotCheckinWeeks;
    m.unveiling = false;
  } else if (step === 'stop') {
    Object.assign(m, { active: false, outcome: 'stopped' });
    state.flags.moonshotDone = true;
    addFame(state, B.moonshotStopFame);
  } else if (step === 'resolve') {
    m.active = false;
    // The curtain comes down either way.
    state.flags.moonshotDone = true;
    if (chance(rng, B.moonshotSuccess)) {
      m.outcome = 'shipped';
      launchMoonshot(ctx, m);
    } else {
      m.outcome = 'failed';
      addFame(state, B.moonshotFailFame);
      state.brand = clamp(state.brand - B.moonshotFailBrand, 0, 100);
      ctx.emit({ type: 'toast', tone: 'warn', text: `Project ${m.name} did not work. The post-mortem is the best document anyone here has ever written.` });
      emitChat(ctx, { channel: 'random', from: '@newsbot', text: `"${state.companyName}'s moonshot was a glorious failure," says a blog that loves glorious failures.`, important: true });
    }
  }
}

// A moonshot that works becomes a product in a market the company is not in yet, if there is one.
export function launchMoonshot(ctx, m) {
  const { state, rng } = ctx;
  const mine = new Set(liveProducts(state).map((p) => p.category));
  const fresh = state.market.unlockedCategories.filter((c) => !mine.has(c));
  const category = pick(rng, fresh.length ? fresh : state.market.unlockedCategories);
  const mrr = Math.max(B.moonshotMinMrr, totalMrr(state) * B.moonshotCustomers);
  const customers = Math.round(mrr / categoryPrice(category));
  state.products.push({
    id: newId(state, 'p'), name: m.name, category, angle: 'web', model: null, modelVersion: 0, version: 1, size: 'large',
    stats: { ...B.moonshotProduct.stats }, score: B.moonshotProduct.score, reviews: [],
    customers, mrr: customers * categoryPrice(category), hype: B.moonshotProduct.hype, novelty: B.moonshotProduct.novelty, releaseFreshness: B.moonshotProduct.novelty,
    health: B.moonshotProduct.health, baseHealth: B.moonshotProduct.health, uptime: 1,
    launchedWeek: state.week, copyAtWeek: state.week + B.copyDelayWeeks[1], copied: false, wrapperHit: false, ownerId: null, migrationDueWeek: null, killed: false, causeOrder: [], userTest: null,
    scoreReason: { ...SKILLED }, scoreParts: null, audience: null, audienceFit: null, ...fallingFields(),
  });
  noteRelease(state, state.products.at(-1));
  state.stats.launches++;
  addFame(state, B.moonshotWinFame);
  state.brand = clamp(state.brand + B.moonshotWinBrand, 0, 100);
  announceLaunch(ctx, state.products.at(-1));
  state.flags.lastPauseWeek = state.week;
  ctx.emit({ type: 'celebrate', staffId: null, cause: `${state.products.at(-1).name} launched` });
  ctx.emit({ type: 'toast', tone: 'good', text: `Project ${m.name} works. It is a whole new product, and the internet has opinions. Good ones.` });
}

// The founders' last big bet: one more moonshot, a foundation, or handing over the keys.
export function lastBetEffect(ctx, bet) {
  const { state, rng } = ctx;
  if (bet === 'moonshot') {
    state.cash -= Math.max(0, state.cash) * B.lastBetCashShare;
    const won = chance(rng, B.lastBetSuccess);
    state.flags.lastBet = won ? 'moonshot_won' : 'moonshot_lost';
    addFame(state, won ? B.lastBetWinFame : B.lastBetLoseFame);
    state.brand = clamp(state.brand + (won ? B.lastBetWinBrand : -B.lastBetLoseBrand), 0, 100);
    ctx.emit({ type: 'toast', tone: won ? 'good' : 'warn', text: won ? 'The founders\' last bet pays off. People will be telling this story for years.' : 'The founders\' last bet does not land. They seem oddly at peace with it.' });
  } else if (bet === 'foundation') {
    state.cash -= Math.max(0, state.cash) * B.foundationCashShare;
    state.flags.lastBet = 'foundation';
    addFame(state, B.foundationFame);
    testPurpose(state, B.foundationPurpose, 'The foundation');
    for (const p of state.staff) p.meaning = Math.min(100, p.meaning + B.foundationMeaning);
  } else if (bet === 'keys') {
    state.flags.lastBet = 'keys';
    for (const p of state.staff) if (!p.founder && p.seniority === 'senior') p.meaning = Math.min(100, p.meaning + B.keysSeniorMeaning);
  }
}

const dueWeek = (m) => m.nextWeek ?? m.since + (m.checkins + 1) * B.moonshotCheckinWeeks;
const lastStretch = (m) => m.checkins + 1 >= B.moonshotCheckins;
// What the lab has cost. One funded before it was counted is taken to have run every week since.
const spentOn = (state, m) => m.spent ?? m.weekly * (state.week - m.since);

// Check-ins every moonshotCheckinWeeks while the lab is funded; the unveiling after the last one. While the
// unveiling waits for the player (`unveiling`), the lab costs nothing. Under B.pace or B.bigQuestions every check-in waits like that.
export function moonshotSystem(ctx) {
  const { state } = ctx;
  const m = state.flags.moonshot;
  if (!m?.active) return;
  const due = dueWeek(m);
  if (state.week < due) {
    // The economy takes this week's share later in the same tick.
    if (waits()) m.spent = spentOn(state, m) + m.weekly;
    return;
  }
  if (lastStretch(m) || waits()) {
    if (waits()) m.spent = spentOn(state, m);
    m.unveiling = true;
    const card = lastStretch(m) ? 'moonshot_result' : 'moonshot_checkin';
    if (!cardWaiting(state, card) && !held(state, EVENTS[card])) raiseDecision(ctx, card, null, { queue: true });
    return;
  }
  if (m.raisedFor === due) return;
  m.raisedFor = due;
  // Under quietEvents only the first check-in asks; later ones keep going on their own.
  raiseDecision(ctx, 'moonshot_checkin', null, { queue: true, quiet: m.checkins >= 1 });
}

registerSystem('moonshot', moonshotSystem, 15);

// The lab's figures. weeksWith and weeksWithout: how many weeks the cash lasts with its weekly cost and without it,
// 0 when it is below zero already and null when it doesn't run out.
function figures(state, m, running) {
  const lasts = (change) => (state.cash < 0 ? 0 : runway(state, change).weeks);
  const halfYear = m.weekly * B.moonshotCheckinWeeks;
  return { name: m.name, spent: spentOn(state, m), weekly: m.weekly, halfYear, total: halfYear * B.moonshotCheckins,
    weeksWith: lasts(running ? 0 : -m.weekly), weeksWithout: lasts(running ? m.weekly : 0) };
}

// The running lab, for its cards and the curtain in the office; null under the switch or without one. waiting: a card
// waits for the player and the lab costs nothing. next: what comes next, 'checkin' or 'unveiling', in nextWeek.
export function moonshotStatus(state) {
  const m = state.flags.moonshot;
  if (!paceOn() || !m?.active) return null;
  return { ...figures(state, m, !m.unveiling), waiting: !!m.unveiling, next: lastStretch(m) ? 'unveiling' : 'checkin', nextWeek: m.unveiling ? null : dueWeek(m) };
}

const inWeeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const without = (n) => (n === null ? 'Without it, the cash doesn\'t run out.' : `Without it, ${inWeeks(n)}.`);
const lasting = ({ weeksWith, weeksWithout }) => (weeksWith === null ? 'What comes in covers it.'
  : weeksWith === 0 && weeksWithout === 0 ? 'The bank account is empty.' : `Your cash lasts ${inWeeks(weeksWith)} with the lab. ${without(weeksWithout)}`);
const wordsFor = (state, lab) => ({ spent: lab.spent > 0 ? money(lab.spent) : 'nothing', halfYear: money(lab.halfYear), total: money(lab.total), lasts: lasting(lab),
  bank: state.cash > 0 ? `You have ${money(state.cash)} in the bank.` : 'You have nothing in the bank.' });

function runningLab(state, eventId) {
  if (!paceOn()) {
    const m = state.flags.moonshot;
    if (!bigOn() || !m?.unveiling || eventId !== 'moonshot_checkin') return undefined;
    return { fill: wordsFor(state, figures(state, m, false)), words: EVENTS[eventId].paceWords };
  }
  const lab = moonshotStatus(state);
  if (!lab) return null;
  const fill = { ...wordsFor(state, lab), next: lab.next === 'unveiling' ? 'The unveiling' : 'The next check-in', wait: inWeeks((lab.nextWeek ?? state.week) - state.week) };
  const ev = EVENTS[eventId];
  return { fill, fields: { moonshot: lab }, words: lab.waiting ? ev.paceWords : ev.earlyWords };
}
for (const id of ['moonshot_checkin', 'moonshot_result']) registerDecisionDetails(id, (state) => runningLab(state, id));

registerDecisionDetails('moonshot_pitch', (state) => {
  if (!paceOn()) return undefined;
  const lab = { ...figures(state, { ...newLab(state), spent: 0 }, false), waiting: false, next: 'checkin', nextWeek: null };
  return { fill: wordsFor(state, lab), fields: { moonshot: lab }, words: EVENTS.moonshot_pitch.paceWords };
});

// The curtain in the office: opens the card that waits, or between check-ins the same card early.
registerAction('openMoonshot', (ctx) => {
  const { state } = ctx;
  const lab = moonshotStatus(state);
  if (!lab) return { ok: false, reason: 'No moonshot is running' };
  if (state.pendingDecision) return { ok: false, reason: 'Finish the open decision first' };
  const card = lab.waiting && lab.next === 'unveiling' ? 'moonshot_result' : 'moonshot_checkin';
  const ask = (state.asks ?? []).find((a) => a.ref?.eventId === card);
  if (ask) return getAction('presentAsk')(ctx, { askId: ask.id });
  state.scheduled = state.scheduled.filter((x) => !(x.kind === 'event' && x.payload?.eventId === card));
  return { ok: raiseDecision(ctx, card, null, { asked: true }) };
});
