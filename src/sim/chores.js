// The chores the office does by itself with B.pace on: worn out people go home, and people with nothing to do join
// whatever is short. It never takes anyone off a job.
import { B } from './balance.js';
import { getAction, registerSystem } from './registry.js';
import { paceOn } from './pace.js';
import { goAway, leavingNow, validateAssignment } from './staff.js';
import { UNFIT, offered } from './advisors.js';
import { responding } from './responders.js';
import { liveProducts } from './projects.js';
import { today } from './causes.js';
import { emitChat } from './chat.js';

const names = (people) => {
  const first = people.map((p) => p.name.split(' ')[0]);
  return first.length < 2 ? first[0] : `${first.slice(0, -1).join(', ')} and ${first.at(-1)}`;
};
const verb = (people, one, many) => `${names(people)} ${people.length === 1 ? one : many}`;

const awayNow = (state, p) => p.mood === 'away' || leavingNow(state, p) || !!state.flags.leaveBooked?.[p.id];

// Sends the most tired home, at most B.pace.chores.awayShare of the company at once. Returns who went.
function rest(state) {
  let room = Math.max(1, Math.floor(state.staff.length * B.pace.chores.awayShare)) - state.staff.filter((p) => awayNow(state, p)).length;
  const gone = [];
  const tired = state.staff.filter((p) => (p.strain ?? 0) >= B.strainWarn && !awayNow(state, p) && !responding(state, p.id));
  for (const p of tired.sort((a, b) => b.strain - a.strain)) {
    if (room <= 0) break;
    goAway(state, p, { weeks: B.timeOffWeeks, label: 'Time off' });
    gone.push(p);
    room--;
  }
  return gone;
}

const free = (state) => state.staff.filter((p) => p.assignment.type === 'idle' && !UNFIT.has(p.mood) && !responding(state, p.id));

// Sends free people who can do the job, the best at it first, while `short` says it still needs somebody.
function send(ctx, assignment, skill, short, can = () => true) {
  const { state } = ctx;
  const sent = [];
  const able = free(state).filter((p) => can(p) && offered(p, assignment.type) && !validateAssignment(state, p, assignment));
  for (const p of able.sort((a, b) => skill(b) - skill(a))) {
    if (!short()) break;
    getAction('assign')(ctx, { staffId: p.id, assignment: { ...assignment } });
    sent.push(p);
  }
  return sent;
}

const builds = (p) => p.role === 'engineer' || p.role === 'designer' || !!p.founder;
const crewSize = (state, j) => state.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id).length;

export function choresSystem(ctx) {
  if (!paceOn()) return;
  const { state } = ctx;
  const lines = [];
  const note = (people, text) => { if (people.length) lines.push(text(people)); };

  note(rest(state), (p) => verb(p, 'is off for two weeks', 'are off for two weeks'));
  if (liveProducts(state).length) {
    const upkeep = () => today(state).ops.maintenanceShortfall > 0;
    note(send(ctx, { type: 'maintenance', targetId: null }, (p) => p.skills.reliability, upkeep, (p) => p.role === 'engineer'),
      (p) => verb(p, 'joins maintenance', 'join maintenance'));
    if (upkeep()) state.flags.upkeepShortWeek = state.week;
    note(send(ctx, { type: 'support', targetId: null }, (p) => p.level ?? 0, () => today(state).ops.supportShortfall > 0),
      (p) => verb(p, 'joins support', 'join support'));
  }
  // Only a project nobody is on, or its whole crew is away from, gets people. Those still away count toward the crew.
  for (const j of state.projects.filter((x) => !crewSize(state, x))) {
    const most = B.jobs.crew[j.size] ?? B.jobs.crew.small;
    note(send(ctx, { type: 'project', targetId: j.id }, (p) => p.skills.features + p.skills.polish, () => crewSize(state, j) < most, builds),
      (p) => `${verb(p, 'joins', 'join')} ${j.name}`);
  }
  if (lines.length) emitChat(ctx, { channel: 'general', from: '@officebot', text: `This week's rota: ${lines.join('. ')}.` });
}

registerSystem('chores', choresSystem, 18);

// Whether maintenance is short with nobody free to help, or was within the last B.pace.chores.solvedWeeks.
export const upkeepShort = (state) => paceOn() && liveProducts(state).length > 0
  && state.week - (state.flags.upkeepShortWeek ?? -Infinity) < B.pace.chores.solvedWeeks;
