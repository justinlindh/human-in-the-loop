// The things being built, always on the screen: a name, a bead meter that fills, the weeks left, and
// why one isn't moving.
import { h, fmtMoney, setText, setHidden, toggleClass } from '../dom.js';
import { createWire } from './beads.js';
import { projectLabel, automatedProject } from '../panels/common.js';
import { testWork, testWait } from '../firstTest.js';
import { adsMissedLine, adsPoorLine, audienceOn, buildLine, toldLines } from '../audience.js';
import { audienceFit, audienceCampaign } from '../../sim/audience.js';
import { B, modelName } from '../content.js';
import { RESEARCH } from '../../data/research.js';
import { periodCopy } from '../../data/period-content.js';

// What the company sells comes before the work it does for itself, when there is not room for both.
const SOLD = new Set(['new', 'update']);
const TAGS = { research: 'Internal tool', migration: 'Migration' };
const SHOWN = { desktop: 3, small: 2, phone: 1 };
const ALMOST = 0.8;
// How long a finished one stays, full; longer when the card says something changed.
const SHIPPED_MS = 4000;
const CHANGED_MS = 8000;

export const share = (j) => (j.pointsNeeded > 0 ? Math.min(1, j.progress / j.pointsNeeded) : 0);
export const crewOf = (s, j) => s.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === j.id);

// Why nothing is being added to it, or null.
export function stuckWhy(s, j) {
  if (automatedProject(s, j)) return null;
  const crew = crewOf(s, j);
  if (!crew.length) return 'Nobody is on it';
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
    const left = SOLD.has(j.kind) ? weeksLeft(j, paces.get(j.id)?.pace) : null;
    if (left != null && (!best || left < best.weeks)) best = { project: j, weeks: left };
  }
  return best;
}

// What a finished project gave the company, for those that don't launch anything.
function gave(s, j) {
  if (j.kind === 'research') {
    const desc = periodCopy(s, 'research', RESEARCH[j.researchId]).desc;
    // The sentence with the effect in it; the rest of a description is its joke.
    const said = desc.split(/(?<=\.)\s+/).find((x) => /\d|\bless\b|\bfaster\b/.test(x)) ?? desc;
    return said.charAt(0).toLowerCase() + said.slice(1);
  }
  if (j.kind === 'migration') return `${s.products.find((p) => p.id === j.productId)?.name ?? 'the product'} runs on ${modelName(j.model)}`;
  if (j.kind === 'refactor') return `messy code cut by ${Math.round(B.debtRefactorShare * 100)}%`;
  if (j.kind === 'y2k_compliance') return `the client paid ${fmtMoney(B.y2k.contractFee)}`;
  return j.kind === 'craft' ? '+1 brand, and the team that made it feels better' : null;
}

// Whether a project that has left the list was finished, not cancelled. A tool and a migration leave a mark;
// the rest are judged by whether a week's work would have done it.
function finished(s, was) {
  const j = was.job;
  if (j.kind === 'research') return s.research.done.includes(j.researchId);
  if (j.kind === 'migration') {
    const p = s.products.find((x) => x.id === j.productId);
    return !!p && !p.killed && p.migrationDueWeek === null;
  }
  return s.week !== was.week && was.progress + Math.max(was.pace * 1.25, was.need * 0.2) >= was.need;
}

// The question card comes first: a build card it would cover steps out of sight while it is up. Offsets,
// not the drawn boxes, so the card's entry animation doesn't count.
export function foldUnder(list, card) {
  const across = card.offsetHeight > 0 && card.offsetLeft < list.offsetLeft + list.offsetWidth && card.offsetLeft + card.offsetWidth > list.offsetLeft;
  for (const c of list.children) c.style.visibility = across && list.offsetTop + c.offsetTop + c.offsetHeight > card.offsetTop - 4 ? 'hidden' : '';
}

export function createBuilds({ open, openProduct = null, openTools = null, watch, laid = () => {}, now = () => performance.now() }) {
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
    const tag = h('span.hud-bkind', { hidden: true });
    const work = h('span.hud-bwork', { hidden: true });
    const wire = createWire('stamina');
    const who = h('span.hud-bfit', { hidden: true });
    const poor = h('span.hud-bpoor', { hidden: true });
    const told = [h('span'), h('span')];
    const toldEl = h('span.hud-btold', { hidden: true }, ...told);
    const r = { name, note, tag, work, who, poor, told, toldEl, wire, shippedAt: null, sold: false, productId: null, built: null, changed: false, after: null };
    r.el = h('button.hud-build', {
      // A finished one leads to what it made.
      type: 'button', onclick: () => (r.shippedAt !== null && r.after ? r.after() : open(id)),
      onpointerenter: () => watch(id), onpointerleave: () => watch(null), onfocus: () => watch(id), onblur: () => watch(null),
    }, h('span.hud-bhead', null, name, note), tag, work, wire.el, who, poor, toldEl);
    return r;
  }

  function ship(s, r, j) {
    r.shippedAt = now();
    r.wire.set(100);
    setText(r.note, 'Shipped!');
    const got = SOLD.has(j.kind) ? null : gave(s, j);
    if (got) {
      r.changed = true;
      setText(r.note, '');
      setText(r.told[0], `Done: ${got}`);
      setHidden(r.told[1], true);
      setHidden(r.toldEl, false);
      setHidden(r.work, true);
      toggleClass(r.el, 'hud-told', true);
    }
    const product = j.kind === 'update' || j.kind === 'migration' ? j.productId : null;
    if (j.kind === 'research' && openTools) r.after = openTools;
    else if (product && openProduct) r.after = () => openProduct(product);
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
    r.after = openProduct && (() => openProduct(p.id));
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
    soonest: (s) => soonest(s.projects, seen),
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
      const list = s.projects ?? [];
      for (const j of list) {
        const was = seen.get(j.id);
        if (!was) seen.set(j.id, { week: s.week, progress: j.progress, pace: 0, need: j.pointsNeeded, job: j });
        else if (s.week !== was.week) {
          // Averaged over the last weeks, so one slow week doesn't throw the estimate.
          const pace = (j.progress - was.progress) / Math.max(1, s.week - was.week);
          was.pace = was.pace > 0 ? was.pace * 0.7 + pace * 0.3 : pace;
          was.week = s.week;
          was.progress = j.progress;
        }
      }
      // A finished one says so; a cancelled one just goes.
      for (const [id, was] of seen) {
        if (list.some((j) => j.id === id)) continue;
        const r = rows.get(id);
        if (r && r.shippedAt === null && (launches.has(r.productId) || finished(s, was))) {
          ship(s, r, was.job);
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
      // Products and updates first. Among each, a stuck one, then one whose campaign the cash won't cover, so
      // neither is folded away; then the furthest along, the next thing to happen.
      const short = (j) => audienceOn() && j.kind === 'new' && j.audienceCost > s.cash;
      const order = [...list].sort((a, b) => SOLD.has(b.kind) - SOLD.has(a.kind) || !!stuckWhy(s, b) - !!stuckWhy(s, a) || short(b) - short(a) || share(b) - share(a));
      for (const j of order) {
        let r = rows.get(j.id);
        if (!r) { r = row(j.id); rows.set(j.id, r); }
        r.sold = SOLD.has(j.kind);
        r.productId = j.kind === 'update' ? j.productId : null;
        r.built = j.kind === 'new' ? j.name : null;
        // A build whose work is done and waits for its question isn't stuck, whoever is on it.
        const waiting = testWait(s, j);
        const why = waiting ? null : stuckWhy(s, j);
        const left = weeksLeft(j, seen.get(j.id).pace);
        const done = share(j);
        // A migration's tag says what it is, so its name is the product's.
        setText(r.name, (j.kind === 'migration' && s.products.find((p) => p.id === j.productId)?.name) || projectLabel(s, j));
        setText(r.tag, TAGS[j.kind] ?? '');
        setHidden(r.tag, !TAGS[j.kind]);
        const work = testWork(j);
        setText(r.work, work ?? '');
        setHidden(r.work, !work);
        // Who it is for and how the work fits their third ask. An update goes by its product's audience.
        const id = audienceOn() && SOLD.has(j.kind) ? (j.kind === 'new' ? j.audience : s.products.find((p) => p.id === j.productId)?.audience) : null;
        const fit = id ? audienceFit(s, j, id) : null;
        setText(r.who, fit ? buildLine(id, fit) : '');
        setHidden(r.who, !fit);
        setText(r.poor, short(j) ? adsPoorLine(audienceCampaign(s, j.audience).name, j.audienceCost) : '');
        setHidden(r.poor, !short(j));
        toggleClass(r.el, 'hud-fit', !!fit || short(j) || !!TAGS[j.kind]);
        setText(r.note, why ?? waiting ?? (left == null ? `${Math.floor(done * 100)}%` : `about ${left} wk`));
        toggleClass(r.el, 'hud-stuck', !!why);
        toggleClass(r.el, 'hud-waiting', !why && !!waiting);
        toggleClass(r.el, 'hud-almost', !why && done >= ALMOST);
        r.wire.set(done * 100);
      }
      // A launch comes first, and a change before the rest, since a phone shows only one.
      const done = [...rows.values()].filter((r) => r.shippedAt !== null).sort((a, b) => b.sold - a.sold || b.changed - a.changed);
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
        laid();
      }
      setHidden(el, !listed.length);
    },
  };
}
