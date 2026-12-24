// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createGame, dispatch } from '../sim/index.js';
import { openEventPrompt } from '../sim/prompts.js';
import { EVENTS } from '../data/events.js';
import { unansweredLabel, timeLeft } from './smallPrompt.js';
import { createSmallQuestion } from './hud/smallQuestion.js';

function asked() {
  const s = createGame({ seed: 3 });
  const ctx = { state: s, rng: { s: 1 }, emit: () => {} };
  openEventPrompt(ctx, EVENTS.tabs_or_spaces, null, { size: 'small' });
  return s;
}

it('says what is done if nobody answers, and how long is left', () => {
  const s = asked();
  const p = s.chatPrompts[0];
  expect(p.options.map((o) => o.label)).toContain(unansweredLabel(s, p));
  expect(timeLeft(s, p, 41.2)).toBe('42s of play left');
  expect(timeLeft(s, p)).toMatch(/weeks to answer|Last week/);
  dispatch(s, { type: 'promptShown', promptId: p.id });
  expect(timeLeft(s, p)).toBe('Open for 2 minutes of play');
});

it('lists no Meaning under a reply until Meaning is revealed', () => {
  const s = createGame({ seed: 3 });
  const who = s.staff[0];
  openEventPrompt({ state: s, rng: { s: 1 }, emit: () => {} }, EVENTS.senior_grumble, who.id, { size: 'small' });
  const figures = () => {
    const view = createSmallQuestion({ answer: () => {}, shown: () => {}, secondsLeft: () => null });
    view.update(s);
    return [...view.el.querySelectorAll('.hud-fig')].map((x) => x.textContent).join(' ');
  };
  s.unlocks = { ...s.unlocks, meaning: null };
  expect(figures()).not.toContain('Meaning');
  s.unlocks.meaning = s.week;
  expect(figures()).toContain('Meaning');
});

it('asks in the chat and answers on a press', () => {
  const s = asked();
  const answer = vi.fn();
  const view = createSmallQuestion({ answer, shown: () => {}, secondsLeft: () => null });
  document.body.append(view.el);
  view.update(s);
  expect(view.el.hidden).toBe(false);
  expect(view.el.textContent).toContain("If you don't answer");
  view.el.querySelector('button').click();
  expect(answer).toHaveBeenCalledWith(s.chatPrompts[0].id, 0);
  s.chatPrompts[0].resolved = { choice: 0, week: s.week };
  view.update(s);
  expect(view.el.hidden).toBe(true);
});
