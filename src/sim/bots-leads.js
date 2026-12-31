// How a bot plays its squads with B.squadLeads on: who leads them, and how much of the work it hands out itself. With
// the switch off, or played by hand, the bot does what it does anyway.
import { B } from './balance.js';
import { isUnlocked } from './unlocks.js';
import { SQUAD_NAMES } from '../data/squads.js';
import { isPicked } from './bots-updates.js';
import { leadInfo, leftToAgents, rightJob } from './squad-leads.js';
import { leadGood, leadsOn, squadOf } from './squads.js';

// hand: no squads of its own. good, weak: squads led by the highest level, or by the lowest that isn't a junior.
// watched: weak leads, and the bot places whoever has waited B.squadLeads.tellWeeks. nobody: squads without a lead,
// each put on a project that has nobody. mixed: the squads take turns with a weak, an okay and a good lead.
export const LEAD_STYLES = ['hand', 'good', 'weak', 'watched', 'nobody', 'mixed'];

// Whether the bot leaves the members of its squads to the squads.
export const squadsPlace = (style) => leadsOn() && style !== 'hand';

const SQUAD = 5;
const LOOK_AGAIN = 52;
const LEADS = { good: ['good'], weak: ['weak'], watched: ['weak'], mixed: ['weak', 'okay', 'good'] };

// When each game's bot last chose a squad's lead. It is the player's own memory, so it isn't in the state.
const looked = new WeakMap();

const builds = (p) => p.role === 'engineer' || p.role === 'designer' || !!p.founder;
const people = (s, ids) => ids.map((id) => s.staff.find((p) => p.id === id)).filter(Boolean);
const onProject = (s, p) => p.assignment.type === 'project' && s.projects.some((j) => j.id === p.assignment.targetId);

function formSquads(s, dispatch) {
  const smallest = (max) => s.squads.filter((q) => q.memberIds.length < max).sort((a, b) => a.memberIds.length - b.memberIds.length)[0];
  for (const p of s.staff.filter((x) => builds(x) && x.mood !== 'away' && !squadOf(s, x.id))) {
    const room = smallest(SQUAD) ?? (s.squads.length < B.squadMax ? null : smallest(B.squadMaxMembers));
    if (room) dispatch(s, { type: 'setSquadMembers', squadId: room.id, memberIds: [...room.memberIds, p.id] });
    else dispatch(s, { type: 'createSquad', name: SQUAD_NAMES[s.squads.length], memberIds: [p.id] });
  }
}

export function pickLead(members, kind) {
  const grown = members.filter((p) => p.seniority !== 'junior');
  const by = { good: (p) => -p.level, weak: (p) => p.level, okay: (p) => Math.abs(leadGood(p) - (B.squadLeads.okay + B.squadLeads.good) / 2) }[kind];
  return [...(kind === 'good' || !grown.length ? members : grown)].sort((a, b) => by(a) - by(b))[0] ?? null;
}

function chooseLeads(s, kinds, dispatch) {
  const last = looked.get(s) ?? looked.set(s, new Map()).get(s);
  s.squads.forEach((q, i) => {
    if (q.leadId && s.week - (last.get(q.id) ?? -Infinity) < LOOK_AGAIN) return;
    const lead = pickLead(people(s, q.memberIds), kinds[i % kinds.length]);
    if (lead && dispatch(s, { type: 'setSquadLead', squadId: q.id, staffId: lead.id }).ok) last.set(q.id, s.week);
  });
}

// Before the bot's own turn: everybody who builds is in a squad, and the squads have their leads.
export function gatherSquads(s, style, dispatch) {
  if (s.gameOver || !squadsPlace(style) || !isUnlocked(s, 'squads')) return;
  formSquads(s, dispatch);
  if (LEADS[style]) chooseLeads(s, LEADS[style], dispatch);
}

function placeWaiting(s, dispatch) {
  for (const q of s.squads) {
    for (const w of [...(q.waiting ?? [])]) {
      const [p] = people(s, [w.staffId]);
      if (p?.assignment.type !== 'idle' || s.week - w.since < B.squadLeads.tellWeeks) continue;
      const job = rightJob(s, p);
      if (job) dispatch(s, { type: 'assign', staffId: p.id, assignment: job });
    }
  }
}

// Every project nobody is on gets a squad that has none, new products first. Updates are left to the agents, if any.
function postSquads(s, dispatch) {
  const alone = s.projects.filter((j) => !isPicked(s, j.id) && !leftToAgents(s, j) && !s.staff.some((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id));
  for (const j of alone.sort((a, b) => (b.kind === 'new') - (a.kind === 'new'))) {
    for (const q of s.squads) {
      if (q.posting.type === 'project' && s.projects.some((x) => x.id === q.posting.targetId)) continue;
      const exclude = people(s, q.memberIds).filter((p) => onProject(s, p)).map((p) => p.id);
      if (dispatch(s, { type: 'postSquad', squadId: q.id, posting: { type: 'project', targetId: j.id }, exclude }).ok) break;
    }
  }
}

// After the bot's own turn. Whoever it put on a job that is never done goes back to the lead at once.
export function runSquads(s, style, dispatch) {
  if (s.gameOver || !squadsPlace(style)) return;
  if (style === 'nobody') postSquads(s, dispatch);
  if (style === 'watched') placeWaiting(s, dispatch);
  for (const q of s.squads) {
    const staffIds = leadInfo(s, q.id)?.byHand ?? [];
    if (staffIds.length) dispatch(s, { type: 'giveToLead', squadId: q.id, staffIds });
  }
}
