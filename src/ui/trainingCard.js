// The card that shows what someone brought back from training. The renderer stages the scene and sends the
// beats (window event hitl:trainingCard, { phase, size, landed, others, more }, and first, as the training
// lands, { phase: 'due', ids }); this draws the card and its
// words. A full card stands to the right of the person; a medium one stands beside them with a tail and
// follows them, or beside the screen's middle when they aren't in view.
import { spotBeside, freeArea } from './cardSpot.js';
import { h, fmtMoney, toggleClass } from './dom.js';
import { icon } from './icons.js';
import { createMeter } from './next/beads.js';
import { skillName, seniorityName } from './growth.js';
import { STAT } from './stats.js';
import { traitInfo, ANGLE, CATEGORY } from './content.js';
import { TRAINING } from '../data/training.js';

const CLOSE_MS = 200, SKIP_HOLD_MS = 1500;
const MAX_MS = 25000;   // a scene whose close never arrives still takes its card away

export const statName = (k) => (k === 'knowledge' ? 'Know-how' : k === 'meaning' ? 'Meaning' : skillName(k));
const gain = (s) => Math.round(s.to) - Math.round(s.from);

// Nobody leaves the office for a program with no time away, so its words never say they are back.
const stayed = (program) => TRAINING[program]?.awayWeeks === 0;

export function headNote(e) {
  const what = (TRAINING[e.program]?.name ?? 'training').toLowerCase();
  const did = stayed(e.program) ? 'Finished' : 'Back from';
  return e.first ? `${did} the company's first ${what}` : `${did} the ${what}`;
}

// The one line for a return's biggest rise. Only a skill is something a person is "better at".
export function betterLine(first, key, program) {
  if (STAT[key]) return `${first} is better at ${skillName(key)}.`;
  if (key === 'knowledge') return `${first} knows their way around this place better.`;
  if (key === 'meaning') return `${first} remembers why they do this.`;
  return stayed(program) ? `${first} put the practice in, and it shows.` : `${first} is back, and it shows.`;
}

// What it means, in one line or two: the level, the promotion and the pay when they changed.
export function meansLines(e, name) {
  const first = name.split(' ')[0];
  const lines = [];
  if (e.legend) lines.push(`${first} is a legend now.`);
  if (e.promoted) lines.push(`Promoted to ${seniorityName(e.promoted)}.`);
  if (e.level && e.level.to > e.level.from) lines.push(`Level ${e.level.from} \u203a ${e.level.to}`);
  if (e.salary && e.salary.to !== e.salary.from) lines.push(`Pay ${fmtMoney(e.salary.from)} \u203a ${fmtMoney(e.salary.to)} a week`);
  if (lines.length) return lines;
  const best = [...(e.stats ?? [])].sort((a, b) => gain(b) - gain(a))[0];
  return [best && gain(best) > 0 ? betterLine(first, best.key, e.program) : `${first} ${stayed(e.program) ? 'finished' : 'is back'}. Not much stuck this time.`];
}

export function breakthroughLine(b) {
  if (!b) return null;
  return b.traitId ? `Breakthrough: ${traitInfo(b.traitId).name}` : `Breakthrough in ${statName(b.skill)}: +${Math.round(b.gain)}`;
}

export function ideaLine(idea) {
  if (!idea) return null;
  return `Came back with an idea: ${ANGLE[idea.angle]?.name ?? idea.angle} ${CATEGORY[idea.category]?.name ?? idea.category}`;
}

export function otherLine(e, name) {
  const gains = (e.stats ?? []).filter((s) => gain(s) > 0).map((s) => `${statName(s.key)} +${gain(s)}`);
  return `${name}: ${gains.join(', ') || 'no change this time'}`;
}

const span = ({ min, max }) => (min === max ? `+${Math.round(max)}` : `+${Math.round(min)} to +${Math.round(max)}`);

// What a program can give this person before they go (the sim's trainOffer), as the lines of its card.
export function offerLines(o) {
  const lines = [`+${Math.round(o.xp)} XP`];
  for (const s of o.skills ?? []) {
    const label = s.skill ? skillName(s.skill) : 'one other skill';
    lines.push(s.max > 0 ? `${label} ${span(s)}` : `${label} is already at its best`);
  }
  if (o.knowledge?.max > 0) lines.push(`know-how ${span(o.knowledge)}`);
  if (o.meaning?.max > 0) lines.push(`meaning ${span(o.meaning)}`);
  if (o.brand) lines.push('a little brand');
  return lines;
}

export function createTrainingCard(layer, { getState, getRenderer = () => null, win = window } = {}) {
  let cur = null;
  // Who the renderer said a card will tell about, with the week their growth events arrive in.
  const due = new Map();

  const nameOf = (id) => getState()?.staff?.find((p) => p.id === id)?.name ?? 'Someone';
  const emit = (name, detail) => win.dispatchEvent(new CustomEvent(name, { detail }));
  const still = () => !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function open(d) {
    remove();
    const e = d.landed;
    if (!e) return;
    const name = nameOf(e.staffId);
    const rows = (e.stats ?? []).map((s) => {
      const meter = createMeter('know', statName(s.key));
      meter.set(s.from, { jump: true });
      const now = h('span.trc-now', { text: String(Math.round(s.from)) });
      // A stat that did not move shows one number, marked when there is no higher to go.
      const flat = gain(s) === 0;
      const el = h(`div.trc-row${flat ? '.trc-flat' : ''}`, null,
        h('div.trc-top', null, h('span.trc-name', { text: statName(s.key) }),
          h('span.trc-was', { text: String(Math.round(s.from)) }), h('span.trc-arrow', { text: '\u203a' }), now,
          h('span.trc-up', { text: flat ? (Math.round(s.to) >= 100 ? 'max' : '') : `+${gain(s)}` })),
        meter.el);
      return { el, meter, now, s, lit: false };
    });
    const extra = (cls, iconName, text) => (text ? h(`div.trc-extra.${cls}`, null, icon(iconName, { size: 18 }), h('span', { text })) : null);
    const breakthrough = extra('trc-break', 'idea', breakthroughLine(e.breakthrough));
    const idea = extra('trc-idea', 'idea', ideaLine(e.idea));
    const others = (d.others?.length || d.more) ? h('div.trc-others', null,
      ...(d.others ?? []).map((o) => h('div', { text: otherLine(o, nameOf(o.staffId)) })),
      d.more ? h('div', { text: `and ${d.more} more` }) : null) : null;
    const means = h('div.trc-means', null, ...meansLines(e, name).map((t) => h('div', { text: t })));
    const card = h('div.trc-card', { role: 'status', 'aria-live': 'polite', dataset: { occludes: '' } },
      h('div.trc-head', null, h('b', { text: name }), h('span', { text: headNote(e) })),
      h('div.trc-body', null, ...rows.map((r) => r.el), breakthrough, idea, others, means));
    // nx-bare carries the kit's tokens and bead styles to a card outside the new screen.
    const el = h(`div.nx-bare.trc.trc-${d.size === 'full' ? 'full' : 'medium'}`, null, card);
    layer.append(el);
    cur = { el, card, rows, breakthrough, idea, others, means, raf: 0, timer: win.setTimeout(close, MAX_MS), closing: 0, follow: 0, side: null, spot: '' };
    if (d.size !== 'full') {
      cur.staffId = e.staffId;
      cur.tail = h('div.trc-tail', { hidden: true });
      el.append(cur.tail);
      follow();
    }
  }

  // Puts the small card beside its person, every frame while it is up: the view can move under it.
  function follow() {
    if (!cur) return;
    const c = cur;
    c.follow = win.requestAnimationFrame(follow);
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

  function lit(r, jump) {
    if (r.lit) return;
    r.lit = true;
    r.el.classList.add('trc-lit');
    const count = Math.abs(Math.round(r.s.to / 10) - Math.round(r.s.from / 10));
    const quiet = jump || still();
    r.meter.set(r.s.to, { jump: quiet });
    if (!quiet && count) emit('hitl:beads', { count, together: false });
  }

  // Copies each counting number onto its row; the gain badge lands as the number arrives.
  function frame(t = win.performance.now()) {
    if (!cur) return;
    let moving = false;
    for (const r of cur.rows) {
      if (!r.lit || r.done) continue;
      r.meter.tick(t);
      const v = r.meter.value.textContent;
      if (r.now.textContent !== v) r.now.textContent = v;
      if (v === String(Math.round(r.s.to))) { r.done = true; r.el.classList.add('trc-done'); } else moving = true;
    }
    cur.raf = moving ? win.requestAnimationFrame(frame) : 0;
  }

  function light(rows, jump) {
    for (const r of rows) lit(r, jump);
    if (!cur.raf) frame();
  }

  const reveal = (el) => toggleClass(el, 'trc-lit', true);

  function skip() {
    if (!cur) return;
    light(cur.rows, true);
    for (const el of [cur.breakthrough, cur.idea, cur.others, cur.means]) if (el) reveal(el);
    win.clearTimeout(cur.timer);
    cur.timer = win.setTimeout(close, SKIP_HOLD_MS);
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
    win.cancelAnimationFrame(cur.raf);
    win.cancelAnimationFrame(cur.follow);
    cur.el.remove();
    cur = null;
  }

  win.addEventListener('hitl:trainingCard', (ev) => {
    const d = ev.detail ?? {};
    if (d.phase === 'due') { for (const id of d.ids ?? []) due.set(id, null); return; }
    if (d.phase === 'open') { open(d); return; }
    if (!cur) return;
    if (d.phase === 'stat') light(d.all ? cur.rows : cur.rows.slice(d.i, d.i + 1), false);
    else if (d.phase === 'skip') skip();
    else if (d.phase === 'close') close();
    else if (d.phase === 'means') reveal(cur.means);
    else if (cur[d.phase]) reveal(cur[d.phase]);
  });

  // Whose growth a card tells, as of this week. The week's events reach the interface in several batches,
  // so an id holds for the week it landed in, and no longer: what they earn after that is news again.
  function carded(week) {
    for (const [id, at] of due) {
      if (at === null) due.set(id, week);
      else if (week !== at) due.delete(id);
    }
    return new Set(due.keys());
  }

  return { get open() { return !!cur; }, carded, clear: () => { due.clear(); remove(); } };
}
