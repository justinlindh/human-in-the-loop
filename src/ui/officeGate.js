// What a move or an expansion needs, as checklist rows. Whether each need is met is the sim's own answer
// (officeGateReason, asked about one need at a time); this only says where the company stands.
import { fmtMoney } from './dom.js';
import { calendarDate } from '../sim/util.js';
import { totalMrr, officeGateReason } from '../sim/products.js';
import { liveProducts } from '../sim/projects.js';

// The year and quarter, or "company week 135" for an era start. A week later in the quarter already running
// is named too, so it does not read as now.
function whenOf(s, week) {
  if (s.founding?.startEra) return `company week ${week}`;
  const d = calendarDate(s, week);
  const now = calendarDate(s, s.week);
  const running = week > s.week && d.year === now.year && d.quarter === now.quarter;
  return `${d.year} Q${d.quarter}${running ? ` Wk ${d.week}` : ''}`;
}

const weeksIn = (s, week) => { const n = Math.max(0, week - s.week); return `${n} week${n === 1 ? '' : 's'}`; };

// Few enough things get a bead each.
const MOST_BEADS = 12;
const counted = (id, label, have, need, met) => {
  const got = Math.floor(Math.min(have, need));
  return { id, met, ...(need <= MOST_BEADS && { beads: { have: got, of: need } }), label: `${need} ${label}`, now: `${got} of ${need}` };
};

// The smallest amount the digits shown for v can tell apart.
const shownStep = (v) => {
  const a = Math.abs(v);
  return a >= 1e10 ? 1e8 : a >= 1e9 ? 1e7 : a >= 1e7 ? 1e5 : a >= 1e6 ? 1e4 : a >= 1e5 ? 1e3 : a >= 1e4 ? 100 : 1;
};

// What the company has, rounded down to the digits shown, and what it needs, rounded up, so the one
// never reads as enough for the other when it is not.
export const fmtHave = (v) => fmtMoney(Math.floor(v / shownStep(v)) * shownStep(v));
export const fmtNeed = (v) => fmtMoney(Math.ceil(v / shownStep(v)) * shownStep(v));

// What can be worked on comes first, the date last. stage: the stage or expansion step being gated.
// cost: what the move itself takes.
export function gateRows(s, stage, cost) {
  const g = stage?.gate ?? {};
  const met = (...keys) => !officeGateReason(s, { gate: Object.fromEntries(keys.filter((k) => g[k] != null).map((k) => [k, g[k]])) });
  const rows = [];
  if (g.staff) rows.push(counted('staff', 'people', s.staff.length, g.staff, met('staff')));
  if (g.launches) rows.push(counted('launches', 'launches', s.stats.launches, g.launches, met('launches')));
  if (g.liveProducts) rows.push(counted('liveProducts', 'live products', liveProducts(s).length, g.liveProducts, met('liveProducts')));
  if (g.brand) rows.push({ id: 'brand', met: met('brand'), label: `Brand ${g.brand}`, now: `${Math.min(g.brand, Math.floor(s.brand))} of ${g.brand}` });
  if (g.mrr) {
    const revenue = { label: `${fmtMoney(g.mrr)} monthly income`, now: `you have ${fmtHave(totalMrr(s))}` };
    const ok = met('mrr', 'orCash', 'orCashWeek');
    if (!g.orCash) rows.push({ id: 'mrr', met: ok, ...revenue });
    else {
      const openWeek = g.orCashWeek ?? 0;
      const from = s.week < openWeek ? `, from ${whenOf(s, openWeek)}` : '';
      rows.push({ id: 'mrr', met: ok, ways: [revenue, { label: `${fmtMoney(g.orCash)} in the bank${from}`, now: `you have ${fmtHave(s.cash)}` }] });
    }
  }
  if (Number.isFinite(cost)) rows.push({ id: 'cost', met: s.cash >= cost, label: `${fmtMoney(cost)} to pay for it`, now: `you have ${fmtHave(s.cash)}` });
  if (g.week) {
    const ok = met('week');
    rows.push({ id: 'week', met: ok, label: `Opens ${whenOf(s, g.week)}`, now: ok ? 'open' : `in ${weeksIn(s, g.week)}` });
  }
  return rows;
}
