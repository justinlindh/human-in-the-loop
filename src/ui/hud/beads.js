// Beads on a wire: ten beads of ten points each, counted ones at the left, the rest at the right.
// Each bead is its own element moved by a transform, one after another, while a meter's number counts
// with them. Timings follow the kit's "Moving" rules. A wire that slides where it can be seen
// dispatches `hitl:beads`, which the audio side knocks to. Its `kind` is 'agree' when the beads
// were waiting halfway on a tried choice, which get home sooner than in an ordinary change.
import { h, setText, toggleClass } from '../dom.js';

export const BEADS = 10;
const ONE_MS = 250, STAGGER_MS = 90, LONGEST_MS = 700, TOGETHER_FROM = 4, DROP_MS = 350, LEAN_PX = 4;
const AGREE_MS = 160, AGREE_STAGGER_MS = 40;

export const beadCount = (v) => Math.max(0, Math.min(BEADS, Math.round(v / 10)));

// Which beads move from one count to another, nearest the gap first, and when each starts.
export function moves(from, to) {
  const n = Math.abs(to - from);
  if (!n) return { order: [], delay: 0, duration: ONE_MS, total: ONE_MS };
  const order = Array.from({ length: n }, (_, k) => (to > from ? from + k : from - 1 - k));
  if (to < from && n >= TOGETHER_FROM) return { order, delay: 0, duration: DROP_MS, total: DROP_MS };
  const delay = n > 1 ? Math.min(STAGGER_MS, (LONGEST_MS - ONE_MS) / (n - 1)) : 0;
  return { order, delay, duration: ONE_MS, total: ONE_MS + delay * (n - 1) };
}

// Beads already halfway on a tried choice only have the rest of the way to go.
export function agreed(n) {
  return { delay: n > 1 ? AGREE_STAGGER_MS : 0, duration: AGREE_MS, total: AGREE_MS + AGREE_STAGGER_MS * (n - 1) };
}

const stillMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const onScreen = (el) => el.isConnected && (el.checkVisibility?.() ?? true);

// Wires set in one pass knock together. An agreed choice's knock goes alone: the audio side rests
// between sounds, so an ordinary one sent ahead of it would swallow it.
let knocks = [];
function knock(detail) {
  if (!knocks.length) queueMicrotask(sendKnocks);
  knocks.push(detail);
}
function sendKnocks() {
  const agree = knocks.find((d) => d.kind === 'agree');
  for (const detail of agree ? [agree] : knocks) dispatchEvent(new CustomEvent('hitl:beads', { detail }));
  knocks = [];
}

// The wire alone, for a row or a page that shows its own label. `colour` names the counted beads' hue.
// A wire for a countable need takes `each` and `size`: one bead per thing, and its value is the count itself.
export function createWire(colour, { size = BEADS, each = false } = {}) {
  const tens = !each;
  const countOf = tens ? beadCount : (v) => Math.max(0, Math.min(size, Math.round(v)));
  const beads = Array.from({ length: size }, (_, i) => h('i', { style: { '--i': String(i) } }));
  const el = h(`span.hud-wire.hud-c-${colour}`, tens ? null : { style: { '--n': String(size) } }, ...beads);
  let count = null, tried = null, hue = '';

  function place(i, spot, ms, delay) {
    const b = beads[i];
    b.style.transitionDuration = `${ms}ms`;
    b.style.transitionDelay = `${delay}ms, ${delay + ms / 2}ms`;
    b.dataset.spot = spot;
  }

  return {
    el,
    // A colour that overrides the wire's own, for a value whose hue carries its state. '' restores it.
    tint(value) {
      if (value === hue) return;
      hue = value;
      el.style.setProperty('--bead-on', value);
    },
    // jump: no motion (4x, long lists). preview: the value a choice under the pointer would give, or null.
    set(next, { jump = false, preview = null } = {}) {
      const n = countOf(next);
      const first = count === null;
      toggleClass(el, 'hud-jump', first || jump);
      let took = null;
      if (n !== count) {
        if (first) beads.forEach((b, i) => place(i, i < n ? 'on' : 'off', 0, 0));
        else {
          const { order, ...plain } = moves(count, n);
          const agree = order.every((i) => beads[i].dataset.spot === 'half');
          const plan = agree ? agreed(order.length) : plain;
          took = plan.total;
          order.forEach((i, k) => place(i, i < n ? 'on' : 'off', jump ? 0 : plan.duration, jump ? 0 : plan.delay * k));
          if (!jump && !stillMotion() && onScreen(el)) {
            knock({ count: order.length, together: plan.duration === DROP_MS, ...(agree && { kind: 'agree' }) });
          }
        }
        count = n;
      }
      // Trying a choice: the beads it would move go halfway and wait; the number holds.
      const half = preview === null ? null : countOf(preview);
      if (half !== tried) {
        if (half !== null && half !== count) for (const i of moves(count, half).order) place(i, 'half', 180, 0);
        else if (tried !== null) beads.forEach((b, i) => { if (b.dataset.spot === 'half') place(i, i < count ? 'on' : 'off', 140, 0); });
        tried = half;
      }
      // The rest of the value is a lean: the bead beside the gap tips towards where it is heading.
      const rest = tens ? next / 10 - count : 0;
      const leaner = rest > 0 ? count : count - 1;
      beads.forEach((b, i) => {
        const lean = i === leaner && Math.abs(rest) > 0.05 ? `${(-rest * 2 * LEAN_PX).toFixed(1)}px` : '0px';
        if (b.style.getPropertyValue('--lean') !== lean) b.style.setProperty('--lean', lean);
      });
      // How long the slide takes, or null when no bead changed places.
      return took;
    },
  };
}

export function createMeter(cls, label) {
  const value = h('b.hud-fig');
  const rate = h('span.hud-rate');
  const wire = createWire(cls);
  const el = h(`div.hud-meter.hud-m-${cls}`, null,
    h('div.hud-mlabel', null, h('span', { text: label }), rate, value),
    wire.el);

  let count = null, to = 0, from = 0, began = 0, lasts = 0, shown = null;

  function number(now) {
    const k = lasts ? Math.min(1, (now - began) / lasts) : 1;
    const v = Math.round(from + (to - from) * (1 - (1 - k) * (1 - k)));
    if (v !== shown) { shown = v; setText(value, v); }
  }

  return {
    el, rate, value, wire,
    set(next, { now = performance.now(), jump = false, preview = null } = {}) {
      const target = Math.round(next);
      const first = count === null;
      const took = wire.set(next, { jump, preview });
      if (first || target !== to) {
        from = first ? target : shown ?? to;
        to = target;
        began = now;
        lasts = first || jump ? 0 : took ?? ONE_MS;
      }
      count = beadCount(next);
      number(now);
    },
    tick: (now) => number(now),
  };
}
