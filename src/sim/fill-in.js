// What a new product comes filled in with (#2248), so a player can accept it as it stands.
import { B } from './balance.js';
import { next, sideRng } from './rng.js';
import { liveProducts, trendMods } from './projects.js';
import { categoryPrice } from './pace.js';
import { ANGLES } from '../data/angles.js';
import { CATEGORIES } from '../data/categories.js';
import { TRENDS } from '../data/trends.js';
import { comboFit } from '../data/combos.js';

const worth = (c) => Math.log10(CATEGORIES[c].tam * categoryPrice(c));
const best = (list, score) => list.reduce((a, b) => (a === null || score(b) > score(a) ? b : a), null);

// The game's picks stay clear of angles that need oversight and categories with rules to meet. A player can
// still choose either.
const easyAngle = (a) => !ANGLES[a].agentic;
const easyCategory = (c) => !CATEGORIES[c].compliance;

// { category, angle, model, size, why, audience } for the New Product form.
// why: 'starter' (a good first product), 'known' (a pair the player has shipped, by the fit they saw) or 'new' (one
// they haven't tried, so its fit is unknown). Picks come from the game's seed and the week, never from the random
// stream, so the form gives one answer all week. Only a starter says who it is for; the player picks for the rest.
export function fillInProduct(state) {
  const { unlockedCategories, unlockedAngles } = state.market;
  const trend = TRENDS[state.market.trend] ?? TRENDS.steady;
  const pick = (what, list, week = 0) => list[Math.floor(next(sideRng(state.seed, `fill:${what}`, week)) * list.length)];
  const answer = ([category, angle], why) => ({ category, angle, size: 'small', why, audience: why === 'starter' ? 'everybody' : null,
    model: ANGLES[angle].ai ? Object.keys(state.models).find((m) => state.models[m].available && !state.models[m].deprecated) ?? null : null });
  // The company's products in a category, counting those being built.
  const taken = [...liveProducts(state), ...state.projects.filter((j) => j.kind === 'new')].map((x) => x.category);
  const inCategory = (c) => taken.filter((x) => x === c).length;
  const open = unlockedCategories.filter((c) => !inCategory(c));

  if (!state.stats.launches) {
    const starters = open.filter(easyCategory).flatMap((c) => unlockedAngles.filter(easyAngle)
      .filter((a) => a === 'boxed' || comboFit(c, a) >= B.fillIn.starterFit).map((a) => [c, a]));
    if (starters.length) return answer(pick('starter', starters), 'starter');
  }

  const fit = ([c, a]) => state.discoveredCombos[`${c}:${a}`];
  const known = Object.keys(state.discoveredCombos).map((k) => k.split(':')).filter(([c, a]) => unlockedCategories.includes(c) && unlockedAngles.includes(a));
  const promise = ([c, a]) => fit([c, a]) * trendMods(state, c, a) * worth(c);
  const again = best(known.filter((x) => open.includes(x[0]) && fit(x) >= B.fillIn.knownFit), promise);
  if (again) return answer(again, 'known');

  // Untried pairs go by what the player can see, never by the hidden fit.
  const untried = (c) => unlockedAngles.filter((a) => easyAngle(a) && fit([c, a]) === undefined);
  const strongest = open.filter((c) => easyCategory(c) && untried(c).length)
    .sort((a, b) => worth(b) * (trend.categoryMods[b] ?? 1) - worth(a) * (trend.categoryMods[a] ?? 1)).slice(0, B.fillIn.categories);
  if (strongest.length) {
    const category = pick('category', strongest, state.week);
    const angles = untried(category);
    const hot = angles.filter((a) => (trend.angleMods[a] ?? 1) > 1);
    return answer([category, pick('angle', hot.length ? hot : angles, state.week)], 'new');
  }
  // Products in one category compete with each other, so a pair is worth less for each one already there.
  if (known.length) return answer(best(known, (x) => promise(x) / (1 + inCategory(x[0]))), 'known');
  return answer([unlockedCategories.find(easyCategory) ?? unlockedCategories[0], unlockedAngles.find(easyAngle) ?? unlockedAngles[0]], 'new');
}
