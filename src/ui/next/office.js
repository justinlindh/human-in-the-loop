// Marks in the office: the renderer's loop at a person's feet, and over their head a label placed from the
// renderer's screen rectangle. Only marks with words need placing.
import { h, setHidden } from '../dom.js';

const EVERY_MS = 100;
const MAX = 24;

export function createOffice({ root, getRenderer }) {
  const layer = h('div.nx-office');
  root.append(layer);
  let marks = [];
  let looped = '';
  let at = -Infinity;

  // marks: [{ id, ring, text, onClick }] for a person, [{ item, text, onClick }] for a placed item
  function set(next) {
    // A loop breathes as it appears, so the same people are never set twice.
    const ids = next.filter((m) => m.ring).map((m) => m.id);
    const r = getRenderer();
    if (r?.setLoops && ids.join() !== looped) {
      looped = ids.join();
      r.setLoops(ids);
    }
    marks = next.filter((m) => m.text).slice(0, MAX);
    layer.replaceChildren(...marks.map((m) => h(m.item ? 'div.nx-mark.nx-deskmark' : 'div.nx-mark', null,
      m.onClick ? h('button.nx-label.nx-act', { type: 'button', 'data-occludes': '', onclick: m.onClick }, h('span', { text: m.text })) : h('span.nx-label', { text: m.text }))));
    at = -Infinity;
  }

  function place(now) {
    if (now - at < EVERY_MS) return;
    at = now;
    const r = getRenderer();
    marks.forEach((m, i) => {
      const el = layer.children[i];
      const box = r?.screenRectOf?.(m.item ? { kind: 'item', id: m.item } : { kind: 'staff', id: m.id });
      setHidden(el, !box);
      if (!box) return;
      const w = box.width ?? box.right - box.left;
      el.style.transform = `translate(${Math.round(box.left + w / 2)}px, ${Math.round(box.top)}px)`;
    });
  }

  return { set, place };
}
