// When the Office and Company menus arrive: state.unlocks.office and state.unlocks.company. They arrive with no
// event, no card and no pause, and never take a turn from the systems in unlocks.js. ui hides a menu until its key
// is there; the sim refuses nothing because of it.
import { B } from './balance.js';
import { registerSystem } from './registry.js';
import { advice } from './advisors.js';
import { runwayAfterHire } from './hire-runway.js';
import { cashWarning } from './needs.js';

export const MENUS = ['office', 'company'];

// The menu each panel is reached through, for the two that arrive.
const MENU_OF = { office: 'office', reports: 'company', policies: 'company' };

// Refusals that a desk or a bigger office answers.
const OFFICE_ANSWERS = new Set(['No free desk', 'No desks for their team', 'Needs a bigger office']);

const bring = (state, menu, week) => { state.unlocks[menu] ??= week; };

// Whether something open now sends the player to the menu: a button of an advisor or in the chat, or a choice
// refused for a reason the menu answers.
function sentTo(state, menu) {
  const open = [...(state.pendingDecision?.choices ?? []),
    ...[...state.chatPrompts, ...state.mail].filter((q) => !q.resolved).flatMap((q) => q.options ?? [])];
  if (open.some((o) => MENU_OF[o.opens?.panel] === menu || (menu === 'office' && OFFICE_ANSWERS.has(o.reason)))) return true;
  return advice(state).some((a) => [a.target, ...a.options.map((o) => o.target)].some((t) => MENU_OF[t?.panel] === menu));
}

const cheapest = (state) => state.candidates.reduce((a, b) => (a && a.salary <= b.salary ? a : b), null);

const ARRIVES = {
  // A third person: here already, or affordable now that something sells.
  office: (state, week) => {
    const { staff, afterWeek } = B.menus.office;
    return week >= afterWeek || state.staff.length >= staff || state.officeStage > 0
      || (state.stats.launches > 0 && !runwayAfterHire(state, { candidateId: cheapest(state)?.id }).warn);
  },
  // Reports hold the money and a boxed product's stock; Policies holds the policies and standups. The ones a
  // company was founded with emit no unlock, so they don't count.
  company: (state, week, events) => week >= B.menus.company.afterWeek || cashWarning(state)
    || state.products.some((p) => p.boxed && !p.killed)
    || events.some((e) => e.type === 'unlock' && (e.key.startsWith('policy.') || e.key === 'standups')),
};

// `week` is the week the player sees the menu in: a tick's is the one it ends in.
export function checkMenus({ state, events }, week = state.week) {
  for (const menu of MENUS) {
    if (state.unlocks[menu] === undefined && (ARRIVES[menu](state, week, events) || sentTo(state, menu))) bring(state, menu, week);
  }
}

// A refused action brings the menu that could answer it.
export function menuForRefusal(state, reason) {
  if (OFFICE_ANSWERS.has(reason)) bring(state, 'office', state.week);
}

// Placing something is using the office: the People screen places a desk on the way to a hire.
export function menuForAction(state, type) {
  if (type === 'placeItem') bring(state, 'office', state.week);
}

registerSystem('menus', (ctx) => checkMenus(ctx, ctx.state.week + 1), 98);
