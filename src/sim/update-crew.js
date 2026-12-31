// Who the game suggests for an update while B.falling is on: people who are good at what the update needs, first those
// who can be spared and then some who are building new products. Pure, and draws no game randomness.
import { B } from './balance.js';
import { sum } from './util.js';
import { newFix } from './falling.js';
import { fallingOn } from './fade.js';
import { maintenanceNeed, shortOf } from './products.js';
import { planWork } from './work.js';
import { responding } from './responders.js';
import { STATS, defaultAssignment } from './staff.js';

export const here = (p) => p.mood !== 'away' && p.assignment.type !== 'sabbatical';
export const builds = (p) => p.role === 'engineer' || p.role === 'designer' || !!p.founder;

// How short maintenance would be without these people, 0 to 1.
export function shortWithout(state, ids) {
  const staff = state.staff.map((p) => (ids.includes(p.id) ? { ...p, assignment: { type: 'idle', targetId: null } } : p));
  return shortOf(planWork({ ...state, staff }).maintenance, maintenanceNeed(state));
}

// staffIds: who is ticked when the window opens, those who can be spared first; empty when nobody good is free. better:
// the best people who beat all of them at it, and what they do now. Null when switched off or without the product.
export function suggestUpdateCrew(state, productId) {
  const product = state.products.find((p) => p.id === productId);
  if (!fallingOn() || !product || product.killed) return null;
  const { good, least, most, better, short } = B.falling.suggest;
  const running = state.projects.find((j) => j.kind === 'update' && j.productId === productId);
  const { stat } = running?.fix ?? newFix(state, product);
  const value = (p) => (stat ? p.skills[stat] : sum(STATS.map((k) => p.skills[k])) / STATS.length);
  const able = state.staff.filter((p) => here(p) && builds(p) && p.mood !== 'burnout' && !responding(state, p.id)).sort((a, b) => value(b) - value(a));
  const projectOf = (p) => (p.assignment.type === 'project' ? state.projects.find((j) => j.id === p.assignment.targetId) : null);

  const picked = [];
  const spare = (p) => p.assignment.type === 'idle' || (p.assignment.type === defaultAssignment(p).type
    && (p.assignment.type !== 'maintenance' || shortWithout(state, [...picked, p.id]) <= short));
  const right = able.filter((p) => value(p) >= good);
  for (const p of right) if (picked.length < most && spare(p)) picked.push(p.id);
  // One at most from each new product, and never the only one at work on it, so none of them is left without anybody.
  const from = new Set();
  const alone = (p, j) => !state.staff.some((x) => x !== p && here(x) && projectOf(x) === j);
  for (const p of right) {
    const j = projectOf(p);
    if (picked.length >= least || j?.kind !== 'new' || from.has(j.id) || alone(p, j)) continue;
    from.add(j.id);
    picked.push(p.id);
  }

  const best = Math.max(-Infinity, ...able.filter((p) => picked.includes(p.id)).map(value));
  const updating = (p) => projectOf(p)?.kind === 'update';
  return {
    staffIds: picked,
    better: able.filter((p) => value(p) > best && !updating(p)).slice(0, better).map((p) => ({ staffId: p.id, value: value(p), assignment: { ...p.assignment } })),
  };
}
