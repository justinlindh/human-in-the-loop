// A small question (a chat prompt of size 'small') says what happens if it is left alone, and for how long it
// stays open.
import { B } from '../sim/balance.js';
import { EVENTS } from '../data/events.js';
import { unansweredChoice } from '../sim/events.js';
import { defaultChoiceOf } from '../sim/asks.js';

export const openSmall = (s) => (s?.chatPrompts ?? []).filter((p) => p.size === 'small' && !p.resolved);

// The reply taken for the player when nobody answers, or null when nothing is done.
export function unansweredLabel(s, p) {
  const ev = EVENTS[p.kind];
  if (!ev) return null;
  const subject = s.flags?.promptCtx?.[p.id]?.subjectId ?? null;
  const i = unansweredChoice(s, ev, ev.yak ? ev.yak.ignore : defaultChoiceOf(ev), subject);
  return Number.isInteger(i) ? p.options[i]?.label ?? null : null;
}

export const ifLeft = (s, p) => {
  const label = unansweredLabel(s, p);
  return label ? `If you don't answer: ${label}` : "If you don't answer, nothing is done";
};

// `secs` is what the presentation clock has left for a prompt it is counting, or null. A prompt nobody has seen
// yet runs out by weeks.
export function timeLeft(s, p, secs = null) {
  if (secs !== null) return `${Math.max(1, Math.ceil(secs))}s of play left`;
  if (B.pacing.shownExpiry && p.shownWeek != null) {
    const mins = Math.round(B.attention.openExpiry / 60);
    return `Open for ${mins} ${mins === 1 ? 'minute' : 'minutes'} of play`;
  }
  const weeks = Math.max(1, (p.expiresWeek ?? s.week + 1) - s.week);
  return weeks <= 1 ? 'Last week to answer' : `${weeks} weeks to answer`;
}
