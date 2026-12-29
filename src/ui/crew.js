// The crew already picked when work starts on something that exists: free people first, then those maintenance
// can spare, and one more off maintenance only when the work would not move without them.
import { freeOf } from './releaseCrew.js';
import { startPreview } from './panels/startPreview.js';
import { planWork } from '../sim/work.js';
import { maintenanceNeed, shortOf } from '../sim/products.js';

export const USUAL_CREW = 3;
export const SHORT = 0.05; // the shortage the needs list warns above
// Too slow to take from maintenance on their own: past this many weeks and this many times the fastest.
const SLOW_WEEKS = 26;
const SLOW_TIMES = 2;
export const builds = (p) => p.role === 'engineer' || p.role === 'designer' || !!p.founder;

// How short maintenance would be with these people gone from it, 0 to 1.
export function shortWithout(state, ids) {
  const gone = new Set(ids);
  const staff = state.staff.map((p) => (gone.has(p.id) ? { ...p, assignment: { type: 'idle', targetId: null } } : p));
  return shortOf(planWork({ ...state, staff }).maintenance, maintenanceNeed(state));
}

// Ids, in the order picked, for a `startProject` action. Nobody is taken off another project or problem.
export function suggestCrew(state, action) {
  const squads = new Set((state.squads ?? []).flatMap((q) => q.crewIds ?? []));
  const did = new Set(state.flags?.releaseCrew?.[action.productId] ?? []);
  const shippedFirst = (a, b) => did.has(b.id) - did.has(a.id);
  const free = freeOf(state, state.staff.map((p) => p.id)).filter(builds).sort(shippedFirst);
  const idle = (p) => p.assignment.type === 'idle';
  const picked = [];
  for (const p of free) if (idle(p) && (did.has(p.id) || picked.length < USUAL_CREW)) picked.push(p.id);
  for (const p of free) {
    if (picked.length >= USUAL_CREW) break;
    if (idle(p) || squads.has(p.id)) continue;
    if (p.assignment.type !== 'maintenance' || shortWithout(state, [...picked, p.id]) <= SHORT) picked.push(p.id);
  }
  // null when nothing would move it; a start the game would refuse has no weeks to judge by.
  const weeksWith = (ids) => (ids.length ? startPreview(state, action, ids)?.weeks : null);
  if (weeksWith(picked) === null) {
    // The one who leaves maintenance least short, among those with whom the work gets done, passing over
    // anybody far too slow at it.
    const rest = free.filter((p) => !picked.includes(p.id))
      .map((p) => ({ p, short: shortWithout(state, [...picked, p.id]), weeks: weeksWith([...picked, p.id]) }))
      .sort((a, b) => a.short - b.short || shippedFirst(a.p, b.p));
    const able = rest.filter((r) => r.weeks !== null);
    const fastest = Math.min(...able.map((r) => r.weeks));
    const one = able.find((r) => r.weeks <= SLOW_WEEKS || r.weeks <= SLOW_TIMES * fastest) ?? rest[0];
    if (one) picked.push(one.p.id);
  }
  return picked;
}
