// The numbers that say something needs you. A number sits only where pressing leads to the thing: a menu on
// the bar, the money, or the chat. A menu opened with a number on it shows the thing first, on one line at
// the top with the button that deals with it.
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { numberOn, menuFor } from './model.js';
import { setTip } from '../tooltip.js';

// What the number is called, for hover, focus and screen readers.
export const numberName = (rows) => `${rows.length} ${rows.length === 1 ? 'thing needs' : 'things need'} you: ${rows.map((r) => r.title).join('. ')}`;

// targets maps a place to its button or box. panel() is the open panel's element and current() its menu id.
export function createNumbers({ targets, panel, current, go }) {
  const marks = {};
  for (const [id, el] of Object.entries(targets)) {
    // A menu is a button already, so pressing its number presses it. The money and the chat are boxes: their
    // number is a key of its own, and the box answers a press too while it has one.
    const button = el.tagName === 'BUTTON';
    const badge = button ? h('span.hud-badge', { hidden: true }) : h('button.hud-badge', { type: 'button', hidden: true });
    const mark = { el, badge, button, label: button ? el.textContent : '', first: null };
    if (!button) el.addEventListener('click', (e) => { if (mark.first && (e.target === badge || !e.target.closest('button'))) go(mark.first.go); });
    el.append(badge);
    marks[id] = mark;
  }
  const line = h('div.hud-inmenu');
  let lineSig = '';

  function update(rows) {
    for (const [id, m] of Object.entries(marks)) {
      const mine = rows.filter((r) => numberOn(r) === id);
      setHidden(m.badge, !mine.length);
      setText(m.badge, mine.length);
      toggleClass(m.badge, 'hud-danger', mine.some((r) => r.tone === 'danger'));
      toggleClass(m.el, 'hud-pressable', !m.button && !!mine.length);
      m.first = mine[0] ?? null;
      const name = mine.length ? numberName(mine) : '';
      if ((m.badge.dataset.tip ?? '') !== name) {
        setTip(m.badge, name);
        const at = m.button ? m.el : m.badge;
        if (name) at.setAttribute('aria-label', m.label ? `${m.label}. ${name}` : name);
        else at.removeAttribute('aria-label');
      }
    }
    place(rows);
  }

  function place(rows) {
    const at = current();
    const shown = at ? panel() : null;
    // The People list has its own box for someone with nothing to do, with the jobs in it.
    // Nor does a person's own page say to go and see them.
    const viewing = shown?.querySelector('.hud-pp-head')?.dataset.staff;
    // "Your first product" says nothing the Products drawer doesn't: the picker is what it asks for.
    // Nor the list of people to hire that they can be hired.
    const mine = shown ? rows.filter((r) => numberOn(r) === menuFor(at) && !(r.key === 'first' && menuFor(at) === 'build') && !(r.key === 'idle' && shown.querySelector('.hud-p-idle'))
      && !(r.key === 'firstHire' && shown.querySelector('.hud-h-head'))
      && !(viewing && r.go?.[0] === 'staff' && (r.go[1]?.staffId === viewing || (r.key === 'idle' && r.person?.id === viewing)))) : [];
    const open = mine.length ? shown : null;
    if (!open) { line.remove(); lineSig = ''; return; }
    const [r] = mine;
    const sig = `${r.key}|${r.title}|${r.verb}|${mine.length}`;
    if (sig !== lineSig) {
      lineSig = sig;
      line.className = `hud-inmenu hud-t-${r.tone}`;
      line.replaceChildren(
        h('div.hud-inwhat', null, h('b', { text: r.title }),
          mine.length > 1 ? h('span', { text: `${mine.length - 1} more ${mine.length === 2 ? 'thing needs' : 'things need'} you here` }) : null),
        h('button.btn.hud-inbtn', { type: 'button', text: r.verb, onclick: () => go(r.go) }));
    }
    const body = open.querySelector(':scope > .panel-body');
    if (body && line.nextSibling !== body) open.insertBefore(line, body);
  }

  return { update };
}
