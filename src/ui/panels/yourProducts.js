// What each live product brings in a week, and the list of them that the Products menu opens on.
import { h, setText, setClass, setHidden, fmtMoney, fmtNum } from '../dom.js';
import { icon } from '../icons.js';
import { portrait } from '../widgets.js';
import { modelCostPerCustomer } from '../../sim/economy.js';
import { boxRevenue, outOfStock } from '../../sim/boxed.js';
import { customerChange } from '../../sim/causes.js';
import { brokenTime } from '../../sim/products.js';

export const liveOnes = (s) => (s.products ?? []).filter((p) => !p.killed);

// The same terms the company's week is made of, so the rows add up to it.
export function productMoney(s, p) {
  const monthly = p.mrr * 12 / 52;
  const boxes = boxRevenue({ week: s.week, products: [p] });
  const model = modelCostPerCustomer(s, p.model) * p.customers * 12 / 52;
  return { monthly, boxes, model, net: monthly + boxes - model };
}

export const weekMoney = (v) => fmtMoney(Math.round(v));

// Which way the money is heading: a box's last two weeks of sales, otherwise the customers paying.
export function productTrend(s, p) {
  const sales = p.boxed?.salesHistory;
  const d = p.boxed ? (sales?.length > 1 ? sales.at(-1).net - sales.at(-2).net : 0) : customerChange(s, p.id).net;
  return d > 0 ? { word: 'Rising', cls: 'good-t' } : d < 0 ? { word: 'Falling', cls: 'bad-t' } : { word: 'Steady', cls: 'muted' };
}

export function productProblems(s, p) {
  const out = [];
  const down = s.outage?.productId === p.id;
  if (down) out.push('Down right now');
  if (outOfStock({ products: [p] }).length) out.push('Sold out');
  if (!p.boxed && customerChange(s, p.id).net < 0) out.push('Customers are leaving');
  if (!down && brokenTime(s, p).days) out.push('Often broken');
  if (p.migrationDueWeek != null && p.migrationDueWeek <= s.week) out.push('Migration overdue');
  return out;
}

export const copiesOrCustomers = (p) => `${fmtNum(Math.round(p.boxed?.installed ?? p.customers))} ${p.boxed ? 'copies out' : 'customers'}`;

export function totals(s) {
  return liveOnes(s).map((p) => productMoney(s, p)).reduce((a, m) => ({ in: a.in + m.monthly + m.boxes, model: a.model + m.model, net: a.net + m.net }), { in: 0, model: 0, net: 0 });
}

// The game names the owner, so it is only shown.
export function ownerLine(s, p) {
  const who = s.staff.find((x) => x.id === p.ownerId);
  return h('span.yp-owner.small.muted', null, ...(who ? ['Owner: ', portrait(who, 30), who.name] : ['No owner until its next update']));
}

export function productList(ctx, s, bind, onNew) {
  const total = h('b.num.yp-total');
  const split = h('div.small.muted');
  bind((st) => {
    const t = totals(st);
    setText(total, `${weekMoney(t.net)} a week`);
    setText(split, `${t.model >= 0.5 ? `${weekMoney(t.in)} coming in, less ${weekMoney(t.model)} for AI models. ` : ''}Salaries and rent are the company's, not split over products.`);
  });
  const rows = liveOnes(s).map((p) => {
    const money = h('b.num.yp-money');
    const trend = h('span.small');
    const count = h('span.small.muted.num');
    const problem = h('span.yp-problem.warn-t.small');
    const who = h('span.yp-who', null, h('b', { text: `${p.name} v${p.version}` }), h('span.small.muted', { text: `Score ${p.score.toFixed(1)}` }), count);
    let owner = null, shown;
    bind((st) => {
      const cur = st.products.find((x) => x.id === p.id);
      if (!cur) return;
      if (!owner || shown !== cur.ownerId) {
        owner?.remove();
        shown = cur.ownerId;
        owner = ownerLine(st, cur);
        who.append(owner);
      }
      const m = productMoney(st, cur);
      setText(money, `${weekMoney(m.net)}/wk`);
      setClass(money, `num yp-money${m.net < 0 ? ' bad-t' : ''}`);
      const dir = productTrend(st, cur);
      setText(trend, dir.word);
      setClass(trend, `small ${dir.cls}`);
      setText(count, copiesOrCustomers(cur));
      const bad = productProblems(st, cur);
      setText(problem, bad.join(' · '));
      setHidden(problem, !bad.length);
    });
    return h('button.card.yp-row', { type: 'button', dataset: { product: p.id }, onclick: () => ctx.productPage?.open(p.id) },
      h('span.yp-pic', null, icon(`cat.${p.category}`, { size: 36 })),
      who,
      h('span.yp-sum', null, money, trend),
      problem);
  });
  return h('div.yp', null,
    h('div.yp-head', null,
      h('div', null, h('div.small.muted', { text: 'Your products bring in' }), total),
      h('button.btn.go.yp-new', { type: 'button', onclick: onNew }, icon('new', { size: 16 }), ' New product')),
    split, ...rows);
}
