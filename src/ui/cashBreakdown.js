import { h, fmtMoney } from './dom.js';
import { weeklyCosts, recurringRevenue } from '../sim/economy.js';
import { boxRevenue } from '../sim/boxed.js';

const COST_LABEL = {
  salaries: 'Salaries', rent: 'Rent', models: 'AI model usage', automation: 'Automation', gpu: 'GPU hosting',
  policies: 'Policies', tooling: 'Security tooling', overhead: 'Headcount overhead', moonshot: 'Moonshot lab',
  pension: 'Pension fund',
};

// Where a week's cash comes from and goes, from the sim's own revenue and cost functions: the lines that are not
// zero, the biggest cost first, and the net that the cash chip shows.
export function cashLines(s) {
  const costs = weeklyCosts(s);
  const income = [
    { key: 'subscriptions', label: 'Subscriptions', amount: recurringRevenue(s) },
    { key: 'boxes', label: 'Box sales', amount: boxRevenue(s) },
  ].filter((l) => l.amount > 0);
  const out = Object.entries(costs).filter(([, v]) => v > 0).map(([key, amount]) => ({ key, label: COST_LABEL[key] ?? key, amount }))
    .sort((a, b) => b.amount - a.amount);
  const sum = (rows) => rows.reduce((n, r) => n + r.amount, 0);
  return { income, costs: out, incomeTotal: sum(income), costTotal: sum(out), net: sum(income) - sum(out) };
}

// The Money card's "Where a week's cash goes" block.
export function cashBreakdown(s) {
  const { income, costs, incomeTotal, costTotal, net } = cashLines(s);
  const row = (label, amount, cls = '') => h(`div.kv${cls}`, null, h('span', { text: label }), h('b.num', { text: fmtMoney(amount) }));
  return h('div.cashbreak', null,
    h('b', { text: 'Where a week of cash goes' }),
    income.length ? row('Coming in', incomeTotal, '.sum') : null,
    ...income.map((l) => row(l.label, l.amount)),
    row('Going out', -costTotal, '.sum'),
    ...(costs.length ? costs.map((l) => row(l.label, -l.amount)) : [h('div.small.muted', { text: 'Nothing yet.' })]),
    h('div.kv.sum', null, h('span', { text: net >= 0 ? 'Net, per week' : 'Net, per week (burning cash)' }), h(`b.num${net < 0 ? '.bad-t' : ''}`, { text: fmtMoney(net, { sign: true }) })));
}
