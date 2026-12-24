import { ensureRecord } from './record.js';
import { B } from './balance.js';
import { article } from './util.js';
import { registerAction } from './registry.js';
import { emitChat } from './chat.js';
import { PATHS } from '../data/paths.js';
import { EARNED_TRAITS } from '../data/traits.js';
import { ROLES } from '../data/roles.js';
import { lockedReason } from './unlocks.js';
import { eraOnlyAllowsText } from './eras.js';
import { menteeOf } from './staff.js';
import { purchaseProblem, findSpot, placeNow, upgradeProblem, upgradeNow, layoutOf } from './office.js';

// Why an item cannot be bought and placed automatically right now, or null. Used by events that buy things.
export function buyItemBlocker(state, itemId) {
  const reason = purchaseProblem(state, itemId);
  if (reason) return reason;
  return findSpot(layoutOf(state), state.office.placed, itemId) ? null : 'No room for it';
}

export const upgradeItemBlocker = upgradeProblem;

// The lowest-level placed copy of an item, the one worth upgrading.
export const ownedCopy = (state, itemId) => state.office.placed.filter((i) => i.itemId === itemId).sort((a, b) => a.level - b.level)[0] ?? null;

// Buys an item and puts it in the first free spot.
export const buyItemNow = (ctx, itemId) => placeNow(ctx, itemId, findSpot(layoutOf(ctx.state), ctx.state.office.placed, itemId));

export const upgradeItemNow = upgradeNow;

// A path whose name or description talks about something the era has not got yet is not on offer, as with traits.
const pathFitsEra = (state, path) => eraOnlyAllowsText(state, `${path.name} ${path.desc}`);
// The paths a senior in this role can choose now.
export const careerPaths = (state, role) => Object.values(PATHS).filter((x) => x.role === role && pathFitsEra(state, x));

registerAction('choosePath', (ctx, { staffId, pathId }) => {
  const { state } = ctx;
  const p = state.staff.find((x) => x.id === staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  const locked = lockedReason(state, 'paths');
  if (locked) return { ok: false, reason: locked };
  if (!p.pathPending) return { ok: false, reason: 'No path to choose yet' };
  const path = PATHS[pathId];
  if (!path) return { ok: false, reason: 'Unknown path' };
  if (path.role !== p.role) return { ok: false, reason: `That path is for ${ROLES[path.role].name.toLowerCase()}s` };
  if (!pathFitsEra(state, path)) return { ok: false, reason: 'Nobody does that job yet' };
  p.path = pathId;
  recordGrowth(state, p, 'path', { pathId });
  p.pathPending = false;
  ctx.emit({ type: 'toast', text: `${p.name} is now ${article(path.name)}.`, tone: 'good' });
  ctx.emit({ type: 'celebrate', staffId: p.id });
  return { ok: true };
});

// Paths only become choosable once the paths system is open; opening it offers one to every senior.
export function onReachedSenior(ctx, p) {
  ctx.state.flags.firstSeniorWeek ??= ctx.state.week;
  if (lockedReason(ctx.state, 'paths')) return;
  p.pathPending = true;
  ctx.emit({ type: 'toast', text: `${p.name} is ready to choose a career path.`, tone: 'info' });
}

// Called when career paths unlock: every senior without a path, founders and candidates included, gets to pick.
export function offerPaths(state) {
  for (const p of [...state.staff, ...state.candidates]) if (p.seniority === 'senior' && !p.path) p.pathPending = true;
}

// Adds an entry to a person's growth history. Milestones (promoted, trait, path, legend) are kept for good;
// level and trained entries keep only the newest B.growthHistoryMax between them.
const CAPPED = new Set(['level', 'trained']);
export function recordGrowth(state, p, kind, detail = {}) {
  const g = (p.growth ??= []);
  g.push({ week: state.week, kind, detail });
  let extra = g.filter((e) => CAPPED.has(e.kind)).length - B.growthHistoryMax;
  for (let i = 0; extra > 0 && i < g.length; ) {
    if (CAPPED.has(g[i].kind)) { g.splice(i, 1); extra--; } else i++;
  }
}

export function onLevelUp(ctx, p) {
  if (p.level < B.maxLevel || p.legend) return;
  p.legend = true;
  recordGrowth(ctx.state, p, 'legend');
  ctx.emit({ type: 'toast', text: `${p.name} is a Legend. People will tell stories.`, tone: 'good' });
  ctx.emit({ type: 'celebrate', staffId: p.id });
  emitChat(ctx, { channel: 'wins', from: '@hr-bot', text: `Please welcome our newest Legend: ${p.name}. Bow accordingly.` });
}

// Weekly record counters and the traits people earn from them.
export function progressRecords(ctx, p) {
  ensureRecord(p);
  if (p.mood !== 'away') {
    if (menteeOf(ctx.state, p)) p.record.mentorWeeks++;
    if (p.assignment.type === 'hardProblem') p.record.hardProblemWeeks++;
  }
  for (const e of EARNED_TRAITS) {
    if ((p.record[e.counter] ?? 0) < e.threshold || (e.when && !e.when(p)) || p.traits.includes(e.trait) || p.traits.length >= 3) continue;
    p.traits.push(e.trait);
    ctx.emit({ type: 'traitEarned', staffId: p.id, traitId: e.trait, source: 'record' });
    recordGrowth(ctx.state, p, 'trait', { traitId: e.trait, source: 'record' });
  }
}
