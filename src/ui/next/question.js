// The decision card: choices as rows with their numbers in columns, a preview under the pointer or a held
// finger, and release to agree.
import * as sim from '../../sim/index.js';
import { h, setText, fmtMoney } from '../dom.js';
import { portrait, roleChip } from '../widgets.js';
import { choiceView, totals, shortAmount } from './model.js';

const HEADS = [['cash', 'Cash'], ['strain', 'Stamina'], ['brand', 'Brand'], ['score', 'Final score']];
// The score has no figure of its own now: only what a choice takes from it.
const fmt = (key, v) => (v == null ? '' : key === 'cash' ? fmtMoney(v) : key === 'score' ? `${v > 0 ? '+' : ''}${v}%` : String(v));

export function createQuestion({ root, choose, onPreview }) {
  const el = h('div.nx-card', { role: 'dialog', 'aria-modal': 'false', hidden: true, 'data-occludes': '' });
  const below = h('div.nx-below', { text: 'More below ▾', hidden: true });
  const more = () => { below.hidden = el.scrollTop + el.clientHeight >= el.scrollHeight - 8; };
  el.addEventListener('scroll', more, { passive: true });
  addEventListener('resize', more);
  root.append(el);
  let shown = null;
  let views = [];
  let cells = null;
  let label = null;
  let heads = [];
  let buttons = [];
  let previewing = -1;

  function preview(s, i) {
    if (i === previewing) return;
    previewing = i;
    const t = totals(s, i < 0 ? null : views[i]);
    for (const [key] of heads) setText(cells.next[key], t.next ? fmt(key, t.next[key]) : '');
    if (label) setText(label, t.next ? `With choice ${i + 1}` : '');
    buttons.forEach((b, j) => b.classList.toggle('nx-on', j === i));
    onPreview(i < 0 ? null : views[i]);
  }

  function build(s, d) {
    const parts = sim.choiceEffects?.(s, d) ?? [];
    const here = new Set(s.staff.map((p) => p.id));
    views = d.choices.map((c, i) => choiceView(parts[i] ?? [], here));
    previewing = -1;
    const asker = s.staff.find((p) => p.id === d.subjectId) ?? s.staff.find((p) => p.founder) ?? null;
    const now = totals(s, null).now;
    cells = { next: {} };
    label = h('span.nx-with');
    // A column only for a figure some choice moves; with none, no table.
    heads = HEADS.filter(([key]) => views.some((v) => v.cells[key]));
    const table = !heads.length ? null : h('div.nx-have', { style: { gridTemplateColumns: `1fr repeat(${heads.length}, minmax(4em, auto))` } },
      h('span'), ...heads.map(([, name]) => h('span.nx-head', { text: name })),
      h('span', { text: 'You have now' }), ...heads.map(([key]) => h('span.nx-fig', { text: fmt(key, now[key]) })),
      label, ...heads.map(([key]) => (cells.next[key] = h('b.nx-fig'))));
    buttons = d.choices.map((c, i) => {
      const v = views[i];
      const off = c.available === false;
      // People at home get no mark in the office, so the card says how many there are.
      const away = v.who.filter((id) => s.staff.find((p) => p.id === id)?.remote).length;
      const touches = v.who.length ? `Touches ${v.who.length} ${v.who.length === 1 ? 'person' : 'people'}${away ? `, ${away} at home` : ''}` : '';
      const shares = [...v.each.values()];
      const same = shares.length && shares.every((n) => n === shares[0]);
      const sub = [same ? `${touches}, ${shortAmount({ ...v.cells.strain, amount: shares[0] })} each` : touches, ...v.notes].filter(Boolean).join(' · ');
      const b = h(`button.nx-choice${off ? '.nx-off' : ''}`, { type: 'button' },
        h('span.nx-key', { text: String(i + 1) }),
        h('span.nx-what', null, h('b', { text: c.label }),
          // The hint says in words what the figures cannot, so it is always on the row.
          off && c.reason ? h('span.nx-sub', { text: c.reason }) : null,
          c.hint ? h('span.nx-sub.nx-hint', { text: c.hint }) : null,
          sub ? h('span.nx-sub', { text: sub }) : null),
        h('span.nx-costs', null,
          ...HEADS.map(([key]) => {
            const cell = v.cells[key];
            if (!cell) return null;
            // Stamina in the column is what the team loses on average; each person's share is named under the choice.
            const amount = key === 'strain' && v.each.size && here.size ? Math.round(v.pooled / here.size) : cell.amount;
            return h(`span.nx-cost.nx-c-${key}${cell.good === false ? '.nx-bad' : ''}`, { text: shortAmount({ ...cell, amount }) });
          }),
          v.vague ? h('span.nx-vague', { text: 'hard to say' }) : null));
      // A finger or a held button previews; letting go on the same row agrees; sliding off takes it back.
      b.addEventListener('pointerenter', () => preview(ctxState(), i));
      b.addEventListener('pointerleave', () => preview(ctxState(), -1));
      b.addEventListener('pointerdown', (e) => { b.releasePointerCapture?.(e.pointerId); preview(ctxState(), i); });
      b.addEventListener('focus', () => preview(ctxState(), i));
      b.addEventListener('click', () => choose(i));
      return b;
    });
    // replaceChildren writes a missing part out as the word "null", so those are left out first.
    el.replaceChildren(...[
      h('div.nx-title', null, h('h2', { text: d.title })),
      asker ? h('div.nx-asker', null, portrait(asker, 56), h('div', null, h('b', { text: asker.name }), roleChip(asker.role))) : null,
      h('p', { text: d.text }),
      table,
      h('div.nx-choices', null, ...buttons),
      below,
    ].filter(Boolean));
    requestAnimationFrame(more);
  }

  let latest = null;
  const ctxState = () => latest;

  return {
    update(s, d) {
      latest = s;
      if (d === shown) return;
      shown = d;
      el.hidden = !d;
      if (d) build(s, d);
      else { el.replaceChildren(); onPreview(null); }
    },
    get open() { return !!shown; },
  };
}
