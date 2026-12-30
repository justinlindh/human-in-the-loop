// Who the game suggests for an update while B.falling is on: people who are good at what the update needs and whom
// maintenance can spare. Pure, and draws no game randomness.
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

// staffIds: who is ticked when the window opens, the best first; empty when nobody can be spared. better: the best people
// who beat all of them at it, and what they do now. Null when switched off or without the product.
export function suggestUpdateCrew(state, productId) {
  const product = state.products.find((p) => p.id === productId);
  if (!fallingOn() || !product || product.killed) return null;
  const { good, least, most, better, short } = B.falling.suggest;
  const running = state.projects.find((j) => j.kind === 'update' && j.productId === productId);
  const { stat } = running?.fix ?? newFix(state, product);
  const value = (p) => (stat ? p.skills[stat] : sum(STATS.map((k) => p.skills[k])) / STATS.length);
  const able = state.staff.filter((p) => here(p) && builds(p) && p.mood !== 'burnout' && !responding(state, p.id)).sort((a, b) => value(b) - value(a));

  const picked = [];
  const spare = (p) => p.assignment.type === 'idle' || (p.assignment.type === defaultAssignment(p).type
    && (p.assignment.type !== 'maintenance' || shortWithout(state, [...picked, p.id]) <= short));
  const pick = (upTo, fits) => { for (const p of able) if (picked.length < upTo && !picked.includes(p.id) && fits(p) && spare(p)) picked.push(p.id); };
  pick(most, (p) => value(p) >= good);
  pick(least, () => true);

  const best = Math.max(-Infinity, ...able.filter((p) => picked.includes(p.id)).map(value));
  const updating = (p) => p.assignment.type === 'project' && state.projects.some((j) => j.id === p.assignment.targetId && j.kind === 'update');
  return {
    staffIds: picked,
    better: able.filter((p) => value(p) > best && !updating(p)).slice(0, better).map((p) => ({ staffId: p.id, value: value(p), assignment: { ...p.assignment } })),
  };
}
