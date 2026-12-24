// A locked thing's needs as a checklist: a box per need, where the company stands, and a bead wire for
// what is counted. A need with more than one way in lists its ways and ticks when any is met.
import { h, setText, toggleClass } from '../dom.js';
import { icon } from '../icons.js';
import { createWire } from './beads.js';

function lineEl() {
  const label = h('span.hud-need-label');
  const now = h('span.hud-need-now');
  return { el: h('div.hud-need-line', null, label, now), label, now };
}

function needEl(row) {
  const box = h('span.hud-need-box', { 'aria-hidden': 'true' }, icon('check', { size: 12 }));
  const lines = (row.ways ?? [row]).map(lineEl);
  const wire = row.beads ? createWire('need', { size: row.beads.of, each: true }) : null;
  if (wire) lines[0].el.insertBefore(wire.el, lines[0].now);
  const el = h(`li.hud-need${row.ways ? '.hud-either' : ''}`, null, box, h('div.hud-need-body', null,
    ...lines.flatMap((l, i) => (i ? [h('span.hud-need-or', { text: 'or' }), l.el] : [l.el]))));
  return {
    el,
    set(next) {
      toggleClass(el, 'hud-met', next.met);
      el.setAttribute('aria-label', `${next.met ? 'Done' : 'Still needed'}: ${(next.ways ?? [next]).map((w) => `${w.label}, ${w.now}`).join(', or ')}`);
      (next.ways ?? [next]).forEach((w, i) => { setText(lines[i].label, w.label); setText(lines[i].now, w.now); });
      // Silent and without travel: the meters that knock are the ones in the top bar.
      wire?.set(next.beads.have, { jump: true });
    },
  };
}

// rows: [{ id, label, now, met, beads?: { have, of }, ways?: [{ label, now }] }]
// The heading carries the count: "To move to the Office Floor: 1 of 6".
export function createChecklist(title) {
  const list = h('ul.hud-needs');
  const heading = h('b.hud-needs-title', { text: title });
  const el = h('div.hud-checklist', null, heading, list);
  let ids = '', items = [];
  return {
    el,
    set(rows) {
      const next = rows.map((r) => r.id).join();
      if (next !== ids) {
        ids = next;
        items = rows.map(needEl);
        list.replaceChildren(...items.map((i) => i.el));
      }
      rows.forEach((r, i) => items[i].set(r));
      setText(heading, `${title}: ${rows.filter((r) => r.met).length} of ${rows.length}`);
    },
  };
}
