// Brings a save up to the big questions (B.bigQuestions) as it loads. Loading a save that has them changes nothing.
import { B } from './balance.js';
import { bigOf, kindOf } from './big-questions.js';
import { resolveSubjects } from './events.js';
import { choiceEffects } from './choice-effects.js';
import { costOf } from './question-prices.js';
import { EVENTS } from '../data/events.js';
import { MAIL_TEMPLATES } from '../data/mail.js';

const BIG_LETTERS = MAIL_TEMPLATES.filter((t) => t.big);

// When the player last saw each kind. A cooldown tells the week a question last came up, asksSeen whether one was ever
// on screen. One that still waits, or that the office settled, was not seen that week, so nothing is known of its kind.
function lastSeen(state) {
  const seen = {};
  const note = (ev, key, readyAgain, cooldown) => {
    if (!cooldown || !readyAgain || !(state.asksSeen ?? []).includes(key)) return;
    const came = readyAgain - cooldown;
    const unseen = state.asks.some((a) => (a.ref?.eventId ?? `mail:${a.ref?.template}`) === key)
      || (state.officeLog ?? []).some((e) => e.how === 'settled' && e.eventId === key && e.week >= came);
    if (!unseen && came <= state.week) seen[kindOf(ev)] = Math.max(seen[kindOf(ev)] ?? -Infinity, came);
  };
  for (const ev of Object.values(EVENTS)) if (ev.big && !ev.letter) note(ev, ev.id, state.flags[`cd_${ev.id}`], ev.cooldownWeeks);
  for (const t of BIG_LETTERS) note(t, `mail:${t.id}`, state.flags[`mcd_${t.id}`], B.mail.templateCooldown);
  const open = EVENTS[state.pendingDecision?.eventId];
  // The calendar brings SaaSCon and the Summit back by itself.
  if (open?.big && open.cooldownWeeks) seen[kindOf(open)] = state.week;
  return seen;
}

// The question a waiting letter stands for: its own card, or for a recruiter's the one about the person they want.
function questionFor(state, { template, mc }) {
  const card = EVENTS[`mail:${template}`];
  if (card) return { eventId: card.id, subjectId: mc.productId };
  const person = resolveSubjects(state, EVENTS.poached_by_bigco).find((p) => p.id === mc.staffId);
  return person ? { eventId: 'poached_by_bigco', subjectId: person.id } : null;
}

export function bringBigQuestions(state) {
  state.bigAsked ??= lastSeen(state);
  for (const ask of state.asks) if (BIG_LETTERS.some((t) => t.id === ask.ref?.template)) ask.ref = questionFor(state, ask.ref);
  state.asks = state.asks.filter((a) => a.ref);
  for (const ask of state.asks) {
    ask.big = bigOf(EVENTS[ask.ref.eventId]);
    if (ask.big) Object.assign(ask, { kind: 'decision', expiresWeek: null });
  }
  const d = state.pendingDecision;
  if (!d || !EVENTS[d.eventId] || 'priceScale' in d) return;
  // An open card keeps the answers and the prices it opened with.
  Object.assign(d, { big: bigOf(EVENTS[d.eventId]), priceScale: 1, from: null });
  const parts = choiceEffects(state, d);
  d.choices.forEach((c, i) => { c.cost = costOf(state, parts[i] ?? []); });
}
