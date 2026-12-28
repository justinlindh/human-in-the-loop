// The crew already picked when work starts on something that exists: whoever shipped it last and is free, then
// free builders up to a usual crew.
import { freeOf } from './releaseCrew.js';

export const USUAL_CREW = 3;
export const builds = (p) => p.role === 'engineer' || p.role === 'designer' || !!p.founder;

// Ids, in the order picked. A job somebody is doing is never emptied by the suggestion, except to keep the
// crew itself from being empty; upkeep crews stay where their squad put them.
export function suggestCrew(state, { productId } = {}) {
  const upkeep = new Set((state.squads ?? []).flatMap((q) => q.crewIds ?? []));
  const able = (p) => builds(p) && !upkeep.has(p.id);
  const shipped = freeOf(state, state.flags?.releaseCrew?.[productId]).filter(able);
  const idle = (p) => (p.assignment?.type === 'idle' ? 0 : 1);
  const others = freeOf(state, state.staff.map((p) => p.id))
    .filter((p) => able(p) && !shipped.some((x) => x.id === p.id))
    .sort((a, b) => idle(a) - idle(b));
  const left = {};
  for (const p of state.staff) left[p.assignment?.type] = (left[p.assignment?.type] ?? 0) + 1;
  const picked = [];
  const take = (p) => {
    const type = p.assignment?.type;
    if (type !== 'idle') {
      if (left[type] < 2) return;
      left[type]--;
    }
    picked.push(p.id);
  };
  shipped.forEach(take);
  for (const p of others) {
    if (picked.length >= USUAL_CREW) break;
    take(p);
  }
  if (!picked.length && (shipped[0] ?? others[0])) picked.push((shipped[0] ?? others[0]).id);
  return picked;
}
