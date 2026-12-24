// Marks in the office: the renderer's loop at a person's feet, and labels placed from the renderer's
// screen rectangles, over a person's head or on an empty desk's chair. Only marks with words need placing.
import { h, setHidden } from '../dom.js';

const EVERY_MS = 100;
// How often a mark that hasn't moved looks again for something over it: each look makes the page lay out.
const COVER_MS = 500;
// Long enough for a quarter turn of the view to settle.
const TURN_MS = 900;
const MAX = 24;

export function createOffice({ root, getRenderer }) {
  const layer = h('div.nx-office');
  root.append(layer);
  let marks = [];
  let looped = '';
  let at = -Infinity;
  let seen = null;
  let turn;
  let turningUntil = -Infinity;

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

  const boxOf = (m, r) => r?.screenRectOf?.({ kind: m.seat ? 'seat' : 'staff', id: m.seat ?? m.id });
  // A chair's middle, or the top of a person's head.
  const anchor = (m, box) => [box.left + (box.width ?? box.right - box.left) / 2, m.seat ? box.top + box.height / 2 : box.top];

  // Everything about the view that moves a mark on screen. A quarter turn eases without showing in view(),
  // so it counts as moving for a while after it starts.
  function camera(r, now) {
    if (r?.yawStep !== turn) {
      if (turn !== undefined) turningUntil = now + TURN_MS;
      turn = r?.yawStep;
    }
    const v = r?.view?.();
    return v ? `${v.x},${v.y},${v.z},${v.zoom},${v.officeScale},${v.frame},${innerWidth},${innerHeight}` : null;
  }

  // The chair and the whole button must be in view, or there is no mark.
  function placeSeat(el, m, r, now, cam) {
    const spotlit = r?.spotlight?.();
    // Where the camera says nothing has moved, the chair isn't even asked for: that lays the page out too.
    if (!spotlit && cam && now >= turningUntil && el.looked?.cam === cam && now - el.looked.at < COVER_MS) return;
    const box = spotlit ? null : boxOf(m, r);
    if (!box) { el.looked = null; return setHidden(el, true); }
    const [x, y] = anchor(m, box);
    const spot = `${Math.round(x)},${Math.round(y)},${innerWidth},${innerHeight}`;
    if (el.looked?.spot === spot && now - el.looked.at < COVER_MS) { el.looked.cam = cam; return; }
    el.looked = { spot, cam, at: now };
    move(el, x, y);
    setHidden(el, false);
    const b = el.firstElementChild.getBoundingClientRect();
    const corners = b.width ? [[b.left + 2, b.top + 2], [b.right - 2, b.top + 2], [b.left + 2, b.bottom - 2], [b.right - 2, b.bottom - 2]] : [];
    setHidden(el, ![[x, y], ...corners].every(([px, py]) => inView(el, px, py)));
  }

  // Between full passes, the marks on screen follow a moving camera. Every box is read before any mark
  // moves, so the page lays out once at most.
  function follow(r) {
    const spots = marks.map((m, i) => {
      if (layer.children[i].hidden) return null;
      const box = boxOf(m, r);
      return box && anchor(m, box);
    });
    spots.forEach((spot, i) => spot && move(layer.children[i], spot[0], spot[1] + (layer.children[i].drop ?? 0)));
  }

  // A person's words that would lie on the bar, the keys, the folded list or the camera buttons stand just
  // below instead.
  function clearBar(el, x, y) {
    const b = el.firstElementChild.getBoundingClientRect();
    let top = b.top;
    const layerEl = root.closest('.hitl') ?? root;
    for (const sel of ['.nx-top', '.nx-keys', '.nx-needs.nx-folded', '.fp-walk', '.camrot']) {
      const c = layerEl.querySelector(sel)?.getBoundingClientRect();
      if (c?.width && b.left < c.right && b.right > c.left && top < c.bottom && top + b.height > c.top) top = c.bottom + 4;
    }
    el.drop = Math.ceil(top - b.top);
    if (el.drop) move(el, x, y + el.drop);
  }

  // The marks draw above the incident card, so one that would lie over it is left out. Hidden by
  // visibility: it keeps its box, to be measured again.
  function clearCard() {
    const card = root.closest('.hitl')?.querySelector('.inccard')?.getBoundingClientRect();
    const over = marks.map((_, i) => {
      const el = layer.children[i];
      if (!card?.width || el.hidden) return false;
      const b = el.firstElementChild.getBoundingClientRect();
      return b.left < card.right && b.right > card.left && b.top < card.bottom && b.bottom > card.top;
    });
    over.forEach((covered, i) => {
      const el = layer.children[i];
      const value = covered ? 'hidden' : '';
      if (el.style.visibility !== value) el.style.visibility = value;
    });
  }

  // Called once a frame. What covers a mark, and a person walking, are looked at only on a full pass.
  function place(now) {
    const r = getRenderer();
    const cam = camera(r, now);
    const moved = cam !== seen || now < turningUntil;
    seen = cam;
    if (now - at < EVERY_MS) {
      if (moved) follow(r);
      return;
    }
    at = now;
    marks.forEach((m, i) => {
      const el = layer.children[i];
      if (m.seat) return placeSeat(el, m, r, now, cam);
      const box = boxOf(m, r);
      setHidden(el, !box);
      if (!box) return;
      const [x, y] = anchor(m, box);
      move(el, x, y);
      clearBar(el, x, y);
    });
    clearCard();
  }

  return { set, place };
}
