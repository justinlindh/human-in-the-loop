// Where a small card stands beside a person in the office: never over them, on the side with room, inside
// the space the bars leave. Boxes are { left, top, width, height } in client pixels.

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

const TOP_BARS = '.topbar, .nx-top, .nx-keys';
const BOTTOM_BARS = '.bottom, .nx-menu, .nx-yak, .chat';

// The space the bars leave: under the top ones, over the bottom ones that share the card's column.
export function freeArea(layer, win, x, width) {
  const area = { left: EDGE, top: EDGE, right: win.innerWidth - EDGE, bottom: win.innerHeight - EDGE };
  const shown = (sel) => [...layer.querySelectorAll(sel)].map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0 && r.right > x && r.left < x + width);
  for (const r of shown(TOP_BARS)) if (r.bottom < win.innerHeight / 2) area.top = Math.max(area.top, r.bottom + EDGE);
  for (const r of shown(BOTTOM_BARS)) if (r.top > win.innerHeight / 2) area.bottom = Math.min(area.bottom, r.top - EDGE);
  return area;
}
