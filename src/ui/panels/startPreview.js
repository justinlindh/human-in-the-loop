// What pressing Start would do, played on a copy of the game: how long the new product takes at this team's
// pace, and what the people picked for it leave behind.
import { dispatch } from '../../sim/index.js';
import { projectRates, weeksToShip } from '../../sim/work.js';
import { projectLabel, jobLabel } from './common.js';
import { agentsHere } from '../v2content.js';

const first = (p) => p.name.split(' ')[0];
export const nameList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// { weeks, leaving }, or null when the start would be refused. weeks is null when nothing would move it;
// leaving is one sentence for each thing that loses people.
export function startPreview(state, action, team) {
  const after = structuredClone(state);
  const res = dispatch(after, { type: 'startProject', ...action });
  if (!res.ok) return null;
  const moved = [];
  for (const id of team) {
    const was = state.staff.find((p) => p.id === id);
    if (dispatch(after, { type: 'assign', staffId: id, assignment: { type: 'project', targetId: res.projectId } }).ok) moved.push(was);
  }
  const rates = projectRates(after);
  const project = after.projects.find((j) => j.id === res.projectId);
  const leaving = [];
  const before = projectRates(state);
  for (const j of state.projects) {
    const gone = moved.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
    if (!gone.length) continue;
    const then = weeksToShip(j, before[j.id]);
    const now = weeksToShip(after.projects.find((x) => x.id === j.id), rates[j.id]);
    const late = then === null || (now !== null && now <= then) ? '' : now === null ? ' It stops.' : ` It ships ${now - then} wk later.`;
    leaving.push(`${nameList(gone.map(first))} ${gone.length === 1 ? 'leaves' : 'leave'} ${projectLabel(state, j)}.${late}`);
  }
  // Every other job somebody is taken off, each said once.
  const jobs = new Map();
  for (const p of moved) {
    const { type, targetId } = p.assignment;
    if (type === 'idle' || type === 'project') continue;
    const key = type === 'mentor' ? `mentor:${targetId}` : type;
    if (!jobs.has(key)) jobs.set(key, []);
    jobs.get(key).push(p);
  }
  for (const [key, gone] of jobs) {
    const [type, targetId] = key.split(':');
    const one = gone.length === 1;
    const who = nameList(gone.map(first));
    if (type === 'oversight') {
      const agents = agentsHere(state);
      const left = after.staff.some((p) => p.assignment.type === 'oversight');
      leaving.push(`${who} ${one ? 'stops' : 'stop'} checking the ${agents ? 'agents' : 'work'}.${left ? '' : ' Nobody is left checking.'}`);
    } else if (type === 'mentor') {
      const t = state.staff.find((p) => String(p.id) === targetId);
      leaving.push(`${who} ${one ? 'stops' : 'stop'} mentoring${t ? ` ${first(t)}` : ''}.`);
    } else {
      const words = jobLabel(state, type);
      leaving.push(`${who} ${one ? 'leaves' : 'leave'} ${words[0].toLowerCase()}${words.slice(1)}.`);
    }
  }
  return { weeks: weeksToShip(project, rates[project.id]), leaving };
}
