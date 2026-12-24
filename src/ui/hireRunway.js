// What a hire for a failing product would leave in the bank, in words, kept current. It warns, and never
// stands in the way of the hire.
import { h, setText, setHidden, toggleClass } from './dom.js';
import { runwayAfterHire } from '../sim/hire-runway.js';

export function runwayWords({ weeks }) {
  if (weeks === null) return null;
  if (weeks === 0) return 'Hiring would leave no cash';
  return `Hiring would leave about ${weeks} week${weeks === 1 ? '' : 's'} of cash`;
}

// ask is { job, candidateId? }. Working it out replays the company's payments, so it is only done again
// when something it counts has moved.
export function runwayLine(ask) {
  const el = h('div.hud-runway');
  let seen = null;
  function update(s) {
    const key = [s.week, s.cash, s.staff.length, s.fame, JSON.stringify(s.policies ?? {}), s.candidates.map((c) => c.id).join()].join('|');
    if (key === seen) return;
    seen = key;
    const r = runwayAfterHire(s, ask);
    const words = runwayWords(r);
    setText(el, words ?? '');
    setHidden(el, !words);
    toggleClass(el, 'warn', r.warn);
  }
  return { el, update };
}
