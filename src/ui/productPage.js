// A product's page: what is costing it customers, biggest first, and who could help with each. While it is out,
// the page leads with what happened, what it has cost and who is on it. Read from the sim's causes; every button
// is an ordinary action or opens the panel that has it.
import { h, fmtMoney } from './dom.js';
import { B } from '../sim/balance.js';
import { roleName } from './content.js';
import { portrait, confirmButton } from './widgets.js';
import { fitCard, campaignNow, brandHeld, canPromote } from './audience.js';
import { releaseBlock } from './releaseStats.js';
import { ownerLine, productMoney, productTrend, weekMoney } from './panels/yourProducts.js';
import { assignmentText, projectLabel } from './panels/common.js';
import { STRAIN_WARN, strainOf } from './v2content.js';
import { customerChange, productCauses, CAUSE_JOBS } from '../sim/causes.js';
import { brokenTime } from '../sim/products.js';
import { runwayAfterHire } from '../sim/hire-runway.js';
import { runwayLine } from './hireRunway.js';
import { renewalPreview, renewalSection } from './hud/renewal.js';
import { averageNet, losingLine, monthLoss, repairLine, shownLosing, supportAdvice } from './losing.js';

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
const trendLook = (form) => (form === 'fast' ? '.yp-fast' : form === 'calm' ? '.yp-calm' : '.hud-losing');
const trend = (net) => (net < 0 ? `losing ${num(-net)} a week` : net > 0 ? `gaining ${num(net)} a week` : 'holding steady');

// What a cause costs the product, from the sim's estimate; never worded as something a fix would bring in. A
// weekly estimate is a boxed product's, averaged over the coming year. An online product's is worked out for
// settled sales, so one above its monthly income says when it applies.
export function costWords({ amount, per, kind }, monthly) {
  const sum = amount < 100 ? 'under $100' : null;
  if (kind === 'missed') return `missed ${sum ?? `about ${fmtMoney(amount)}`} of sales this week`;
  if (per === 'month' && !sum && amount > monthly) return `could cost up to ${fmtMoney(amount)} a month once sales settle`;
  return `costs ${sum ?? `up to ${fmtMoney(amount)}`} a ${per}${per === 'week' ? ' over the next year' : ''}`;
}

// The line under a cause. A boxed product's cause with no amount and nothing urgent about it would lose no
// sales this year, and says so, or its row would look broken.
export function causeCost(p, c) {
  if (c.cost) return costWords(c.cost, p.mrr);
  return p.boxed && !c.urgent ? 'loses no sales this year: everyone who wants it has a copy' : null;
}

// What an outage is holding up for someone on it: the game puts them there, whatever they were doing.
function held(s, p) {
  const { type, targetId } = p.assignment;
  if (type === 'idle') return 'had nothing else on';
  const j = type === 'project' ? s.projects.find((x) => x.id === targetId) : null;
  if (j) return `${projectLabel(s, j)} waits`;
  if (type === 'maintenance') return 'leaves maintenance';
  // The sim stops only project and maintenance work for a responder; every other job carries on.
  return `also ${type === 'support' || type === 'sales' ? 'on ' : ''}${lowerFirst(assignmentText(s, p))}`;
}

const sentence = (t) => `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}`;

// The outage itself: the red strip, then who is on it, or the one way to fix it when nobody here can.
function outage(ctx, s, p, o) {
  const people = (o.responderIds ?? []).map((id) => s.staff.find((x) => x.id === id)).filter((x) => x && x.mood !== 'away');
  const what = !p.boxed ? 'It is down' : o.kind === 'supply_chain' ? 'Its disks are infected' : 'It is broken on customers\' machines';
  const who = o.unrecoverable ? 'nobody here can fix it' : people.length ? `${people.length} ${people.length === 1 ? 'person is' : 'people are'} on it` : 'nobody is on it';
  const since = o.weeks > 0 ? `${weeks(o.weeks)} so far.` : 'Since this week.';
  const back = o.unrecoverable || o.etaWeeks === null ? '' : ` Back in about ${weeks(Math.max(1, o.etaWeeks))}.`;
  const figure = (label, value) => h('div.hud-figure', null, h('span', { text: label }), h('b', { text: value }));
  const cost = o.cost ?? {};
  const down = brokenTime(s, p).words;
  // Consultants end any outage, so the offer is always there; it leads only when nobody here can.
  const call = (cls) => h(`button.${cls}`, { type: 'button', text: `Call consultants, $${num(B.consultantCost)}`, onclick: () => { if (ctx.act({ type: 'callConsultants' }).ok) ctx.sfx?.('coin'); } });
  return [
    h('div.hud-alarm', null,
      h('b.hud-alarmhead', { text: `${what}, and ${who}` }),
      h('span', { text: `${o.cause ? `${sentence(o.cause)} ` : ''}${since}${back}` }),
      h('div.hud-figures', null,
        figure('Cost so far', cost.cash ? `-${fmtMoney(Math.abs(cost.cash))}` : '$0'),
        figure('Customers lost', num(cost.customers ?? 0)),
        cost.brand ? figure('Brand', `-${Math.round(Math.abs(cost.brand) * 10) / 10}`) : null,
        figure('Once back up', down[0].toUpperCase() + down.slice(1)))),
    o.unrecoverable
      ? h('section.hud-helpers', null,
        h('div.hud-sechead', null, h('b', { text: 'Who could fix it' })),
        h('p', { text: 'Only consultants can. They fix it right away.' }),
        call('btn.go'))
      : h('section.hud-helpers', null,
        h('div.hud-sechead', null, h('b', { text: 'Who is on it' }), people.length ? h('span', { text: 'picked for who knows it best' }) : null),
        ...(people.length ? people.map((x) => h('div.hud-helper', { dataset: { staff: x.id } },
          portrait(x, 40), h('div.hud-who', null, h('b', { text: x.name }), h('span', { text: `${roleName(x.role)}, ${held(s, x)}` }))))
          : [h('p', { text: 'Nobody is free to respond.' })]),
        h('div.hud-consult', null, h('span', { text: 'Or have consultants fix it right away.' }), call('btn'))),
  ];
}

// The week's sum for this product, line by line.
function week(s, p) {
  const m = productMoney(s, p);
  const row = (label, amount, cls = '') => h(`div${cls}`, null, h('span', { text: label }), h('b.num', { text: weekMoney(amount) }));
  const form = B.pace?.enabled && !p.boxed ? shownLosing(s, p) : null;
  const word = form && losingLine(s, p, form) ? '' : productTrend(s, p).word;
  return h('section.hud-causes', null,
    h('div.hud-sechead', null, h('b', { text: 'What it brings in a week' }), h('span', { text: word })),
    h('div.yp-week', null,
      m.monthly || !p.boxed ? row(p.boxed ? 'Service income' : 'Subscriptions', m.monthly) : null,
      p.boxed ? row('Box sales', m.boxes) : null,
      m.model ? row('AI model for its customers', -m.model) : null,
      row('Brings in', m.net, '.yp-net')),
    h('p.small.muted', { text: 'Salaries and rent are the company\'s, not split over products.' }));
}

function actions(ctx, s, p, leave) {
  const updating = s.projects.some((j) => j.kind === 'update' && j.productId === p.id);
  // With the paced weeks on, an update is called by the version it makes, as the renewal card and section do.
  const paced = !!B.pace?.enabled;
  const next = `v${p.version + 1}`;
  return h('div.yp-acts', null,
    updating ? h('span.pill.good', { text: paced ? `Making ${next}...` : 'Updating...' })
      : h('button.btn.blue', { type: 'button', onclick: () => { if (ctx.act({ type: 'startProject', kind: 'update', productId: p.id }).ok) ctx.sfx?.('confirm'); } }, paced ? `Start ${next}` : 'Update'),
    (!s.unlocks || s.unlocks.marketing != null) && canPromote(s) ? h('button.btn', { type: 'button', text: 'Promote', onclick: () => leave('marketing', { productId: p.id }) }) : null,
    h('span.spacer'),
    confirmButton('Kill', 'Really kill?', 'danger', () => ctx.act({ type: 'killProduct', productId: p.id })));
}

// The buttons for a cause that no person fixes.
function fixButton(ctx, p, cause) {
  const button = (text, run) => h('button.btn', { type: 'button', text, onclick: run });
  switch (cause.fix) {
    // With the paced weeks on, the renewal section is the one place for this.
    case 'update': return B.pace?.enabled ? null : button('Update it', () => ctx.act({ type: 'startProject', kind: 'update', productId: p.id }));
    case 'order': return button('Order copies', () => ctx.open('reports', { tab: 'inventory' }));
    case 'patch': return button('See the patch', () => ctx.open('reports', { tab: 'inventory' }));
    case 'migrate': return button('Plan the move', () => ctx.open('models'));
    default: return null;
  }
}

export function createProductPage(ctx) {
  let page = null;
  // The page is a box over the drawer, so it goes before a panel it leads to opens.
  const leave = (id, arg) => { page?.close(); ctx.open(id, arg); };

  // With nobody to send, the way on is to hire, and the page says what that would leave in the bank.
  function nobody(s, job) {
    const line = runwayLine({ job });
    line.update(s);
    return [h('p', { text: 'Nobody here can take this on.' }), line.el,
      h('button.btn', { type: 'button', text: 'See who you can hire', onclick: () => leave('staff', { tab: 'hire', job }) })];
  }

  // A row for each person who could be sent, or the way to hire when there is nobody.
  function helperRows(s, cause, redraw) {
    const job = CAUSE_JOBS[cause.key];
    const people = cause.helpers.map((x) => ({ x, p: s.staff.find((q) => q.id === x.staffId) })).filter((r) => r.p)
      .sort((a, b) => a.p.name.localeCompare(b.p.name));
    return people.length ? people.map(({ x, p }) => h('div.hud-helper', { dataset: { staff: p.id } },
      portrait(p, 40),
      h('div.hud-who', null, h('b', { text: p.name }), h('span', { text: `${roleName(p.role)}, ${helperCost(s, x)}` })),
      h('button.btn.go', { type: 'button', text: 'Send',onclick: () => { if (ctx.act({ type: 'assign', staffId: p.id, assignment: { type: job, targetId: null } }).ok) redraw(); } })))
      : nobody(s, job);
  }

  function helpers(s, cause, redraw) {
    return h('section.hud-helpers', null,
      h('div.hud-sechead', null, h('b', { text: `Who could help with ${CAUSE_JOBS[cause.key]}` }), cause.helpers.length ? h('span', { text: 'in name order' }) : null),
      ...helperRows(s, cause, redraw));
  }

  const hireSupport = () => h('button.btn', { type: 'button', text: 'See who you can hire', onclick: () => leave('staff', { tab: 'hire', job: 'support' }) });

  // `chosen` holds the causes whose helpers the player has asked for while the product is out.
  function body(s, p, causes, chosen, redraw) {
    const down = brokenTime(s, p).words;
    const net = B.pace?.enabled && !p.boxed ? Math.round(averageNet(s, p)) : customerChange(s, p.id).net;
    const o = s.outage?.productId === p.id ? s.outage : null;
    // The strip above says what an outage is doing, so its own row would repeat it.
    const rest = o ? causes.filter((c) => c.key !== 'outage') : causes;
    const fit = fitCard(p, s);
    // With the paced weeks on, short support is answered by hiring or not at all: moving people to it didn't help.
    const support = B.pace?.enabled ? rest.find((c) => CAUSE_JOBS[c.key] === 'support') : null;
    const staffed = rest.filter((c) => CAUSE_JOBS[c.key] && c.fix === 'staff' && c !== support);
    const paced = !!B.pace?.enabled;
    const form = paced ? shownLosing(s, p) : null;
    const repair = paced ? repairLine(s, p, form) : '';
    // An average loss too small to round to one a week is still not holding steady.
    const slight = paced && !p.boxed && net === 0 && averageNet(s, p) < 0 ? monthLoss(s, p) : null;
    // With the paced weeks on, what answers a cause stands in its own row. An outage keeps help for the rest shut.
    const inRow = paced && !o;
    const remedy = (c) => {
      if (c === support) return supportAdvice(s)?.hire ? [hireSupport()] : [];
      return inRow && staffed.includes(c) ? helperRows(s, c, redraw) : [];
    };
    // During an outage the helpers for another cause stay shut until asked for, so the outage is what reads.
    const choose = (c) => h('button.btn', { type: 'button', text: 'Choose who', 'aria-expanded': String(chosen.has(c.key)),
      onclick: () => { if (!chosen.delete(c.key)) chosen.add(c.key); redraw(); } });
    // With the paced weeks on, an aged product's row gives what a new version would bring, the one figure the
    // page shows for it, in place of what its age costs.
    const gain = paced && rest.some((c) => c.key === 'age') ? renewalPreview(s, p.id)?.gain : 0;
    const newer = (c) => c.key === 'age' && gain > 0;
    const money = (c) => {
      if (newer(c)) return h('span.hud-above', { text: `a new version brings about ${fmtMoney(gain)} a month` });
      const cost = causeCost(p, c);
      return cost ? h('span.hud-cost', { text: cost }) : null;
    };
    const list = !o || rest.length ? h('section.hud-causes', null,
      h('div.hud-sechead', null, h('b', { text: o ? 'What else is costing it' : 'What is costing it' }), rest.length ? h('span', { text: 'biggest first' }) : null),
      ...(rest.length ? rest.flatMap((c) => {
        const answer = remedy(c);
        return [h(`div.hud-cause${c.urgent ? '.hud-urgent' : ''}${answer.length ? '.hud-answered' : ''}`, { dataset: { cause: c.key } },
          h('div.hud-who', null, h('b', { text: c.label }), h('span', { text: paced && c.key === 'age' ? 'A new version makes it feel newer' : c.detail }),
            money(c),
            paced && c.fix === 'update' && c.key !== 'age' ? h('span.hud-above', { text: 'A new version helps' }) : null,
            !paced && !o && c.fix === 'staff' && c.helpers.length ? h('span.hud-above', { text: 'The people above can help' }) : null),
          o && staffed.includes(c) ? choose(c) : fixButton({ act: ctx.act, open: leave }, p, c),
          ...answer),
        o && staffed.includes(c) && chosen.has(c.key) ? helpers(s, c, redraw) : null];
      })
        : [h('p', { text: 'Nothing is costing it customers right now.' })]),
      rest.filter((c) => c.cost && !newer(c)).length > 1 ?h('p.hud-overlap', { text: 'These overlap, so don\'t add them up.' }) : null) : null;
    return [
      ...(o ? [...outage(ctx, s, p, o), week(s, p), list] : [
        h('div.hud-pstate', null,
          // A fast loss is told once, in the line under this one, with what it costs.
          h('span', null, `${p.boxed ? 'Copies out' : 'Customers'}: ${num(p.boxed?.installed ?? p.customers)}${form === 'fast' ? '' : ', '}`,
            form === 'fast' ? null : h(`span.hud-trend${net < 0 || slight ? trendLook(form) : ''}`,
              { text: slight ? `losing about ${num(slight.customers)} a month` : trend(net) })),
          h('span', { text: down[0].toUpperCase() + down.slice(1) })),
        repair ? h('p.yp-calm', { text: repair }) : null,
        form === 'fast' ? h('p.yp-fast', { text: `↓ ${losingLine(s, p, form)}` }) : null,
        form === 'alarm' ? h('p.bad-t', { text: losingLine(s, p, form) }) : null,
        // How its people take it sits right under what it brings in. With that card up, the four stats wait
        // under the causes, which are what the player has to act on.
        week(s, p), fit ?? releaseBlock(p, s), ...(paced ? [] : staffed.map((c) => helpers(s, c, redraw))), list, fit ? releaseBlock(p, s) : null]).filter(Boolean),
      // An update's stats carry the reason with its score.
      p.scoreReason && !p.release?.before ? h('p.scorereason', { text: `v${p.version} scored ${p.score.toFixed(1)}. ${p.scoreReason.text}.` }) : null,
      o ? fit : null,
      o ? releaseBlock(p, s) : null,
      ownerLine(s, p),
      renewalSection(s, p),
      actions(ctx, s, p, leave),
      h('button.btn.hud-pmore',{ type: 'button', text: 'More about this product', onclick: () => leave('reports', { productId: p.id }) }),
    ].filter(Boolean);
  }

  function draw(s, force = false) {
    const p = s.products.find((x) => x.id === page.id);
    if (!p || p.killed) return page.close();
    const causes = productCauses(s, p.id);
    const sig = JSON.stringify([causes, s.outage, customerChange(s, p.id).net, p.customers, p.boxed?.installed, brokenTime(s, p).words, causes.flatMap((c) => c.helpers.map((x) => helperCost(s, x))),
      causes.map((c) => (c.fix === 'staff' && !c.helpers.length ? runwayAfterHire(s, { job: CAUSE_JOBS[c.key] }) : null)),
      p.version, p.scoreReason?.text, p.ownerId, campaignNow(s, p), brandHeld(s, p),
      [p.audienceFit?.brought?.hype, p.audienceFit?.brought?.brand].map((n) => Math.round(n ?? 0)),
      Object.values(productMoney(s, p)).map(weekMoney), productTrend(s, p).word,
      s.projects.some((j) => j.kind === 'update' && j.productId === p.id), s.unlocks?.marketing,
      renewalSection(s, p)?.textContent,
      B.pace?.enabled ? [shownLosing(s, p), averageNet(s, p), supportAdvice(s), repairLine(s, p, shownLosing(s, p))] : null,
      // What each responder's row says moves with their job, which the outage itself does not record.
      (s.outage?.responderIds ?? []).map((id) => { const q = s.staff.find((x) => x.id === id); return q ? `${q.mood}${held(s, q)}` : ''; })]);
    if (!force && sig === page.sig) return;
    page.sig = sig;
    page.el.replaceChildren(...body(s, p, causes, page.chosen, () => draw(ctx.getState(), true)));
  }

  return {
    open(productId) {
      const s = ctx.getState();
      const p = s.products.find((x) => x.id === productId);
      if (!p || p.killed) return;
      const el = h('div.hud-product');
      const mine = { id: p.id, el, sig: '', chosen: new Set(), close: () => {} };
      mine.close = ctx.openModal({ title: p.name, iconName: 'product', body: el, cls: 'product-page',
        onClose: () => { if (page === mine) page = null; }, back: () => ctx.open('build') });
      page = mine;
      draw(s, true);
    },
    openId: () => page?.id ?? null,
    // Keeps an open page current while the game runs.
    update(s) { if (page) draw(s); },
  };
}
