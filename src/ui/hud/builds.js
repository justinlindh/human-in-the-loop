// The things being built, always on the screen: a name, a bead meter that fills, the weeks left, and
// why one isn't moving.
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { createWire } from './beads.js';
import { projectLabel, automatedProject, officeStaffs } from '../panels/common.js';
import { testWork, testWait } from '../firstTest.js';
import { renewalOutlook } from './renewal.js';

const KINDS = new Set(['new', 'update']);
const SHOWN = { desktop: 3, small: 2, phone: 1 };
const ALMOST = 0.8;
// How long a finished one stays, full.
const SHIPPED_MS = 4000;

export const built = (s) => (s.projects ?? []).filter((j) => KINDS.has(j.kind));
export const share = (j) => (j.pointsNeeded > 0 ? Math.min(1, j.progress / j.pointsNeeded) : 0);
export const crewOf = (s, j) => s.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === j.id);

// Why nothing is being added to it, or null.
export function stuckWhy(s, j) {
  if (automatedProject(s, j)) return null;
  const crew = crewOf(s, j);
  if (!crew.length) return officeStaffs(j) ? null : 'Nobody is on it';
  const fighting = new Set(s.outage?.responderIds ?? []);
  if (crew.every((p) => p.mood === 'away' || p.training || fighting.has(p.id))) {
    return crew.every((p) => fighting.has(p.id)) ? 'Its team is on the outage' : 'Its people are away';
  }
  return null;
}

// Weeks to go at the pace of the last week that was worked, or null before there is one.
export function weeksLeft(j, pace) {
  return pace > 0 ? Math.max(1, Math.ceil((j.pointsNeeded - j.progress) / pace)) : null;
}

// The product or update nearest to coming out, by the pace seen so far, or null before there is one.
export function soonest(projects, paces) {
  let best = null;
  for (const j of projects) {
    const left = KINDS.has(j.kind) ? weeksLeft(j, paces.get(j.id)?.pace) : null;
    if (left != null && (!best || left < best.weeks)) best = { project: j, weeks: left };
  }
  return best;
}

export function createBuilds({ open, watch, now = () => performance.now() }) {
  const el = h('div.hud-builds', { 'data-occludes': '', hidden: true });
  // A phone has no room to unfold the list over the office, so "+N" opens the projects in Products instead.
  const more = h('button.hud-btn.hud-morebuilds', { type: 'button', hidden: true, onclick: () => { if (phone) open(first); else { all = !all; sig = ''; } } });
  let phone = false, first = null, company = null;
  const rows = new Map();   // project id -> row
  const seen = new Map();   // project id -> { week, progress, pace }
  let sig = '';
  let all = false;

  function row(id) {
    const name = h('b.hud-bname');
    const note = h('span.hud-bnote');
    const work = h('span.hud-bwork', { hidden: true });
    const wire = createWire('stamina');
    const b = h('button.hud-build', {
      type: 'button', onclick: () => open(id),
      onpointerenter: () => watch(id), onpointerleave: () => watch(null), onfocus: () => watch(id), onblur: () => watch(null),
    }, h('span.hud-bhead', null, name, note), work, wire.el);
    return { el: b, name, note, work, wire, shippedAt: null };
  }

  return {
    el,
    soonest: (s) => soonest(s.projects, seen),
    update(s, size) {
      // Another company's projects (a new game, a loaded save) are not these ones finishing.
      if (s !== company) {
        company = s;
        seen.clear();
        rows.clear();
        el.replaceChildren();
        all = false;
        sig = '';
      }
      phone = size === 'phone';
      const list = built(s);
      for (const j of list) {
        const was = seen.get(j.id);
        if (!was) seen.set(j.id, { week: s.week, progress: j.progress, pace: 0, need: j.pointsNeeded });
        else if (s.week !== was.week) {
          // Averaged over the last weeks, so one slow week doesn't throw the estimate.
          const pace = (j.progress - was.progress) / Math.max(1, s.week - was.week);
          was.pace = was.pace > 0 ? was.pace * 0.7 + pace * 0.3 : pace;
          was.week = s.week;
          was.progress = j.progress;
        }
      }
      // One that left when a week's work would have finished it has shipped; a cancelled one just goes.
      for (const [id, was] of seen) {
        if (list.some((j) => j.id === id)) continue;
        const r = rows.get(id);
        const near = was.progress + Math.max(was.pace * 1.25, was.need * 0.2) >= was.need;
        if (r && r.shippedAt === null && s.week !== was.week && near) {
          r.shippedAt = now();
          r.wire.set(100);
          setText(r.note, 'Shipped!');
          toggleClass(r.el, 'hud-shipped', true);
        }
        seen.delete(id);
      }
      for (const [id, r] of rows) {
        if (seen.has(id) || (r.shippedAt !== null && now() - r.shippedAt < SHIPPED_MS)) continue;
        r.el.remove();
        rows.delete(id);
        watch(null);
        sig = '';
      }
      // A stuck one first, so it is never folded away; then the furthest along, the next thing to happen.
      const order = [...list].sort((a, b) => !!stuckWhy(s, b) - !!stuckWhy(s, a) || share(b) - share(a));
      for (const j of order) {
        let r = rows.get(j.id);
        if (!r) { r = row(j.id); rows.set(j.id, r); }
        // A build whose work is done and waits for its question isn't stuck, whoever is on it.
        const waiting = testWait(s, j);
        const why = waiting ? null : stuckWhy(s, j);
        const left = weeksLeft(j, seen.get(j.id).pace);
        const done = share(j);
        setText(r.name, projectLabel(s, j));
        // An update heading for a lower score says so while there is still time to move someone to it.
        const heading = j.kind === 'update' ? renewalOutlook(s, j.id) : null;
        const work = heading ? `Heading for ★ ${heading.score.toFixed(1)}, was ${heading.was.toFixed(1)}` : testWork(j);
        setText(r.work, work ?? '');
        setHidden(r.work, !work);
        toggleClass(r.work, 'hud-bad', !!heading);
        toggleClass(r.el, 'hud-warned', !!heading);
        setText(r.note, why ?? waiting ?? (left == null ? `${Math.floor(done * 100)}%` : `about ${left} wk`));
        toggleClass(r.el, 'hud-stuck', !!why);
        toggleClass(r.el, 'hud-waiting', !why && !!waiting);
        toggleClass(r.el, 'hud-almost', !why && done >= ALMOST);
        r.wire.set(done * 100);
      }
      const done = [...rows.values()].filter((r) => r.shippedAt !== null);
      const show = SHOWN[size] ?? SHOWN.desktop;
      const listed = [...done, ...order.map((j) => rows.get(j.id))];
      const open_ = all && !phone;
      const visible = open_ ? listed : listed.slice(0, show);
      const rest = listed.length - show;
      first = order[0]?.id ?? null;
      const next = `${size}|${open_}|${listed.map((r) => r.name.textContent).join('|')}|${done.length}`;
      if (next !== sig) {
        sig = next;
        more.hidden = rest <= 0;
        setText(more, open_ ? 'Show fewer' : phone ? `+${rest}` : `and ${rest} more`);
        el.replaceChildren(...visible.map((r) => r.el), more);
      }
      setHidden(el, !listed.length);
    },
  };
}
