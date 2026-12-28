// Who shipped each product's latest release and hasn't been given other work since, in state.flags.releaseCrew:
// { productId: [staffId] }. Absent until something ships, and a product whose crew has all moved on has no entry.
// Only an action gives people other work: what they fall back to by themselves (their role's usual job, or whatever the
// office's chores send them to) keeps them in it.
import { defaultAssignment } from './staff.js';

const jobOf = (p) => `${p.assignment.type}:${p.assignment.targetId ?? ''}`;
const unclaimed = (p) => ['idle', 'sabbatical', defaultAssignment(p).type].includes(p.assignment.type);

function keepCrews(state, keep) {
  const crews = state.flags.releaseCrew;
  if (!crews) return;
  for (const [productId, crew] of Object.entries(crews)) {
    const left = crew.filter(keep);
    if (!left.length) delete crews[productId];
    else if (left.length < crew.length) crews[productId] = left;
  }
}

// The job of everyone before an action, for dropFromCrews after it. Null while there is no crew to look after.
export const jobsBefore = (state) => (state.flags.releaseCrew ? new Map(state.staff.map((p) => [p.id, jobOf(p)])) : null);

// Drops whoever has left and, given the jobs from before an action, whoever that action gave other work.
export function dropFromCrews(state, before = null) {
  const people = new Map(state.staff.map((p) => [p.id, p]));
  keepCrews(state, (id) => {
    const p = people.get(id);
    return !!p && (!before || before.get(id) === jobOf(p) || unclaimed(p));
  });
}

// Notes the team of a release. Each of them belongs only to the last thing they shipped.
export function noteReleaseCrew(state, product, team) {
  const ids = team.map((p) => p.id);
  state.flags.releaseCrew ??= {};
  keepCrews(state, (id) => !ids.includes(id));
  if (ids.length) state.flags.releaseCrew[product.id] = ids;
  else delete state.flags.releaseCrew[product.id];
}
