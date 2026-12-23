// Events that come before the office is first built wait here: until then there is nobody to play
// them. Each ages with unpaused play, and one older than HELD_MAX_S is dropped. A training return is
// never too old: its card is the only telling of it.
export const HELD_MAX_S = 5;

export function createHeldEvents(play) {
  let held = [];   // null once released
  return {
    get waiting() { return !!held; },
    // False once released: the caller plays these itself.
    hold(events, state) {
      held?.push({ events, state, age: 0 });
      return !!held;
    },
    tick(dt, paused) {
      if (paused) return;
      for (const h of held ?? []) h.age += dt;
    },
    // company is the state object on show, null before there is one. Nothing is filmed or seen under
    // a decision, a menu or a card, so the events wait those out; a card is what has frozen the game
    // other than the player's pause. A plain pause does not hold them: a hire made after this has to
    // be played before its desk is filled. Another company's events (the title's, a game left while
    // loading) have no place in this one.
    release(company, { decisionOpen = false, menuOpen = false, frozen = false, speedZero = false } = {}) {
      if (!held || !company || decisionOpen || menuOpen || (frozen && !speedZero)) return;
      const waiting = held;
      held = null;
      for (const h of waiting) {
        if (h.state !== company) continue;
        play(h.age <= HELD_MAX_S ? h.events : h.events.filter((e) => e.type === 'trainingLanded'), company);
      }
    },
  };
}
