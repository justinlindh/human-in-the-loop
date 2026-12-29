// The company's numbers on one card, for whatever the bar has no room for: brand, know-how, income and team,
// then every temporary effect with what it does and every payment still to come.
import { h, fmtMoney } from '../dom.js';
import { totalMrr, liveProducts } from '../money.js';
import { groupEffects, effectLine } from '../effects.js';
import { boxRevenue } from '../../sim/boxed.js';
import { isUnlocked } from '../../sim/unlocks.js';
import { committed } from '../../sim/needs.js';
import { capacityOf, trendName, trendText, trendSummary } from '../content.js';
import { bigCampaigns } from '../audience.js';

const FALL = 5, FALL_WEEKS = 4;
// Whether Marketing has a Fame campaign to sell: it is open, the era has one and the office is big enough.
const canBuyFame = (s) => (!s.unlocks || isUnlocked(s, 'marketing')) && bigCampaigns(s).some((c) => s.officeStage >= c.minStage);
// How far brand and know-how have dropped lately, or 0 for a drop too small to act on.
function fallen(s) {
  const then = (s.history ?? []).findLast((w) => w.week <= s.week - FALL_WEEKS);
  const by = (was, now) => { const n = then ? Math.round(was - now) : 0; return n >= FALL ? n : 0; };
  return { brand: by(then?.brand, s.brand), ik: by(then?.ik, s.institutionalKnowledge) };
}

// What has fallen enough to be said on a bar that has no room for its meter.
export function fallenNumbers(s, seen) {
  const { brand, ik } = fallen(s);
  const out = [];
  if (seen.has('brand') && brand) out.push(`Brand ▼${brand}`);
  if (seen.has('ik') && ik) out.push(`Know-how ▼${ik}`);
  return out;
}

// Effects whose explanation says more than their name does.
const EXPLAINED = new Set(['output', 'meaningRecovery', 'meaningDrain', 'staminaDrain']);
const weeks = (n) => `${n} week${n === 1 ? '' : 's'}`;

function income(s) {
  const live = liveProducts(s);
  const boxed = live.some((p) => p.boxed), boxesOnly = boxed && live.every((p) => p.boxed);
  const sales = boxed ? `${fmtMoney(boxRevenue(s))}/wk from boxes` : '';
  if (boxesOnly) return sales;
  return [`${fmtMoney(totalMrr(s))}/mo`, sales].filter(Boolean).join(' + ');
}

export const SAYS = {
  Brand: 'Brand brings more sign-ups, and fewer customers leave. It is slow to build.',
  'Know-how': 'Know-how is how well your people understand your own systems. Let it run low and messy code piles up faster.',
  Income: 'What customers pay you each month for your live products.',
  Team: 'People here, out of the room you have for them.',
  Fame: 'Fewer customers leave, and hiring costs less. Fame campaigns raise it, and it fades slowly.',
};
const SAYS_BOXES = 'What your boxed copies sell each week.';

// A figure says what it does under itself when pressed, and a second press puts that away.
function figure(name, value, bad, text = SAYS[name]) {
  const says = h('div.hud-cs-says', { hidden: true, text });
  const key = h(`button.hud-cs-row.hud-cs-fig${bad ? '.hud-bad' : ''}`, {
    type: 'button',
    'aria-expanded': 'false',
    onclick: () => { says.hidden = !says.hidden; key.setAttribute('aria-expanded', String(!says.hidden)); },
  }, h('span', { text: name }), h('b', { text: value }));
  return [key, says];
}

// The market trend for as long as it lasts, and what it does.
function trend(s) {
  const id = s.market?.trend;
  if (!id || id === 'steady') return null;
  return [h('h3', { text: 'Market trend' }), h('div.hud-cs-effect', null,
    h('div.hud-cs-row', null, h('b', { text: trendName(id, s) }), h('span', { text: `${weeks(s.market.trendWeeksLeft)} left` })),
    h('div', { text: trendText(id, s) }),
    h('div', { text: trendSummary(id) }))];
}

// `seen`, where given, holds what the bar has introduced: a figure not yet in it is left off.
export function companySheet(s, seen = null) {
  const has = (part) => !seen || seen.has(part);
  const live = liveProducts(s);
  const boxesOnly = live.length > 0 && live.every((p) => p.boxed);
  const row = (name, value, bad = false) => h(`div.hud-cs-row${bad ? '.hud-bad' : ''}`, null, h('span', { text: name }), h('b', { text: value }));
  const effects = groupEffects(s, Infinity);
  const owed = committed(s);
  const fall = fallen(s);
  const outOf = (value, by) => `${Math.round(value)} of 100${by ? `, down ${by} in ${FALL_WEEKS} weeks` : ''}`;
  return h('div.hud-sheet', null,
    has('brand') ? figure('Brand', outOf(s.brand, fall.brand), !!fall.brand) : null,
    has('ik') ? figure('Know-how', outOf(s.institutionalKnowledge, fall.ik), !!fall.ik) : null,
    has('income') ? figure('Income', income(s), false, boxesOnly ? SAYS_BOXES : SAYS.Income) : null,
    figure('Team', `${s.staff.length} of ${capacityOf(s)} desks`),
    // Fame shows once there is some to show.
    // Campaigns are only named once one can be bought.
    s.fame > 0 ? figure('Fame', outOf(s.fame), false, canBuyFame(s) ? SAYS.Fame : SAYS.Fame.replace('Fame campaigns raise it, and it', 'It')) : null,
    trend(s),
    h('h3', { text: 'Effects' }),
    effects.length ? effects.map((e) => h('div.hud-cs-effect', null,
      h('div.hud-cs-row', null, h('b', { text: e.label }), h('span', { text: `${weeks(e.untilWeek - s.week)} left` })),
      ...e.parts.map((m) => { const { text, good, blurb } = effectLine(m); return h('div', null, h(`b.${good ? 'hud-good' : 'hud-bad'}`, { text }), blurb && EXPLAINED.has(m.key) ? ` ${blurb}` : ''); })))
      : h('div.hud-cs-none', { text: 'None right now.' }),
    owed.length ? [h('h3', { text: 'Still to pay or get' }), ...owed.map((c) => {
      const n = Math.max(0, c.week - s.week);
      return row(c.label, `${fmtMoney(Math.abs(c.cash))} ${c.cash < 0 ? 'due' : 'arrives'} ${n ? `in ${weeks(n)}` : 'this week'}`, c.cash < 0);
    })] : null);
}
