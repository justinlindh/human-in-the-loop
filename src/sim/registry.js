// Systems run weekly in ascending order; actions are dispatched by type.
const systems = [];
const actions = {};
const decisionGates = {};

// A rule beyond the event's eras that must hold for a decision to open, such as a market phase.
export function registerDecisionGate(eventId, fn) {
  decisionGates[eventId] = fn;
}

export const decisionGateOpen = (state, eventId) => !Object.hasOwn(decisionGates, eventId) || decisionGates[eventId](state);

// What a card brings that is worked out as it opens: fn(state, subjectId) -> { subjectId, fill, fields, blocked, words }, or
// null when the card has nothing left to ask. fill: its text placeholders. fields: added to pendingDecision. blocked: why a
// choice can't be picked, by its `renew` or `letOut` effect. words: { title, text, hints } used instead of the event's own.
const decisionDetails = {};
export function registerDecisionDetails(eventId, fn) {
  decisionDetails[eventId] = fn;
}

export const detailsOf = (state, eventId, subjectId) => (Object.hasOwn(decisionDetails, eventId) ? decisionDetails[eventId](state, subjectId) : undefined);

export function registerSystem(name, fn, order) {
  const existing = systems.findIndex((s) => s.name === name);
  if (existing >= 0) systems.splice(existing, 1);
  systems.push({ name, fn, order });
  systems.sort((a, b) => a.order - b.order);
}

export const getSystems = () => systems;

export function registerAction(type, fn) {
  actions[type] = fn;
}

export const getActionTypes = () => Object.keys(actions);

export const getAction = (type) => (Object.hasOwn(actions, type) ? actions[type] : null);

export function makeCtx(state) {
  const events = [];
  return { state, rng: state.rng, events, emit: (e) => { events.push(e); } };
}
