import { getSystems, makeCtx } from './registry.js';
import './systems.js';
import { expireModifiers } from './effects.js';
import { askFunding, fundingOpen } from './funding.js';
import { clockHeld } from './clock.js';
import { dropFromCrews } from './release-crew.js';

export function tick(state) {
  if (state.gameOver || state.pendingDecision || clockHeld(state)) return [];
  const ctx = makeCtx(state);
  // No week passes before the company knows who is paying for it.
  if (fundingOpen(state)) { askFunding(ctx); return ctx.events; }
  for (const sys of getSystems()) {
    sys.fn(ctx);
    if (state.gameOver) break;
  }
  dropFromCrews(state);
  state.week++;
  if (!state.gameOver) expireModifiers(ctx);
  return ctx.events;
}
