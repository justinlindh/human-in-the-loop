// The next step of the ambition, on the main screen.
//
// set({ id, name, have, need, stage }) or set(null)
import { h, setText, setHidden } from '../dom.js';
import { STAGES, stageArt } from './copy.js';
import './ambition.css';

export function createAmbitionChip({ onOpen }) {
  const img = h('img', { alt: '' });
  const name = h('span.amb-chip-name');
  const count = h('span.amb-chip-count');
  const fill = h('i');
  const bar = h('span.amb-chip-bar', null, fill);
  const el = h('button.amb-chip', { type: 'button', hidden: true, onclick: onOpen }, img, name, bar, count);
  let src = null;
  return {
    el,
    set(step) {
      setHidden(el, !step);
      if (!step) return;
      const next = stageArt(step.id, Math.min(STAGES, Math.max(1, step.stage)));
      if (next !== src) img.setAttribute('src', src = next);
      setText(name, step.name);
      // A bar only where something is counted.
      const counted = step.need > 0 && step.have > 0;
      setHidden(bar, !counted);
      setHidden(count, !counted);
      if (!counted) return;
      setText(count, `${step.have} of ${step.need}`);
      const width = `${Math.round(Math.min(1, step.have / step.need) * 100)}%`;
      if (fill.style.width !== width) fill.style.width = width;
    },
  };
}
