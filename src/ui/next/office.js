// Marks in the office, placed over people from the renderer's screen rectangles: a ring at their feet,
// a label over their head, and what a previewed choice would cost each of them.
import { h } from '../dom.js';

const EVERY_MS = 100;
const MAX = 24;

export function createOffice({ root, getRenderer }) {
  const layer = h('div.nx-office');
  root.append(layer);
  let marks = [];
  let at = -Infinity;

  // marks: [{ id, ring, text, onClick }]
  function set(next) {
    marks = next.slice(0, MAX);
    layer.replaceChildren(...marks.map((m) => h('div.nx-mark', null,
      m.ring ? h('i.nx-ring') : null,
      m.text ? m.onClick ? h('button.nx-label.nx-act', { type: 'button', onclick: m.onClick }, h('span', { text: m.text })) : h('span.nx-label', { text: m.text }) : null)));
    at = -Infinity;
  }

  function place(now) {
    if (now - at < EVERY_MS) return;
    at = now;
    const r = getRenderer();
    marks.forEach((m, i) => {
      const el = layer.children[i];
      const box = r?.screenRectOf?.({ kind: 'staff', id: m.id });
      el.hidden = !box;
      if (!box) return;
      const w = box.width ?? box.right - box.left;
      const ht = box.height ?? box.bottom - box.top;
      el.style.transform = `translate(${Math.round(box.left + w / 2)}px, ${Math.round(box.top)}px)`;
      el.style.setProperty('--tall', `${Math.round(ht)}px`);
      el.style.setProperty('--wide', `${Math.round(Math.max(w * 1.25, 36))}px`);
    });
  }

  return { set, place };
}
