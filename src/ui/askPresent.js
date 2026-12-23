import { pacingOn } from './pacing.js';

// The attention queue opened a letter or a Yak prompt (an `askPresented` event). It holds the other asks back
// until it is answered or expires, so it is brought in front of the player: a letter opens as its own card
// (which reads it, starting its expiry), a prompt expands Yak on its channel. A decision opens as
// pendingDecision and needs nothing here.
// `smallBox`: the screen asks a small question in a box of its own, which opening Yak would cover.
export function bringAsk(e, state, { openMail, revealPrompt, smallBox = false }) {
  if (!pacingOn('askQueue')) return false;
  if (e.kind === 'letter' && e.mailId) { openMail({ mailId: e.mailId }); return true; }
  if (e.kind === 'prompt' && e.promptId) {
    if (!(smallBox && state.chatPrompts?.some((p) => p.id === e.promptId && p.size === 'small'))) revealPrompt(e.promptId);
    return true;
  }
  return false;
}
