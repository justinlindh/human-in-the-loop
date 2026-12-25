// The next step of the ambition, on the main screen.
//
// set({ id, name, stage, count, part }) or set(null); count is null where nothing is counted yet.
import { h, setText, setHidden } from '../dom.js';
import { STAGES, stageArt } from './copy.js';
import './ambition.css';

export function createAmbitionChip({ onOpen }) {
  const img = h('img', { alt: '' });
  const name = h('span.amb-chip-name');
  const count = h('span.amb-chip-count');
  const fill = h('i');
  const bar = h('span.amb-chip-bar', null, fill);
  const el = h('button.amb-chip', { type: 'button', onclick: onOpen }, img, name, bar, count);
  let src = null;
  return {
    el,
    set(step) {
      setHidden(el, !step);
      if (!step) return;
      const next = stageArt(step.id, Math.min(STAGES, Math.max(1, step.stage)));
      if (next !== src) img.setAttribute('src', src = next);
      setText(name, step.name);
      setHidden(bar, !step.count);
      setHidden(count, !step.count);
      if (!step.count) return;
      setText(count, step.count);
      const width = `${Math.round(step.part * 100)}%`;
      if (fill.style.width !== width) fill.style.width = width;
    },
  };
}
