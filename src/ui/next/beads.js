// A meter as beads on a wire: ten beads of ten points each, counted ones at the left, the rest at the right.
// Each bead is its own element moved by a transform, one after another, while the number counts with them.
// Timings follow the kit's "Moving" rules.
import { h, setText, toggleClass } from '../dom.js';

export const BEADS = 10;
const ONE_MS = 250, STAGGER_MS = 90, LONGEST_MS = 700, TOGETHER_FROM = 4, DROP_MS = 350, LEAN_PX = 4;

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

export function createMeter(cls, label) {
  const value = h('b.nx-fig');
  const rate = h('span.nx-rate');
  const beads = Array.from({ length: BEADS }, (_, i) => h('i', { style: { '--i': String(i) } }));
  const el = h(`div.nx-meter.nx-m-${cls}`, null,
    h('div.nx-mlabel', null, h('span', { text: label }), rate, value),
    h('span.nx-wire', null, ...beads));

  let count = null, to = 0, from = 0, began = 0, lasts = 0, shown = null, tried = null;

  function place(i, spot, ms, delay) {
    const b = beads[i];
    b.style.transitionDuration = `${ms}ms`;
    b.style.transitionDelay = `${delay}ms, ${delay + ms / 2}ms`;
    b.dataset.spot = spot;
  }

  function number(now) {
    const k = lasts ? Math.min(1, (now - began) / lasts) : 1;
    const v = Math.round(from + (to - from) * (1 - (1 - k) * (1 - k)));
    if (v !== shown) { shown = v; setText(value, v); }
  }

  return {
    el, rate, value,
    // jump: no motion (4x). preview: the value a choice under the pointer would give, or null.
    set(next, { now = performance.now(), jump = false, preview = null } = {}) {
      const target = Math.round(next);
      const n = beadCount(next);
      const first = count === null;
      if (first || target !== to) {
        from = first ? target : shown ?? to;
        to = target;
        began = now;
        const plan = moves(first ? n : count, n);
        lasts = first || jump ? 0 : plan.total;
      }
      toggleClass(el, 'nx-jump', first || jump);
      if (n !== count) {
        const plan = moves(count ?? n, n);
        if (first) beads.forEach((b, i) => place(i, i < n ? 'on' : 'off', 0, 0));
        else plan.order.forEach((i, k) => place(i, i < n ? 'on' : 'off', jump ? 0 : plan.duration, jump ? 0 : plan.delay * k));
        count = n;
      }
      // Trying a choice: the beads it would move go halfway and wait; the number holds.
      const half = preview === null ? null : beadCount(preview);
      if (half !== tried) {
        if (half !== null && half !== count) for (const i of moves(count, half).order) place(i, 'half', 180, 0);
        else if (tried !== null) beads.forEach((b, i) => { if (b.dataset.spot === 'half') place(i, i < count ? 'on' : 'off', 140, 0); });
        tried = half;
      }
      // The rest of the value is a lean: the bead beside the gap tips towards where it is heading.
      const rest = next / 10 - count;
      const leaner = rest > 0 ? count : count - 1;
      beads.forEach((b, i) => {
        const lean = i === leaner && Math.abs(rest) > 0.05 ? `${(-rest * 2 * LEAN_PX).toFixed(1)}px` : '0px';
        if (b.style.getPropertyValue('--lean') !== lean) b.style.setProperty('--lean', lean);
      });
      number(now);
    },
    tick: (now) => number(now),
  };
}
