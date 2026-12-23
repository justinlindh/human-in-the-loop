import { pacingOn } from './pacing.js';

// The attention queue opened a letter or a Yak prompt (an `askPresented` event). It holds the other asks back
// until it is answered or expires, so it is brought in front of the player: a letter opens as its own card
// (which reads it, starting its expiry), a prompt expands Yak on its channel. A decision opens as
// pendingDecision and needs nothing here. On a phone the big Yak covers the game and holds the clock, so a
// small question stays shut there and its preview stands by the chat button.
export function bringAsk(e, state, { openMail, revealPrompt, phone = false }) {
  if (!pacingOn('askQueue')) return false;
  if (e.kind === 'letter' && e.mailId) { openMail({ mailId: e.mailId }); return true; }
  if (e.kind === 'prompt' && e.promptId) {
    if (!(phone && state.chatPrompts?.find((p) => p.id === e.promptId)?.size === 'small')) revealPrompt(e.promptId);
    return true;
  }
  return false;
}
