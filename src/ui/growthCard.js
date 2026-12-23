// The card for a promotion, a career path or a new legend, outside training. The renderer stages the scene
// and sends the beats (window event hitl:growthCard: { phase, kind, size, lead, others }, and first, as the
// news lands, { phase: 'due', ids }); this draws the card and its words. It is the training card's sibling
// and wears its styles: a full card stands to the right of the person, a small one beside them.
import { placeBeside } from './cardSpot.js';
import { h, fmtMoney, toggleClass } from './dom.js';
import { ROLES } from './content.js';
import { PATHS } from '../data/paths.js';
import { B } from '../sim/balance.js';

const CLOSE_MS = 200, SKIP_HOLD_MS = 1500, ALONE_HOLD_MS = 3500;
const MAX_MS = 25000;   // a scene whose close never arrives still takes its card away

export const payLine = (salary) => (salary && salary.from !== salary.to ? `Pay ${fmtMoney(salary.from)} \u203a ${fmtMoney(salary.to)} a week` : null);
export const seniorGain = () => Math.round((B.seniorityOutput.senior / B.seniorityOutput.mid - 1) * 100);
// The job title reads as a noun in a sentence, where a role's name ("Support", "Sales") does not.
const jobTitle = (role) => (ROLES[role]?.title ?? role).toLowerCase();
export const promotedLine = (name, role) => `${name} is a senior ${jobTitle(role)} now.`;

// What their path does, for a legend: a quarter stronger, whether they have picked it yet or not.
export function legendLine(pathId) {
  const path = PATHS[pathId];
  return path ? `${path.name}, now a quarter stronger: ${path.desc}` : 'Pick a career path, and it will be a quarter stronger.';
}
export const pathLine = (pathId) => (PATHS[pathId] ? `${PATHS[pathId].name}: ${PATHS[pathId].desc}` : null);

export function createGrowthCard(layer, { getState, getRenderer = () => null, win = window } = {}) {
  let cur = null;
  // Who the renderer said a card will tell about, with the week their notices arrive in.
  const due = new Map();

  const personOf = (id) => getState()?.staff?.find((p) => p.id === id) ?? null;
  const nameOf = (id) => personOf(id)?.name ?? 'Someone';
  const line = (text, cls = '') => (text ? h(`div.grc-line${cls}`, { text }) : null);

  // One person's promotion: what happened, what it costs, and what is theirs to decide.
  function promotion({ staffId, pathId, salary }) {
    const p = personOf(staffId);
    return h('div.grc-person', null,
      line(p ? promotedLine(p.name, p.role) : null, '.grc-lead'),
      line(payLine(salary), '.grc-pay'),
      line(p?.pathPending && !pathId ? 'You can pick a career path for them.' : null));
  }

  // The card's parts: `rows` light on `stat`, `means` shows on `means`.
  function parts(d) {
    const { kind, lead } = d;
    const p = personOf(lead.staffId);
    const name = nameOf(lead.staffId);
    if (kind === 'promotion') {
      // The lines name who, so the heading only says what.
      return { title: d.others?.length ? 'Promotions' : 'Promotion', note: '', rows: [], body: [lead, ...(d.others ?? [])].map(promotion), means: null };
    }
    if (kind === 'legend') {
      return { title: name, note: 'Legend', rows: [], body: [line(`${name} is a legend.`, '.grc-lead')], means: line(legendLine(lead.pathId), '.trc-means') };
    }
    const row = (label, value) => h('div.trc-row.grc-row', null, h('span.trc-name', { text: label }), h('b.grc-value', { text: value }));
    const pay = lead.salary && lead.salary.from !== lead.salary.to ? row('Pay a week', `${fmtMoney(lead.salary.from)} \u203a ${fmtMoney(lead.salary.to)}`) : null;
    const rows = [row('Work done as a senior', `+${seniorGain()}%`), pay].filter(Boolean);
    const path = PATHS[lead.pathId];
    return { title: name, note: path && p ? `${path.name}, ${jobTitle(p.role)}` : 'Career path', rows, body: rows, means: line(pathLine(lead.pathId), '.trc-means') };
  }

  function open(d) {
    if (!d.lead) return;
    // A second promotion joins the card that is already up, which does not enter again.
    const again = !!cur && !cur.closing && cur.kind === d.kind && cur.staffId === d.lead.staffId;
    remove();
    const { title, note, rows, body, means } = parts(d);
    const full = d.size === 'full';
    const card = h('div.trc-card', { role: 'status', 'aria-live': 'polite', dataset: { occludes: '' } },
      h('div.trc-head', null, h('b', { text: title }), h('span', { text: note })),
      h('div.trc-body', null, ...body, means));
    if (again) card.style.animation = 'none';
    // nx-bare carries the kit's tokens to a card outside the new screen.
    const el = h(`div.nx-bare.trc.grc.trc-${full ? 'full' : 'medium'}`, null, card);
    layer.append(el);
    cur = { el, card, rows, means, kind: d.kind, staffId: d.lead.staffId, timer: win.setTimeout(close, MAX_MS), closing: 0, follow: 0, side: null, spot: '' };
    if (!full) {
      cur.tail = h('div.trc-tail', { hidden: true });
      el.append(cur.tail);
      follow();
    }
  }

  function follow() {
    if (!cur) return;
    cur.follow = win.requestAnimationFrame(follow);
    placeBeside(cur, { layer, win, getRenderer });
  }

  const lit = (list) => { for (const el of list) if (el) toggleClass(el, 'trc-lit', true); };

  // Straight to the result. A scene that is cut sends no close after this, so the card takes itself away;
  // one that never showed anything (the card alone) stays long enough to be read.
  function skip() {
    if (!cur) return;
    lit([...cur.rows, cur.means]);
    win.clearTimeout(cur.timer);
    cur.timer = win.setTimeout(close, cur.el.classList.contains('trc-full') ? SKIP_HOLD_MS : ALONE_HOLD_MS);
  }

  function close() {
    if (!cur || cur.closing) return;
    const c = cur;
    win.clearTimeout(c.timer);
    c.card.classList.add('trc-out');
    win.cancelAnimationFrame(c.follow);
    if (c.tail) c.tail.hidden = true;
    c.closing = win.setTimeout(() => { if (cur === c) cur = null; c.el.remove(); }, CLOSE_MS);
  }

  function remove() {
    if (!cur) return;
    win.clearTimeout(cur.timer);
    win.clearTimeout(cur.closing);
    win.cancelAnimationFrame(cur.follow);
    cur.el.remove();
    cur = null;
  }

  win.addEventListener('hitl:growthCard', (ev) => {
    const d = ev.detail ?? {};
    if (d.phase === 'due') { for (const id of d.ids ?? []) due.set(id, null); return; }
    if (d.phase === 'open') { open(d); return; }
    if (!cur) return;
    if (d.phase === 'stat') lit(d.all ? cur.rows : cur.rows.slice(d.i, d.i + 1));
    else if (d.phase === 'means') lit([cur.means]);
    else if (d.phase === 'skip') skip();
    else if (d.phase === 'close') close();
  });

  // Whose news a card tells, as of this week. An id holds for the week its news landed in, and no longer.
  function carded(week) {
    for (const [id, at] of due) {
      if (at === null) due.set(id, week);
      else if (week !== at) due.delete(id);
    }
    return new Set(due.keys());
  }

  return { get open() { return !!cur; }, carded, clear: () => { due.clear(); remove(); } };
}
