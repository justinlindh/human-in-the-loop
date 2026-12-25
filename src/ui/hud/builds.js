// The things being built, always on the screen: a name, a bead meter that fills, the weeks left, and
// why one isn't moving.
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { createWire } from './beads.js';
import { projectLabel, automatedProject, officeStaffs } from '../panels/common.js';
import { testWork, testWait } from '../firstTest.js';
import { renewalOutlook } from './renewal.js';
import { adsMissedLine, adsPoorLine, audienceOn, buildLine, toldLines } from '../audience.js';
import { audienceFit, audienceCampaign } from '../../sim/audience.js';
import { B } from '../../sim/balance.js';

const KINDS = new Set(['new', 'update']);
const SHOWN = { desktop: 3, small: 2, phone: 1 };
const ALMOST = 0.8;
// How long a finished one stays, full; longer when the card says something changed.
const SHIPPED_MS = 4000;
const CHANGED_MS = 8000;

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

export function createBuilds({ open, openProduct = null, watch, now = () => performance.now() }) {
  const el = h('div.hud-builds', { 'data-occludes': '', hidden: true });
  // A phone has no room to unfold the list over the office, so "+N" opens the projects in Products instead.
  const more = h('button.hud-btn.hud-morebuilds', { type: 'button', hidden: true, onclick: () => { if (phone) open(first); else { all = !all; sig = ''; } } });
  let phone = false, first = null, company = null;
  const rows = new Map();   // project id -> row
  const seen = new Map();   // project id -> { week, progress, pace }
  let sig = '';
  let all = false;
  // Updates that have just launched: product id -> its fit from before, until its card has said how it went.
  const launches = new Map();

  function row(id) {
    const name = h('b.hud-bname');
    const note = h('span.hud-bnote');
    const work = h('span.hud-bwork', { hidden: true });
    const wire = createWire('stamina');
    const who = h('span.hud-bfit', { hidden: true });
    const poor = h('span.hud-bpoor', { hidden: true });
    const told = [h('span'), h('span')];
    const toldEl = h('span.hud-btold', { hidden: true }, ...told);
    const r = { name, note, work, who, poor, told, toldEl, wire, shippedAt: null, productId: null, built: null, changed: false };
    r.el = h('button.hud-build', {
      // A shipped update leads to its product.
      type: 'button', onclick: () => (r.shippedAt !== null && r.productId && openProduct ? openProduct(r.productId) : open(id)),
      onpointerenter: () => watch(id), onpointerleave: () => watch(null), onfocus: () => watch(id), onblur: () => watch(null),
    }, h('span.hud-bhead', null, name, note), work, wire.el, who, poor, toldEl);
    return r;
  }

  function ship(r) {
    r.shippedAt = now();
    r.wire.set(100);
    setText(r.note, 'Shipped!');
    // What became of the campaign is said after this, where it did not run.
    setHidden(r.poor, true);
    toggleClass(r.el, 'hud-shipped', true);
    toggleClass(r.el, 'hud-stuck', false);
  }

  // A new product has no launch card of its own to lean on, so this one says that its campaign did not run.
  function missedAds(s, r) {
    const p = r.built === null ? null : [...s.products].reverse().find((x) => x.name === r.built && x.version === 1);
    if (!audienceOn() || p?.audienceFit?.campaign !== 'noCash') return;
    r.productId = p.id;
    r.changed = true;
    setText(r.poor, adsMissedLine(p.audienceFit.name, p.audienceFit.cost));
    setHidden(r.poor, false);
    toggleClass(r.el, 'hud-fit', true);
  }

  function tell(s, r) {
    const prev = launches.get(r.productId);
    launches.delete(r.productId);
    const said = toldLines(s, s.products.find((p) => p.id === r.productId), prev);
    if (!said) return;
    r.changed = said.changed;
    said.lines.forEach((line, i) => { setText(r.told[i], line); setHidden(r.told[i], !line); });
    setHidden(r.work, true);
    setHidden(r.who, true);
    setHidden(r.poor, true);
    setHidden(r.toldEl, false);
    toggleClass(r.el, 'hud-told', true);
  }

  return {
    el,
    launched(productId, prev) { launches.set(productId, prev ?? null); },
    update(s, size) {
      // Another company's projects (a new game, a loaded save) are not these ones finishing.
      if (s !== company) {
        company = s;
        seen.clear();
        rows.clear();
        launches.clear();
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
        if (r && r.shippedAt === null && (launches.has(r.productId) || (s.week !== was.week && near))) {
          ship(r);
          missedAds(s, r);
        }
        seen.delete(id);
      }
      for (const r of rows.values()) if (r.shippedAt !== null && launches.has(r.productId)) tell(s, r);
      for (const [id, r] of rows) {
        if (seen.has(id) || (r.shippedAt !== null && now() - r.shippedAt < (r.changed ? CHANGED_MS : SHIPPED_MS))) continue;
        r.el.remove();
        rows.delete(id);
        watch(null);
        sig = '';
      }
      // A launch no card stands for is dropped, so it can't mark a later update as shipped.
      for (const productId of launches.keys()) if (![...rows.values()].some((r) => r.productId === productId)) launches.delete(productId);
      // A stuck one first, then one whose campaign the cash won't cover, so neither is folded away; then the
      // furthest along, the next thing to happen.
      const short = (j) => audienceOn() && j.kind === 'new' && j.audienceCost > s.cash;
      const order = [...list].sort((a, b) => !!stuckWhy(s, b) - !!stuckWhy(s, a) || short(b) - short(a) || share(b) - share(a));
      for (const j of order) {
        let r = rows.get(j.id);
        if (!r) { r = row(j.id); rows.set(j.id, r); }
        r.productId = j.kind === 'update' ? j.productId : null;
        r.built = j.kind === 'new' ? j.name : null;
        // A build whose work is done and waits for its question isn't stuck, whoever is on it.
        const waiting = testWait(s, j);
        const why = waiting ? null : stuckWhy(s, j);
        const left = weeksLeft(j, seen.get(j.id).pace);
        const done = share(j);
        setText(r.name, projectLabel(s, j));
        // An update heading for a lower score says so while there is still time to move someone to it.
        const extra = B.pace?.enabled ? Math.max(0, (j.renewal?.extraUntil ?? 0) - s.week) : 0;
        const heading = j.kind === 'update' && !extra ? renewalOutlook(s, j.id) : null;
        const work = extra ? `${extra} more ${extra === 1 ? 'week' : 'weeks'}: it would score lower than the old version`
          : heading ? `Heading for ★ ${heading.score.toFixed(1)}, was ${heading.was.toFixed(1)}` : testWork(j);
        setText(r.work, work ?? '');
        setHidden(r.work, !work);
        toggleClass(r.work, 'hud-bad', !!heading);
        toggleClass(r.work, 'hud-extra', !!extra);
        toggleClass(r.el, 'hud-warned', !!heading || !!extra);
        // Who it is for and how the work fits their third ask. An update goes by its product's audience.
        const id = audienceOn() ? (j.kind === 'new' ? j.audience : s.products.find((p) => p.id === j.productId)?.audience) : null;
        const fit = id ? audienceFit(s, j, id) : null;
        setText(r.who, fit ? buildLine(id, fit) : '');
        setHidden(r.who, !fit);
        setText(r.poor, short(j) ? adsPoorLine(audienceCampaign(s, j.audience).name, j.audienceCost) : '');
        setHidden(r.poor, !short(j));
        toggleClass(r.el, 'hud-fit', !!fit || short(j));
        setText(r.note, why ?? waiting ?? (extra ? '' : left == null ? `${Math.floor(done * 100)}%` : `about ${left} wk`));
        toggleClass(r.el, 'hud-stuck', !!why);
        toggleClass(r.el, 'hud-waiting', !why && !!waiting);
        toggleClass(r.el, 'hud-almost', !why && done >= ALMOST);
        r.wire.set(done * 100);
      }
      // A change comes first, since a phone shows only one.
      const done = [...rows.values()].filter((r) => r.shippedAt !== null).sort((a, b) => b.changed - a.changed);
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
