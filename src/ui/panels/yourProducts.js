// What each live product brings in a week, and the list of them that the Products menu opens on.
import { h, setText, setClass, setHidden, fmtMoney, fmtNum } from '../dom.js';
import { icon } from '../icons.js';
import { portrait } from '../widgets.js';
import { modelCostPerCustomer } from '../../sim/economy.js';
import { boxRevenue, outOfStock } from '../../sim/boxed.js';
import { customerChange } from '../../sim/causes.js';
import { brokenTime } from '../../sim/products.js';
import { B } from '../../sim/balance.js';
import { averageNet, gettingWorse, listOrder, losingLine, repairLine, shownLosing } from '../losing.js';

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
  const d = p.boxed ? (sales?.length > 1 ? sales.at(-1).net - sales.at(-2).net : 0)
    : B.pace?.enabled ? Math.round(averageNet(s, p)) : customerChange(s, p.id).net;
  if (d > 0) return { word: 'Rising', cls: 'good-t' };
  if (d === 0) return { word: 'Steady', cls: 'muted' };
  if (!B.pace?.enabled) return { word: 'Falling', cls: 'bad-t' };
  // The line under an online product says how it is falling, so the word goes.
  return p.boxed ? { word: 'Selling less', cls: 'muted' } : { word: '', cls: '' };
}

// The product's troubles, each as [words, look]. The looks tell them apart only while the paced weeks are on.
function troubles(s, p) {
  const out = [];
  const paced = !!B.pace?.enabled;
  const form = paced ? shownLosing(s, p) : null;
  const alarm = form === 'alarm';
  const down = s.outage?.productId === p.id;
  if (down) out.push(['Down right now', 'bad-t']);
  if (outOfStock({ products: [p] }).length) out.push(['Sold out', paced ? 'yp-amber' : 'bad-t']);
  if (!paced) {
    if (!p.boxed && customerChange(s, p.id).net < 0) out.push(['Customers are leaving', '']);
  }
  const repair = paced ? repairLine(s, p, form) : '';
  // A repair goes first, with the loss after it. Its line carries a calm loss's figures, so that one is not
  // said twice.
  if (repair) out.push([repair, 'yp-calm']);
  if (paced && form && !(repair && form === 'calm')) {
    const line = losingLine(s, p, form);
    if (line) out.push([form === 'fast' ? `↓ ${line}` : line, LOOK[form]]);
  }
  if (!repair && !down && brokenTime(s, p).days) {
    // Amber or red only while it gets worse; a boxed product never mends by itself, so its row stays quiet.
    const look = !paced ? 'yp-amber' : p.boxed ? 'yp-calm' : alarm ? 'bad-t' : gettingWorse(s) ? 'yp-amber' : 'yp-calm';
    out.push(['Often broken', look]);
  }
  if (p.migrationDueWeek != null && p.migrationDueWeek <= s.week) out.push(['Migration overdue', alarm ? 'bad-t' : 'yp-amber']);
  return out;
}

export const LOOK = { alarm: 'bad-t', fast: 'yp-fast', calm: 'yp-calm' };

export const productProblems = (s, p) => troubles(s, p).map(([text]) => text);

export const copiesOrCustomers = (p) => `${fmtNum(Math.round(p.boxed?.installed ?? p.customers))} ${p.boxed ? 'copies out' : 'customers'}`;

export function totals(s) {
  return liveOnes(s).map((p) => productMoney(s, p)).reduce((a, m) => ({ in: a.in + m.monthly + m.boxes, model: a.model + m.model, net: a.net + m.net }), { in: 0, model: 0, net: 0 });
}

// The game names the owner, so it is only shown.
export function ownerLine(s, p) {
  const who = s.staff.find((x) => x.id === p.ownerId);
  return who ? h('span.yp-owner.small.muted', null, 'Owner: ', portrait(who, 30), who.name) : null;
}

export function productList(ctx, s, bind, onNew) {
  const total = h('b.num.yp-total');
  const split = h('div.small.muted');
  bind((st) => {
    const t = totals(st);
    setText(total, `${weekMoney(t.net)} a week`);
    setText(split, `${t.model >= 0.5 ? `${weekMoney(t.in)} coming in, less ${weekMoney(t.model)} for AI models. ` : ''}Salaries and rent are the company's, not split over products.`);
  });
  // The order is set as the list opens and holds while it is open.
  const rows = (B.pace?.enabled ? listOrder(s, liveOnes(s)) : liveOnes(s)).map((p) => {
    const money = h('b.num.yp-money');
    const trend = h('span.small');
    const count = h('span.small.muted.num');
    const problem = h(`span.yp-problem.small${B.pace?.enabled ? '.yp-paced' : '.warn-t'}`);
    let said = '';
    const who = h('span.yp-who', null, h('b', { text: `${p.name} v${p.version}` }), h('span.small.muted', { text: `Score ${p.score.toFixed(1)}` }), count);
    let owner = null, shown;
    bind((st) => {
      const cur = st.products.find((x) => x.id === p.id);
      if (!cur) return;
      if (shown !== cur.ownerId) {
        owner?.remove();
        shown = cur.ownerId;
        owner = ownerLine(st, cur);
        if (owner) who.append(owner);
      }
      const m = productMoney(st, cur);
      setText(money, `${weekMoney(m.net)}/wk`);
      setClass(money, `num yp-money${m.net < 0 ? ' bad-t' : ''}`);
      const dir = productTrend(st, cur);
      const form = B.pace?.enabled ? shownLosing(st, cur) : null;
      // A line about its losses already says which way it is going.
      setText(trend, form && losingLine(st, cur, form) ? '' : dir.word);
      setClass(trend, `small ${dir.cls}`);
      setText(count, copiesOrCustomers(cur));
      const bad = troubles(st, cur);
      if (!B.pace?.enabled) setText(problem, bad.map(([text]) => text).join(' · '));
      else if (said !== (said = JSON.stringify(bad))) problem.replaceChildren(...bad.map(([text, cls]) => h(`span.${cls}`, { text })));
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
