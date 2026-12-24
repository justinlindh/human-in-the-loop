import { B } from './balance.js';
import { registerSystem } from './registry.js';

// Since which week each person has had nothing to do, in state.flags.idleSince: { staffId: week }. Only work ends it:
// someone back from time off to no job goes on where they left off.
registerSystem('idle', ({ state }) => {
  const was = state.flags.idleSince ?? {};
  const since = {};
  for (const p of state.staff) {
    if (p.assignment.type === 'idle') since[p.id] = was[p.id] ?? state.week;
    else if (p.assignment.type === 'sabbatical' && was[p.id] !== undefined) since[p.id] = was[p.id];
  }
  state.flags.idleSince = since;
}, 11);

// Whether someone has said often enough that they have nothing to do.
export const idleSaidEnough = (state, p) => state.week - (state.flags.idleSince?.[p.id] ?? state.week) >= B.idleLineWeeks;
