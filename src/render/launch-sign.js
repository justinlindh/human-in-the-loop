// The sign every launch puts up in the office, on the day (#2814): the score and the one reason for it
// (the launch event's scoreReason). A new product's stands over the cheering crowd, in place of the
// party's banner; an update's over the people who built it. Its color follows the score, never the
// reason's effect. While it is up, pressing it asks for more: window event hitl:launchSign { productId }
// (ui opens a new product's launch card, or the reports for an update).
//
// createLaunchSigns({ labels, recs, office, filming, speed }) -> { sync, launch, party, update, reset }
//   sync(state)          remembers who is on each product, for the day it ships
//   launch(event, state) a launch event: its sign goes up now, or once whatever films it is over
//   party(cause, at)     a party starts at { x, z }: true when its cause is a launch whose sign says it
//   update(dt)           seconds of play

import { holdSeconds } from './reading.js';

const MOODS = [[8, 'good'], [5, 'fair'], [-Infinity, 'poor']];   // the lowest score of each
const HOLD_S = 3.5;            // up this long on top of its reading time, to be found and pressed
const PARTY_S = 0.6;           // a new product's waits this long for its party, whose crowd it stands over
const APART_M = 8;             // two signs nearer than this take turns: about a sign's width at the usual zoom
const NARROW_W = 700;          // and in a window this narrow, all of them do
const apart = () => (typeof innerWidth === 'number' && innerWidth < NARROW_W ? Infinity : APART_M);
const HEIGHT = { new: 2.2, update: 1.95 };

export const launchMood = (score) => MOODS.find(([from]) => score >= from)[1];
// The two lines. A new version is held against the one before it.
export function launchLines(product, event) {
  const score = product.score.toFixed(1), was = event.prevScore;
  const title = was == null ? `${product.name}: ${score}`
    : `${product.name} v${product.version}: ${score}${was.toFixed(1) === score ? '' : `, ${product.score > was ? 'up' : 'down'} from ${was.toFixed(1)}`}`;
  return { title, reason: event.scoreReason?.text ?? '' };
}

export function createLaunchSigns({ labels, recs, office, filming = () => false, speed = () => 1 }) {
  const crews = new Map();     // product id -> the ids of whoever last worked on it
  const waiting = [];          // { productId, kind, title, reason, mood, cause, t, at }
  const up = [];               // { at, left }

  function sync(state) {
    for (const j of state?.projects ?? []) {
      const on = j.productId && state.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === j.id).map((p) => p.id);
      if (on?.length) crews.set(j.productId, on);
    }
  }
  const middle = (people) => (people.length ? { x: people.reduce((n, r) => n + r.pos.x, 0) / people.length, z: people.reduce((n, r) => n + r.pos.z, 0) / people.length } : null);
  const here = () => [...recs.values()].filter((r) => !r.hidden);
  function launch(event, state) {
    const product = state?.products.find((p) => p.id === event.productId);
    if (!product || !event.scoreReason) return;
    const kind = event.prevScore == null ? 'new' : 'update';
    waiting.push({ productId: product.id, kind, ...launchLines(product, event), mood: launchMood(product.score), cause: `${product.name} launched`, t: 0, at: null });
  }
  function party(cause, at) {
    const w = waiting.find((q) => q.cause === cause);
    if (w) w.at = at;
    return !!w || up.some((s) => s.cause === cause);
  }
  // Over the crowd or the team; with nobody in sight, the middle of the office.
  function place(w) {
    const team = w.kind === 'update' ? (crews.get(w.productId) ?? []).map((id) => recs.get(id)).filter((r) => r && !r.hidden) : [];
    return w.at ?? middle(team) ?? middle(here()) ?? { x: 0, z: 0 };
  }
  function update(dt) {
    for (let i = up.length - 1; i >= 0; i--) if ((up[i].left -= dt) <= 0) up.splice(i, 1);
    if (!office.current) return;
    for (const w of [...waiting]) {
      if (filming()) return;
      if ((w.t += dt) < PARTY_S && w.kind === 'new' && !w.at) continue;
      const at = place(w);
      if (up.some((s) => Math.hypot(s.at.x - at.x, s.at.z - at.z) < apart())) continue;
      waiting.splice(waiting.indexOf(w), 1);
      const seconds = holdSeconds(`${w.title} ${w.reason}`, speed()) + HOLD_S;
      labels.sign?.({ ...w, follow: at, seconds, offsetY: HEIGHT[w.kind], onPress: () => window.dispatchEvent(new CustomEvent('hitl:launchSign', { detail: { productId: w.productId } })) });
      up.push({ at, left: seconds, cause: w.cause });
    }
  }
  function reset() { waiting.length = up.length = 0; crews.clear(); }
  return { sync, launch, party, update, reset, get waiting() { return waiting.length; }, get up() { return up.length; } };
}
