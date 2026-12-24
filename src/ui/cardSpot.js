// Where a small card stands beside a person in the office: never over them, on the side with room, inside
// the space the bars leave. Boxes are { left, top, width, height } in client pixels.
import { toggleClass } from './dom.js';

const GAP = 22;
const EDGE = 8;
const TAIL_INSET = 28;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

// The card's corner on one side of the person, with the room it has to spare there (negative: no fit).
function at(side, box, size, areaAt, width) {
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const across = side === 'right' || side === 'left';
  const x = side === 'right' ? box.left + box.width + GAP
    : side === 'left' ? box.left - GAP - size.width
      : clamp(cx - size.width / 2, EDGE, width - EDGE - size.width);
  const area = areaAt(x, size.width);
  let y, room;
  if (across) {
    y = clamp(cy - size.height / 2, area.top, area.bottom - size.height);
    room = side === 'right' ? area.right - x - size.width : x - area.left;
    if (area.bottom - area.top < size.height) room = -1;
  } else {
    y = side === 'above' ? box.top - GAP - size.height : box.top + box.height + GAP;
    room = side === 'above' ? y - area.top : area.bottom - y - size.height;
  }
  const along = across ? clamp(cy - y, TAIL_INSET, size.height - TAIL_INSET) : clamp(cx - x, TAIL_INSET, size.width - TAIL_INSET);
  return { side, x: Math.round(x), y: Math.round(y), along: Math.round(along), room };
}

// The card's place beside `box`, or null when no side holds it. `areaAt(x, width)` is the space the bars
// leave a card in that column. `upright` keeps it above or below; `keep` is the side it has, held while it
// still fits.
export function spotBeside(box, size, areaAt, { width, upright = false, keep = null } = {}) {
  const best = (sides) => sides.map((s) => at(s, box, size, areaAt, width)).filter((s) => s.room >= 0).sort((a, b) => b.room - a.room)[0];
  const held = keep ? best([keep]) : null;
  const spot = held ?? (upright ? best(['above', 'below']) : best(['right', 'left']) ?? best(['above', 'below']));
  if (!spot) return null;
  const { room, ...place } = spot;
  return place;
}

// Puts a small reveal card (`c`: { el, card, tail, staffId }) beside its person, or back to its own place
// when they aren't in view. Call it every frame while the card is up: the view can move under it.
export function placeBeside(c, { layer, win, getRenderer }) {
  const box = getRenderer()?.screenRectOf?.({ kind: 'staff', id: c.staffId });
  const seen = box && box.left < win.innerWidth && box.left + box.width > 0 && box.top < win.innerHeight && box.top + box.height > 0;
  // The placed card has its own width, so it is measured in that form, and only when the window or what it
  // holds changes: switching the class every frame would redo the card's styles for nothing.
  const sized = `${win.innerWidth}x${win.innerHeight} ${c.card.scrollHeight}`;
  if (seen && sized !== c.sized) {
    const was = c.el.classList.contains('trc-placed');
    c.el.classList.add('trc-placed');
    c.size = { width: c.card.offsetWidth, height: c.card.offsetHeight };
    c.el.classList.toggle('trc-placed', was);
    c.sized = sized;
  }
  const size = c.size ?? { width: 0, height: 0 };
  const upright = win.innerWidth <= 700 && win.innerHeight > win.innerWidth;
  const spot = seen ? spotBeside(box, size, (x, w) => freeArea(layer, win, x, w), { width: win.innerWidth, upright, keep: c.side }) : null;
  c.side = spot?.side ?? null;
  c.tail.hidden = !spot;
  toggleClass(c.el, 'trc-placed', !!spot);
  const key = spot ? `${spot.side} ${spot.x} ${spot.y} ${spot.along} ${size.width} ${size.height}` : '';
  if (key === c.spot) return;
  c.spot = key;
  c.card.style.left = spot ? `${spot.x}px` : '';
  c.card.style.top = spot ? `${spot.y}px` : '';
  if (!spot) return;
  const across = spot.side === 'left' || spot.side === 'right';
  c.tail.dataset.side = spot.side;
  c.tail.style.left = `${across ? spot.x + (spot.side === 'left' ? size.width : 0) : spot.x + spot.along}px`;
  c.tail.style.top = `${across ? spot.y + spot.along : spot.y + (spot.side === 'above' ? size.height : 0)}px`;
}

const TOP_BARS = '.topbar, .hud-top, .hud-keys';
const BOTTOM_BARS = '.bottom, .hud-menu, .hud-yak, .chat';

// The space the bars leave: under the top ones, over the bottom ones that share the card's column.
export function freeArea(layer, win, x, width) {
  const area = { left: EDGE, top: EDGE, right: win.innerWidth - EDGE, bottom: win.innerHeight - EDGE };
  const shown = (sel) => [...layer.querySelectorAll(sel)].map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0 && r.right > x && r.left < x + width);
  for (const r of shown(TOP_BARS)) if (r.bottom < win.innerHeight / 2) area.top = Math.max(area.top, r.bottom + EDGE);
  for (const r of shown(BOTTOM_BARS)) if (r.top > win.innerHeight / 2) area.bottom = Math.min(area.bottom, r.top - EDGE);
  return area;
}
