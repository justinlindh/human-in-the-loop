// What a person would add to a project: their one or two strongest parts, as one to three dots, from the sim's
// own figures for them as if they were on it. Dots are measured against the most anyone on the team adds to any
// one part, so two people in the same list compare at a glance. Whether somebody helps at all is judged on their
// own weekly effort, so a strong colleague never turns a working builder into no help.
import { h } from './dom.js';
import { icon } from './icons.js';
import { STATS } from './stats.js';
import { personEffort, personPoints } from '../sim/work.js';

// Somebody hardly helps when their weekly effort, all four parts together, is under this share of what they would
// put in as an ordinary engineer: same level, seniority and condition. Sales sits near a tenth, support near a
// quarter, marketing and security near two fifths.
const HARDLY = 0.18;
// Share of the team's best that earns three and two dots on a part, and that names a second part at all.
const THREE = 0.66, TWO = 0.33, SECOND = 0.15;
const DOTS_SAID = ['', 'a little', 'a fair amount', 'a lot'];

const placed = (p, projectId) => ({ ...p, assignment: { type: 'project', targetId: projectId } });

export function addsScale(state, projectId = null) {
  return Math.max(0, ...state.staff.flatMap((p) => Object.values(personPoints(state, placed(p, projectId)))));
}

const effortOf = (state, p) => Object.values(personEffort(state, p)).reduce((a, b) => a + b, 0);

// [{ stat, dots }], strongest first, at most two; empty for somebody who hardly helps.
export function addsOf(state, person, { projectId = null, scale = addsScale(state, projectId) } = {}) {
  const on = placed(person, projectId);
  const effort = effortOf(state, on);
  if (!scale || !effort || effort < HARDLY * effortOf(state, { ...on, role: 'engineer', founder: false })) return [];
  const pts = personPoints(state, on);
  return [...STATS].sort((a, b) => pts[b.id] - pts[a.id]).slice(0, 2).map((stat, i) => {
    const share = pts[stat.id] / scale;
    return { stat, dots: share >= THREE ? 3 : share >= TWO ? 2 : i === 0 || share >= SECOND ? 1 : 0 };
  }).filter((x) => x.dots);
}

export function addsLine(state, person, opts) {
  const adds = addsOf(state, person, opts);
  if (!adds.length) return h('span.adds.none', { text: 'Hardly helps here' });
  const said = `Adds ${adds.map((a) => `${DOTS_SAID[a.dots]} of ${a.stat.product}`).join(', ')}`;
  return h('span.adds', { title: said, 'aria-label': said }, ...adds.map((a) => h('span.add', null,
    icon(a.stat.icon, { size: 12 }), ` ${a.stat.product} `,
    h('span.dots', { 'aria-hidden': 'true' }, ...[1, 2, 3].map((n) => h('i', { class: n <= a.dots ? 'full' : '' }))))));
}
