import { B } from './balance.js';
import { chance } from './rng.js';
import { marketYear, shortText } from './util.js';
import { registerSystem } from './registry.js';
import { emitChat } from './chat.js';
import { liveProducts } from './projects.js';
import { competition, marketSize } from './products.js';
import { CATEGORIES } from '../data/categories.js';
import { ANGLES } from '../data/angles.js';
import { incumbentFor } from '../data/incumbents.js';
import { eraAtLeast } from './eras.js';
import { isPeriod } from '../data/period-content.js';
import { EARLY_ERAS, EARLY_ORDER, PERIOD_MARKETS } from '../data/early-eras.js';
import { ERAS } from '../data/eras.js';
import { START_YEAR } from './util.js';

// The New Product grid's categories: in an early chapter, the ones open now and the ones the next chapter
// opens (named by it); from Classic on, every category, a locked one dated by the year it opens.
export function categoryOutlook(state) {
  const open = new Set(state.market.unlockedCategories);
  const i = EARLY_ORDER.indexOf(state.era.id);
  const nextId = i >= 0 ? EARLY_ORDER[i + 1] : undefined;
  const next = i < 0 ? null : nextId
    ? { name: EARLY_ERAS.find((e) => e.id === nextId).name, ids: PERIOD_MARKETS[nextId].categories }
    : { name: ERAS[0].name, ids: Object.values(CATEGORIES).filter((c) => c.unlockYear <= START_YEAR).map((c) => c.id) };
  return Object.values(CATEGORIES)
    .filter((c) => open.has(c.id) || !next || next.ids.includes(c.id))
    .map((c) => ({ id: c.id, unlocked: open.has(c.id), arrives: open.has(c.id) ? null : next ? `With ${next.name}` : String(c.unlockYear) }));
}

export const cloneChance = (state) => B.cloneChanceBase * (1 + B.cloneChanceYearGrowth * marketYear(state));

export function marketSystem(ctx) {
  const { state } = ctx;
  const live = liveProducts(state);
  const p = cloneChance(state);
  for (const [catId, c] of Object.entries(state.market.categories)) {
    let kept = 0;
    for (let i = 0; i < c.clones; i++) if (!chance(ctx.rng, B.cloneDecay)) kept++;
    c.clones = kept;
    if (live.some((pr) => pr.category === catId && pr.score >= 6) && chance(ctx.rng, p)) {
      c.clones++;
      state.flags.lastCloneCategory = catId;
      // One Show HS post every few weeks is funny; one for every clone is spam.
      if (state.week - (state.flags.lastShowHnWeek ?? -99) >= B.showHnEveryWeeks) {
        state.flags.lastShowHnWeek = state.week;
        emitChat(ctx, { channel: 'random', from: isPeriod(state) ? '@newsdesk' : '@hackerspewsbot', text: isPeriod(state)
          ? `New in the directory: ${CATEGORIES[catId].name}, with a suspiciously familiar feature list.`
          : `Show HS: ${CATEGORIES[catId].name} but ${eraAtLeast(state, 'chatgbt') ? 'with AI' : 'faster'}` });
      }
    }
  }
  // Incumbents are slow: holding a great product in their category for a year wears them down.
  for (const [catId, c] of Object.entries(state.market.categories)) {
    if (live.some((pr) => pr.category === catId && pr.score >= B.erosionScore && state.week - pr.launchedWeek >= 52)) c.incumbentStrength *= 1 - B.incumbentErosion;
  }
  for (const pr of live) {
    if (pr.copied || state.week < pr.copyAtWeek || pr.score < 6) continue;
    pr.novelty *= B.copyNoveltyMult;
    state.market.categories[pr.category].incumbentStrength *= B.copyIncumbentMult;
    pr.copied = true;
    ctx.emit({ type: 'toast', text: `${incumbentFor(pr.category, state).name} announces ${ANGLES[pr.angle].name} features. Sounds familiar.`, tone: 'warn', topic: 'rival', subjectId: null,
      short: shortText(`Copycat: ${incumbentFor(pr.category, state).name}`) });
  }
}

registerSystem('market', marketSystem, 60);

// Categories where your best live product holds a bigger share of the market than the incumbent.
export function categoryLeaders(state) {
  const out = [];
  for (const catId of Object.keys(CATEGORIES)) {
    const mine = liveProducts(state).filter((p) => p.category === catId);
    if (!mine.length) continue;
    const best = mine.reduce((a, b) => (b.customers > a.customers ? b : a));
    const c = competition(state, best);
    if (c.total > 0 && best.customers / marketSize(state, catId) > c.incumbent / c.total) out.push(catId);
  }
  return out;
}
