// The big questions about money, people and chances (B.bigQuestions): which ones they are, and when one may come up.
import { B } from './balance.js';
import { EVENTS } from '../data/events.js';
import { MAIL_TEMPLATES } from '../data/mail.js';

export const bigOn = () => B.bigQuestions.enabled && B.falling.enabled && B.squadLeads.enabled;

// What a question is about when it is a big one: 'money', 'people' or 'chance'; null for any other.
export const bigOf = (ev) => (bigOn() && ev?.big) || null;

// Questions of one kind count as one. ev: an event or a letter's template.
export const kindOf = (ev) => ev.bigKind ?? ev.id;

const LETTERS = Object.fromEntries(MAIL_TEMPLATES.map((t) => [t.id, t]));
const askedBy = (ask) => EVENTS[ask.ref?.eventId] ?? LETTERS[ask.ref?.template];

// The calendar sets when these come up, so their rest counts from that week and not from when the card opened.
const ON_THE_CALENDAR = new Set(['saascon', 'ai_summit']);

// Where a big question stands in the line, between those that must be answered and the everyday ones.
export const bigRank = (ev) => (kindOf(ev) === 'deals_open' || ON_THE_CALENDAR.has(kindOf(ev)) ? 0.6 : 0.65);

// Why a question that would come up now doesn't: its kind 'rests', or already 'waits', or the line is 'full'. Null when
// it may come, as any small one may and any that comes once a game.
export function held(state, ev) {
  if (!bigOf(ev) || ev.onceBig) return null;
  const kind = kindOf(ev);
  const same = (other) => !!other?.big && kindOf(other) === kind;
  if (state.week < (state.bigAsked?.[kind] ?? -Infinity) + (ev.rests ?? B.bigQuestions.rests)) return 'rests';
  const asks = state.asks ?? [];
  if (asks.some((a) => same(askedBy(a))) || same(EVENTS[state.pendingDecision?.eventId])
    || state.scheduled.some((x) => x.kind === 'event' && same(EVENTS[x.payload?.eventId]))) return 'waits';
  const waiting = asks.map(askedBy).filter((x) => x?.big && !x.onceBig).length;
  return waiting >= B.bigQuestions.waiting ? 'full' : null;
}

// A big question is on screen, so its kind rests. raisedWeek: the week it came up.
export function noteBigAsked(state, ev, raisedWeek) {
  if (!bigOf(ev)) return;
  state.bigAsked ??= {};
  state.bigAsked[kindOf(ev)] = ON_THE_CALENDAR.has(kindOf(ev)) ? raisedWeek : state.week;
}

export function addBigFields(state) {
  state.bigAsked ??= {};
}
