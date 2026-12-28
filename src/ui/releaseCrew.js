// The team that shipped a release and has joined no other project since (state.flags.releaseCrew), which the
// launch card, the needs list and the New Product form offer a new product to.
import { B } from './content.js';
import { isAvailable } from './panels/common.js';

export const breatherWeeks = () => B.needsYou.crewBreatherWeeks ?? 3;

// Who of a crew a new project can have: a standing job (maintenance, support) is left for it, another project isn't.
export const freeOf = (s, ids) => (ids ?? []).map((id) => s.staff.find((p) => p.id === id))
  .filter((p) => p && isAvailable(p) && p.assignment?.type !== 'project');

// Newest release first, only crews with somebody free; `idle` are those with nothing to do. `fresh` while the crew
// is not yet to be asked about.
export function releaseCrews(s) {
  const out = [];
  for (const [id, ids] of Object.entries(s.flags?.releaseCrew ?? {})) {
    const product = s.products.find((p) => p.id === id && !p.killed);
    const week = s.flags.releasedWeek?.[id];
    if (!product || week === undefined) continue;
    const free = freeOf(s, ids);
    const idle = free.filter((p) => p.assignment.type === 'idle');
    if (free.length) out.push({ product, week, free, idle, fresh: s.week - week < breatherWeeks() });
  }
  return out.sort((a, b) => b.week - a.week);
}

// Who is left out of "nothing to do" for now.
export const breathing = (s) => new Set(releaseCrews(s).filter((c) => c.fresh).flatMap((c) => c.idle.map((p) => p.id)));
