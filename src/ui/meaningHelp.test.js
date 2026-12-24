import { describe, expect, it } from 'vitest';
import { meaningHelp } from './meaningHelp.js';

const person = (id, seniority, type = 'idle', targetId = null) => ({ id, seniority, assignment: { type, targetId } });
const company = (staff, over = {}) => ({ staff, projects: [], policies: {}, ...over });
const helps = (s, i = 0) => meaningHelp(s, s.staff[i]).split('Helps: ')[1] ?? null;

describe('what brings meaning back', () => {
  it('offers a senior mentoring and a hard problem, a mid only mentoring', () => {
    expect(helps(company([person('a', 'senior'), person('b', 'junior')]))).toBe('mentoring a junior or a hard problem.');
    expect(helps(company([person('a', 'mid'), person('b', 'junior')]))).toBe('mentoring a junior.');
  });

  it('offers no mentoring with no junior free', () => {
    expect(helps(company([person('a', 'mid')]))).toBe(null);
    expect(helps(company([person('a', 'mid'), person('b', 'junior'), { ...person('c', 'senior'), menteeId: 'b' }]))).toBe(null);
  });

  it('gives a junior a mentor, and anyone the craft project or a sabbatical when there is one', () => {
    const s = company([person('a', 'junior'), person('b', 'mid')], { projects: [{ kind: 'craft' }], policies: { sabbatical: true } });
    expect(helps(s)).toBe('having a mentor, the craft project or a sabbatical.');
  });
});
