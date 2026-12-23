// Energy as liquid in a small glass, with marks at 70 (below it people work slower) and 40 (the game warns).
// It moves only when the value changes: the level runs to its new height and the surface sloshes.
import { h } from '../dom.js';
import './tube.css';
import { B } from '../../sim/balance.js';
import { STRAIN_WARN } from '../v2content.js';

// Read at call time: where slowing starts is a rule of the game, and it may be the same line as the warning.
export const marks = () => ({ slow: 100 - (B.strainOutputFrom ?? STRAIN_WARN), warn: 100 - STRAIN_WARN });
export const bandOf = (v) => { const { slow, warn } = marks(); return v <= warn ? 'bad' : v < slow ? 'low' : 'ok'; };

const stillMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// size: 'lg' | 'md' | 'sm'. lie: on its side, filling left to right.
export function createTube(size = 'md', { lie = false } = {}) {
  const surface = h('i.nx-tube-surface');
  const liquid = h('i.nx-tube-liquid', null, surface);
  const mark = (at) => h('i.nx-tube-mark', { style: { '--at': `${at}%` } });
  const { slow, warn } = marks();
  const el = h(`span.nx-tube.nx-tube-${size}${lie ? '.nx-tube-lie' : ''}`, { 'aria-hidden': 'true' },
    liquid, slow === warn ? null : mark(slow), mark(warn));
  let value = null;

  return {
    el,
    // jump: no motion.
    set(next, { jump = false } = {}) {
      const v = Math.max(0, Math.min(100, Math.round(next)));
      if (v === value) return;
      const move = value !== null && !jump && !stillMotion();
      el.classList.toggle('nx-jump', !move);
      el.dataset.band = bandOf(v);
      el.style.setProperty('--fill', String(v));
      if (move) {
        const way = v > value ? -1 : 1;
        surface.animate?.([0, 14, -9, 5, -2, 0].map((d) => ({ transform: `rotate(${d * way}deg)` })), { duration: 900, easing: 'ease-out' });
      }
      value = v;
    },
  };
}
