// Jobs worth giving someone who has nothing to do (#2248): what each would change today, and what would suffer.
import { B } from './balance.js';
import { round, sum } from './util.js';
import { liveProducts } from './projects.js';
import { boxDemand, joinRate, maintenanceNeed, salesForce, shortOf, supportLoad, targetCustomers } from './products.js';
import { installedCustomers } from './boxed.js';
import { planWork, projectRates, weeksToShip } from './work.js';
import { oversightProvided, oversightRequired } from './automation.js';
import { cyberChance, securityPosture } from './incidents.js';
import { weeklyHype } from './marketing.js';
import { weeklyMeaning } from './meaning.js';
import { juniorLearning, mentorOf, validateAssignment } from './staff.js';
import { offered } from './advisors.js';
import { eraAtLeast } from './eras.js';

const first = (p) => p.name.split(' ')[0];
const covered = (have, need) => 100 * (1 - shortOf(have, need));
const live = (state) => liveProducts(state).length > 0;
const crewOf = (state, j) => state.staff.filter((p) => p.mood !== 'away' && p.assignment.type === 'project' && p.assignment.targetId === j.id);

// New customers a week at the current pace, boxed copies included.
function weeklyJoins(state) {
  const force = salesForce(state);
  return sum(liveProducts(state), (p) => {
    const target = targetCustomers(state, p);
    const join = joinRate(state, p, force);
    return p.boxed ? boxDemand(state, p, target, join) : Math.max(0, target - p.customers) * Math.min(1, join);
  });
}

// Everything a job can move, as the player sees it: { key: { label, value, unit, less } }. less: lower is better.
export function meters(state) {
  const out = {};
  const add = (key, label, value, unit, less = false) => { out[key] = { label, value: round(value, unit === 'pct' ? 0 : 1), unit, less }; };
  if (live(state)) {
    add('maintenance', 'Maintenance covered', covered(planWork(state).maintenance, maintenanceNeed(state)), 'pct');
    const support = supportLoad(state);
    add('support', 'Tickets covered', covered(support.have, support.need), 'pct');
    add('sales', 'New customers a week', weeklyJoins(state), 'count');
    const hype = weeklyHype(state);
    for (const p of liveProducts(state)) add(`marketing:${p.id}`, `Hype a week for ${p.name}`, hype[p.id], 'points');
  }
  if (oversightRequired(state) > 0) add('oversight', 'Checking covered', covered(oversightProvided(state), oversightRequired(state)), 'pct');
  add('security', 'Security posture', securityPosture(state), 'points');
  const rates = projectRates(state);
  for (const j of state.projects) {
    add(`crew:${j.id}`, `People on ${j.name}`, crewOf(state, j).length, 'count');
    const left = weeksToShip(j, rates[j.id]);
    if (left !== null) add(`project:${j.id}`, `Weeks left on ${j.name}`, left, 'count', true);
  }
  for (const p of state.staff) if (p.seniority === 'junior' && p.mood !== 'away') add(`mentor:${p.id}`, `How fast ${first(p)} learns`, 100 * juniorLearning(state, p), 'pct');
  return out;
}

// What moved between two readings, split by whether it helps. A project's crew is mentioned only when the project
// starts or stops moving, and its weeks otherwise.
export function compare(before, after) {
  const better = {}, worse = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [kind, id] = key.split(':');
    const a = before[key], b = after[key];
    if (!a || !b || a.value === b.value) continue;
    if (kind === 'crew' && !!before[`project:${id}`] === !!after[`project:${id}`]) continue;
    ((b.value > a.value) !== a.less ? better : worse)[key] = { label: a.label, from: a.value, to: b.value, unit: a.unit };
  }
  return { better, worse };
}

const HYPE_MAX = 100;

// Every job this person could be given, with how much of what it needs is missing (0 to 1).
export function openJobs(state, p) {
  const out = [];
  const add = (group, type, label, gap, moves, targetId = null, extra = null) => out.push({ group, assignment: { type, targetId }, label, gap, moves, extra });
  if (live(state)) {
    add('run', 'maintenance', 'Maintenance', shortOf(planWork(state).maintenance, maintenanceNeed(state)), ['maintenance']);
    const support = supportLoad(state);
    add('run', 'support', 'Support', shortOf(support.have, support.need), ['support']);
  }
  add('run', 'oversight', eraAtLeast(state, 'agents') ? 'Checking the agents' : 'Checking the work', shortOf(oversightProvided(state), oversightRequired(state)), ['oversight']);
  if (cyberChance(state) > 0) add('run', 'security', 'Security', shortOf(securityPosture(state), B.jobs.posture), ['security']);

  if (p.role === 'engineer' || p.role === 'designer' || p.founder) {
    const short = state.projects.map((j) => ({ j, gap: shortOf(crewOf(state, j).length, B.jobs.crew[j.size] ?? B.jobs.crew.small) }))
      .reduce((a, b) => (!a || b.gap > a.gap ? b : a), null);
    if (short) add('build', 'project', `${short.j.kind === 'new' ? 'Build' : 'Work on'} ${short.j.name}`, short.gap, [`crew:${short.j.id}`, `project:${short.j.id}`], short.j.id);
  }
  if (live(state)) {
    const reach = sum(liveProducts(state), (x) => targetCustomers(state, x));
    add('build', 'sales', 'Sales', shortOf(sum(liveProducts(state), installedCustomers), reach), ['sales']);
    // Hype past what a product delivers costs customers, so only the room below that counts.
    const room = Math.max(...liveProducts(state).map((x) => shortOf(x.hype, Math.min(HYPE_MAX, 10 * (x.score + B.wrapperGap)))));
    add('build', 'marketing', 'Marketing', room, liveProducts(state).filter((x) => x.hype < 10 * (x.score + B.wrapperGap)).map((x) => `marketing:${x.id}`));
  }

  const juniors = state.staff.filter((x) => x.seniority === 'junior' && x.mood !== 'away' && x.id !== p.id);
  const alone = juniors.filter((x) => !mentorOf(state, x));
  if (alone.length) add('people', 'mentor', `Mentor ${first(alone[0])}`, alone.length / juniors.length, [`mentor:${alone[0].id}`], alone[0].id);
  const meaning = round(weeklyMeaning(state, p), 1);
  const onHard = round(weeklyMeaning(state, { ...p, assignment: { type: 'hardProblem', targetId: null } }), 1);
  if (onHard > meaning) add('people', 'hardProblem', 'Hard problem', 1 - p.meaning / 100, [], null, { label: 'Meaning a week', from: meaning, to: onHard, unit: 'points' });
  const strain = round(p.strain ?? 0);
  if (strain >= B.strainWarn) {
    const after = Math.max(0, strain - B.strainRecoverAway * B.sabbaticalWeeks);
    add('people', 'sabbatical', 'Sabbatical', strain / 100, [], null, { label: 'Energy', from: 100 - strain, to: 100 - after, unit: 'points' });
  }
  return out.filter((x) => x.gap > 0 && offeredTo(p, x.assignment.type) && !validateAssignment(state, p, x.assignment)
    && !(p.assignment.type === x.assignment.type && (p.assignment.targetId ?? null) === x.assignment.targetId));
}

// The jobs without a place in a role's list are open to whoever passes the assign action's own checks.
const offeredTo = (p, type) => type === 'hardProblem' || type === 'sabbatical' || offered(p, type);

const GROUPS = ['run', 'build', 'people'];

// Support is only open while it is short, and then it goes ahead of every other gap: unanswered customers leave.
const byNeed = (a, b) => (b.assignment.type === 'support') - (a.assignment.type === 'support') || b.gap - a.gap;

export function jobSuggestions(state, staffId) {
  const p = state.staff.find((x) => x.id === staffId);
  if (!p || p.mood === 'away') return [];
  const before = meters(state);
  const jobs = [];
  for (const { moves, extra, ...job } of openJobs(state, p).sort(byNeed)) {
    const moved = { ...p, assignment: job.assignment };
    if (job.assignment.type === 'sabbatical') moved.mood = 'away';
    const { better, worse } = compare(before, meters({ ...state, staff: state.staff.map((x) => (x === p ? moved : x)) }));
    const change = extra ? [extra] : moves.filter((k) => better[k]).map((k) => better[k]);
    if (change.length) jobs.push({ ...job, change, worse: Object.values(worse) });
  }
  // The most needed job in each group first, then whatever else would help.
  const lead = GROUPS.map((g) => jobs.find((x) => x.group === g)).filter(Boolean);
  const picked = [...lead, ...jobs.filter((x) => !lead.includes(x))].slice(0, B.jobs.shown);
  return picked.map(({ gap, ...x }) => x).sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
}
