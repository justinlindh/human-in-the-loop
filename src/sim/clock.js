// A company founded with clock: 'firstProduct' stands still until its first new product starts: tick does nothing.
import { B } from './balance.js';
import { freeBuilders } from './projects.js';

export const clockHeld = (state) => !!state.flags.clockHeld;

export const holdClock = (state) => { state.flags.clockHeld = true; };

const canStartProduct = (state) => freeBuilders(state)
  && Object.values(B.sizes).some((size) => state.officeStage >= size.minStage && state.cash >= size.cost);

// Ends the hold for good once a new product has started. A company that could no longer start one is let go too,
// or its clock would never move again.
export function checkHold(state) {
  if (clockHeld(state) && (state.projects.some((j) => j.kind === 'new') || !canStartProduct(state))) delete state.flags.clockHeld;
}
