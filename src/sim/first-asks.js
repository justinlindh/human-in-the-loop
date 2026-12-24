import { B } from './balance.js';
import { EVENTS } from '../data/events.js';

// Questions the player gets until they have seen each once (`firstAsk` in the event's data). state.firstAsksSeen
// lists the ones this company's player has seen: a card once it opens, a Yak message or a letter once it is on
// screen or answered.

const unseenFirst = (state, ev) => !!ev?.firstAsk && !(state.firstAsksSeen ?? []).includes(ev.id);

// Whether a roll of this event goes to the player rather than being settled by the office.
export const asksFirst = (state, ev) => unseenFirst(state, ev)
  && (ev.firstAsk !== 'whenQuiet' || (!(state.asks ?? []).length && !state.pendingDecision));

// Whether its question can't run out: the player hasn't seen an `untilSeen` event yet.
export const waitsUntilSeen = (state, ev) => ev?.firstAsk === 'untilSeen' && unseenFirst(state, ev);

// Whether a question that matters is already waiting, so another roll of it does nothing.
export const firstAskWaiting = (state, ev) => ev.firstAsk !== 'whenQuiet' && unseenFirst(state, ev)
  && (state.asks ?? []).some((a) => a.ref?.eventId === ev.id);

export function noteFirstAskSeen(state, eventId) {
  if (unseenFirst(state, EVENTS[eventId])) (state.firstAsksSeen ??= []).push(eventId);
}

// One that went away unseen may come again after B.askRates.firstAskRetryWeeks, or after its own cooldown if
// that ends sooner, and about the same person too.
export function firstAskMissed(state, eventId, subjectId = null) {
  if (!unseenFirst(state, EVENTS[eventId])) return;
  const cooldown = state.flags[`cd_${eventId}`];
  if (cooldown !== undefined) state.flags[`cd_${eventId}`] = Math.min(cooldown, state.week + B.askRates.firstAskRetryWeeks);
  const met = state.flags.eventSubjects?.[eventId];
  if (met) state.flags.eventSubjects[eventId] = met.filter((id) => id !== subjectId);
}
