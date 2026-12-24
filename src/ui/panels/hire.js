import { setTip } from '../tooltip.js';
import { h, setText, toggleClass, fmtMoney } from '../dom.js';
import { B, capacityOf, OFFICE_STAGES, roleName, traitInfo } from '../content.js';
import { portrait, roleChip, seniorityChip, traitChips, liveView } from '../widgets.js';
import { icon } from '../icons.js';
import { STATS, STAT, roleSkills, bestSkill, strengthChip, skillRow } from '../stats.js';
import { CATALOG } from '../v2content.js';
import { firstFit } from '../placement.js';
import { hireFeeMult } from '../../sim/ai-interviews.js';
import { canTake } from '../../sim/hire-runway.js';
import { occupiedDesks, assignSeats } from '../../sim/office.js';
import { runwayLine } from '../hireRunway.js';
import { createWire } from '../next/beads.js';
import { countsMostIn } from './common.js';
import { ROLES } from '../../data/roles.js';

export const DESK_ITEM = 'desk';
export const deskCost = () => CATALOG[DESK_ITEM]?.costs?.[0] ?? 0;

// Whether a new desk fits anywhere on the floor, in any rotation.
export const deskFits = (s) => !!firstFit(s, DESK_ITEM);

// The placed desks nobody sits at, in placed order.
export function emptyDesks(s) {
  const taken = occupiedDesks(s);
  return s.office?.placed?.filter((p) => p.itemId === DESK_ITEM && !taken.has(p.id)) ?? [];
}
export const emptyDesk = (s) => emptyDesks(s)[0] ?? null;

// The id of the desk the next hire will sit at: the sim's own seating, run on copies.
export function nextDesk(s) {
  if (!s.office?.placed) return null;
  const hire = { deskId: null };
  assignSeats({ office: s.office, staff: [...s.staff.map((p) => ({ deskId: p.deskId })), hire] });
  return hire.deskId;
}

// What hiring c costs now: the sim's fee, so with the state it includes fame relief and the AI interview
// policy's multiplier. Without a state it is the plain fee.
export function hireFee(c, s = null) {
  const base = (c.salary ?? 0) * (B.hireFeeWeeks ?? 2);
  if (!s) return base;
  const relief = 1 - (B.fameHireRelief ?? 0) * (s.fame ?? 0) / 100;
  return base * relief * hireFeeMult(s);
}

// Desks to place before one more person can start, in an office the player lays out. Usually 1;
// more when people already lack desks (the founders in an empty garage).
export const desksNeeded = (s) => Math.max(0, s.staff.length + 1 - capacityOf(s));
export const needsDesk = (s) => desksNeeded(s) > 0;
const deskWords = (n) => (n === 1 ? 'a desk' : `${n} desks`);

// Why Hire can't go ahead. With no free desk, the cost of the desk counts too; room is the
// caller's deskFits result, which is only worked out when the panel rebuilds.
export function hireBlocker(s, c, room = true) {
  if (needsDesk(s)) {
    if (!room) return 'No room for a desk';
    const n = desksNeeded(s);
    const total = n * deskCost() + hireFee(c, s);
    if (s.cash < total) return `Need ${fmtMoney(total)} for ${n === 1 ? 'desk' : `${n} desks`} and fee`;
    return null;
  }
  if (s.cash < hireFee(c, s)) return 'Not enough cash';
  return null;
}

// Desk placement straight from the hiring screen or a Yak reply. onPlaced runs once a desk is down.
export function enterDeskPlacement(ctx, { label = 'Place a desk', onPlaced = null, onCancel = null } = {}) {
  if (!ctx.build?.enter) { ctx.open('office'); return; }
  ctx.build.enter(DESK_ITEM, { label, onPlaced, onCancel });
}

// A hire, or coming back from desk placement, puts another candidate's button under the pointer, so
// Hire ignores clicks for a moment after either: a double click hires once.
export const HIRE_SETTLE_MS = 600;
let settleUntil = 0;
const settle = () => { settleUntil = performance.now() + HIRE_SETTLE_MS; };
const reopenHiring = (ctx, job) => { settle(); ctx.open('staff', { tab: 'hire', job }); };

// Place the desks c needs, then hire c. Leaving placement early cancels the hire (no fee is charged;
// desks already placed stay).
export function hireWithDesk(ctx, c, job) {
  const n = desksNeeded(ctx.getState());
  enterDeskPlacement(ctx, {
    label: n > 1 ? `Desk for ${c.name} (${n} to go)` : `Desk for ${c.name}`,
    onPlaced: () => {
      if (needsDesk(ctx.getState())) { hireWithDesk(ctx, c, job); return; }
      // The candidate list or the cash can change while the player places desks; say why the hire failed.
      const gone = !ctx.getState().candidates.some((x) => x.id === c.id);
      const res = gone ? { ok: false } : ctx.act({ type: 'hire', candidateId: c.id }, { quiet: true });
      if (res.ok) ctx.sfx('coin');
      else {
        const why = (res.reason ?? 'That did not work').replace(/^./, (m) => m.toLowerCase());
        ctx.toast(gone ? `${c.name} is no longer a candidate. The desk stays.` : `Couldn't hire ${c.name}: ${why}. The desk stays.`, 'warn');
        ctx.sfx('error');
      }
      reopenHiring(ctx, job);
    },
    onCancel: () => { ctx.toast(`Hiring ${c.name} cancelled`); reopenHiring(ctx, job); },
  });
}

const refreshIn = (s) => Math.max(0, (s.candidatesWeek ?? s.week) + (B.candidateRefreshWeeks ?? 4) - s.week);

const titleOf = (c) => `${c.seniority === 'senior' ? 'Senior ' : c.seniority === 'junior' ? 'Junior ' : ''}${roleName(c.role).toLowerCase()}, level ${c.level}`
  .replace(/^./, (m) => m.toUpperCase());

export function hireView(ctx) {
  // The work nobody here could take on, when the list was opened to hire for it.
  let job = null;
  // Opened from an empty desk in the office (new screen).
  let fromDesk = false;
  // The new screen opens one candidate and lists the rest as rows, one of them until asked for all.
  let openId = null;
  let all = false;
  const view = liveView(
    (s) => `${job ?? ''}|${s.candidates.map((c) => c.id).join()}|${s.staff.length}|${s.officeStage}|${capacityOf(s)}|${s.office?.placed?.length ?? ''}|${s.office?.expansion ?? ''}|${s.policies?.ai_interviews ? s.candidates.map((c) => (c.watched ? 1 : 0)).join('') : ''}${ctx.next ? `|${openId}|${all}|${fromDesk}|${refreshIn(s)}` : ''}`,
    (s, bind) => {
      const cap = capacityOf(s);
      const room = needsDesk(s) ? deskFits(s) : true;
      const nextIn = refreshIn(s);
      const seatsT = h('span');
      const seats = h('span.pill', null, icon('seat'), ' ', seatsT);
      bind((st) => setText(seatsT, `${st.staff.length}/${cap} seats`));
      const seatButton = needsDesk(s) && room
        ? h('button.btn.small.primary', { onclick: () => { ctx.sfx('click'); enterDeskPlacement(ctx); } }, icon('office'), ` Add a desk · ${fmtMoney(deskCost())}`)
        : s.staff.length >= cap && (s.office?.placed || s.officeStage < OFFICE_STAGES.length - 1)
          ? h('button.btn.small.primary', { onclick: () => ctx.open('office') }, icon('office'), ' Need more seats? Office') : null;
      const none = () => h('div.empty', { text: 'No candidates right now. Check back soon.' });
      if (ctx.next) {
        const header = h('div.nx-h-head', null,
          fromDesk && emptyDesk(s) ? h('b', { text: 'For the empty desk' }) : seats,
          seatButton,
          h('span.nx-h-when', { text: nextIn > 0 ? `new people in ${nextIn} wk` : 'new people soon' }));
        if (!s.candidates.length) return [header, none()];
        // Opened for a job, the people who can take it come first.
        const listed = job ? [...s.candidates].sort((a, b) => canTake(b, job) - canTake(a, job)) : s.candidates;
        const open = listed.find((c) => c.id === openId) ?? listed[0];
        const others = listed.filter((c) => c !== open);
        const shown = all || others.length <= 2 ? others : others.slice(0, 1);
        const rest = others.length - shown.length;
        return [header, openCard(open, s, bind, room), ...shown.map((c) => row(c, s)),
          rest ? h('button.btn.nx-h-more', { type: 'button', text: `${rest} more people`, onclick: () => { settle(); all = true; view.invalidate(); } }) : null];
      }
      const header = h('div.row.wrap.summaryline', null, seats,
        h('span.pill', null, icon('refresh'), nextIn > 0 ? ` New candidates in ${nextIn}w` : ' New candidates soon'),
        seatButton,
        h('span.spacer'),
        h('span.small.muted', { text: `Hiring fee is ${B.hireFeeWeeks ?? 2} weeks of salary.` }));
      if (!s.candidates.length) return [header, none()];
      const grid = h('div.cands');
      for (const c of s.candidates) {
        const { btn, why, watch, runway } = parts(c, s, bind, room, 'Hire');
        const feeEl = h('div.small.muted.num');
        bind((st) => setText(feeEl, `fee ${fmtMoney(hireFee(c, st))}`));
        grid.append(h('div.card.cand', null,
          h('div.row', null, portrait(c, 64), h('div', null,
            h('b.cname', { text: c.name }),
            watch ? h('div.small.muted.iv-tag', { text: 'Interviewed by our bot' }) : null,
            h('div.row.wrap', null, roleChip(c.role), seniorityChip(c.seniority), h('span.num.small', { text: `Level ${c.level}` })))),
          h('div.row.wrap', null, strengthChip(c)),
          skillsBlock(c),
          h('div.row.wrap.traits', null, ...(c.traits.length ? traitChips(c.traits, s) : [h('span.faint.small', { text: 'No notable traits' })])),
          watch ? h('div.row', null, watch) : null,
          runway,
          h('div.row.money', null,
            h('div', null, h('div.num.sal', { text: `${fmtMoney(c.salary)}/wk` }), feeEl),
            h('span.spacer'), h('div.col.right', null, btn, why))));
      }
      return [header, grid];
    });

  // Hire, why it can't, the interview tape and what the hire means for the job asked for.
  function parts(c, s, bind, room, label) {
    const btnT = h('span', { text: label });
    const btn = h('button.btn.go', {
      onclick: () => {
        if (performance.now() < settleUntil) return;
        const st = ctx.getState();
        if (needsDesk(st)) { ctx.sfx('click'); hireWithDesk(ctx, c, job); return; }
        if (ctx.act({ type: 'hire', candidateId: c.id }).ok) { settle(); ctx.sfx('coin'); }
      },
    }, btnT);
    const why = h('span.why.small');
    bind((st) => {
      const r = hireBlocker(st, c, room);
      const desk = needsDesk(st);
      btn.disabled = !!r;
      setText(btnT, !desk ? label : !r ? 'Hire + desk' : room ? 'Can\'t afford desk' : 'No room');
      const n = desksNeeded(st);
      setText(why, r ?? (desk ? `Place ${deskWords(n)} first · ${fmtMoney(n * deskCost())}` : ''));
      toggleClass(why, 'note', !r);
      setTip(btn, r ?? (desk ? `Place ${deskWords(n)}, then hire ${c.name}` : `Hire ${c.name}`));
    });
    // Under the AI interview policy a tape can be watched, once per candidate, and only with no card open.
    let watch = null;
    if (s.policies?.ai_interviews) {
      watch = h('button.btn.small.iv-watch', { type: 'button', onclick: () => {
        if (!ctx.act({ type: 'watchInterview', candidateId: c.id }).ok) return;
        ctx.sfx('open');
        ctx.closeAll?.();
        ctx.close?.();
      } }, icon('decision', { size: 14 }), ' Watch the interview');
      bind((st) => {
        const refused = c.watched ? 'Already watched' : st.pendingDecision ? 'Finish the open decision first' : null;
        watch.disabled = !!refused;
        setTip(watch, refused ?? `Watch ${c.name}'s interview tape and decide if they're a person`);
      });
    }
    let runway = null;
    if (job && canTake(c, job)) {
      const line = runwayLine({ job, candidateId: c.id });
      bind(line.update);
      runway = line.el;
    } else if (job) runway = h('div.nx-runway', { text: `Can't take on ${job}` });
    return { btn, why, watch, runway };
  }

  function openCard(c, s, bind, room) {
    const { btn, why, watch, runway } = parts(c, s, bind, room, `Hire ${c.name.split(' ')[0]}`);
    const fee = h('b.num');
    bind((st) => setText(fee, fmtMoney(hireFee(c, st))));
    // The role's own skills first.
    const ids = [...new Set([...roleSkills(c.role), ...STATS.map((x) => x.id)])];
    return h('div.cand.nx-h-card', null,
      h('div.nx-h-who', null, portrait(c, 56), h('div', null,
        h('b.cname', { text: c.name }),
        h('div', { text: titleOf(c) }),
        ...c.traits.map((id) => {
          const t = traitInfo(id, s);
          return h('div.nx-h-trait', null, h('b', { text: t.name }), t.desc ? `: ${t.desc}` : '');
        }),
        watch ? h('div.iv-tag', { text: 'Interviewed by our bot' }) : null)),
      h('div.nx-h-skills', null, ...ids.map((id) => {
        const value = Math.round(c.skills[id] ?? 0);
        const wire = createWire('know');
        wire.tint(STAT[id].color);
        wire.set(value, { jump: true });
        // The job their role starts in.
        const counts = countsMostIn(s, ROLES[c.role]?.defaultAssignment, id);
        return h(`div.nx-h-skill${counts ? '.nx-counts' : ''}`, null, h('span', { text: STAT[id].skill }), h('b.num', { text: String(value) }), wire.el,
          counts ? h('span.nx-countsline', { text: counts }) : null);
      })),
      watch, runway,
      h('div.nx-h-money', null,
        h('div', null, h('span', { text: 'Each week' }), h('b.num', { text: fmtMoney(c.salary) })),
        h('div', null, h('span', { text: 'To hire' }), fee),
        h('div.nx-h-act', null, btn, why)));
  }

  function row(c, s) {
    return h('button.nx-h-row', { type: 'button', onclick: () => { settle(); ctx.sfx('click'); openId = c.id; view.invalidate(); } },
      portrait(c, 36),
      h('span.nx-h-name', null, h('b', { text: c.name }),
        h('span', { text: `${titleOf(c)}. Best at ${bestSkill(c).skill.toLowerCase()}` }),
        job && !canTake(c, job) ? h('span.nx-h-cant', { text: `Can't take on ${job}` }) : null,
        s.policies?.ai_interviews ? h('span', { text: 'Interviewed by our bot' }) : null),
      h('b.num', { text: `${fmtMoney(c.salary)}/wk` }));
  }

  view.focus = (next, desk = false, who = null) => {
    if ((next ?? null) === job && !!desk === fromDesk && !who) return;
    job = next ?? null;
    fromDesk = !!desk;
    openId = who;
    all = false;
    view.invalidate();
  };
  return view;
}

// The role's top two skills, with a tap-to-expand button for all four.
function skillsBlock(c) {
  const box = h('div.skills2');
  let all = false;
  const render = () => {
    // The headline skill always shows, then the role's key skills, two rows in all.
    const ids = all ? STATS.map((x) => x.id) : [...new Set([bestSkill(c).id, ...roleSkills(c.role)])].slice(0, 2);
    box.replaceChildren(...ids.map((id) => skillRow(id, c.skills[id] ?? 0)),
      h('button.btn.small.skmore', { onclick: () => { all = !all; render(); } }, all ? 'Fewer skills' : 'All skills'));
  };
  render();
  return box;
}
