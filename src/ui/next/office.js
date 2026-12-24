// Marks in the office: the renderer's loop at a person's feet, and labels placed from the renderer's
// screen rectangles, over a person's head or on an empty desk's chair. Only marks with words need placing.
import { h, setHidden } from '../dom.js';

const EVERY_MS = 100;
// How often a mark that hasn't moved looks again for something over it: each look makes the page lay out.
const COVER_MS = 500;
const MAX = 24;

export function createOffice({ root, getRenderer }) {
  const layer = h('div.nx-office');
  root.append(layer);
  let marks = [];
  let looped = '';
  let at = -Infinity;

  function make(m) {
    if (!m.seat) {
      return h('div.nx-mark', null, m.onClick
        ? h('button.nx-label.nx-act', { type: 'button', 'data-occludes': '', onclick: m.onClick }, h('span', { text: m.text }))
        : h('span.nx-label', { text: m.text }));
    }
    // A desk's mark is its tag on a stem, or a "+" on the chair that grows into the tag.
    return h(`div.nx-mark.nx-deskmark${m.plus ? '.nx-plus' : ''}`, null,
      h('button.nx-label.nx-act', { type: 'button', 'data-occludes': '', 'aria-label': m.text, onclick: m.onClick },
        h('span', null, m.plus ? h('b', { text: '+', 'aria-hidden': 'true' }) : null, h('i', { text: m.text }))));
  }

  // marks: [{ id, ring, text, onClick }] for a person, [{ seat, plus, text, onClick }] for a desk
  function set(next) {
    // A loop breathes as it appears, so the same people are never set twice.
    const ids = next.filter((m) => m.ring).map((m) => m.id);
    const r = getRenderer();
    if (r?.setLoops && ids.join() !== looped) {
      looped = ids.join();
      r.setLoops(ids);
    }
    marks = next.filter((m) => m.text).slice(0, MAX);
    layer.replaceChildren(...marks.map(make));
    at = -Infinity;
  }

  const move = (el, x, y) => { el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; };

  // On screen, with no panel or card over it.
  function inView(el, x, y) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    const top = document.elementFromPoint?.(x, y);
    // Panels and cards sit beside this screen's root, inside the game's UI layer.
    return !top || el.contains(top) || !(root.closest('.hitl') ?? root).contains(top);
  }

  // The chair and the whole button must be in view, or there is no mark.
  function placeSeat(el, m, r, now) {
    const spotlit = r?.spotlight?.();
    // Where the camera says nothing has moved, the chair isn't even asked for: that lays the page out too.
    const v = r?.view?.();
    const cam = v ? `${v.x},${v.y},${v.z},${v.zoom},${v.officeScale},${v.frame},${innerWidth},${innerHeight}` : null;
    if (!spotlit && cam && el.looked?.cam === cam && now - el.looked.at < COVER_MS) return;
    const box = spotlit ? null : r?.screenRectOf?.({ kind: 'seat', id: m.seat });
    if (!box) { el.looked = null; return setHidden(el, true); }
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const spot = `${Math.round(x)},${Math.round(y)},${innerWidth},${innerHeight}`;
    if (el.looked?.spot === spot && now - el.looked.at < COVER_MS) { el.looked.cam = cam; return; }
    el.looked = { spot, cam, at: now };
    move(el, x, y);
    setHidden(el, false);
    const b = el.firstElementChild.getBoundingClientRect();
    const corners = b.width ? [[b.left + 2, b.top + 2], [b.right - 2, b.top + 2], [b.left + 2, b.bottom - 2], [b.right - 2, b.bottom - 2]] : [];
    setHidden(el, ![[x, y], ...corners].every(([px, py]) => inView(el, px, py)));
  }

  function place(now) {
    if (now - at < EVERY_MS) return;
    at = now;
    const r = getRenderer();
    marks.forEach((m, i) => {
      const el = layer.children[i];
      if (m.seat) return placeSeat(el, m, r, now);
      const box = r?.screenRectOf?.({ kind: 'staff', id: m.id });
      setHidden(el, !box);
      if (!box) return;
      move(el, box.left + (box.width ?? box.right - box.left) / 2, box.top);
    });
  }

  return { set, place };
}
