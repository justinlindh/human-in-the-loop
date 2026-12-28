// The decision card: choices as rows with their numbers in columns, a preview under the pointer or a held
// finger, and release to agree.
import * as sim from '../../sim/index.js';
import { h, setText, fmtMoney } from '../dom.js';
import { portrait, roleChip } from '../widgets.js';
import { choiceView, totals, shortAmount, hintBeyond } from './model.js';
import { meaningShown } from '../v2content.js';
import { isRenewalQuestion, renewalCard } from './renewal.js';
import { backUpTitle, recoveryText, tookText } from '../incident.js';

// What the incident behind a postmortem question was: the product, how long, and what it took.
function afterLines(s, r) {
  const { cash = 0, brand = 0, customers = 0 } = r.cost ?? {};
  const users = Math.round(Math.abs(customers));
  const lost = [
    cash && `${fmtMoney(Math.abs(cash))} cash`,
    brand && `${Math.round(Math.abs(brand) * 10) / 10} brand`,
    users && `${users.toLocaleString('en-US')} customer${users === 1 ? '' : 's'}`,
  ].filter(Boolean);
  return h('div.hud-after', null,
    h('b', { text: r.severity != null ? backUpTitle(s, r) : recoveryText(s, r) }),
    h('span', null, tookText(s, r) ? `${tookText(s, r)} · ` : '',
      h(lost.length ? 'span.hud-bad' : 'span', { text: lost.length ? `Lost ${lost.join(', ')}` : 'Lost nothing' })));
}

const HEADS = [['cash', 'Cash'], ['strain', 'Energy'], ['brand', 'Brand'], ['score', 'Final score']];
// The score has no figure of its own now: only what a choice takes from it.
const fmt = (key, v) => (v == null ? '' : key === 'cash' ? fmtMoney(v) : key === 'score' ? `${v > 0 ? '+' : ''}${v}%` : String(v));

export function createQuestion({ root, choose, onPreview, resolutionFor = () => null }) {
  const el = h('div.hud-card', { role: 'dialog', 'aria-modal': 'false', hidden: true, 'data-occludes': '' });
  const below = h('div.hud-below', { text: 'More below ▾', hidden: true });
  let scroller = el;
  const more = () => { below.hidden = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 8; };
  el.addEventListener('scroll', more, { passive: true });
  addEventListener('resize', more);
  root.append(el);
  let shown = null;
  let after = null;
  let views = [];
  let cells = null;
  let label = null;
  let heads = [];
  let buttons = [];
  let previewing = -1;
  // A company-changing question takes the bottom of the screen; its choices stand side by side and each one
  // waits for Agree.
  let big = false;
  let picked = -1;
  let agreeBtn = null;
  let why = null;
  let look = null;

  function pick(i) {
    const d = latest.pendingDecision ?? shown;
    const c = d.choices[i];
    if (!c) return;
    // One that cannot be had goes to the game, which says why.
    if (!big || c.available === false) { choose(i); return; }
    picked = i;
    preview(latest, i);
    agreeBtn.disabled = false;
    setText(agreeBtn, `Agree to ${i + 1}`);
    // With no choice marked, a price is why the game asks twice: the sim says which choices cost that much.
    const dear = !d.choices.some((x) => x.agree) && sim.costlyChoices(latest, d)[i];
    setText(why, dear ? 'This costs more than half your cash. Press Agree if you\'re sure.' : 'Nothing happens until you agree.');
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
  }

  function setLooking(on) {
    el.classList.toggle('hud-looking', on);
    setText(look, on ? 'Back to the choices' : 'Look at the office');
  }

  function preview(s, i) {
    if (i === previewing) return;
    previewing = i;
    const t = totals(s, i < 0 ? null : views[i]);
    for (const [key] of heads) setText(cells.next[key], t.next ? fmt(key, t.next[key]) : '');
    if (label) setText(label, t.next ? `With choice ${i + 1}` : '');
    buttons.forEach((b, j) => b.classList.toggle('hud-on', j === i));
    onPreview(i < 0 ? null : views[i]);
  }

  const off = new Set(); // products unticked on a renewal card
  function renewal(s, d) {
    big = false;
    buttons = [];
    previewing = -1;
    el.classList.remove('hud-band', 'hud-looking');
    scroller = el;
    // Redrawing replaces the buttons, so the one held in focus is found again by its place.
    const held = [...el.querySelectorAll('.hud-choice')].indexOf(document.activeElement);
    el.replaceChildren(...renewalCard(s, d, { choose, off, redraw: () => renewal(latest, d) }), below);
    if (held >= 0) el.querySelectorAll('.hud-choice')[held]?.focus({ preventScroll: true });
    requestAnimationFrame(more);
  }

  function build(s, d) {
    off.clear();
    if (isRenewalQuestion(d)) { renewal(s, d); return; }
    const parts = sim.choiceEffects?.(s, d) ?? [];
    const here = new Set(s.staff.map((p) => p.id));
    views = d.choices.map((c, i) => choiceView(parts[i] ?? [], here, meaningShown(s)));
    previewing = -1;
    const asker = s.staff.find((p) => p.id === d.subjectId) ?? s.staff.find((p) => p.founder) ?? null;
    const now = totals(s, null).now;
    cells = { next: {} };
    big = d.size === 'company';
    picked = -1;
    el.classList.toggle('hud-band', big);
    el.classList.remove('hud-looking');
    label = big ? null : h('span.hud-with');
    // A column only for a figure some choice moves; with none, no table.
    const moving = HEADS.filter(([key]) => views.some((v) => v.cells[key]));
    heads = big ? [] : moving;
    const later = views.some((v) => v.notes.length || v.vague || v.unsaid);
    const figure = (v, key) => {
      const cell = v.cells[key];
      if (!cell) return null;
      // Energy in the column is what the team loses on average; each person's share is named under the choice.
      const amount = key === 'strain' && v.each.size && here.size ? Math.round(v.pooled / here.size) : cell.amount;
      return { bad: cell.good === false, text: shortAmount({ ...cell, amount }) };
    };
    const table = !heads.length ? null : h('div.hud-have', { style: { gridTemplateColumns: `1fr repeat(${heads.length}, minmax(4em, auto))` } },
      h('span'), ...heads.map(([, name]) => h('span.hud-head', { text: name })),
      h('span', { text: 'You have now' }), ...heads.map(([key]) => h('span.hud-fig', { text: fmt(key, now[key]) })),
      label, ...heads.map(([key]) => (cells.next[key] = h('b.hud-fig'))));
    // The mark says which choices they are, so a card where every choice is one says nothing.
    const marking = big && d.choices.some((c) => c.agree) && !d.choices.every((c) => c.agree);
    buttons = d.choices.map((c, i) => {
      const v = views[i];
      const off = c.available === false;
      // People at home get no mark in the office, so the card says how many there are.
      const away = v.who.filter((id) => s.staff.find((p) => p.id === id)?.remote).length;
      const touches = v.who.length ? `Touches ${v.who.length} ${v.who.length === 1 ? 'person' : 'people'}${away ? `, ${away} at home` : ''}` : '';
      const shares = [...v.each.values()];
      const same = shares.length && shares.every((n) => n === shares[0]);
      const share = same ? `${touches}, ${shortAmount({ ...v.cells.strain, amount: shares[0] })} each` : touches;
      const sub = (big ? [share] : [share, ...v.notes]).filter(Boolean).join(' · ');
      // The hint says in words what the figures cannot.
      const brand = figure(v, 'brand')?.text;
      const hint = hintBeyond(c.hint, [...v.notes, figure(v, 'cash')?.text, brand && `Brand ${brand}`, off && c.reason]);
      const words = h('span.hud-what', null, h('b', { text: c.label }),
        marking && c.agree ? h('span.hud-changes', { text: 'Changes the company' }) : null,
        off && c.reason ? h('span.hud-sub', { text: c.reason }) : null,
        hint ? h('span.hud-sub.hud-hint', { text: hint }) : null,
        sub ? h('span.hud-sub', { text: sub }) : null);
      // Side by side, every choice has the same rows, so they read across.
      const rows = !big ? null : h('span.hud-rows', null,
        ...moving.map(([key, name]) => {
          const f = figure(v, key);
          return h('span.hud-line2', null, h('span', { text: key === 'strain' ? 'Energy, team average' : name }),
            f ? h(`span.hud-fig${f.bad ? '.hud-bad' : ''}`, { text: f.text }) : h('span.hud-none', { text: 'no change' }));
        }),
        later ? h('span.hud-line2', null, h('span', { text: 'Also' }),
          h('span.hud-also', { text: [...v.notes, v.unsaid, v.vague ? 'hard to say' : null].filter(Boolean).join(' · ') || 'nothing else' })) : null);
      const b = h(`button.hud-choice${off ? '.hud-off' : ''}`, { type: 'button' },
        h('span.hud-key', { text: String(i + 1) }), words,
        big ? rows : h('span.hud-costs', null,
          ...HEADS.map(([key]) => {
            const f = figure(v, key);
            return f ? h(`span.hud-cost.hud-c-${key}${f.bad ? '.hud-bad' : ''}`, { text: f.text }) : null;
          }),
          v.vague ? h('span.hud-vague', { text: 'hard to say' }) : null));
      // A finger or a held button previews; letting go on the same row agrees; sliding off takes it back.
      // In the band the picked choice stays previewed.
      // A move, not an enter: a row that appears under a resting pointer or a lifted finger stays unlit.
      b.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') preview(ctxState(), i); });
      b.addEventListener('pointerleave', () => preview(ctxState(), picked));
      b.addEventListener('pointerdown', (e) => { b.releasePointerCapture?.(e.pointerId); preview(ctxState(), i); });
      b.addEventListener('focus', () => preview(ctxState(), i));
      // Tabbing on past the choices puts the picked one back, so what is lit is what Agree takes.
      b.addEventListener('blur', (e) => { if (!buttons.includes(e.relatedTarget)) preview(ctxState(), picked); });
      b.addEventListener('click', () => pick(i));
      return b;
    });
    look = agreeBtn = null;
    let foot = null;
    if (big) {
      look = h('button.hud-btn.hud-look', { type: 'button', text: 'Look at the office', onclick: () => setLooking(!el.classList.contains('hud-looking')) });
      agreeBtn = h('button.hud-btn.hud-turn.hud-agree', { type: 'button', text: 'Agree', disabled: true, onclick: () => { if (picked >= 0) choose(picked); } });
      why = h('span.hud-sub', { text: 'Nothing happens until you agree.' });
      foot = h('div.hud-foot', null, below, look, why, agreeBtn);
    }
    // replaceChildren writes a missing part out as the word "null", so those are left out first.
    const above = [
      h('div.hud-title', null, h('h2', { text: d.title })),
      after && afterLines(s, after),
      asker ? h('div.hud-asker', null, portrait(asker, 56), h('div', null, h('b', { text: asker.name }), roleChip(asker.role))) : null,
      h('p', { text: d.text }),
      table,
      h('div.hud-choices', null, ...buttons),
    ].filter(Boolean);
    // The band scrolls above its foot, so the foot never covers a choice.
    scroller = big ? h('div.hud-bandbody', null, ...above) : el;
    if (big) scroller.addEventListener('scroll', more, { passive: true });
    el.replaceChildren(...(big ? [scroller, foot] : [...above, below]));
    requestAnimationFrame(more);
  }

  let latest = null;
  const ctxState = () => latest;

  return {
    update(s, d) {
      latest = s;
      const res = d ? resolutionFor(d, s) : null;
      // The incident's own summary can arrive after its question, and takes the place of the one built from it.
      if (d && d === shown && res !== after) {
        after = res;
        const old = el.querySelector('.hud-after');
        if (res && old) old.replaceWith(afterLines(s, res));
        else if (res) el.querySelector('.hud-title').after(afterLines(s, res));
        else old?.remove();
      }
      if (d === shown) return;
      after = res;
      shown = d;
      el.hidden = !d;
      if (d) build(s, d);
      else { el.replaceChildren(); onPreview(null); }
    },
    get open() { return !!shown; },
    get big() { return !!shown && big; },
    // In the band the number keys try a choice and Enter agrees to it. True when the key was taken.
    onKey(e) {
      if (!shown) return false;
      const n = Number(e.key);
      // A renewal card's numbers press its own buttons, so a number on a product's row only ticks or unticks it.
      if (isRenewalQuestion(shown)) {
        const b = el.querySelectorAll('.hud-choice')[n - 1];
        if (b) b.click();
        return !!b;
      }
      if (!big) return false;
      if (n >= 1 && n <= shown.choices.length) { if (el.classList.contains('hud-looking')) setLooking(false); pick(n - 1); return true; }
      if (e.key !== 'Enter' || el.classList.contains('hud-looking') || e.target?.closest?.('.hud-look, .hud-agree')) return false;
      // Enter on a focused choice tries that one, whatever was picked before.
      const at = buttons.indexOf(e.target?.closest?.('.hud-choice'));
      if (at >= 0) { pick(at); return true; }
      if (picked < 0) return false;
      choose(picked);
      return true;
    },
  };
}
