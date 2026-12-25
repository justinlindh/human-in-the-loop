import { h, setText, setHidden, fmtMoney, fmtNum, setClass, calendarDate } from '../dom.js';
import { officeLogOf, officeLogList, officeLogTitle } from './officeLog.js';
import { calendarWeek } from '../../sim/util.js';
import { ERA_STARTS } from '../../data/era-modes.js';
import { categoryName, productSubtitle, CATEGORY, ANGLE } from '../content.js';
import { liveView, tabs, stars, ideaBy, confirmButton } from '../widgets.js';
import { icon } from '../icons.js';
import { pressOutlet } from '../press.js';
import { lineChart, stackedChart, sample } from '../charts.js';
import { wrapperRisk } from './marketing.js';
import { hypeJab } from '../../sim/marketing.js';
import { retireOptions, retireBanner, ipoRows, ipoChecklist } from '../retire.js';
import { retireOptions as simOptions } from '../../sim/endgame.js';
import * as sim from '../../sim/index.js';
import { B } from '../../sim/balance.js';
import { PURPOSE_INFO } from '../../data/purpose.js';
import { deskCapacity } from '../../sim/office.js';
import { brokenTime } from '../../sim/products.js';
import { ownerLine } from './yourProducts.js';
import { debtReadout, fmtRate } from '../debtFlow.js';
import { inventoryView, hasInventory } from './inventory.js';
import { stockLine } from './boxedOrder.js';
import { createWire } from '../hud/beads.js';
import { createAmbitionReport } from '../ambition/report.js';
import { pickedStatus, reportModel } from '../ambition/model.js';

const money = (v) => fmtMoney(v);
const num = (v) => fmtNum(v);

function chartCard(title, legend, canvas, extra) {
  return h('div.card.chartcard', null,
    h('div.row', null, h('b', { text: title }), h('span.spacer'),
      ...legend.map((l) => h('span.legend', null, h('i', { style: { background: l.color } }), l.label))),
    canvas, extra ?? null);
}

// Where last week's messy code came from, under the company chart.
function debtLine(s) {
  const r = debtReadout(s);
  if (r.empty) return null;
  const text = r.held ? `${r.held}. ${r.sources}.` : `${r.sources}. In all ${fmtRate(r.net)}.`;
  return h('div.small.debtline', null, icon('debt', { size: 14 }), h('b', { text: ' Messy code last week: ' }), text);
}

// How new a product still feels, by the novelty it has lost since its release.
export function freshness(p) {
  const lost = Math.max(p.novelty, p.releaseFreshness ?? 0) - p.novelty;
  const step = p.novelty <= 0 || lost >= 2 ? 2 : lost >= 1 ? 1 : 0;
  return { words: ['Feels new', 'Getting old', 'Feels old'][step], old: step > 0 };
}

// What would stop a product that is often broken from breaking.
export function brokenFix(s, p) {
  if (p.boxed) return 'Mail a patch.';
  if (s.ops?.maintenanceShortfall > 0) return 'It needs maintenance.';
  if (p.migrationDueWeek != null && p.migrationDueWeek <= s.week) return 'It needs its migration.';
  return 'It\'s getting better.';
}

function scoreClass(v) {
  return v >= 8 ? 'great' : v >= 6 ? 'ok' : v >= 4 ? 'meh' : 'bad';
}

export function reportsPanel(ctx, arg) {
  // A productId opens the Products tab (an advisor option pointing at one product).
  let tab = arg?.tab === 'inventory' ? 'inventory' : arg?.productId ? 'products' : 'overview';
  const t = tabs([
    { id: 'overview', icon: 'chart', label: 'Money' },
    { id: 'people', icon: 'team', label: 'People' },
    { id: 'products', icon: 'product', label: 'Products' },
    { id: 'inventory', icon: 'item.retail_shelf', label: 'Inventory' },
    { id: 'combos', icon: 'star', label: 'Combos' },
    { id: 'acquire', icon: 'money', label: 'Acquisitions' },
  ], tab, (id) => { tab = id; logOpen = false; t.set(id); render(); syncLog(ctx.getState()); });
  // Acquisitions appear once the sim offers companies for sale.
  t.setHidden('acquire', !Array.isArray(ctx.getState().market?.forSale));
  t.setHidden('inventory', !hasInventory(ctx.getState()));
  const host = h('div');
  const bannerHost = h('div');
  const ipoHost = h('div');
  const logHost = h('div');
  const ambHost = h('div');
  const root = h('div', null, ambHost, bannerHost, ipoHost, logHost, host);
  let ambReport = null, ambSig = '';
  const syncAmbition = (s) => {
    const status = pickedStatus(s);
    const model = status && reportModel(s, status, simOptions(s).ambition);
    const sig = model ? JSON.stringify(model) : '';
    if (sig === ambSig) return;
    ambSig = sig;
    if (!model) { ambReport = null; ambHost.replaceChildren(); return; }
    if (!ambReport) {
      ambReport = createAmbitionReport({
        onChange: (id) => { ctx.act({ type: 'changeAmbition', id }); },
        onRetire: () => { ctx.act({ type: 'retire', via: 'ambition' }); },
      });
      ambHost.replaceChildren(ambReport.el);
    }
    ambReport.set(model);
  };
  // The office's log opens over the Money report, from a row at its top once there is something in it.
  let logOpen = false, logSig = null;
  // Cards above the log can fill a small screen, so opening or closing it brings the log into view.
  const showLog = (open) => { logOpen = open; syncLog(ctx.getState()); logHost.scrollIntoView?.({ block: 'start' }); };
  const syncLog = (s) => {
    const log = officeLogOf(s);
    const open = logOpen && tab === 'overview' && log.length > 0;
    const sig = tab === 'overview' ? `${open}|${log.length}|${log.at(-1)?.id}` : '';
    if (sig === logSig) return;
    logSig = sig;
    setHidden(host, open);
    if (tab !== 'overview' || !log.length) logHost.replaceChildren();
    else if (open) logHost.replaceChildren(h('div.olog-head', null,
      h('button.btn.small.olog-back', { type: 'button', onclick: () => showLog(false) }, '‹ Back to Money'),
      h('b', { text: 'What the office decided' })), officeLogList(ctx, s));
    else logHost.replaceChildren(h('button.btn.olog-open', { type: 'button', onclick: () => showLog(true) },
      h('span', { text: officeLogTitle(log.length) }), h('span', { text: '›' })));
  };
  let retireSig = null;
  let ipoList = null;
  // From the year retiring opens until the IPO is open, what it still needs.
  const syncIpo = (s, o) => {
    const want = s.week >= B.retireFromWeek && !o.ipo?.ok;
    if (!want) { ipoList = null; ipoHost.replaceChildren(); return; }
    if (!ipoList) { ipoList = ipoChecklist(s); ipoHost.replaceChildren(h('div.card.ipocard', null, ipoList.el)); }
    else ipoList.set(ipoRows(s));
  };
  const syncBanner = (s) => {
    const o = retireOptions(s);
    syncIpo(s, o);
    syncAmbition(s);
    const r = s.rival;
    const sig = `${s.flags?.dotcom?.phase}|${o.ipo?.ok}|${o.acquired?.ok}|${o.acquired?.by}|${s.flags?.anniversaryScore}|${r ? `${r.status}${Math.round((r.strength ?? 0) / 5)}` : ''}|${s.purpose ? `${s.purpose.mission}${Math.round(s.purpose.value ?? 0)}${s.purpose.tests?.length}` : ''}`;
    if (sig === retireSig) return;
    retireSig = sig;
    const anniv = s.flags?.anniversaryScore;
    bannerHost.replaceChildren(...[
      s.founding?.startEra ? h('div.card.small', { text: `${ERA_STARTS[s.founding.startEra]?.name ?? s.founding.startEra} start · era score x${s.founding.eraScoreMult}` }) : null,
      s.founding?.startMode === 'takeover' ? h('div.card.small', { text: `${ERA_STARTS[s.founding.takeoverEra]?.name ?? s.founding.takeoverEra} takeover at company week ${s.founding.takeoverWeek} · ${s.founding.takeoverBot} predecessor · score x${s.founding.eraScoreMult}` }) : null,
      s.flags?.dotcom ? h('div.card.small', { text: `Dot-com chapter: ${s.flags.dotcom.phase}. ${s.flags.dotcom.recovered ? 'Normal demand has resumed.' : 'Ship during the boom and keep runway for the bust. Recovery preserves your company for the next chapter.'}` }) : null,
      Number.isFinite(anniv) ? h('div.card.annivcard', null, icon('award', { size: 22 }), h('b', { text: 'Anniversary score' }), h('b.num.big', { text: fmtNum(anniv) }), h('span.small.muted', { text: s.founding?.earlyChapters?.length ? 'Locked in at the career checkpoint. You kept going.' : 'Locked in at 20 years. You kept going.' })) : null,
      purposeCard(s),
      rivalCard(s),
      retireBanner(ctx, s)].filter(Boolean));
  };

  const chartW = () => {
    const body = host.closest('.panel-body');
    const w = (body?.clientWidth ?? 900) - 32;
    // The drawer stacks the charts, so each takes the whole width.
    return Math.max(260, w - 24);
  };
  const chartH = () => Math.round(chartW() * 0.36);

  const overview = liveView(
    (s) => `${s.history.length}|${s.history[s.history.length - 1]?.week}`,
    (s) => {
      const hist = sample(s.history);
      const weeks = hist.map((x) => calendarWeek(s, x.week));
      const W = chartW(), H = chartH();
      const last = s.history[s.history.length - 1] ?? {};
      return h('div.charts', null,
        chartCard('Monthly income',[{ label: money(last.mrr ?? 0), color: '#34c38f' }],
          lineChart({ weeks, w: W, h: H, fmt: money, series: [{ color: '#34c38f', values: hist.map((x) => x.mrr) }] })),
        chartCard('Customers', [{ label: num(last.customers ?? 0), color: '#4f8cff' }],
          lineChart({ weeks, w: W, h: H, fmt: num, series: [{ color: '#4f8cff', values: hist.map((x) => x.customers) }] })),
        chartCard('Cash', [{ label: money(last.cash ?? 0), color: '#ffb020' }],
          lineChart({ weeks, w: W, h: H, fmt: money, series: [{ color: '#e8930c', values: hist.map((x) => x.cash) }] })),
        chartCard('How the company is doing', [{ label: 'Brand', color: '#9b6bff' }, { label: 'Know-how', color: '#3fb6b0' }, { label: 'Messy code', color: '#e5484d' }],
          lineChart({ weeks, w: W, h: H, max: 100, fill: false, series: [
            { color: '#9b6bff', values: hist.map((x) => x.brand) },
            { color: '#3fb6b0', values: hist.map((x) => x.ik) },
            { color: '#e5484d', values: hist.map((x) => x.debt) },
          ] }), debtLine(s)));
    });

  const people = liveView(
    (s) => `${s.history.length}|${s.history[s.history.length - 1]?.week}|${s.staff.length}`,
    (s) => {
      const hist = sample(s.history);
      const weeks = hist.map((x) => calendarWeek(s, x.week));
      const W = chartW(), H = chartH();
      const st = s.stats ?? {};
      const last = s.history[s.history.length - 1] ?? {};
      const juniors = s.staff.filter((p) => p.seniority === 'junior').length;
      const seniors = s.staff.filter((p) => p.seniority === 'senior').length;
      const warn = juniors === 0 && s.staff.length > 3
        ? h('div.riskline.show', null, icon('warn'), ' No juniors on staff. Nobody is learning the job, so nobody will replace your seniors.')
        : null;
      return [
        warn,
        h('div.charts', null,
          chartCard('Staff pipeline', [{ label: 'Juniors', color: '#8ec5ff' }, { label: 'Mids', color: '#b89bff' }, { label: 'Seniors', color: '#ffc861' }],
            stackedChart({ weeks, w: W, h: H, series: [
              { color: '#8ec5ff', values: hist.map((x) => x.juniors) },
              { color: '#b89bff', values: hist.map((x) => x.mids) },
              { color: '#ffc861', values: hist.map((x) => x.seniors) },
            ] })),
          chartCard('Average meaning', [{ label: `${Math.round(last.avgMeaning ?? 0)}`, color: '#34c38f' }],
            lineChart({ weeks, w: W, h: H, max: 100, series: [{ color: '#34c38f', values: hist.map((x) => x.avgMeaning) }] })),
          chartCard('Incidents (total)', [{ label: `${st.incidents ?? 0}`, color: '#e5484d' }],
            lineChart({ weeks, w: W, h: H, series: [{ color: '#e5484d', values: hist.map((x) => x.incidents) }] })),
          h('div.card.chartcard.statgrid', null,
            h('b', { text: 'Career so far' }),
            ...[
              ['Hires', st.hires], ['Juniors hired', st.juniorsHired], ['Resignations', st.resignations],
              ['Launches', st.launches], ['Awards', st.awards], ['Incidents caught', `${st.caught ?? 0}/${st.incidents ?? 0}`],
              ['Attacks that got through', st.breaches], ['Best monthly income', money(st.peakMrr ?? 0)], ['Seniors now', seniors],
            ].map(([k, v]) => h('div.kv', null, h('span', { text: k }), h('b.num', { text: String(v ?? 0) }))))),
      ];
    });

  const products = liveView(
    (s) => [s.products.map((p) => `${p.id}${p.killed}${p.version}${p.ownerId}${p.migrationDueWeek}`).join(), s.staff.map((p) => p.id).join(),
      s.projects.filter((j) => j.kind === 'update').map((j) => j.productId).join()].join('|'),
    (s, bind) => {
      const live = s.products.filter((p) => !p.killed);
      const dead = s.products.filter((p) => p.killed);
      if (!live.length && !dead.length) return h('div.empty', { text: 'No products yet. Ship something from Build!' });
      const updating = new Set(s.projects.filter((j) => j.kind === 'update').map((j) => j.productId));
      const cards = live.map((p) => {
        const cust = h('b.num'); const mrr = h('b.num');
        const novW = createWire('debt'); const hypeW = createWire('fame');
        novW.tint('#ffb020'); hypeW.tint('#ff7eb6');
        const novV = h('span.num.small'); const hypeV = h('span.num.small');
        const broken = h('span.num.small'); const brokenNote = h('div.small.brokennote'); const newer = h('div.small.muted', { text: 'An update makes it feel newer.' });
        const stock = p.boxed ? h('div.stockline.num') : null;
        const copiedTag = p.copied ? h('span.pill.warn', { title: 'An incumbent copied your features; it feels half as new' }, 'Copied by incumbent') : null;
        // Says on the card what a copy cost, for as long as an update would help.
        const copiedNote = p.copied ? h('div.small.warn-t.copiednote', { text: `The biggest rival in ${categoryName(p.category)} copied it: it lost half its new ideas, and they got stronger. An update wins some ideas back.` }) : null;
        bind((st) => {
          const cur = st.products.find((x) => x.id === p.id);
          if (!cur) return;
          if (stock) { const sl = stockLine(cur); setText(stock, sl.text); setClass(stock, `stockline num${sl.warn ? ' soldout' : ''}`); }
          setText(cust, num(cur.boxed?.installed ?? cur.customers)); setText(mrr, money(cur.mrr));
          const step = { jump: (ctx.controls?.getSpeed?.() ?? 1) >= 4 };
          const feel = freshness(cur);
          novW.set(cur.novelty * 10, step); setText(novV, feel.words);
          newer.style.display = feel.old ? '' : 'none';
          if (copiedNote) { copiedNote.style.display = feel.old ? '' : 'none'; copiedTag.style.display = feel.old ? 'none' : ''; if (feel.old) newer.style.display = 'none'; }
          hypeW.set(cur.hype, step); setText(hypeV, Math.round(cur.hype));
          const down = st.outage?.productId === cur.id;
          const bt = brokenTime(st, cur);
          setText(broken, down ? 'Down right now' : bt.often);
          setClass(broken, `num small ${down || bt.days >= 2 ? 'bad-t' : bt.days ? 'warn-t' : 'muted'}`);
          const note = !down && bt.days ? `Customers are leaving. ${brokenFix(st, cur)}` : '';
          setText(brokenNote, note);
          brokenNote.style.display = note ? '' : 'none';
        });
        const risk = wrapperRisk(p);
        const tags = h('div.row.wrap.ptags', null,
          p.wrapperHit || risk === 'hit' ? h('span.pill.bad', null, icon('wrapper', { size: 12 }), ` "${hypeJab(p).replace(/^./, (ch) => ch.toUpperCase())}"`) : null,
          copiedTag,
          p.migrationDueWeek != null ? h('span.pill.warn', null, icon('migrate', { size: 12 }), ` Migrate by ${p.migrationDueWeek <= s.week ? 'NOW' : `${p.migrationDueWeek - s.week}w`}`) : null,
          s.outage?.productId === p.id ? h('span.pill.bad', null, icon('tray.outage', { size: 12 }), ' DOWN') : null,
        );
        return h('div.card.prodcard', { dataset: { product: p.id } },
          h('div.row', null,
            h(`div.score.${scoreClass(p.score)}`, { title: 'Review average' }, p.score.toFixed(1)),
            h('div', { style: { minWidth: 0 } }, h('b.pname', { text: `${p.name} v${p.version}` }),
              h('div.small.muted', { text: productSubtitle(p) }))),
          p.scoreReason ? h('div.small.scorereason', { text: p.scoreReason.text }) : null,
          h('div.reviews', null, ...(p.reviews ?? []).slice(0, 4).map((r) => h('div.review', { title: r.quote },
            pressOutlet(r.outlet, { compact: true }), h(`b.num.${scoreClass(r.score)}`, { text: String(r.score) }), h('span.quote', { text: `"${r.quote}"` })))),
          h('div.pnums', null,
            h('div', null, h('span.small.muted', { text: p.boxed ? 'Installed copies' : 'Customers' }), cust),
            h('div', null, h('span.small.muted', { text: p.boxed ? 'Monthly service income' : 'Monthly income' }), mrr),
            h('div', null, h('span.small.muted', { text: p.boxed ? 'Crashes' : 'Broken' }), broken)),
          brokenNote,
          copiedNote,
          stock,
          h('div.pbars', null,
            h('div.pstat', null, h('span.skname', null, icon('stat.novelty', { size: 13 }), ' New ideas'), novW.el, novV),
            h('div.pstat', null, h('span', { text: 'Hype' }), hypeW.el, hypeV)),
          newer,
          tags,
          p.boxed ? h('button.btn.inventory-link', { onclick: () => { tab = 'inventory'; t.set(tab); render(); } }, 'Inventory: order batches and mail patches') : null,
          h('div.row.pacts', null,
            ownerLine(s, p), h('span.spacer'),
            h('button.btn.small.newonly.whatshurts', { type: 'button', onclick: () => ctx.productPage?.open(p.id) }, 'What is costing it'),
            !s.unlocks || s.unlocks.marketing != null ? h('button.btn.small.promote.newonly', { type: 'button', onclick: () => ctx.open('marketing', { productId: p.id }) }, 'Promote') : null,
            updating.has(p.id) ? h('span.pill.good', { text: 'Updating...' })
              : h('button.btn.small.blue', { onclick: () => { if (ctx.act({ type: 'startProject', kind: 'update', productId: p.id }).ok) ctx.sfx('confirm'); } }, icon('update', { size: 12 }), ' Update'),
            confirmButton('Kill', 'Really kill?', 'small.danger', () => ctx.act({ type: 'killProduct', productId: p.id }))));
      });
      return [
        h('div.prodgrid', null, ...cards),
        dead.length ? h('div.small.muted', { style: { marginTop: '0.8em' }, text: `Sunset: ${dead.map((p) => p.name).join(', ')}` }) : null,
      ];
    });

  const combos = liveView(
    (s) => `${Object.keys(s.discoveredCombos ?? {}).join()}|${Object.keys(s.comboIdeas ?? {}).join()}`,
    (s) => {
      const rows = Object.entries(s.discoveredCombos ?? {}).map(([k, fit]) => {
        const [cat, ang] = k.split(':');
        return { cat, ang, fit };
      }).sort((a, b) => b.fit - a.fit);
      if (!rows.length) return h('div.empty', { text: 'Launch products to learn which category and AI angle combos customers love.' });
      return h('table.combos', null,
        h('thead', null, h('tr', null, ...['Category', 'AI angle', 'Fit', '', ''].map((x) => h('th', { text: x })))),
        h('tbody', null, ...rows.map((r) => h('tr', null,
          h('td', null, icon(`cat.${r.cat}`, { size: 26 }), ` ${CATEGORY[r.cat]?.name ?? r.cat}`),
          h('td', { text: ANGLE[r.ang]?.name ?? r.ang }),
          h('td', null, stars(r.fit)),
          h('td.num', { text: `${r.fit.toFixed(2)}x` }),
          h('td.small', { text: ideaBy(s, `${r.cat}:${r.ang}`) ?? '' })))));
    });

  const acquire = liveView(
    (s) => `${offersOpen(s).map((c) => c.id).join()}|${Math.floor(s.cash / 50000)}|${s.staff.length}|${s.week}`,
    (s, bind) => acquisitionsView(ctx, s, bind));

  const inventory = inventoryView(ctx);
  const views = { overview, people, products, combos, acquire, inventory };
  function render() {
    host.replaceChildren(views[tab].el);
    views[tab].update(ctx.getState(), true);
  }
  // Charts need the panel's width, so the first render waits until the panel is in the DOM.
  requestAnimationFrame(() => {
    render();
    // Opened for one product, the panel starts at its card.
    if (arg?.productId) [...host.querySelectorAll('[data-product]')].find((el) => el.dataset.product === String(arg.productId))?.scrollIntoView?.({ block: 'start' });
  });
  let resizeTimer = 0;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); };
  addEventListener('resize', onResize);
  syncBanner(ctx.getState());
  syncLog(ctx.getState());
  return {
    el: root,
    tabs: t.el,
    destroy() { removeEventListener('resize', onResize); clearTimeout(resizeTimer); },
    update(s) {
      t.setHidden('inventory', !hasInventory(s));
      t.setLabel('products', `Products (${s.products.filter((p) => !p.killed).length})`);
      const sale = s.market?.forSale;
      t.setHidden('acquire', !Array.isArray(sale));
      if (Array.isArray(sale)) t.setLabel('acquire', `Acquisitions (${offersOpen(s).length})`);
      syncBanner(s);
      syncLog(s);
      if (host.firstChild) views[tab].update(s);
    },
  };
}


const RIVAL_STATUS = { rising: ['Rising', 'warn'], stalled: ['Stalled', ''], acquired: ['Acquired', 'good'], dead: ['Shut down', 'good'], merged: ['Merged', ''] };

// The rival company: who, where, how strong, and how it ended.
function rivalCard(s) {
  const r = s.rival;
  if (!r) return null;
  const [label, tone] = RIVAL_STATUS[r.status] ?? [r.status, ''];
  const fill = h('i', { style: { width: `${Math.max(0, Math.min(100, r.strength ?? 0))}%`, background: 'var(--ink-soft)' } });
  return h('div.card.rivalcard', null,
    h('span.rlogo', { style: { background: r.logoColor ?? '' }, text: (r.name || '?').slice(0, 1).toUpperCase() }),
    h('div', { style: { minWidth: 0, flex: 1 } },
      h('div.row', null, h('b', { text: r.name }), h('span.small.muted', { text: ` Your rival, run by ${r.founderName ?? 'someone you used to know'}` })),
      h('div.row', null, h('span.small', { text: `${categoryName(r.categoryId)} · strength` }), h('div.bar', { style: { flex: 1, maxWidth: '12em' } }, fill), h('b.num.small', { text: String(Math.round(r.strength ?? 0)) }))),
    h(`span.pill${tone ? `.${tone}` : ''}`, { text: label }));
}

// The company's mission and how well it is holding up.
function purposeCard(s) {
  const pu = s.purpose;
  if (!pu) return null;
  const v = Math.max(0, Math.min(100, pu.value ?? 0));
  const tests = (pu.tests ?? []).slice(-3).reverse();
  return h('div.card.purposecard', null,
    h('div.row', null, icon('idea', { size: 20 }), h('b', { text: 'Purpose' }), h('span.small.muted', { text: pu.mission ? ` "${PURPOSE_INFO.missions[pu.mission]?.name ?? pu.mission}"` : ' No mission yet' }), h('span.spacer'),
      h('div.bar', { style: { width: '10em' } }, h('i', { style: { width: `${v}%`, background: 'var(--purple)' } })), h('b.num', { text: String(Math.round(v)) })),
    h('div.small.muted', { text: PURPOSE_INFO.affects }),
    tests.length ? h('div.ptests', null, ...tests.map((t) => h('div.ptest', null,
      h(`span.num.${(t.delta ?? 0) >= 0 ? 'good-t' : 'bad-t'}`, { text: `${(t.delta ?? 0) >= 0 ? '+' : ''}${Math.round(t.delta ?? 0)}` }),
      h('span', { text: t.text ?? '' }), h('span.small.muted', { text: Number.isFinite(t.week) ? `${calendarDate(s, t.week).year} Q${calendarDate(s, t.week).quarter}` : '' })))) : null);
}

// Offers the sim will still honor; one in its last week is already closed.
export const offersOpen = (s) => (s.market?.forSale ?? []).filter((c) => (c.expiresWeek ?? Infinity) > s.week);

// Companies for sale: buy one to take on its product, its customers and its people. Big money, so
// Acquire takes two taps; the sim's refusal reason shows as a toast.
function acquisitionsView(ctx, s, bind) {
  const sale = offersOpen(s);
  if (!sale.length) return h('div.empty', { text: 'No companies are for sale right now. Offers come and go.' });
  return h('div.acqlist', null, ...sale.map((c) => {
    const left = Math.max(0, (c.expiresWeek ?? s.week) - s.week);
    const acq = confirmButton(`Acquire · ${money(c.price)}`, `Spend ${money(c.price)}?`, 'go.acqbtn', () => {
      if (ctx.act({ type: 'acquire', targetId: c.id }).ok) ctx.sfx('confirm');
    });
    const why = h('span.why.small');
    const revenue = h('b.num');
    const back = h('b.num');
    bind((st) => {
      // What it would really bring in here, at the joint size; the listed figure without the sim's function.
      const income = sim.forSaleIncome?.(st, c.id) ?? c.arr;
      setText(revenue, money(income));
      setText(back, income > 0 ? `${(c.price / income).toFixed(1)} yr` : '-');
      const need = c.staff ?? 0;
      const free = Math.max(0, deskCapacity(st) - st.staff.length);
      const r = st.cash < c.price ? 'Not enough cash' : free < need ? `Needs ${need} free desk${need === 1 ? '' : 's'} (${free} free)` : '';
      acq.disabled = !!r;
      setText(why, r);
    });
    return h('div.card.acq', null,
      h('div.row', null, h('span.iico', null, icon(`cat.${c.categoryId}`, { size: 34 })),
        h('div', { style: { minWidth: 0, flex: 1 } }, h('b.aname', { text: c.name }), h('div.small.muted', { text: categoryName(c.categoryId) })),
        h('span', { class: left <= 4 ? 'pill expiring' : 'pill', title: 'The offer ends then' }, icon('hourglass', { size: 12 }), ` ${left} wk left`)),
      h('div.row.wrap.acqstats', null,
        h('div.acqstat', null, h('span.small.muted', { text: 'Revenue a year' }), revenue),
        h('div.acqstat', null, h('span.small.muted', { text: 'Price' }), h('b.num', { text: money(c.price) })),
        h('div.acqstat', null, h('span.small.muted', { text: 'People joining' }), h('b.num', { text: String(c.staff ?? 0) })),
        h('div.acqstat', null, h('span.small.muted', { text: 'Pays back in' }), back)),
      h('div.row', null, h('span.small.muted', { text: `Each person needs a free desk.` }), h('span.spacer'), why, acq));
  }));
}
