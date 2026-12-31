import { getAction, makeCtx } from './registry.js';
import './systems.js';
import { checkUnlocks } from './unlocks.js';
import { checkGoals } from './goals.js';
import { checkOpenCard } from './asks.js';
import { checkHold } from './clock.js';
import { checkMenus, menuForAction, menuForRefusal } from './menus.js';
import { dropFromCrews, jobsBefore } from './release-crew.js';

// Handlers validate first and return { ok: false, reason } before mutating anything. All a refusal can change is
// that the menu which could answer it arrives.
export function dispatch(state, action) {
  const handler = action && typeof action.type === 'string' ? getAction(action.type) : null;
  if (!handler) return { ok: false, reason: 'Unknown action', events: [] };
  if (state.gameOver && action.type !== 'resolveDecision' && action.type !== 'keepPlaying') return { ok: false, reason: 'The run is over', events: [] };
  const ctx = makeCtx(state);
  const before = jobsBefore(state);
  const res = handler(ctx, action) ?? { ok: true };
  if (!res.ok) {
    menuForRefusal(state, res.reason);
    return { ok: false, reason: res.reason ?? 'Not allowed', events: [] };
  }
  const { ok, reason, events, noteOnly, ...extra } = res;
  // Placing desks, hiring, and starting a product can open systems and finish goals right away. An action that only
  // keeps a note for ui (noteOnly) must not, or using it would bring unlocks forward.
  if (!state.gameOver && !noteOnly) {
    checkUnlocks(ctx);
    checkGoals(ctx);
    menuForAction(state, action.type);
    checkMenus(ctx);
  }
  checkOpenCard(state);
  checkHold(state);
  dropFromCrews(state, before);
  return { ...extra, ok: true, events: ctx.events };
}
