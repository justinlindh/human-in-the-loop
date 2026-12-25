// Renewing a product: the office's suggestion, the question about a lower score, and the same figures on the
// product's own page. Read from the sim's renewal functions; nothing here shows while the calmer pace is off.
import * as sim from '../../sim/index.js';
import { B } from '../../sim/balance.js';
import { h, fmtMoney } from '../dom.js';
import { portrait } from '../widgets.js';
import './renewal.css';

const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const first = (p) => p.name.split(' ')[0];
const byId = (list, id) => list?.find((x) => x.id === id);
const star = (n) => `★ ${Number(n).toFixed(1)}`;
const reasonText = (r) => r?.text ?? r ?? '';

export const renewalPreview = (s, productId) => sim.renewalPreview?.(s, productId) ?? null;
export const renewalOutlook = (s, projectId) => sim.renewalOutlook?.(s, projectId) ?? null;
export const isRenewalQuestion = (d) => !!(d?.renewal || d?.release);

const people = (s, ids) => (ids ?? []).map((id) => byId(s.staff, id)).filter(Boolean);
const faces = (list, size = 30) => h('span.hud-faces', null, ...list.map((p) => portrait(p, size)));

// Said wherever the work can be agreed to: whoever leaves another project for it.
function borrowedLine(s, borrowed) {
  const p = borrowed && byId(s.staff, borrowed.staffId);
  if (!p) return null;
  const j = byId(s.projects, borrowed.projectId);
  return h('b.hud-borrowed', { text: `${first(p)} leaves ${j?.name ?? 'another project'} for this.` });
}

// What it would earn, how long it takes and who does it.
export function figures(s, r) {
  const crew = people(s, r.crewIds);
  return [
    h('div.hud-renewal', null,
      h('span.hud-line2', null, h('span', null, 'Extra income a month', h('small', { text: 'for about two years' })),
        h('span.hud-fig', { text: fmtMoney(r.gain, { sign: true }) })),
      crew.length ? h('span.hud-line2', null,
        h('span', null, faces(crew), h('span', { text: crew.length === 1 ? `${first(crew[0])}'s work` : 'Their work' })),
        h('span.hud-fig', { text: r.weeks != null ? weeks(r.weeks) : '' })) : null),
    crew.length ? borrowedLine(s, r.borrowed) : h('p.hud-nobody', { text: 'Nobody is free. It starts as soon as somebody is.' }),
  ].filter(Boolean);
}

function choiceButton(n, c, { label = c.label, sub, extra = null, cost = null, run }) {
  const off = c.available === false;
  return h(`button.hud-choice${off ? '.hud-off' : ''}`, { type: 'button', onclick: run },
    h('span.hud-key', { text: String(n) }),
    h('span.hud-what', null, h('b', { text: label }),
      off && c.reason ? h('span.hud-sub', { text: c.reason }) : null,
      sub ? h('span.hud-sub', { text: sub }) : null, extra),
    cost ? h('span.hud-costs', null, ...cost) : null);
}

const fig = (text, bad) => h(`b.hud-fig${bad ? '.hud-bad' : ''}`, { text });

// The office suggests one product. "Another one" turns the card to the others, best first, each with the same
// figures, and pressing one starts that one.
function offer(s, d, { choose, redraw, picking }) {
  const r = d.renewal;
  const name = (id) => byId(s.products, id)?.name ?? 'it';
  const others = r.others ?? [];
  if (picking && others.length) {
    return [
      h('div.hud-title', null, h('h2', { text: 'Which one instead?' })),
      h('div.hud-choices', null,
        ...others.map((o, i) => h('button.hud-choice.hud-other', { type: 'button', onclick: () => choose(1, { productId: o.productId }) },
          h('span.hud-key', { text: String(i + 1) }),
          h('span.hud-what', null, h('b', { text: name(o.productId) }), ...figures(s, o)))),
        h('button.hud-btn.hud-back', { type: 'button', text: 'Back', onclick: () => redraw(false) })),
    ];
  }
  const crew = people(s, r.crewIds);
  const [yes, another, no] = d.choices;
  return [
    h('div.hud-title', null, h('h2', { text: `Renew ${name(r.productId)}?` })),
    ...figures(s, r),
    h('p', { text: 'A second launch. No money, only the team\'s time.' }),
    h('div.hud-choices', null,
      choiceButton(1, yes, {
        sub: !crew.length ? 'It starts when somebody is free.'
          : `${crew.length === 1 ? first(crew[0]) : 'They'} start${crew.length === 1 ? 's' : ''} on ${name(r.productId)}.`,
        run: () => choose(0),
      }),
      choiceButton(2, another, { sub: another.available === false ? '' : 'See the others.', run: () => (others.length ? redraw(true) : choose(1)) }),
      choiceButton(3, no, { sub: 'Products keep aging. You\'re asked again later.', run: () => choose(2) })),
  ];
}

// The new version is finished and would score lower than the one on sale.
function lower(s, d, { choose }) {
  const r = d.release;
  const j = byId(s.projects, r.projectId);
  const product = byId(s.products, j?.productId ?? d.subjectId);
  const crew = s.staff.filter((p) => p.assignment?.type === 'project' && p.assignment.targetId === r.projectId);
  const extra = B.pace?.renewal?.extraWeeks ?? 8;
  const [keep, release, drop] = d.choices;
  return [
    h('div.hud-title', null, h('h2', { text: `This would score ${Number(r.score).toFixed(1)} instead of ${Number(r.was).toFixed(1)}` })),
    h('p', { text: `The ${product?.name ?? j?.name ?? 'product'} renewal is finished, but not good enough yet.` }),
    reasonText(r.reason) ? h('p.hud-why', { text: reasonText(r.reason) }) : null,
    h('div.hud-choices', null,
      choiceButton(1, keep, { sub: `${extra} more weeks. The old version stays on sale and keeps aging.`, extra: crew.length ? faces(crew) : null, cost: [fig(weeks(extra))], run: () => choose(0) }),
      choiceButton(2, release, { sub: `It earns less than a ${Number(r.was).toFixed(1)} would.`, cost: [fig(star(r.score), true)], run: () => choose(1) }),
      choiceButton(3, drop, { sub: 'No fee lost, only the team\'s time.', cost: [fig(star(r.was)), r.weeks ? fig(`${weeks(r.weeks)} lost`, true) : null].filter(Boolean), run: () => choose(2) })),
  ].filter(Boolean);
}

export function renewalCard(s, d, opts) {
  return d.renewal ? offer(s, d, opts) : lower(s, d, opts);
}

// On the product's page: what a renewal would bring, what a running one is heading for, and how long the second
// launch still has.
export function renewalSection(s, p) {
  const out = [];
  const running = s.projects.find((j) => j.kind === 'update' && j.productId === p.id);
  const heading = running && renewalOutlook(s, running.id);
  if (heading) {
    out.push(h('p.hud-heading', null, h('b', { text: `Heading for ${star(heading.score)}, was ${Number(heading.was).toFixed(1)}. ` }), reasonText(heading.reason)));
  }
  if (p.relaunch && p.relaunch.until > s.week) {
    out.push(h('p.hud-sub', { text: `Its second launch still brings customers, for ${weeks(p.relaunch.until - s.week)}.` }));
  }
  const offered = !running && renewalPreview(s, p.id);
  if (offered) {
    out.push(h('div.hud-sechead', null, h('b', { text: 'Renewing it would bring' })), ...figures(s, offered));
  }
  return out.length ? h('section.hud-causes.hud-renew', null, ...out) : null;
}
