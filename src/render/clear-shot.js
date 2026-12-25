// Where in the window a filmed moment fits clear of the interface: the panels over the scene mark
// themselves with data-occludes, and what is left between them is searched for the best place.
//
// panelsOver(canvas, but) -> [{ left, right, top, bottom }] in CSS px from the canvas's corner
//   but   a selector that narrows which of them count, as ':not(.hud-label)'
// clearShot({ w, h, home, size, panels, now, whole }) -> { x, y, fit }: where the subject's middle goes, in the same px
//   home  where it goes with nothing in the way; size the room it wants, { w, h }
//   now   where it is already: kept while that stays clear, so a panel closing never moves the shot
//   whole that room must also lie inside the window
//   fit   the share of that room that is clear there; left out where all of it is
//
// The nearest place to home with the whole room free wins; with none, the one that shows the most of it.

const GAP = 20;           // px kept between the subject's room and a panel

export function panelsOver(canvas, but = '') {
  if (typeof document === 'undefined' || !canvas?.getBoundingClientRect) return [];
  const b = canvas.getBoundingClientRect(), out = [];
  for (const el of document.querySelectorAll(`[data-occludes]:not([role="tooltip"])${but}`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) out.push({ left: r.left - b.left, right: r.right - b.left, top: r.top - b.top, bottom: r.bottom - b.top });
  }
  return out;
}

const mid = (v, a, b, room) => (b - a <= room ? (a + b) / 2 : Math.min(b - room / 2, Math.max(a + room / 2, v)));

export function clearShot({ w, h, home, size, panels, now = null, whole = false }) {
  const taken = panels.map((p) => ({ left: Math.max(0, p.left - GAP), right: Math.min(w, p.right + GAP), top: Math.max(0, p.top - GAP), bottom: Math.min(h, p.bottom + GAP) }))
    .filter((p) => p.right > p.left && p.bottom > p.top).sort((a, b) => a.top - b.top);
  const inside = (c) => c.x - size.w / 2 > -1 && c.x + size.w / 2 < w + 1 && c.y - size.h / 2 > -1 && c.y + size.h / 2 < h + 1;
  const free = (c) => (!whole || inside(c)) && !taken.some((p) => c.x - size.w / 2 < p.right && c.x + size.w / 2 > p.left && c.y - size.h / 2 < p.bottom && c.y + size.h / 2 > p.top);
  if (now && free(now)) return now;
  if (free(home)) return home;
  const xs = [...new Set([0, w, ...taken.flatMap((p) => [p.left, p.right])])].sort((a, b) => a - b);
  let best = null;
  const offer = (x1, x2, y1, y2) => {
    if (y2 <= y1) return;
    const c = { x: mid(home.x, x1, x2, size.w), y: mid(home.y, y1, y2, size.h) };
    const fit = Math.min(1, (x2 - x1) / size.w) * Math.min(1, (y2 - y1) / size.h), far = Math.hypot(c.x - home.x, c.y - home.y);
    if (!best || fit > best.fit + 0.02 || (fit > best.fit - 0.02 && far < best.far)) best = { ...c, fit, far };
  };
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    let y = 0;
    for (const p of taken) {
      if (p.right <= xs[i] || p.left >= xs[j]) continue;
      offer(xs[i], xs[j], y, p.top);
      y = Math.max(y, p.bottom);
    }
    offer(xs[i], xs[j], y, h);
  }
  if (!best) return home;
  return best.fit > 0.995 ? { x: best.x, y: best.y } : { x: best.x, y: best.y, fit: best.fit };
}
