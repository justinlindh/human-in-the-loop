// What one more person in a job would bring now, and how many people the job needs (#3195). Reads only.
import { B } from './balance.js';
import { round, sum } from './util.js';
import { ROLES } from '../data/roles.js';
import { liveProducts } from './projects.js';
import { maintenanceNeed, salesForce, supportLoad } from './products.js';
import { planWork } from './work.js';
import { oversightProvided, oversightRequired } from './automation.js';
import { cyberChance, postureParts, securityPosture } from './incidents.js';
import { campaignBrand, marketersPush, weeklyHype } from './marketing.js';
import { typicalStaff, validateAssignment } from './staff.js';
import { UNFIT } from './advisors.js';
import { canTake } from './hire-runway.js';
import { mostHype, weeklyJoins } from './jobs.js';

const IDLE = { type: 'idle', targetId: null };
const NEAR = 1e-9; // two sums of the same shares can differ in the last digits
const live = (state) => liveProducts(state).length > 0;
const total = (byId) => sum(Object.values(byId));

// The product the marketers work on, or the newest when a campaign of its own covers every one.
const pushed = (state) => marketersPush(state)?.product ?? liveProducts(state).at(-1);
// The hype a week that keeps a product at the most it can carry, against what fades.
const holding = (state) => mostHype(pushed(state)) * B.hypeDecay / (1 - B.hypeDecay);

// Covered counts as covered while less than B.jobs.worth.pct percent is missing.
const cover = (goal, done) => ({
  goal: (s) => goal(s) * (1 - B.jobs.worth.pct / 100), done, unit: 'pct', gain: (now, then) => 100 * (Math.min(1, done(then) / goal(then)) - Math.min(1, done(now) / goal(now))),
});

// New customers a week once this week's marketing has worked: the brand its campaigns bring, and the hype it adds. As
// in the week itself, hype fades first, and what is left goes up to what each product can carry.
function joinsAfterMarketing(state) {
  const add = weeklyHype(state, state.campaigns.filter((c) => c.weeksLeft > 1));
  const faded = (hype) => hype * (1 - B.hypeDecay);
  const promoted = (p) => ({ ...p, hype: Math.min(faded(p.hype + add[p.id]), Math.max(faded(p.hype), mostHype(p))) });
  const brand = Math.min(100, state.brand + campaignBrand(state));
  return weeklyJoins({ ...state, brand, products: state.products.map((p) => (p.id in add ? promoted(p) : p)) });
}

// What the last marketer to join a team brings, { value, unit }: customers, or hype when those aren't worth saying and
// the team before didn't fill the product yet. Null when neither is.
function marketingGain(now, then) {
  const customers = round(joinsAfterMarketing(then) - joinsAfterMarketing(now), 1);
  if (customers >= B.jobs.worth.customers) return { value: customers, unit: 'customers' };
  const product = pushed(now);
  if (product.hype >= mostHype(product) || (marketersPush(now)?.hype ?? 0) >= holding(now) - NEAR) return null;
  const hype = round(total(weeklyHype(then)) - total(weeklyHype(now)), 1);
  return hype >= B.jobs.worth.hype ? { value: hype, unit: 'hype' } : null;
}

// Marketers help in two ways that stop at different sizes of team, so how many it takes is found by trying: the
// fewest of the people on it, best first, who leave nothing for one more to add and keep the hype where it is.
function marketingWorth(state, team, able) {
  const type = 'marketing';
  const onIt = { type, targetId: null };
  const company = (people) => staffed(state, type, people.map((p) => ({ ...p, assignment: onIt })));
  const push = (p) => marketersPush(company([p]))?.hype ?? 0;
  const one = able.map((p) => ({ p, push: push(p) })).reduce((a, b) => (a && a.push >= b.push ? a : b), null)?.p ?? typicalStaff(state, roleFor(type));
  const gain = (people) => marketingGain(company(people), company([...people, one]));
  const have = team.length;
  const now = gain(team);
  if (now) return { type, have, need: null, enough: false, gain: now };
  const best = team.map((p) => ({ p, push: push(p) })).sort((a, b) => b.push - a.push).map((x) => x.p);
  const does = (people) => (marketersPush(company(people))?.hype ?? 0) >= holding(company(people)) - NEAR && !gain(people);
  let need = have;
  while (need > 0 && does(best.slice(0, need - 1))) need--;
  return { type, have, need, enough: true, gain: null };
}

// Per job but marketing: whether it has work, how much it takes (`goal`), how much gets done (`done`, which each
// person adds to alike whoever else is on it), and what the player sees of the difference between two teams (`gain`).
// `least`: a gain below this isn't worth a word. `extra`: the company does without it, so short of the goal there is
// no number of people it needs.
const JOBS = {
  maintenance: { open: live, ...cover(maintenanceNeed, (s) => planWork(s).maintenance) },
  support: { open: live, ...cover((s) => supportLoad(s).need, (s) => supportLoad(s).have) },
  oversight: { open: (s) => oversightRequired(s) > 0, ...cover(oversightRequired, oversightProvided) },
  security: {
    open: (s) => cyberChance(s) > 0, goal: () => B.jobs.posture, unit: 'points',
    done: (s) => { const p = postureParts(s); return p.staff + p.bonus + p.audit + p.tooling - p.debt; },
    gain: (now, then) => securityPosture(then) - securityPosture(now),
  },
  sales: {
    open: live, extra: true, goal: () => B.teamCounted, unit: 'customers', least: B.jobs.worth.customers,
    done: (s) => salesForce(s).peopleBoost / B.salesCloseBoostPerPerson,
    gain: (now, then) => weeklyJoins(now, salesForce(then)) - weeklyJoins(now),
  },
  marketing: { open: live },
};

const roleFor = (type) => Object.values(ROLES).find((r) => r.defaultAssignment === type)?.id ?? 'engineer';

// The company with exactly these people on the job, and nobody pulled off it by an outage.
function staffed(state, type, team) {
  const ids = new Set(team.map((p) => p.id));
  const others = state.staff.filter((p) => !ids.has(p.id)).map((p) => (p.assignment.type === type ? { ...p, assignment: IDLE } : p));
  return { ...state, outage: null, staff: [...others, ...team] };
}

// { type, have, need, enough, gain } for a job, or null while it has no work. have: the people on it who are in.
// need: how many it takes, going by the person `gain` is about; null for sales and marketing while one more still
// helps, since a company needs no set number of those. gain: what one person more adds now, { value, unit }: the best
// idle person who can do it, otherwise a typical mid-level hire. It is null when there are enough, or when one person
// alone would change nothing the player sees. Somebody who has a job is never counted on: what moving them would cost
// elsewhere is for jobSuggestions to say.
export function jobWorth(state, type) {
  const job = Object.hasOwn(JOBS, type) ? JOBS[type] : null;
  if (!job?.open(state)) return null;
  const onIt = { type, targetId: null };
  const team = state.staff.filter((p) => p.mood !== 'away' && p.assignment.type === type);
  const able = state.staff.filter((p) => !UNFIT.has(p.mood) && p.assignment.type === 'idle' && canTake(p, type) && !validateAssignment(state, p, onIt));
  if (type === 'marketing') return marketingWorth(state, team, able);
  const have = team.length;
  const now = staffed(state, type, team);
  const goal = job.goal(now), done = job.done(now);

  if (done >= goal - NEAR) {
    const base = job.done(staffed(state, type, []));
    const each = team.map((p) => job.done(staffed(state, type, [p])) - base).sort((a, b) => b - a);
    let need = 0;
    for (let sofar = base; need < have && sofar < goal - NEAR; need++) sofar += each[need];
    return { type, have, need, enough: true, gain: null };
  }
  const more = (p) => staffed(state, type, [...team, { ...p, assignment: onIt }]);
  const best = (people) => people.map((p) => { const then = more(p); return { then, adds: job.done(then) - done }; })
    .filter((x) => x.adds > NEAR).reduce((a, b) => (a && a.adds >= b.adds ? a : b), null);
  const one = best(able) ?? best([typicalStaff(state, roleFor(type))]);
  const value = one ? round(job.gain(now, one.then), 1) : 0;
  if (job.least && value < job.least) return { type, have, need: have, enough: true, gain: null };
  return {
    type, have, need: one && !job.extra ? have + Math.ceil((goal - done) / one.adds - NEAR) : null,
    enough: false, gain: value > 0 ? { value, unit: job.unit } : null,
  };
}
