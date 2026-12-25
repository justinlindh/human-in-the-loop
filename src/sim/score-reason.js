import { B } from './balance.js';
import { round } from './util.js';

// Why a launch scored what it did, in one line (see "Why a launch scored what it did" in the contract). A score is made
// of the team's work against what reviewers expect that year, the fit with the category and the trend, and any quality
// that falls short. A new product names what helped it or held it back most; an update names what changed most since
// the version before it.

const QUALITIES = ['features', 'polish', 'reliability'];
const reason = (cause, effect, text) => ({ cause, effect, text });
export const SKILLED = reason('work', 'helped', 'A skilled team built it');

const BUILT_BY = {
  junior: 'One junior built it alone', juniors: 'Only juniors built it', agents: 'Agents built it alone',
  mostlyAgents: 'Mostly built by agents', nobody: 'Nobody was left to build it',
};

// Who built it, when that alone explains weak work.
function builtBy(state, project, team) {
  const builders = team.filter((p) => p.mood !== 'away');
  if (!builders.length) return state.automation.engineering.level > 0 ? 'agents' : 'nobody';
  if (builders.every((p) => p.seniority === 'junior')) return builders.length === 1 ? 'junior' : 'juniors';
  return (project.agentEffort ?? 0) > 0.5 * project.progress ? 'mostlyAgents' : null;
}

// What the score was made of, kept on the product so its next version can be compared with this one.
// low: the qualities that fell short, lowest first.
export function scoreParts(state, project, team, { quality, bar, combo, trend, starved }) {
  const low = [...starved].sort((a, b) => project.stats[a] - project.stats[b] || QUALITIES.indexOf(a) - QUALITIES.indexOf(b));
  return { quality, bar, combo, trend, low, by: builtBy(state, project, team) };
}

// Points of review score.
const work = (p) => B.reviewScale * (p.quality / p.bar - 1);
const fit = (p) => B.fitScoreScale * (p.combo * p.trend - 1);
const shortfall = (p) => -B.balancePenalty * p.low.length;

// What pulled a version's score up and down, lowest first.
const pullsOf = (parts) => [['work', work(parts)], ['fit', fit(parts)], ['low', shortfall(parts)]].sort((a, b) => a[1] - b[1]);

// What held it back most, or null when nothing cost enough to say. update: too little of a quality is about that
// update's own work, since the whole product can still have enough.
function heldBack(parts, update = false) {
  const [worst, cost] = pullsOf(parts)[0];
  if (cost > -B.scoreReason.heldBack) return null;
  if (worst === 'low') return reason(parts.low[0], 'hurt', `Not enough ${parts.low[0]}${update ? ' this time' : ''}`);
  if (worst === 'fit') {
    return parts.trend < 1 && parts.trend <= parts.combo ? reason('trend', 'hurt', 'The trend is against it')
      : reason('category', 'hurt', 'Category and approach clash');
  }
  return parts.quality >= 1 ? reason('bar', 'hurt', 'Reviewers expect more by now')
    : reason('work', 'hurt', BUILT_BY[parts.by] ?? 'The team needs more skill');
}

// What helped it most, or null when nothing did.
function helped(parts) {
  const [best, gain] = pullsOf(parts).at(-1);
  if (gain <= B.scoreReason.noticed) return null;
  if (best === 'work') return { ...SKILLED };
  return parts.trend > 1 && parts.trend >= parts.combo ? reason('trend', 'helped', 'Right on trend')
    : reason('category', 'helped', 'Category and approach click');
}

export const newReason = (score, parts) => (score < B.scoreReason.good && heldBack(parts))
  || helped(parts) || reason('none', 'helped', 'Nothing special about it yet');

// What an update can say about each part that moved the score up or down; null when no line would be true.
const CHANGED = {
  work: (up, now, last) => reason('work', up ? 'helped' : 'hurt', up ? 'The team did better work'
    : (now.by !== last.by && BUILT_BY[now.by]) || 'Weaker work than last time'),
  bar: (up) => (up ? null : reason('bar', 'hurt', 'Reviewers expect more by now')),
  trend: (up, now) => {
    if (up && now.trend < 1) return null;
    if (!up && now.trend > 1) return null;
    if (up) return reason('trend', 'helped', now.trend > 1 ? 'Right on trend now' : 'The trend stopped hurting it');
    return reason('trend', 'hurt', now.trend < 1 ? 'The trend turned against it' : 'The trend that helped is over');
  },
  low: (up, now, last) => {
    const [from, to] = up ? [last, now] : [now, last];
    const stat = from.low.find((st) => !to.low.includes(st));
    if (!stat) return null;
    return reason(stat, up ? 'helped' : 'hurt', `${up ? 'Enough' : 'Not enough'} ${stat} this time`);
  },
};

// last: the parts kept from the version before; version: the new version's number. With no parts kept, the new version
// is judged alone, still in the direction the score went.
export function updateReason(score, prevScore, now, last, version) {
  const moved = round(score - prevScore, 1);
  if (Math.abs(moved) <= B.scoreReason.same) return reason('none', 'same', `About as good as v${version - 1}`);
  const up = moved > 0;
  const other = reason('none', up ? 'helped' : 'hurt', up ? 'Reviewers liked it more' : 'Reviewers were pickier');
  if (!last) return (up ? helped(now) : heldBack(now, true)) ?? other;
  const changes = {
    work: B.reviewScale * (now.quality - last.quality) / last.bar,
    bar: B.reviewScale * now.quality * (1 / now.bar - 1 / last.bar),
    trend: fit(now) - fit(last),
    low: shortfall(now) - shortfall(last),
  };
  const lines = Object.entries(changes)
    .map(([key, change]) => [key, up ? change : -change])
    .filter(([, change]) => change > B.scoreReason.noticed)
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => CHANGED[key](up, now, last));
  return lines.find(Boolean) ?? other;
}
