// Theme packs (#547): which cosmetic packs this company was founded with. state.founding.packs is
// fixed for the run; a state without it (an older save, or a build whose sim predates packs) has
// the two base packs. `?packs=a,b` overrides it for previews and checks.

export const BASE_PACKS = ['cubicle_classics', 'incubator_season'];
// Packs earned by play: each shows as a medallion in the trophy case when it is on.
export const EARNED_PACKS = ['throwback', 'incident_room', 'rival_trophies'];

const query = new URLSearchParams(globalThis.location?.search ?? '').get('packs');

export function packsOf(state) {
  if (query != null) return new Set(query.split(',').map((x) => x.trim()).filter(Boolean));
  const list = state?.founding?.packs;
  return new Set(Array.isArray(list) ? list : BASE_PACKS);
}

export const packOn = (state, id) => packsOf(state).has(id);
