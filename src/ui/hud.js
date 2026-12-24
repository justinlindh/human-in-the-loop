import { pnow } from './pclock.js';
import { phoneLayout } from './media.js';
import { fitTopbar } from './topbarFit.js';
import { sparkValues, sparkTone, sparkSig, drawCashSpark } from './cashSpark.js';
import { progressBar, goalsDoneText } from './goalProgress.js';
import { setTip } from './tooltip.js';
import { h, setText, setWidth, toggleClass, setClass, fmtMoney, fmtNum, calendarDate, clear } from './dom.js';
import { MODIFIER_KEYS } from '../data/modifiers.js';
import { B, trendName, trendText, trendEffects, trendPct, capacityOf } from './content.js';
import { icon } from './icons.js';
import { wire, setSwitch } from './switch.js';
import { debtReadout, fmtRate } from './debtFlow.js';
import { projectLabel } from './panels/common.js';
import { orderGoals } from './goalOrder.js';
import { GOALS, ERA, incidentLabel } from './v2content.js';
import { weeklyCosts, weeklyRevenue } from '../sim/economy.js';
import { needsSignals } from '../sim/needs.js';
import { clockHeld } from '../sim/clock.js';
import { outageHeadline } from '../sim/incidents.js';
import { orderRow } from './panels/boxedOrder.js';
import { needList, goNeed } from './needs.js';
import { boxRevenue } from '../sim/boxed.js';
import { createMeter } from './next/beads.js';
import { goalText } from '../sim/goals.js';
import { EVENTS } from '../data/events.js';
import { effectBlurb } from './effectInfo.js';

export const liveProducts = (s) => s.products.filter((p) => !p.killed);
export const totalMrr = (s) => liveProducts(s).reduce((a, p) => a + (Number.isFinite(p.mrr) ? p.mrr : 0), 0);
export const totalCustomers = (s) => liveProducts(s).reduce((a, p) => a + (Number.isFinite(p.customers) ? p.customers : 0), 0);

// Weekly cash change from the sim's own revenue and cost functions.
export function weeklyNet(s) {
  try {
    const costs = Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
    const net = weeklyRevenue(s) - costs;
    if (Number.isFinite(net)) return net;
  } catch {
    // Fall through to the history estimate for states the economy module cannot read.
  }
  return historyNet(s);
}

function historyNet(s) {
  const hist = s.history ?? [];
  if (hist.length < 2) return null;
  const k = Math.min(4, hist.length - 1);
  const past = hist[hist.length - 1 - k];
  const net = (s.cash - past.cash) / Math.max(1, s.week - past.week);
  return Number.isFinite(net) ? net : null;
}


const isGood = (m) => {
  const k = MODIFIER_KEYS[m.key];
  if (k) return (m.value > 0) === (k.goodWhen === 'up');
  return m.value > 0;
};

function keyLabel(k) {
  return MODIFIER_KEYS[k]?.label ?? String(k).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

function fmtValue(m) {
  const pct = (MODIFIER_KEYS[m.key]?.format ?? (Math.abs(m.value) < 1 ? 'pct' : 'flat')) === 'pct';
  const sign = m.value > 0 ? '+' : '';
  return pct ? `${sign}${Math.round(m.value * 100)}%` : `${sign}${Math.round(m.value * 10) / 10}/wk`;
}

// An event's title with the placeholders state can answer filled in (company, rival); null when one is still
// open, so a row never shows "{incumbent}" and shows its own name alone.
export function sourceTitle(s, id) {
  const raw = EVENTS[id]?.title;
  if (!raw) return null;
  const title = raw
    .replaceAll('{company}', s.companyName ?? '')
    .replaceAll('{rivalFounder}', s.rival?.founderName ?? '{rivalFounder}')
    .replaceAll('{rival}', s.rival?.name ?? '{rival}');
  return /[{}]/.test(title) ? null : title;
}

// Modifiers sharing a label and end week (one decision's effects) show as one row.
export function groupEffects(s, most = 4) {
  const out = new Map();
  for (const m of s.modifiers ?? []) {
    if (!(m.untilWeek > s.week)) continue;
    const k = `${m.label}|${m.untilWeek}|${m.source ?? ''}`;
    if (!out.has(k)) out.set(k, { label: m.label, untilWeek: m.untilWeek, from: sourceTitle(s, m.source), parts: [] });
    out.get(k).parts.push(m);
  }
  return [...out.values()].slice(0, most);
}

// One part of an effect in the player's words: what it changes, by how much, and what that is.
export const effectLine = (m) => ({ text: `${keyLabel(m.key)} ${fmtValue(m)}`, good: isGood(m), blurb: effectBlurb(m.key) });

const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

// Things waiting on the player, most urgent first. Each has a click-to-fix target.
export const needsYou = (s) => needList(s);

const SPEEDS = [
  { k: 0, ico: 'speed.pause', title: 'Pause (Space)' },
  { k: 1, ico: 'speed.play', title: 'Normal speed (1)' },
  { k: 2, ico: 'speed.fast', title: 'Fast (2)' },
  { k: 4, ico: 'speed.fastest', title: 'Fastest (3)' },
];

export function createHud({ root, controls, ui }) {
  const logo = h('div.logo');
  const name = h('div.name');
  const dateVal = h('span.num');
  // The era's emblem sits in front of the date; it swaps when the era changes.
  const eraEl = h('span.eramark');
  const company = h('div.chip.company', { title: 'Your company' },
    logo, h('div', null, name, h('div.date', null, eraEl, dateVal)));
  let lastEra = null;

  const cashVal = h('div.val.num');
  const cashSub = h('div.sub');
  // The cash chip opens the money chart; where there is room it also draws the last weeks of cash.
  const cashSpark = h('canvas.cashspark', { 'aria-hidden': 'true' });
  const cash = h('div.chip.cash', {
    title: 'Cash on hand. Below zero for 8 weeks and the lab folds. Tap for the money chart.', role: 'button', tabIndex: 0,
    onclick: () => ui.openMoney?.(),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui.openMoney?.(); } },
  }, h('div.cashtxt', null, h('div.lbl', { text: 'Cash' }), cashVal, cashSub), cashSpark);
  let sparkSigLast = null;

  const mrrVal = h('span.num');
  const mrrTrend = h('span.trend');
  const mrrSub = h('div.sub.opt');
  const mrr = h('div.chip.mrr', { title: 'What customers pay you each month for your live products' },
    h('div.lbl', null, h('span.long', { text: 'Monthly income' }), h('span.short', { text: 'A month' })), h('div.val', null, mrrVal, mrrTrend), mrrSub);

  // Box sales, a pre-internet product's income: beside Cash, and it stands in for MRR while nothing recurring is live.
  const boxVal = h('span.num');
  const boxes = h('div.chip.boxes', { title: 'Net box sales a week, after the retailer', style: { display: 'none' } },
    h('div.lbl', { text: 'Boxes' }), h('div.val', null, boxVal, h('span.per', { text: '/wk' })));

  const teamVal = h('span.num');
  const teamSub = h('div.sub.opt');
  const team = h('div.chip.team', { title: 'Headcount and office capacity', onclick: () => ui.open('staff'), style: { cursor: 'pointer' } },
    h('div.lbl', { text: 'Team' }), h('div.val', null, teamVal), teamSub);

  const meter = (label, cls, title) => {
    const m = createMeter(cls, label);
    m.el.classList.add('hmeter');
    setTip(m.el, title);
    return m;
  };
  const mBrand = meter('Brand', 'brand', 'Brand: brings more signups, and fewer customers leave. Slow to build.');
  const mIk = meter('Know-how', 'know', 'Institutional Knowledge: how well your people understand your own systems.');
  const DEBT_TIP = 'Messy code\nCode nobody on staff understands anymore. Attacks get through more easily, and outages take longer to fix.';
  const mDebt = meter('Messy code', 'debt', DEBT_TIP);
  // Last week's net change beside the number; the tip lists where it came from.
  const debtRate = mDebt.rate;
  debtRate.classList.add('drate');
  let debtSig = '';
  // Fame joins the meters once it is above zero (late game).
  const mFame = meter('Fame', 'fame', 'Fame: fewer customers leave, and hiring costs less. Raised by fame campaigns; fades slowly.');
  mFame.el.style.display = 'none';
  const meters = h('div.chip.meters', null, mBrand.el, mIk.el, mDebt.el, mFame.el);

  const pausedTag = h('span.paused-tag', { text: 'Paused' });
  const menuTag = h('span.paused-tag.menu', { text: 'Paused: menu open', title: 'Time waits while a menu is open. Change this in Settings.' });
  const speedBtns = SPEEDS.map((sp) => h('button.btn.small.spd', {
    title: sp.title,
    onclick: () => ui.setSpeed(sp.k),
  }, icon(sp.ico)));
  const gear = h('button.btn.small.gear', { title: 'Settings', onclick: () => ui.openSettings?.() }, icon('settings'));
  // Sound on or off, the same setting as the Settings panel's; it reads off at master volume zero too.
  const muteIcon = h('span.muteicon', null, icon('sound.on'));
  const muteBtn = h('button.btn.small.mute', { type: 'button', role: 'switch', 'aria-label': 'Sound', onclick: () => { ui.toggleMute?.(); syncMute(); } }, muteIcon, wire());
  let mutedShown = null;
  function syncMute() {
    const m = !!ui.isMuted?.();
    if (m === mutedShown) return;
    mutedShown = m;
    muteIcon.replaceChildren(icon(m ? 'sound.off' : 'sound.on'));
    setSwitch(muteBtn, !m);
    muteBtn.dataset.tip = m ? 'Sound is off' : 'Sound is on';
  }
  // A company founded in the new interface has no speed to choose until its first product starts.
  const heldTag = h('span.held-tag',{ hidden: true, text: 'Time starts with your first product' });
  const speed = h('div.chip.speed', null, pausedTag, menuTag, heldTag,...speedBtns, ui.advisorButton ?? null, ui.mailButton ?? null, muteBtn, gear);

  const bar = h('div.topbar', null, company, cash, boxes, mrr, team, meters, h('div.spacer'), speed);
  fitTopbar(bar, company, [cash, boxes, mrr, team, meters, speed]);
  // The bar wraps onto more rows on narrow screens; the tray and toasts sit below its real height.
  if (typeof ResizeObserver === 'function') {
    // Written on the next frame: changing layout inside the observer callback would loop it.
    new ResizeObserver(() => requestAnimationFrame(() => {
      const hgt = bar.offsetHeight;
      if (hgt) root.style.setProperty('--topbar-h', `${bar.offsetTop + hgt}px`);
    })).observe(bar);
  }

  const tray = h('div.tray');
  // HUD cards over the scene carry data-occludes, so the renderer keeps speech bubbles clear of them.
  for (const c of bar.querySelectorAll('.chip')) c.dataset.occludes = '';
  // On phones the tray folds into a slim strip of badges under the top bar; a tap opens it.
  // It starts shut at 480 px and below, where the open tray would hide most of the office.
  const stripNeeds = h('span.tsb.needs'), stripWork = h('span.tsb'), stripGoals = h('span.tsb'), stripFx = h('span.tsb');
  // On phones the meters chip hides; the strip carries Brand, Know-how and Debt as small readouts.
  const smB = h('b.num'), smK = h('b.num'), smD = h('b.num');
  const stripMeters = h('span.tsm', { title: 'Brand, Know-how and Messy code' }, h('span.tsmi', null, h('i.brand'), 'B', smB), h('span.tsmi', null, h('i.ik'), 'K', smK), h('span.tsmi', null, h('i.debt'), 'MC', smD));
  const trayToggle = h('button.tray-toggle', { dataset: { occludes: '' }, 'aria-expanded': 'false', title: 'Show or hide the side cards', onclick: () => setTrayOpen(!trayOpen) },
    h('span.tsi', null, icon('caret.right', { size: 12 })), stripNeeds, stripWork, stripGoals, stripFx, stripMeters);
  let trayOpen = !phoneLayout();
  function setTrayOpen(on) {
    trayOpen = on;
    root.classList.toggle('tray-shut', !on);
    trayToggle.setAttribute('aria-expanded', String(on));
    trayToggle.querySelector('.tsi').replaceChildren(icon(on ? 'caret.down' : 'caret.right', { size: 12 }));
  }
  setTrayOpen(trayOpen);
  const badge = (el, ico, text, hot = false) => {
    el.replaceChildren(...(text === null ? [] : [icon(ico, { size: 14 }), h('b', { text })]));
    el.style.display = text === null ? 'none' : '';
    el.classList.toggle('hot', hot);
  };
  root.append(bar, trayToggle, tray);

  // Rows the UI adds itself (the office move) go ahead of the sim-derived ones.
  const allNeeds = (s) => [...(ui.extraNeeds?.(s) ?? []), ...needsYou(s)];
  let traySig = '';
  let trendOpen = false;
  const openEffects = new Set();
  let trayBinds = [];

  function buildTray(s) {
    clear(tray);
    trayBinds = [];
    const needs = allNeeds(s);
    {
      const goals = Object.values(s.goals ?? {}).filter((g) => !g.skipped);
      badge(stripNeeds, 'warn', needs.length ? String(needs.length) : null, needs.length > 0);
      badge(stripWork, 'project', s.projects.length ? String(s.projects.length) : null);
      badge(stripGoals, 'star', goals.length ? `${goals.filter((g) => g.done).length}/${goals.length}` : null);
      setTip(stripGoals, goals.length ? `Goals\n${goalsDoneText(goals.filter((g) => g.done).length, goals.length)}` : '');
      badge(stripFx, 'clock', (s.modifiers ?? []).length ? String(s.modifiers.length) : null);
    }
    if (needs.length) {
      const shown = needs.slice(0, 4);
      tray.append(h('div.tray-card.needs', null,
        h('div.t', null, h('span', { text: 'Needs you' }), h('span.k', { text: needs.length > 4 ? `+${needs.length - 4}` : '' })),
        ...shown.map((n) => {
          // An item can carry a one-tap fix next to it (e.g. time off for someone exhausted).
          const quick = n.quick ? h('button.btn.small.go.nquick', { onclick: (e) => { e.stopPropagation(); ui.act?.(n.quick.action); } }, n.quick.label) : null;
          const later = n.later ? h('button.btn.small.nquick', { onclick: (e) => { e.stopPropagation(); n.later.run(); traySig = ''; } }, n.later.label) : null;
          const needRow = h('div.needrow', null, h(`button.need${n.urgent ? '.urgent' : ''}`, { onclick: () => (n.go[0] === 'money' ? ui.openMoney?.() : goNeed(ui, n.go)), title: n.note || 'Click to fix' },
            icon(n.icon, { size: 14 }), h('span', { text: n.text }), h('span.go', { text: '›' })), quick, later);
          needRow.dataset.needKey = n.key ?? '';
          const product = n.orders ? s.products.find((p) => p.id === n.orders) : null;
          if (!product) return needRow;
          // The sold-out row carries its own order buttons on a second line.
          const orders = orderRow({ act: (a) => ui.act?.(a) ?? { ok: false } }, product, { compact: true });
          orders.update(s);
          trayBinds.push((st) => orders.update(st));
          return h('div.needblock', null, needRow, h('div.needorder', null, orders.el));
        })));
    }
    if (s.outage) {
      const o = s.outage;
      const p = s.products.find((x) => x.id === o.productId);
      const k = h('span.k');
      tray.append(h('div.tray-card.alert', { onclick: () => (ui.showIncident ? ui.showIncident() : ui.open('ops')) },
        h('div.t', null, h('span', null, icon('tray.outage'), ` ${outageHeadline(p ?? { name: 'Product' }, o.kind)}`), k),
        h('div', { style: { fontSize: '0.82em', marginTop: '0.15em' }, text: o.unrecoverable ? 'Nobody here can debug this.' : incidentLabel(s, o.kind, 'Outage') })));
      trayBinds.push((st) => st.outage && setText(k, `SEV${6 - st.outage.severity} · ${st.outage.weeks}w`));
    }
    for (const j of s.projects.slice(0, 4)) {
      const fill = h('i');
      const k = h('span.k.num');
      const label = projectLabel(s, j);
      tray.append(h('div.tray-card', { onclick: () => ui.open('build'), title: 'Open Build' },
        h('div.t', null, h('span', null, icon('tray.project'), ` ${label}`), k),
        h('div.bar', null, fill)));
      trayBinds.push((st) => {
        const cur = st.projects.find((x) => x.id === j.id);
        if (!cur) return;
        const f = cur.pointsNeeded > 0 ? cur.progress / cur.pointsNeeded : 0;
        setWidth(fill, f);
        setText(k, `${Math.floor(Math.min(1, f) * 100)}%`);
      });
    }
    // Goals: the next couple of milestones, from state.goals in the data's order.
    if (s.goals) {
      const all = orderGoals(GOALS, s).filter((g) => s.goals[g.id] && !s.goals[g.id].skipped);
      const done = all.filter((g) => s.goals[g.id].done).length;
      const next = all.filter((g) => !s.goals[g.id].done).slice(0, 2);
      if (next.length) {
        tray.append(h('div.tray-card.goals', { title: 'Milestones. Each one pays a small reward. Click for the full list.', onclick: () => ui.openGoals?.() },
          h('div.t', null, h('span', null, icon('star', { size: 14 }), ' Goals'), h('span.k', { text: goalsDoneText(done, all.length) })),
          ...next.map((g) => {
            const t = goalText(s, g);
            return h('div.goal', null, h('span.gbox'), h('div', null, h('b', { text: t.name }), h('div.small.muted', { text: t.desc }), progressBar(s, g)));
          })));
      }
    }
    const effects = groupEffects(s);
    const owed = needsSignals(s).committed.slice(0, 3);
    if (effects.length || owed.length) {
      const list = h('div.effects');
      // Cash already scheduled to land (a loan repayment, a delayed saving), soonest first.
      for (const c of owed) {
        const due = h('span.enfrom');
        const left = h('span.k.num');
        list.append(h('div.effectblock', null, h('div.effect.committed', null,
          h('span.en', null, h('span.enl', { text: c.label }), due),
          h('span.arrows', null, h(`span.arr.${c.cash >= 0 ? 'good' : 'bad'}`, null, icon(c.cash >= 0 ? 'arrow.up' : 'arrow.down', { size: 13 }))),
          left)));
        trayBinds.push((st) => {
          const n = Math.max(0, c.week - st.week);
          setText(due, `${fmtMoney(Math.abs(c.cash))} ${c.cash < 0 ? 'due' : 'arrives'} ${n === 0 ? 'this week' : `in ${weeks(n)}`}`);
          setText(left, `${n}w`);
        });
      }
      for (const e of effects) {
        const left = h('span.k.num');
        // Tap a row for what each of its parts does; the open rows survive the tray being rebuilt.
        const id = `${e.label}|${e.untilWeek}|${e.from ?? ''}`;
        const detail = h('div.effdesc', null,
          ...e.parts.map((m) => h('div', null, h('b', { text: `${keyLabel(m.key)} ${fmtValue(m)}` }), effectBlurb(m.key) ? ` ${effectBlurb(m.key)}` : '')));
        const row = h('div.effect', { role: 'button', tabindex: '0', 'aria-expanded': String(openEffects.has(id)) },
          h('span.en', null, h('span.enl', { text: e.label }), e.from && e.from !== e.label ? h('span.enfrom', { text: e.from }) : null),
          h('span.arrows', null, ...e.parts.map((m) => {
            return h(`span.arr.${isGood(m) ? 'good' : 'bad'}`, null, icon(m.value >= 0 ? 'arrow.up' : 'arrow.down', { size: 13 }));
          })),
          left);
        const block = h('div.effectblock', null, row, detail);
        const toggle = () => {
          if (openEffects.has(id)) openEffects.delete(id); else openEffects.add(id);
          block.classList.toggle('open', openEffects.has(id)); row.setAttribute('aria-expanded', String(openEffects.has(id)));
        };
        row.addEventListener('click', toggle);
        row.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } });
        block.classList.toggle('open', openEffects.has(id));
        list.append(block);
        trayBinds.push((st) => setText(left, `${Math.max(0, e.untilWeek - st.week)}w`));
      }
      tray.append(h('div.tray-card.effects-card', { title: 'Temporary effects from your decisions. Tap one for what it does.' },
        h('div.t', null, h('span', null, icon('tray.effects'), ' Active effects')), list));
    }
    if (s.market?.trend && s.market.trend !== 'steady') {
      // Tap to open: the flavour text and what the trend does, in plain words.
      const k = h('span.k.num');
      const id = s.market.trend;
      const fx = trendEffects(id);
      const card = h('div.tray-card.trend', { title: 'Market trend: tap for its effects', role: 'button', tabindex: '0', 'aria-expanded': String(trendOpen),
        onclick: () => { trendOpen = !trendOpen; card.classList.toggle('open', trendOpen); card.setAttribute('aria-expanded', String(trendOpen)); },
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); } } },
        h('div.t', null, h('span', null, icon('tray.trend'), ` ${trendName(id, s)}`), k),
        h('div.tdetail', null,
          h('div.small.muted', { text: trendText(id, s) }),
          fx.length ? h('ul.tfx', null, ...fx.map((f) => h(`li.${f.mult > 1 ? 'up' : 'down'}`, null,
            h('b.num', { text: trendPct(f.mult) }), ` ${f.name} products`))) : null,
          h('div.small.muted', { text: 'Applies to customer growth and review scores while the trend lasts.' })));
      card.classList.toggle('open', trendOpen);
      tray.append(card);
      trayBinds.push((st) => setText(k, `${st.market.trendWeeksLeft}w`));
    }
    for (const c of tray.children) c.dataset.occludes = '';
  }

  let last = {};
  let lastLogoColor = '';
  function update(s) {
    syncMute();
    const d = calendarDate(s);
    const era = s.era?.id ?? null;
    if (era !== lastEra) {
      lastEra = era;
      eraEl.replaceChildren(...(era ? [icon(`era.${era}`, { size: 22 })] : []));
      // The title shows on hover, and on a tap through the tap tips.
      setTip(eraEl, era ? `${ERA[era]?.name ?? era} era` : '');
      eraEl.setAttribute('aria-label', era ? `${ERA[era]?.name ?? era} era` : '');
      eraEl.style.display = era ? '' : 'none';
    }
    setText(logo, (s.companyName || '?').slice(0, 1).toUpperCase());
    const lc = s.founding?.logoColor ?? '';
    if (lc !== lastLogoColor) { lastLogoColor = lc; logo.style.background = lc; }
    setText(name, s.companyName || 'Your Lab');
    const tag = s.founding?.tagline ?? '';
    if ((name.dataset.tip ?? '') !== tag) setTip(name, tag);
    setText(dateVal, `${d.year} · Q${d.quarter} · Wk ${d.week}`);

    setText(cashVal, fmtMoney(s.cash));
    const neg = s.cash < 0;
    toggleClass(cash, 'neg', neg);
    const now = pnow();
    if (now - (last.netAt ?? -Infinity) > 250) { last.net = weeklyNet(s); last.netAt = now; }
    const net = last.net;
    // The tray rebuilds on its own beat; the cash tile reads the weeks left on that same beat, so the two
    // never show different counts for the same state.
    const trayDue = now - (last.trayAt ?? -Infinity) >= 200;
    if (neg) {
      // Only losing weeks in the red count toward folding, so a profitable week is "holding".
      if (trayDue || last.redLeft == null) last.redLeft = needsSignals(s).redWeeksLeft;
      const left = last.redLeft ?? Math.max(0, (B.runwayLoseWeeks ?? 8) - (s.lowCashWeeks ?? 0));
      setText(cashSub, net !== null && net > 0 ? `In the red, holding · ${left} wk left` : `Broke! ${left} losing wk left`);
      setClass(cashSub, net !== null && net > 0 ? 'sub warn' : 'sub bad');
    } else {
      // The sim's runway counts cash already scheduled to land, so a repayment shortens it here too, even
      // while the weekly net is positive.
      if (trayDue || last.runway === undefined) last.runway = needsSignals(s).runwayWeeks;
      const wk = last.runway;
      if (wk != null) {
        setText(cashSub, wk > 99 ? `${fmtMoney(net ?? 0, { sign: true })}/wk` : `${wk} wk runway`);
        setClass(cashSub, wk <= 12 ? 'sub bad' : wk <= 30 ? 'sub warn' : 'sub');
      } else {
        setText(cashSub, net === null ? 'Runway: fine' : `${fmtMoney(net, { sign: true })}/wk`);
        setClass(cashSub, 'sub');
      }
    }
    // The line redraws only when the history grows or its colour changes, and not at all on Low quality.
    const lowQ = controls.getQuality?.() === 'low';
    if (lowQ !== cashSpark.hidden) cashSpark.hidden = lowQ;
    if (!lowQ) {
      // The signature is cheap (history length, newest week, the runway colour, the canvas width); the 40 values
      // and their colour are built only when it changes.
      const width = cashSpark.clientWidth;
      const sig = sparkSig(s.history, cashSub.className, width);
      if (sig !== sparkSigLast && width) {
        sparkSigLast = sig;
        const vals = sparkValues(s.history);
        drawCashSpark(cashSpark, vals, sparkTone(vals, cashSub.className));
      }
    }

    const m = totalMrr(s);
    setText(mrrVal, fmtMoney(m));
    const hist = s.history ?? [];
    const past = hist.length > 4 ? hist[hist.length - 5].mrr : null;
    let dir = 'flat';
    if (past !== null && Number.isFinite(past)) {
      if (m > past * 1.005 + 1) dir = 'up';
      else if (m < past * 0.995 - 1) dir = 'down';
    }
    if (dir !== last.dir) {
      last.dir = dir;
      setClass(mrrTrend, `trend ${dir}`);
      mrrTrend.replaceChildren(icon(`arrow.${dir}`));
    }
    setText(mrrSub, `${fmtNum(totalCustomers(s))} customers`);
    const live = liveProducts(s);
    const hasBoxed = live.some((p) => p.boxed);
    const boxesOnly = hasBoxed && live.every((p) => p.boxed);
    if (hasBoxed !== last.hasBoxed) { last.hasBoxed = hasBoxed; boxes.style.display = hasBoxed ? '' : 'none'; toggleClass(mrr, 'crowded', hasBoxed); }
    if (boxesOnly !== last.boxesOnly) { last.boxesOnly = boxesOnly; mrr.style.display = boxesOnly ? 'none' : ''; }
    if (hasBoxed) setText(boxVal, fmtMoney(boxRevenue(s)));

    const cap = capacityOf(s);
    setText(teamVal, `${s.staff.length}/${cap}`);
    let sad = 0;
    for (const p of s.staff) if (p.mood === 'burnout' || p.mood === 'coasting') sad++;
    // With placed furniture, too few desks outranks mood: nobody can be hired and people lack a seat.
    const short = s.office?.placed && cap < s.staff.length ? s.staff.length - cap : 0;
    const teamKey = short ? `d${short}` : sad ? `s${sad}` : 'ok';
    if (teamKey !== last.team) {
      last.team = teamKey;
      if (short) teamSub.replaceChildren(icon('seat', { size: 12 }), ` ${short} need${short === 1 ? 's' : ''} a desk`);
      else teamSub.replaceChildren(icon(sad ? 'mood.coasting' : 'mood.ok', { size: 12 }), sad ? ` ${sad} unhappy` : ' all good');
      toggleClass(teamSub, 'warn-t', sad > 0 || short > 0);
    }

    const beadStep = { now: performance.now(), jump: (controls.getSpeed?.() ?? 1) >= 4 };
    mBrand.set(s.brand, beadStep);
    setText(smB, Math.round(s.brand)); setText(smK, Math.round(s.institutionalKnowledge)); setText(smD, Math.round(s.comprehensionDebt));
    mIk.set(s.institutionalKnowledge, beadStep);
    mIk.wire.tint(s.institutionalKnowledge < 30 ? 'var(--bad)' : '');
    mDebt.set(s.comprehensionDebt, beadStep);
    mDebt.wire.tint(s.comprehensionDebt >= 60 ? 'var(--bad)' : '');
    const dr = debtReadout(s);
    const dsig = `${dr.net.toFixed(1)}|${dr.sources}|${dr.held}`;
    if (dsig !== debtSig) {
      debtSig = dsig;
      const rate = dr.empty ? '' : fmtRate(dr.net);
      setText(debtRate, rate && rate !== '0' ? `${rate}/wk` : '');
      toggleClass(debtRate, 'up', dr.net >= 0.05);
      toggleClass(debtRate, 'down', dr.net <= -0.05);
      const why = dr.held ?? (dr.sources ? `Last week: ${dr.sources}.` : '');
      setTip(mDebt.el, why ? `${DEBT_TIP}\n${why}` : DEBT_TIP);
    }
    const fame = Number.isFinite(s.fame) ? s.fame : 0;
    const showFame = fame > 0;
    if (showFame !== last.fame) { last.fame = showFame; mFame.el.style.display = showFame ? '' : 'none'; }
    if (showFame) mFame.set(fame, beadStep);

    const sp = controls.getSpeed?.() ?? 1;
    if (sp !== last.speed) {
      last.speed = sp;
      // A glyph whose colour flips can keep painting the old colour in Chrome (an empty square), so
      // each button that changes state gets a fresh icon node.
      speedBtns.forEach((b, i) => {
        const on = SPEEDS[i].k === sp;
        if (b.classList.contains('on') === on) return;
        toggleClass(b, 'on', on);
        b.replaceChildren(icon(SPEEDS[i].ico));
      });
      pausedTag.style.display = sp === 0 ? '' : 'none';
    }
    // After an auto-pause on blur, the paused tag says why until the player resumes.
    const away = sp === 0 && !!controls.awayPaused;
    if (away !== last.away) {
      last.away = away;
      setText(pausedTag, away ? 'Paused while you were away' : 'Paused');
      pausedTag.dataset.tip = away ? 'The game paused when the window lost focus. Press play or Space to resume. Change this in Settings.' : '';
    }
    const held = clockHeld(s);
    if (held !== last.held) {
      last.held = held;
      heldTag.hidden = !held;
      pausedTag.hidden = held;
      for (const b of speedBtns) b.hidden = held;
    }
    const busy = sp > 0 && !!ui.isBusy?.();
    if (busy !== last.busy) { last.busy = busy; menuTag.style.display = busy ? 'inline' : 'none'; }

    if (!trayDue) { for (const b of trayBinds) b(s); return; }
    last.trayAt = now;
    if (!neg) last.redLeft = null;
    // Goal progress bars move weekly, so the week is part of the signature while any goal shows one.
    const sig = `${s.week}|${Object.entries(s.goals ?? {}).map(([k, v]) => `${k}${v.done}`).join()}|${allNeeds(s).map((n) => `${n.key}${n.text}${n.note ?? ''}`).join(',')}|${s.outage ? `${s.outage.productId}:${s.outage.unrecoverable}` : ''}|${s.projects.map((j) => j.id).join(',')}|${s.market?.trend}|${(s.modifiers ?? []).map((m) => m.id).join(',')}|${(s.scheduled ?? []).map((x) => `${x.week}${x.payload?.effects?.cash ?? ''}`).join(',')}`;
    if (sig !== traySig) { traySig = sig; buildTray(s); }
    for (const b of trayBinds) b(s);
  }

  return { update, el: bar };
}
