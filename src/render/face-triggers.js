// Facial reactions to game events: which face each one shows, for how long, and the emote that
// carries it at default zoom, where a face is a dozen pixels across and seated people face their
// monitors. sync.js applies them (react); faceTriggers says who reacts to an event.
//   hold: seconds; Infinity holds until sync releases it (the decision closes, a new game starts).
//   emote: shown over the head for emoteS seconds (default: the hold, at most 3).
//   then: a reaction that follows this one when it ends.
export const REACT = {
  away: { name: 'relieved', hold: 2 },
  back: { name: 'delighted', hold: 2, emote: 'sparkle' },
  incident: { name: 'gritted', hold: 2.5 },
  caught: { name: 'smug', hold: 2 },
  resolved: { name: 'relieved', hold: 2 },
  // awayEmote: a bystander turned away from the camera shows this instead of a face it can't see.
  movedOn: { name: 'sad', hold: 3, awayEmote: 'sweat' },
  poached: { name: 'sideeye', hold: 3, awayEmote: 'storm' },
  burntOut: { name: 'worried', hold: 1.3, then: 'burntOutAfter', awayEmote: 'sweat' },
  burntOutAfter: { name: 'sad', hold: 1.7 },
  decision: { name: 'worried', hold: Infinity, emote: 'sweat', emoteS: 3 },
  emergency: { name: 'panicked', hold: Infinity, emote: 'exclamation', emoteS: 3 },
  levelUp: { name: 'proud', hold: 1.5 },
  promoted: { name: 'delighted', hold: 2 },
  era: { name: 'shocked', hold: 3, emote: 'exclamation', emoteS: 2 },
  eraAgents: { name: 'sideeye', hold: 3 },
  upgrade: { name: 'awed', hold: 2, emote: 'sparkle' },
  // The storm cloud a bad bubble shows lasts 3 s; the face never outlasts it.
  badBubble: { name: 'frustrated', hold: 3 },
  sleepyBubble: { name: 'tired', hold: 3 },
  fixed: { name: 'smug', hold: 1.5 },
  shared: { name: 'questioning', hold: 1.5, emote: 'lightbulb' },
  replyall: { name: 'eyeroll', hold: 4 },   // replyAllHold(REPLY_ALL): the whole storm
  goal: { name: 'proud', hold: 2 },
  rival: { name: 'sideeye', hold: 1.5 },
  won: { name: 'delighted', hold: Infinity },
  lost: { name: 'sad', hold: Infinity },
  misread: { name: 'ok', hold: 1.4 },
  reveal: { name: 'sheepish', hold: 2 },
  exposedAi: { name: 'flat', hold: 2 },
  exposedSeen: { name: 'shocked', hold: 1, then: 'exposedAfter', awayEmote: 'exclamation' },
  exposedAfter: { name: 'sideeye', hold: 2 },
};

// A reply-all storm: everyone at a desk rolls their eyes for as long as its envelopes keep coming.
export const replyAllHold = (r) => (r.count - 1) * r.gapS + r.holdS;

// A bad bubble about sleep shows the zzz emote and a tired face; any other, the storm and frustration.
export const sleepyBubble = (text) => /z/i.test(text ?? '');

const founderIds = (state) => (state?.staff ?? []).filter((s) => s.founder).map((s) => s.id);
const ownerOf = (state, productId) => state?.products?.find((p) => p.id === productId)?.ownerId ?? null;
const ids = (...list) => ({ ids: list.filter((id) => id != null) });

// Who reacts to event e, and with which REACT key: [{ who, key }], where who is { ids: [...] },
// 'office' (everyone present), or { bystandersOf: id } (people near someone leaving, who turn to
// watch them go). events is the whole batch e came in, for an ask presented in the same tick.
// Incidents caught or misread and the reply-all storm are staged in sync with their own beats.
export function faceTriggers(e, state, events = []) {
  const founders = { ids: founderIds(state) };
  switch (e.type) {
    case 'toast':
      if (e.topic === 'back') return [{ who: ids(e.subjectId), key: 'back' }];
      if (e.topic === 'shared') return [{ who: ids(e.subjectId), key: 'shared' }];
      if (e.topic === 'rival') return [{ who: founders, key: 'rival' }];
      return [];
    case 'incident':
      if (e.caught || e.misread || !(e.severity >= 1 && e.severity <= 3)) return [];
      return [{ who: ids(ownerOf(state, e.productId)), key: 'incident' }];
    case 'incidentResolved':
      return [{ who: 'office', key: 'resolved' }];
    case 'resign':
      if (e.reason === 'moved_on') return [{ who: { bystandersOf: e.staffId }, key: 'movedOn' }];
      if (e.reason === 'poached') return [{ who: { bystandersOf: e.staffId }, key: 'poached' }];
      if (e.reason === 'burnout') return [{ who: { bystandersOf: e.staffId }, key: 'burntOut' }];
      if (e.reason === 'exposed') return [{ who: { bystandersOf: e.staffId }, key: 'exposedSeen' }];
      return [];
    case 'decision': {
      const pd = state?.pendingDecision;
      if (!pd) return [];
      const emergency = events.some((x) => x.type === 'askPresented' && x.kind === 'decision' && x.priority === 'emergency');
      if (emergency) {
        const owner = ownerOf(state, state?.outage?.productId) ?? pd.subjectId;
        return [{ who: owner != null ? ids(owner) : founders, key: 'emergency' }];
      }
      return [{ who: pd.subjectId != null ? ids(pd.subjectId) : founders, key: 'decision' }];
    }
    case 'levelUp': return [{ who: ids(e.staffId), key: 'levelUp' }];
    case 'promoted':
    case 'traitEarned': return [{ who: ids(e.staffId), key: 'promoted' }];
    case 'era': return [{ who: 'office', key: e.eraId === 'agents' ? 'eraAgents' : 'era' }];
    case 'officeUpgrade': return [{ who: 'office', key: 'upgrade' }];
    case 'bubble':
      if (e.tone !== 'bad') return [];
      return [{ who: ids(e.staffId), key: sleepyBubble(e.text) ? 'sleepyBubble' : 'badBubble' }];
    case 'robot': return e.kind === 'fixed' ? [{ who: ids(e.fixerId), key: 'fixed' }] : [];
    case 'goal': return [{ who: founders, key: 'goal' }];
    case 'gameOver': return [{ who: 'office', key: state?.gameOver?.won ? 'won' : 'lost' }];
    case 'interviewReveal': return [{ who: ids(e.staffId), key: 'reveal' }];
    case 'aiHireExposed': return [{ who: ids(e.staffId), key: 'exposedAi' }];
    default: return [];
  }
}
