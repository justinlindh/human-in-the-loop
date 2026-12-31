// What the answers to some of the big questions do and say while B.bigQuestions is on (BIG_ANSWERS): it depends on the
// company's products, which the hints name. Odds stay in words.
import { B } from './balance.js';
import { BIG_ANSWERS } from '../data/big-questions.js';
import { liveProducts } from './projects.js';
import { short } from './question-prices.js';
import { clamp, twoDigits } from './util.js';

const weeksAgo = (n) => (n <= 0 ? 'this week' : n === 1 ? 'a week ago' : n <= 52 ? `${n} weeks ago` : 'over a year ago');
const scoreText = (n) => String(Math.round(n * 10) / 10);
// How likely something is, as a hint puts it.
const likely = (p, yes, no) => (p >= 0.65 ? `will probably ${yes}` : p > 0.35 ? 'could go either way' : `will probably ${no}`);

// The online products that earn the most, which a big customer's question may be about.
export const topOnline = (state) => liveProducts(state).filter((p) => !p.boxed && p.mrr > 0)
  .sort((a, b) => b.mrr - a.mrr).slice(0, B.bigQuestions.customer.among);

function newest(state) {
  const p = liveProducts(state).at(-1);
  if (!p) return null;
  const weeks = state.week - p.launchedWeek;
  const { booth, freshWeeks } = B.bigQuestions;
  const pct = (size) => booth[size][weeks <= freshWeeks ? 'fresh' : 'other'];
  return { name: p.name, launched: weeksAgo(weeks), small: pct('small'), big: pct('big') };
}

function summit(state) {
  const best = liveProducts(state).filter((p) => p.model).reduce((a, b) => (!a || b.score > a.score ? b : a), null);
  const { none, perScore } = B.bigQuestions.summitChance;
  const p = none + (best ? perScore * best.score : 0);
  return { p, why: `${best ? `${best.name} scores ${scoreText(best.score)}` : 'You have no AI product to show'}, so it ${likely(p, 'go well', 'go wrong')}` };
}

function customer(state, subjectId) {
  const product = state.products.find((x) => x.id === subjectId);
  if (!product) return null;
  const { share, months, bluff } = B.bigQuestions.customer;
  const cost = twoDigits(product.mrr * share * months);
  const p = clamp(bluff.from - bluff.perScore * product.score, bluff.least, bluff.most);
  const stand = p > 0.35 && p < 0.65 ? 'it could go either way' : `they ${likely(p, 'leave', 'stay')}`;
  return { cost, price: short(cost), months, p, pct: Math.round(share * 100), why: `{product} scores ${scoreText(product.score)}, so ${stand}` };
}

const FACTS = { newest, summit, customer, recruiter: () => B.bigQuestions.counter };

// An event's choices as they stand on a card with these vars: the event's own, unless it opened as a big question.
export function answersOf(state, ev, subjectId = null, vars = null) {
  const own = vars?.big ? BIG_ANSWERS[ev.id] : null;
  const facts = own && FACTS[own.about](state, subjectId);
  if (!facts) return ev.choices;
  const now = own.answers(facts);
  return ev.choices.map((c, i) => (now[i] ? { ...c, ...now[i](c) } : c));
}
