// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { assignmentOptions, mentorOf, menteeOf, mentoringText } from './common.js';
import { game } from '../../../tests/sim/helpers.js';

const person = (id, name, seniority, extra = {}) => ({ id, name, seniority, role: 'engineer', mood: 'ok', traits: [], skills: { building: 50, craft: 50, rigor: 50, ideas: 50 }, strain: 0, meaning: 80, assignment: { type: 'maintenance', targetId: null }, ...extra });
const company = (mentor = {}, junior = {}) => ({
  ...game(1),
  staff: [person('s', 'Sam Lee', 'senior', { menteeId: 'j', ...mentor }), person('j', 'Priya Rao', 'junior', junior)],
});

describe('mentoring beside a job', () => {
  it('is read from the mentor, from both sides', () => {
    const s = company();
    expect(menteeOf(s, s.staff[0]).id).toBe('j');
    expect(mentorOf(s, s.staff[1]).id).toBe('s');
    expect(mentoringText(s, s.staff[0])).toBe('Mentoring Priya');
    expect(mentoringText(s, s.staff[1])).toBe('Mentored by Sam');
  });

  it('says it is paused while either of them is away', () => {
    const s = company({ mood: 'away' });
    expect(mentoringText(s, s.staff[0])).toBe('Mentoring Priya (paused while Sam is away)');
    expect(mentoringText(s, s.staff[1])).toBe('Mentored by Sam (paused while Sam is away)');
  });

  it('is not one of the jobs', () => {
    const s = company({ menteeId: null });
    expect(assignmentOptions(s, s.staff[0]).map((o) => o.type)).not.toContain('mentor');
    expect(mentoringText(s, s.staff[0])).toBe('');
  });
});
