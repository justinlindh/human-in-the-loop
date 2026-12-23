// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createGame } from '../../sim/index.js';
import { goalsCount, goalsPanel } from './goals.js';

const game = () => {
  const s = createGame(7);
  s.goals ??= {};
  return s;
};

describe('the goals tab', () => {
  it('lists the goals with a count, and ticks one off when it is done', () => {
    const s = game();
    s.goals = { first_launch: { done: false, week: null }, first_hire: { done: false, week: null } };
    const panel = goalsPanel();
    panel.update(s);
    expect(panel.el.querySelectorAll('.goal').length).toBe(2);
    expect(panel.el.querySelector('.goalcount').textContent).toBe(goalsCount(s));
    const first = panel.el.querySelector('.goal');
    panel.update(s);
    expect(panel.el.querySelector('.goal')).toBe(first);
    s.goals.first_launch = { done: true, week: s.week };
    panel.update(s);
    expect(panel.el.querySelectorAll('.goal.done').length).toBe(1);
  });
});
