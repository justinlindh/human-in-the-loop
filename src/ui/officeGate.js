// What a move or an expansion needs, as checklist rows. Whether each need is met is the sim's own answer
// (officeGateReason, asked about one need at a time); this only says where the company stands.
import { fmtMoney } from './dom.js';
import { calendarDate } from '../sim/util.js';
import { totalMrr, officeGateReason } from '../sim/products.js';
import { liveProducts } from '../sim/projects.js';

// The date in the HUD's own form, or "company week 135" for an era start, and how many weeks away it is.
// The weeks are counted so a quarter that has already begun does not read as now.
function whenOf(s, week) {
  const left = Math.max(0, week - s.week);
  const d = calendarDate(s, week);
  return { label: s.founding?.startEra ? `company week ${week}` : `${d.year} · Q${d.quarter}`, weeks: `${left} week${left === 1 ? '' : 's'}` };
}

const counted = (id, label, have, need, met) => ({
  id, met, meter: Math.min(1, have / need), label: `${need} ${label}`, now: `${Math.floor(Math.min(have, need))} of ${need}`,
});

// stage: the stage or expansion step being gated. cost: what the move itself takes, listed last.
export function gateRows(s, stage, cost) {
  const g = stage?.gate ?? {};
  const met = (...keys) => !officeGateReason(s, { gate: Object.fromEntries(keys.filter((k) => g[k] != null).map((k) => [k, g[k]])) });
  const rows = [];
  if (g.week) {
    const w = whenOf(s, g.week);
    const ok = met('week');
    rows.push({ id: 'week', met: ok, label: `Opens ${w.label}`, now: ok ? 'open' : `in ${w.weeks}` });
  }
  if (g.staff) rows.push(counted('staff', 'people', s.staff.length, g.staff, met('staff')));
  if (g.launches) rows.push(counted('launches', 'launches', s.stats.launches, g.launches, met('launches')));
  if (g.liveProducts) rows.push(counted('liveProducts', 'live products', liveProducts(s).length, g.liveProducts, met('liveProducts')));
  if (g.brand) rows.push({ id: 'brand', met: met('brand'), meter: Math.min(1, s.brand / g.brand), label: `Brand ${g.brand}`, now: `now ${Math.floor(s.brand)}` });
  if (g.mrr) {
    const revenue = { label: `${fmtMoney(g.mrr)} MRR`, now: `you have ${fmtMoney(totalMrr(s))}` };
    const ok = met('mrr', 'orCash', 'orCashWeek');
    if (!g.orCash) rows.push({ id: 'mrr', met: ok, meter: Math.min(1, totalMrr(s) / g.mrr), ...revenue });
    else {
      const openWeek = g.orCashWeek ?? 0;
      const later = s.week < openWeek ? `, counts in ${whenOf(s, openWeek).weeks}` : '';
      rows.push({ id: 'mrr', met: ok, ways: [revenue, { label: `${fmtMoney(g.orCash)} in the bank`, now: `you have ${fmtMoney(s.cash)}${later}` }] });
    }
  }
  if (Number.isFinite(cost)) rows.push({ id: 'cost', met: s.cash >= cost, label: `${fmtMoney(cost)} to pay for it`, now: `you have ${fmtMoney(s.cash)}` });
  return rows;
}
