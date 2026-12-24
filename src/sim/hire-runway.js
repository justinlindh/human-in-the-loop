// How long the cash would last after a hire (#2248), for a failing product nobody on the team can help.
import { B } from './balance.js';
import { runway } from './needs.js';
import { hireFee } from './staff.js';
import { offered } from './advisors.js';

// Upkeep on a failing product takes an engineer, even where another role's jobs include it.
export const canTake = (p, job) => offered(p, job) && (job !== 'maintenance' || p.role === 'engineer');

// { weeks, warn, seniority } for a candidate, or without one for the cheapest listed person who can do the job.
// With nobody listed it goes by a typical mid-level salary.
export function runwayAfterHire(state, { job, candidateId }) {
  const who = state.candidates.find((c) => c.id === candidateId)
    ?? state.candidates.filter((c) => canTake(c, job)).reduce((a, b) => (a && a.salary <= b.salary ? a : b), null)
    ?? { seniority: 'mid', salary: B.salary.mid, assignment: { type: 'idle', targetId: null } };
  const after = { ...state, cash: state.cash - hireFee(state, who), staff: [...state.staff, who] };
  const weeks = after.cash < 0 ? 0 : runway(after).weeks;
  return { weeks, warn: weeks !== null && weeks < B.hireWarnWeeks, seniority: who.seniority };
}
