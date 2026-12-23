// A product's page: what is costing it customers, biggest first, and who could help with each. Read from the
// sim's causes; every button is an ordinary action or opens the panel that has it.
import { h } from './dom.js';
import { roleName } from './content.js';
import { portrait } from './widgets.js';
import { assignmentText, projectLabel } from './panels/common.js';
import { STRAIN_WARN, strainOf } from './v2content.js';
import { customerChange, productCauses, CAUSE_JOBS } from '../sim/causes.js';
import { brokenTime } from '../sim/products.js';

const lowerFirst = (t) => t[0].toLowerCase() + t.slice(1);
const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

// What it costs to send this person: what they stop doing, and what that does to what they were building.
export function helperCost(s, helper) {
  const p = s.staff.find((x) => x.id === helper.staffId);
  if (!p) return '';
  const j = helper.leaves?.type === 'project' ? s.projects.find((x) => x.id === helper.leaves.targetId) : null;
  const out = [];
  if (!helper.leaves) out.push('has nothing else on');
  else if (!j) out.push(`leaves ${lowerFirst(assignmentText(s, p))}`);
  else if (helper.stops) out.push(`${projectLabel(s, j)} stops`);
  else if (helper.delay) out.push(`${projectLabel(s, j)} ships ${weeks(helper.delay)} later`);
  else out.push(`leaves ${projectLabel(s, j)}`);
  if (p.mood === 'burnout') out.push('burnt out');
  else if (strainOf(p) >= STRAIN_WARN) out.push('tired');
  return out.join(', ');
}

const num = (n) => Math.round(n).toLocaleString('en-US');

// Which way the count is going in the week ahead.
const trend = (net) => (net < 0 ? `losing ${num(-net)} a week` : net > 0 ? `gaining ${num(net)} a week` : 'holding steady');

// The buttons for a cause that no person fixes.
function fixButton(ctx, ui, p, cause) {
  const button = (text, run) => h('button.btn', { type: 'button', text, onclick: run });
  switch (cause.fix) {
    case 'update': return button('Update it', () => ctx.act({ type: 'startProject', kind: 'update', productId: p.id }));
    case 'order': return button('Order copies', () => ctx.open('reports', { tab: 'inventory' }));
    case 'patch': return button('See the patch', () => ctx.open('reports', { tab: 'inventory' }));
    case 'migrate': return button('Plan the move', () => ctx.open('models'));
    case 'consultants': return button('Find help', () => ui.showIncident());
    default: return null;
  }
}

export function createProductPage(ctx, ui) {
  let page = null;

  function helpers(s, cause, redraw) {
    const job = CAUSE_JOBS[cause.key];
    const people = cause.helpers.map((x) => ({ x, p: s.staff.find((q) => q.id === x.staffId) })).filter((r) => r.p)
      .sort((a, b) => a.p.name.localeCompare(b.p.name));
    return h('section.nx-helpers', null,
      h('div.nx-sechead', null, h('b', { text: `Who could help with ${job}` }), people.length ? h('span', { text: 'in name order' }) : null),
      ...(people.length ? people.map(({ x, p }) => h('div.nx-helper', { dataset: { staff: p.id } },
        portrait(p, 40),
        h('div.nx-who', null, h('b', { text: p.name }), h('span', { text: `${roleName(p.role)}, ${helperCost(s, x)}` })),
        h('button.btn.go', { type: 'button', text: 'Send',onclick: () => { if (ctx.act({ type: 'assign', staffId: p.id, assignment: { type: job, targetId: null } }).ok) redraw(); } })))
        : [h('p', { text: 'Nobody here can take this on.' }), h('button.btn', { type: 'button', text: 'See who you can hire', onclick: () => ctx.open('staff', { tab: 'hire' }) })]));
  }

  function body(s, p, causes, redraw) {
    const down = brokenTime(s, p).words;
    const { net } = customerChange(s, p.id);
    return [
      h('div.nx-pstate', null,
        h('span', null, `${p.boxed ? 'Copies out' : 'Customers'}: ${num(p.boxed?.installed ?? p.customers)}, `,
          h(`span.nx-trend${net < 0 ? '.nx-losing' : ''}`, { text: trend(net) })),
        h('span', { text: down[0].toUpperCase() + down.slice(1) })),
      ...causes.filter((c) => CAUSE_JOBS[c.key] && c.fix === 'staff').map((c) => helpers(s, c, redraw)),
      h('section.nx-causes', null,
        h('div.nx-sechead', null, h('b', { text: 'What is costing it' }), causes.length ? h('span', { text: 'biggest first' }) : null),
        ...(causes.length ? causes.map((c) => h(`div.nx-cause${c.urgent ? '.nx-urgent' : ''}`, { dataset: { cause: c.key } },
          h('div.nx-who', null, h('b', { text: c.label }), h('span', { text: c.detail }),
            c.fix === 'staff' && c.helpers.length ? h('span.nx-above', { text: 'The people above can help' }) : null),
          fixButton(ctx, ui, p, c)))
          : [h('p', { text: 'Nothing is costing it customers right now.' })])),
      h('button.btn.nx-pmore',{ type: 'button', text: 'More about this product', onclick: () => ctx.open('reports', { productId: p.id }) }),
    ];
  }

  function draw(s, force = false) {
    const p = s.products.find((x) => x.id === page.id);
    if (!p || p.killed) return page.close();
    const causes = productCauses(s, p.id);
    const sig = JSON.stringify([causes, customerChange(s, p.id).net, p.customers, p.boxed?.installed, brokenTime(s, p).words, causes.flatMap((c) => c.helpers.map((x) => helperCost(s, x)))]);
    if (!force && sig === page.sig) return;
    page.sig = sig;
    page.el.replaceChildren(...body(s, p, causes, () => draw(ctx.getState(), true)));
  }

  return {
    open(productId) {
      const s = ctx.getState();
      const p = s.products.find((x) => x.id === productId);
      if (!p || p.killed) return;
      const el = h('div.nx-product');
      const mine = { id: p.id, el, sig: '', close: () => {} };
      mine.close = ctx.openModal({ title: p.name, iconName: 'product', body: el, cls: 'product-page',
        onClose: () => { if (page === mine) page = null; }, back: () => ctx.open('build') });
      page = mine;
      draw(s, true);
    },
    // Keeps an open page current while the game runs.
    update(s) { if (page) draw(s); },
  };
}
