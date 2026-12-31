// How a bot answers the big questions with B.bigQuestions on. Small questions, and all of them with the switch off, it
// answers as it does anyway.
import { B } from './balance.js';
import { EVENTS } from '../data/events.js';
import { answersOf } from './big-answers.js';
import { kindOf } from './big-questions.js';
import { officeAnswer } from './events.js';
import { liveProducts } from './projects.js';
import { productIncome, scaledEffects } from './question-prices.js';
import { STATS } from './staff.js';
import { sensibleValue } from './value.js';

// usual: the bot's own way of choosing. well, badly: the best and the worst answer by what the card shows. office: what
// the office would have done with the question by itself.
export const QUESTION_STYLES = ['usual', 'well', 'office', 'badly'];

// From here up a hint says that something will probably go well.
const PROBABLY = 0.65;

// Money counts in weeks of what the products bring in, since prices grow with that.
const inIncome = (s, fx) => sensibleValue(s, fx, 0, Math.max(20000, (productIncome(s) * 12) / 52));

function hardToReplace(s, id) {
  if (s.squads.some((q) => q.leadId === id)) return true;
  const p = s.staff.find((x) => x.id === id);
  return p?.assignment.type === 'project' && STATS.some((k) => s.staff.every((x) => x.skills[k] <= p.skills[k]));
}

// The answers from best to worst where the card says enough to tell. The others go by what their effects are worth.
const summit = ({ answers, worth }) => {
  const small = worth[1] > worth[0] ? [1, 0] : [0, 1];
  return answers[2].effects.gamble.p >= PROBABLY ? [2, 1, 0] : [...small, 2];
};
const RANKS = {
  conference_expo: ({ s }) => {
    const p = liveProducts(s).at(-1);
    return p && s.week - p.launchedWeek <= B.bigQuestions.freshWeeks ? [2, 1, 0] : [0, 1, 2];
  },
  ai_summit: summit, ai_summit_panel: summit, ai_summit_hackathon: summit,
  poached_by_bigco: ({ s, d }) => (hardToReplace(s, d.subjectId) ? [0, 2, 1] : [2, 1, 0]),
  big_customer_threat: ({ answers }) => (answers[1].effects.gamble?.p < 0.5 ? [1, 0] : [0, 1]),
};

function ranked(s, d, value) {
  const answers = answersOf(s, EVENTS[d.eventId], d.subjectId ?? null, d.vars);
  const worth = answers.map((a, i) => value(s, d, scaledEffects(a.effects ?? {}, d.vars?.priceScale ?? 1), i, inIncome));
  return RANKS[d.eventId]?.({ s, d, answers, worth }) ?? answers.map((a, i) => i).sort((a, b) => worth[b] - worth[a]);
}

// Whom each game's bot has answered about before, by question: the office settles a repeat on the same person another
// way. It is the player's own memory, so it isn't in the state.
const asked = new WeakMap();
function askedBefore(s, d) {
  if (!s.staff.some((p) => p.id === d.subjectId)) return false;
  if (!asked.has(s)) asked.set(s, new Set());
  const key = `${d.eventId}:${d.subjectId}`;
  const before = asked.get(s).has(key);
  asked.get(s).add(key);
  return before;
}

// Nobody answers a letter that the office gets, so a card in its place is passed on.
const byOffice = (s, d, repeat) => {
  const ev = EVENTS[d.eventId];
  return ev.letter ? ev.choices.length - 1 : officeAnswer(s, ev, d.subjectId ?? null, repeat);
};

// The answer to the big question that is open, with the best and the worst of those that can be given; null when the bot
// answers for itself. value(s, decision, effects, index, worthOf): how the bot values an answer, with worthOf for
// whatever it has no rule of its own for.
export function answerBig(s, style, value) {
  const d = s.pendingDecision;
  if (style === 'usual' || !d?.big) return null;
  const order = ranked(s, d, value).filter((i) => d.choices[i].available !== false);
  if (!order.length) return null;
  const [best, worst] = [order[0], order.at(-1)];
  const repeat = askedBefore(s, d);
  const office = style === 'office' ? byOffice(s, d, repeat) : null;
  const choice = style === 'badly' ? worst : order.includes(office) ? office : best;
  return { eventId: d.eventId, kind: kindOf(EVENTS[d.eventId]), choice, best, worst, open: [...order].sort((a, b) => a - b) };
}
