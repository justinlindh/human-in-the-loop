// What the office decided without the player, newest first: what it was about, what was chosen, and what
// that cost or gave. Read from state.officeLog; nothing here changes anything.
import { h, calendarDate } from '../dom.js';
import { together, shortAmount } from '../next/model.js';
import { meaningShown } from '../v2content.js';
import { B } from '../../sim/balance.js';

export const officeLogOf = (s) => (Array.isArray(s.officeLog) ? s.officeLog : []);

// The row that opens the log. A full log has dropped older entries, so its count is only the latest.
export const officeLogTitle = (n) => (n >= B.officeLog.kept ? `The last ${n} things the office decided`
  : `The office decided ${n} ${n === 1 ? 'thing' : 'things'}`);

// One entry's costs and gifts as words: parts that land together add up, and one that came to nothing is
// left out.
export function logParts(s, parts = []) {
  const named = meaningShown(s);
  const about = (p) => /meaning/i.test(`${p.key} ${p.label ?? ''}`);
  const shown = parts.filter((p) => p.key !== 'surprise' && (named || !about(p)));
  // What is left out for having no name yet is still owned up to.
  const left = named ? [] : parts.filter((p) => about(p) && p.amount !== 0);
  const worse = left.some((p) => p.good === false || p.direction === 'down' || p.amount < 0);
  const unsaid = left.length ? [{ good: !worse, text: worse ? 'People are unhappier' : 'People are happier' }] : [];
  return [...unsaid, ...together(shown, s.staff.length).filter((p) => p.amount !== 0).map((p) => {
    const size = p.vague ? (p.direction === 'down' ? 'may fall' : 'hard to say') : shortAmount(p);
    const when = p.inWeeks ? `in ${p.inWeeks} wk` : p.weeks ? `for ${p.weeks} wk` : '';
    return { good: p.good, text: [p.key === 'teamMeaning' ? 'Team Meaning' : p.label, size, when].filter(Boolean).join(' ') };
  })];
}

// The person or product an entry is about, while the company still has them.
function subjectLink(ctx, s, id) {
  if (id == null) return null;
  const person = s.staff.find((p) => p.id === id);
  if (person) return h('button.btn.small.olog-who', { type: 'button', onclick: () => ctx.open('staff', { staffId: id }) }, person.name);
  const product = s.products.find((p) => p.id === id && !p.killed);
  if (!product) return null;
  return h('button.btn.small.olog-who', { type: 'button', onclick: () => (ctx.productPage ? ctx.productPage.open(id) : ctx.open('reports', { productId: id })) }, product.name);
}

function entry(ctx, s, e) {
  const d = calendarDate(s, e.week);
  const parts = logParts(s, e.parts);
  const by = e.by === 'ops' ? 'Ops' : 'The office';
  return h('div.card.ologentry', null,
    h('div.row', null, h('b', { text: e.title }), h('span.spacer'), h('span.small.muted.num', { text: `${d.year} Q${d.quarter} Wk ${d.week}` })),
    h('div.small', { text: e.how === 'unanswered' ? `You left it. ${by} chose: ${e.choice}` : `${by} chose: ${e.choice}` }),
    h('div.row.olog-foot', null,
      ...(parts.length ? parts.map((p) => h(`span.pill${p.good === true ? '.good' : p.good === false ? '.bad' : ''}`, { text: p.text })) : []),
      h('span.spacer'),
      subjectLink(ctx, s, e.subjectId)));
}

export const officeLogList = (ctx, s) => h('div.ologlist', null, ...[...officeLogOf(s)].reverse().map((e) => entry(ctx, s, e)));
