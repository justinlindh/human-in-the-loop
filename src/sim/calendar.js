import { B } from './balance.js';
import { PERIOD_MARKETS } from '../data/early-eras.js';
import { calendarDate, sum, avg, WEEKS_PER_YEAR } from './util.js';
import { registerSystem } from './registry.js';
import { raiseDecision } from './events.js';
import { liveProducts } from './projects.js';
import { totalMrr } from './products.js';
import { emitChat } from './chat.js';
import { eraAtLeast } from './eras.js';
import { ANGLES } from '../data/angles.js';
import { incumbentFor } from '../data/incumbents.js';
import { EVENTS } from '../data/events.js';
import { held } from './big-questions.js';

// The newer Saasies: Best AI Feature (from the ChatGBT moment), Best Place to Work, and Most Trusted
// (from Consolidation). Each is judged on this year, and each pays out in its own currency: hype for the
// product, pride for the team, brand for trust.
const aiWinner = (state) => (eraAtLeast(state, 'chatgbt')
  ? liveProducts(state).filter((p) => ANGLES[p.angle]?.ai && p.score >= B.awardAiScore).sort((a, b) => b.score - a.score)[0] ?? null
  : null);

// `poty` is this year's Product of the Year: when it also wins Best AI Feature, its award line already named both.
function otherAwards(ctx, poty) {
  const { state } = ctx;
  const since = state.flags.yearStart ?? { resignations: 0, breaches: 0, incidents: 0 };
  const win = (title, detail) => {
    state.stats.awards++;
    ctx.emit({ type: 'award', text: `${title}: ${detail}` });
    emitChat(ctx, { channel: 'wins', from: '@saasies', text: `And the Saasie for ${title} goes to... ${detail}!` });
  };
  const ai = aiWinner(state);
  if (ai) {
    if (ai === poty) state.stats.awards++;
    else win('Best AI Feature', ai.name);
    ai.hype = Math.min(100, ai.hype + B.awardAiHype);
  }
  // Best Place to Work: a big team, everyone in good spirits, high meaning, and nobody quit this year.
  const team = state.staff.filter((p) => p.mood !== 'away');
  if (team.length >= B.awardWorkplaceStaff && team.every((p) => p.mood === 'ok' && (p.strain ?? 0) < B.strainWarn)
    && avg(team, (p) => p.meaning) >= B.awardWorkplaceMeaning && state.stats.resignations === since.resignations) {
    // The judges spread it around: after awardWorkplaceStreak wins in a row, someone else gets a turn.
    const streak = state.flags.workplaceStreak ?? 0;
    if (streak >= B.awardWorkplaceStreak) {
      state.flags.workplaceStreak = 0;
      emitChat(ctx, { channel: 'wins', from: '@saasies', text: `Best Place to Work goes to someone else this year. The judges say ${state.companyName} "has enough trophies".` });
    } else {
      state.flags.workplaceStreak = streak + 1;
      win('Best Place to Work', state.companyName);
      for (const p of state.staff) p.meaning = Math.min(100, p.meaning + B.awardWorkplacePride);
    }
  } else {
    state.flags.workplaceStreak = 0;
  }
  if (eraAtLeast(state, 'consolidation') && liveProducts(state).length && state.stats.breaches === since.breaches
    && state.stats.incidents - since.incidents <= B.awardTrustedIncidents) {
    win('Most Trusted', state.companyName);
    state.brand = Math.min(100, state.brand + B.awardTrustedBrand);
  }
}

// Launched or shipped a new version since the last ceremony, a year ago.
const releasedThisYear = (state, p) => (state.flags.releasedWeek?.[p.id] ?? -Infinity) > state.week - WEEKS_PER_YEAR;

// A year without a win: the judges name who did win and why it wasn't you.
function missedPoty(ctx) {
  const { state } = ctx;
  const [top] = liveProducts(state).sort((a, b) => b.score - a.score || b.mrr - a.mrr);
  if (!top) return;
  const shipped = state.products.filter((p) => releasedThisYear(state, p));
  const [best] = liveProducts(state).filter((p) => shipped.includes(p)).sort((a, b) => b.score - a.score || b.mrr - a.mrr);
  // Something shipped but is already off sale, so neither reason would be true.
  if (shipped.length && !best) return;
  const rival = ['rising', 'stalled'].includes(state.rival?.status) ? state.rival.name : null;
  const winner = rival ?? incumbentFor((best ?? top).category, state).name;
  const why = best ? `${best.name} was your best this year at ${best.score}. The judges wanted an ${B.awardProductScore}.`
    : "You didn't ship anything new this year, so there was nothing to judge.";
  emitChat(ctx, { channel: 'wins', from: '@saasies', text: `And the Saasie for Product of the Year goes to... ${winner}. ${why}` });
}

const SUMMITS = ['ai_summit', 'ai_summit_panel', 'ai_summit_hackathon'];

// The AI Summit rotates its three formats. After summitPauseAfter declines in a row the invitations stop
// until the company launches a new AI product.
function summit(ctx) {
  const { state } = ctx;
  if ((state.flags.summitDeclines ?? 0) >= B.summitPauseAfter) {
    const shipped = state.products.some((p) => ANGLES[p.angle]?.ai && p.launchedWeek > state.flags.summitSkipWeek);
    if (!shipped) return;
    state.flags.summitDeclines = 0;
  }
  const n = state.flags.summitCount ?? 0;
  if (held(state, EVENTS[SUMMITS[n % SUMMITS.length]])) return;
  state.flags.summitCount = n + 1;
  raiseDecision(ctx, SUMMITS[n % SUMMITS.length], null, { queue: true });
}

// Week-of-year calendar: SaaSCon expo (40), the Saasies awards (50), and the year in review (52).
export function annualSystem(ctx) {
  const { state } = ctx;
  if (PERIOD_MARKETS[state.era.id]) return;
  const { week, year, yearIndex } = calendarDate(state);
  if (week === 1) state.flags.yearStart = { resignations: state.stats.resignations, breaches: state.stats.breaches, incidents: state.stats.incidents };
  // An era kit does not give a newly founded company a product to demonstrate.
  const invited = !state.founding?.startEra || state.stats.launches > 0;
  if (week === 40 && invited && !held(state, EVENTS.conference_expo)) raiseDecision(ctx, 'conference_expo', null, { queue: true });
  if (week === B.aiSummitWeek && invited && eraAtLeast(state, 'chatgbt')) summit(ctx);
  // The hearing: once, when regulators start looking at AI companies.
  if (state.flags.hearingWeek === undefined && state.week >= B.hearingFromWeek && eraAtLeast(state, 'agents')
    && liveProducts(state).filter((p) => ANGLES[p.angle]?.ai).length >= 2) {
    state.flags.hearingWeek = state.week;
    raiseDecision(ctx, 'hearing_summons', null, { queue: true });
  }
  if (week === 50) {
    const qualified = liveProducts(state).filter((p) => p.score >= B.awardProductScore && releasedThisYear(state, p)).sort((a, b) => b.score - a.score || b.mrr - a.mrr);
    // The judges pass over the last winner when anything else qualifies, and say "again" when nothing does.
    const best = qualified.find((p) => p.id !== state.flags.potyWinner) ?? qualified[0];
    if (best) {
      state.brand = Math.min(100, state.brand + 6);
      for (const p of state.staff) if (p.role === 'engineer' || p.role === 'designer') p.meaning = Math.min(100, p.meaning + B.meaningAwardBonus);
      state.stats.awards++;
      const again = best.id === state.flags.potyWinner;
      state.flags.potyWinner = best.id;
      const both = aiWinner(state) === best;
      // Kept short: with the longest name in product-names.js it still has to fit the party's caption.
      const title = `Product of the Year${again ? ' again' : ''}${both ? ' + Best AI' : ''}`;
      ctx.emit({ type: 'award', text: `${title}: ${best.name}` });
      ctx.emit({ type: 'celebrate', staffId: null, cause: `${title}: ${best.name}` });
      const saasie = both ? 'Saasies for Product of the Year and Best AI Feature both go' : 'Saasie for Product of the Year goes';
      emitChat(ctx, { channel: 'wins', from: '@saasies', text: `And the ${saasie} to... ${best.name}${again ? '. Again!' : '!'}` });
    } else missedPoty(ctx);
    otherAwards(ctx, best ?? null);
    if (state.flags.worstOutageYear === yearIndex) {
      ctx.emit({ type: 'award', text: `Worst Outage: ${state.flags.worstOutageProduct ?? 'your product'}. The trophy is a melted server.` });
    }
  }
  if (week === 52) {
    const customers = sum(liveProducts(state), (p) => p.customers);
    ctx.emit({
      type: 'toast', tone: 'info',
      text: `${year} in review: $${Math.round(totalMrr(state)).toLocaleString('en-US')} a month, ${customers.toLocaleString('en-US')} customers, ${state.staff.length} people.`,
    });
  }
}

registerSystem('annual', annualSystem, 75);
