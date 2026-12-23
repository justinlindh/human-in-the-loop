// The company's numbers on one card, for whatever the bar has no room for: brand, know-how, income and team,
// then every temporary effect with what it does and every payment still to come.
import { h, fmtMoney } from '../dom.js';
import { B } from '../../sim/balance.js';
import { totalMrr, liveProducts, groupEffects, effectLine } from '../hud.js';
import { boxRevenue } from '../../sim/boxed.js';
import { committed } from '../../sim/needs.js';
import { capacityOf } from '../content.js';

// What is low enough to be said on a bar that has no room for its meter.
export function lowNumbers(s, seen) {
  const low = [];
  if (seen.has('brand') && s.brand < B.startBrand) low.push(`Brand ${Math.round(s.brand)}`);
  if (seen.has('ik') && s.institutionalKnowledge < B.debtLowIkThreshold) low.push(`Know-how ${Math.round(s.institutionalKnowledge)}`);
  return low;
}

const weeks = (n) => `${n} week${n === 1 ? '' : 's'}`;

function income(s) {
  const live = liveProducts(s);
  const boxed = live.some((p) => p.boxed), boxesOnly = boxed && live.every((p) => p.boxed);
  const sales = boxed ? `${fmtMoney(boxRevenue(s))}/wk from boxes` : '';
  if (boxesOnly) return sales;
  return [`${fmtMoney(totalMrr(s))}/mo`, sales].filter(Boolean).join(' + ');
}

const SAYS = {
  Brand: 'Brand brings more sign-ups, and fewer customers leave. It is slow to build.',
  'Know-how': 'Know-how is how well your people understand your own systems.',
  Income: 'What customers pay you each month for your live products.',
  Team: 'People here, out of the room you have for them.',
};

// A figure says what it does under itself when pressed, and a second press puts that away.
function figure(name, value, bad) {
  const says = h('div.nx-cs-says', { hidden: true, text: SAYS[name] });
  const key = h(`button.nx-cs-row.nx-cs-fig${bad ? '.nx-bad' : ''}`, {
    type: 'button',
    'aria-expanded': 'false',
    onclick: () => { says.hidden = !says.hidden; key.setAttribute('aria-expanded', String(!says.hidden)); },
  }, h('span', { text: name }), h('b', { text: value }));
  return [key, says];
}

export function companySheet(s) {
  const row = (name, value, bad = false) => h(`div.nx-cs-row${bad ? '.nx-bad' : ''}`, null, h('span', { text: name }), h('b', { text: value }));
  const effects = groupEffects(s, Infinity);
  const owed = committed(s);
  return h('div.nx-sheet', null,
    figure('Brand', `${Math.round(s.brand)} of 100`, s.brand < B.startBrand),
    figure('Know-how', `${Math.round(s.institutionalKnowledge)} of 100`, s.institutionalKnowledge < B.debtLowIkThreshold),
    figure('Income', income(s)),
    figure('Team', `${s.staff.length} of ${capacityOf(s)} desks`),
    h('h3', { text: 'Effects' }),
    effects.length ? effects.map((e) => h('div.nx-cs-effect', null,
      h('div.nx-cs-row', null, h('b', { text: e.label }), h('span', { text: `${weeks(e.untilWeek - s.week)} left` })),
      ...e.parts.map((m) => { const { text, good, blurb } = effectLine(m); return h('div', null, h(`b.${good ? 'nx-good' : 'nx-bad'}`, { text }), blurb ? ` ${blurb}` : ''); })))
      : h('div.nx-cs-none', { text: 'None right now.' }),
    owed.length ? [h('h3', { text: 'Still to pay or get' }), ...owed.map((c) => {
      const n = Math.max(0, c.week - s.week);
      return row(c.label, `${fmtMoney(Math.abs(c.cash))} ${c.cash < 0 ? 'due' : 'arrives'} ${n ? `in ${weeks(n)}` : 'this week'}`, c.cash < 0);
    })] : null);
}
