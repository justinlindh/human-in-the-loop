import { B } from './balance.js';
import { registerAction } from './registry.js';
import { launchEvent, awaitingFirstOrder } from './boxed.js';

// Emits a new product's launch and decides how the player hears of it: the card that stops the clock, or a note that
// stays until it is dismissed. The card is for the first launch in a category (so for the company's first product
// too), a hit, a flop, and a box waiting on its first order. state.flags.launchedIn holds the categories the player
// has launched in: a product that came with an acquired company is not in there, nor is one from before a takeover.
export function announceLaunch(ctx, p) {
  const launchedIn = (ctx.state.flags.launchedIn ??= {});
  const card = !launchedIn[p.category] || p.score >= B.launchCard.hit || p.score < B.launchCard.flop || awaitingFirstOrder(p);
  launchedIn[p.category] = true;
  p.launchNote = !card;
  ctx.emit(launchEvent(p, { card }));
}

registerAction('dismissLaunchNote', ({ state }, { productId }) => {
  const p = state.products.find((x) => x.id === productId);
  if (!p?.launchNote) return { ok: false, reason: 'No note for that product' };
  p.launchNote = false;
  return { ok: true, noteOnly: true };
});
