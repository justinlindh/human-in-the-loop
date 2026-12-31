// The interface's top bar, needs list, menu keys and questions: the ordinary week and a question. It mounts
// in its own element, hides the parts it replaces, and opens the panels for everything else.
import './hud.css';
import './band.css';
import './drawer.css';
import './builds.css';
import './people.css';
import { createBuilds, crewOf, foldUnder } from './builds.js';
import { createLaunchNote } from './launchNote.js';
import { createUnlockNote } from './unlockNote.js';
import { pickedIn } from '../panels/newPictures.js';
import { h, setText, setHidden, fmtMoney, toggleClass } from '../dom.js';
import { createY2kDate } from './y2kDate.js';
import { setTip } from '../tooltip.js';
import { endLine } from '../storyEnd.js';
import { portraitImg, moodFace } from '../widgets.js';
import { phoneLayout } from '../media.js';
import { weeklyNet, totalMrr, liveProducts } from '../money.js';
import { groupEffects } from '../effects.js';
import { boxRevenue } from '../../sim/boxed.js';
import { needsSignals } from '../../sim/needs.js';
import { clockHeld } from '../../sim/clock.js';
import { capacityOf } from '../content.js';
import { B } from '../../sim/balance.js';
import { needRows, dates, idlePeople, firstName, shortAmount, openPrompts, chatCarriesAward, menuFor, beforeFirstProduct, firstWeekRows, arrived, menuHidden, nothingSaid, comingUp } from './model.js';
import { createTips } from './tips.js';
import { createFigureTips } from './figureTips.js';
import { goNeed } from '../needs.js';
import { breathing } from '../releaseCrew.js';
import { wornOut } from '../panels/peopleList.js';
import { createNumbers } from './numbers.js';
import { createQuestion } from './question.js';
import { createSmallQuestion } from './smallQuestion.js';
import { openSmall } from '../smallPrompt.js';
import { createChatChrome } from './chatChrome.js';
import { createNewsLines } from './newsLines.js';
import { chatApp } from '../../data/early-eras.js';
import { createOffice } from './office.js';
import { calmLayout, createCalm } from './calm.js';
import './calm.css';
import { nextDesk, needsDesk, hireBlocker } from '../panels/hire.js';
import { createMeter } from './beads.js';
import { listCap, giveWay, SHED, BARE } from './listCap.js';
import { companySheet, fallenNumbers, SAYS } from './companySheet.js';
import { icon } from '../icons.js';
import { BOT_ICON } from '../chat.js';
import { countsAsNew } from '../yakCount.js';
import { yakLevel, loadSettings } from '../settings.js';
import { mailOn, unreadCount } from '../mail.js';

const picture = import.meta.glob('./assets/*.webp', { eager: true, query: '?url', import: 'default' });
const img = (name, size, cls = '') => h(`img${cls ? `.${cls}` : ''}`, { src: picture[`./assets/${name}.webp`], width: size, height: size, alt: '' });

const MENUS = [
  { id: 'build', name: 'Products', pic: 'menu-products' },
  { id: 'staff', name: 'People', pic: 'menu-people' },
  { id: 'office', name: 'Office', pic: 'menu-office' },
  { id: 'reports', name: 'Company', pic: 'menu-company' },
  { id: 'models', name: 'AI', pic: 'menu-ai' },
];
// Rows of the needs list before "and N more".
const SHOWN = 3;
// At most this many marks in the office carry words.
const WORDS = 3;
// How long an office party is left to itself.
const PARTY_MS = 12000;

export function createHud({ layer, getState, controls, ui, chatPanel, running = () => true, choose, quiet = () => true, resolutionFor }) {
  const root = h('div.hud');
  layer.classList.add('has-hud');
  layer.append(root);

  // ---- top bar
  const name = h('b.hud-name');
  const date = h('span.hud-date');
  const cash = h('span.hud-counter');
  const delta = h('b.hud-delta', { hidden: true });
  const week = h('b.hud-fig');
  const runway = h('span.hud-runway', { hidden: true });
  const income = h('b.hud-fig');
  const boxes = h('span.hud-runway', { hidden: true });
  const team = h('b.hud-fig');
  const brand = createMeter('brand', 'Brand');
  const know = createMeter('know', 'Know-how');
  const debt = createMeter('debt', 'Messy code');
  const meters = [[brand, 'brand', 'brand'], [know, 'ik', 'institutionalKnowledge'], [debt, 'debt', 'comprehensionDebt']];
  // Runway longer than this is not worth a place on the screen.
  const RUNWAY_SHOWN = 99;
  const fig = (label, v) => h('div.hud-stat', null, h('span', { text: label }), v);
  const calendar = h('div.hud-calendar');
  const incomeStat = fig('Income', h('div.hud-figrow', null, income, boxes));
  const incomeName = incomeStat.firstChild;
  // Income and team give up their place where the bar is short of room.
  const teamMood = h('span.hud-teammood');
  // What the face says now; unset until it is first drawn, since a happy team's word is null.
  let moodShown;
  const teamStat = fig('Team', h('div.hud-teamrow', null, teamMood, team));
  for (const el of [incomeStat, teamStat]) el.classList.add('hud-s-extra');
  // What has been shown stays for as long as this company is on screen.
  const seenYet = new WeakMap();
  const barDate = createY2kDate(getState);
  // A tried choice's cash takes the place of the week's label, where it covers nothing.
  const weekStat = fig('Each week', h('div.hud-figrow', null, week, runway));
  weekStat.prepend(delta);
  const money = h('button.hud-money', { type: 'button', onclick: () => go(['money']) }, cash);
  // One press to everything the bar has no room for. On a phone it is a key that names what is low; elsewhere
  // the calendar offers it while an effect or a payment is waiting.
  const openNumbers = () => ui.openNumbers(companySheet(getState(), seenYet.get(getState())));
  const more = h('button.hud-btn.hud-numbers', { type: 'button', hidden: true, onclick: openNumbers });
  const about = h('button.hud-btn.hud-about', { type: 'button', onclick: openNumbers });
  let moreSig = '';
  const top = h('div.hud-frame.hud-top', { 'data-occludes': '' },
    h('div.hud-company', null, name, date),
    money, more,
    weekStat, incomeStat, teamStat,
    brand.el, know.el, debt.el,
    calendar);

  // ---- time
  // The calmer pace has one speed and a pause.
  const SPEEDS = B.pace?.enabled ? [[0, 'II', 'Pause (Space)'], [1, '\u25B6', 'Play (1)']]
    : [[0, 'II', 'Pause (Space)'], [1, '1x', 'Normal speed (1)'], [2, '2x', 'Fast (2)'], [4, '4x', 'Fastest (3)']];
  // A small screen has room for one running speed: that key shows the current one and steps through the rest.
  let lastSpeed = 1, heldByDrawer = false;
  const speedBtns = SPEEDS.map(([k, text, title]) => h('button.hud-btn.hud-speed', { type: 'button','aria-label': title, text, onclick: () => {
    const single = speedBtns.some((b) => b.classList.contains('hud-other') && getComputedStyle(b).display === 'none');
    // A speed pressed while a drawer holds the clock means run: the drawer goes.
    const resumes = heldByDrawer && k > 0;
    if (resumes) closeDrawer();
    const cycles = !resumes && single && k > 0 && controls.getSpeed?.() === k;
    ui.setSpeed(cycles ? (k === 4 ? 1 : k * 2) : k);
  } }));
  const stopped = h('div.hud-stopped', { hidden: true, text: 'Stopped for your answer' });
  const mailCount = h('span.hud-badge', { hidden: true });
  const mail = h('button.hud-btn.hud-mail', { type: 'button', 'aria-label': 'Mail', hidden: true, onclick: () => open('mail') }, icon('mail', { size: 22 }), mailCount);
  // The advisors' own lightbulb, with its dot and glow, dressed as a key.
  const bulb = ui.advisorButton;
  bulb?.classList.remove('btn', 'small');
  bulb?.classList.add('hud-btn');
  // Pressing it is calm.js's: the settings, or on an upright phone what is behind the key.
  const menuKey = h('button.hud-btn.hud-menukey', { type: 'button', 'aria-label': 'Menu', 'aria-expanded': 'false', text: '☰' });
  const keys = h('div.hud-frame.hud-keys', { 'data-occludes': '' }, ...speedBtns, bulb, mail, menuKey);
  const time = h('div.hud-time', null, keys, stopped);
  const calm = createCalm({ layer, root, top, time, keys, menuKey, bulb, mail, mailCount,
    openSettings: () => ui.openSettings(), openNumbers });
  const launchNote = createLaunchNote({
    open: (productId) => ui.openLaunch(productId),
    // A card that missed its week is the interface's own note; the rest are the sim's. A product can hold both.
    dismiss: (productId) => {
      ui.missedLaunches?.delete(productId);
      if (getState().products.find((p) => p.id === productId)?.launchNote) ui.act({ type: 'dismissLaunchNote', productId });
    },
    missed: () => ui.missedLaunches,
  });
  const unlockNote = createUnlockNote({
    show: (key) => ui.showUnlock(key),
    seen: (key) => ui.act({ type: 'seeTip', key }),
  });
  time.append(launchNote.el, unlockNote.el);

  // ---- things that need you
  // What the player left, kept with the company.
  const left = ui.leftNeeds;
  let allRows = false;
  let unfolded = false;
  // The dangers the upright list has already opened for.
  let alarmed = new Set();
  let carded = false;
  let runwaySig = '';
  const needs = h('div.hud-frame.hud-needs', { 'data-occludes': '' });
  let needsSig = '';

  // ---- menus
  const items = {};
  const menu = h('nav.hud-frame.hud-menu', { 'data-occludes': '' }, ...MENUS.map((m) =>
    (items[m.id] = h('button.hud-btn.hud-item', { type: 'button', onclick: () => open(m.id) }, img(m.pic, 64), h('span', { text: m.name })))));

  // ---- chat
  const chatList = h('div.hud-lines');
  const newsLines = createNewsLines(chatList);
  const yak = h('div.hud-yak.hud-quiet', { 'data-occludes': '' });
  // What arrived since the chat was last open, by the same rule as Yak's own counts. A phone keeps a key
  // for the chat on screen; wider screens count on the chat box.
  let unread = 0;
  const unreadKey = h('span.hud-badge', { hidden: true });
  const unreadBox = h('span.hud-badge.hud-yakunread', { hidden: true });
  const yakPic = h('span.hud-yakpic');
  // With a small question up, a phone's key opens Yak at it.
  const openChat = () => {
    const small = root.dataset.size === 'phone' ? openSmall(getState())[0] : null;
    if (small) showPrompt(small.id); else showChat();
  };
  const yakKey = h('button.hud-btn.hud-yakkey', { type: 'button', 'data-occludes': '', onclick: openChat }, yakPic, unreadKey);
  const chrome = createChatChrome({ yak, key: yakKey, keyPic: yakPic, mascot: (size) => img('yak', size, 'hud-mascot'), onReply: () => showChat() });
  const smallAsk = createSmallQuestion({
    answer: (id, i) => ui.answerPrompt(id, i),
    shown: (id) => ui.promptShown(id),
    secondsLeft: (id) => controls.openLeft?.('prompt', id) ?? null,
  });
  const hush = h('div.hud-lines.hud-hush', { hidden: true, text: 'Nobody has said anything yet.' });
  const replyKey = chrome.head.querySelector('button');
  yak.append(chrome.head, smallAsk.el, chatList, hush, unreadBox);

  // An upright phone's sheet hides the needs list, so one line keeps the danger in sight.
  const redline = h('div.hud-redline', { hidden: true });
  root.append(top, time, needs, menu, yak, yakKey, redline);
  const tips = createTips({ root, seen: (key) => ui.act({ type: 'seeTip', key }) });
  createFigureTips({ root, figures: [
    [weekStat, 'What the company gained or lost this week, with everything counted.'],
    [incomeStat, SAYS.Income],
    [teamStat, SAYS.Team],
    [brand.el, SAYS.Brand],
    [know.el, SAYS['Know-how']],
    [debt.el, 'Messy code is code nobody here understands any more. Attacks get through more easily, and outages take longer to fix.'],
    [date, () => endLine(getState())],
  ] });
  const numbers = createNumbers({
    targets: { ...items, cash: top.querySelector('.hud-money'), chat: yak },
    panel: () => layer.querySelector(':scope > .panel-wrap > .panel'),
    current: () => ui.currentMenu?.() ?? null,
    go: (target) => go(target),
  });

  // ---- the drawer
  // A box stands over a panel in the same place, so it closes first.
  const boxClose = () => layer.querySelector(':scope > .modal-back.generic .btn.x');
  const panelClose = () => layer.querySelector(':scope > .panel-wrap .panel-head .x');
  const drawerClose = () => boxClose() ?? panelClose();
  const closeDrawer = () => { boxClose()?.click(); panelClose()?.click(); };
  // A menu opens with no box left standing over it.
  const open = (...args) => { boxClose()?.click(); ui.open(...args); };

  const office = createOffice({ root, getRenderer: () => controls.renderer ?? controls.getRenderer?.() ?? null });
  let previewView = null;
  let officeSig = '';
  const question = createQuestion({ root, choose, resolutionFor, onPreview: (v) => { previewView = v; officeSig = ''; } });
  // Today's decision card stays for the ones with their own furniture (an interview feed).
  const handles = (d) => d.eventId !== 'ai_interview_watch';

  // What is being built. Pointing at one, or focusing it, rings the people on it in the office.
  let watched = null;
  const builds = createBuilds({ open: (projectId) => open('build', { projectId }), openProduct: (id) => ui.productPage?.open(id), openTools: () => open('build', { tab: 'research' }), watch: (id) => { if (id !== watched) { watched = id; officeSig = ''; } }, laid: () => fold() });
  root.append(builds.el);
  const fold = () => foldUnder(builds.el, question.el);
  if (typeof ResizeObserver !== 'undefined') {
    const sized = new ResizeObserver(fold);
    for (const el of [root, question.el, builds.el]) sized.observe(el);
  }
  // An open panel moves the column without resizing anything: a class on the layer, then the column's own top.
  const moved = new MutationObserver(fold);
  moved.observe(layer, { attributes: true, attributeFilter: ['class'] });
  moved.observe(builds.el, { attributes: true, attributeFilter: ['style'] });
  let lastS = null;

  // A Yak question is answered in the chat, which opens for it and closes once nothing waits.
  // Today's chat takes the small chat's corner while it is open; folding it away brings the small one back.
  let chatFor = false;
  // On a phone the chat is the full-screen one, which closes with its own button.
  function showChat() {
    // The chat is folded under an open drawer.
    closeDrawer();
    layer.classList.add('hud-chat');
    if (phoneLayout()) chatPanel.setMax(true);
    else chatPanel.toggle(false);
  }
  const chatClosed = () => (phoneLayout() ? !chatPanel.maximized : chatPanel.el.classList.contains('collapsed'));
  function showPrompt(id) { const opened = !chatPanel.maximized; showChat(); chatFor = true; chatPanel.revealPrompt(id, { opened }); }

  // Anything that opens over the screen closes a box standing there first.
  const opener = { open: (...a) => open(...a), pickPeople: (kind) => { boxClose()?.click(); ui.pickPeople(kind); }, get showIncident() { return ui.showIncident; }, get productPage() { return ui.productPage; } };
  function go(target) {
    if (target?.[0] === 'yak') showPrompt(target[1]);
    else if (target?.[0] === 'money') { boxClose()?.click(); ui.openMoney(); }
    else goNeed(opener, target);
  }

  function needRow(s, r) {
    const pic = r.person ? portraitImg(r.person, 54) : img(r.tone === 'danger' ? 'alert-danger' : 'alert-question', 66);
    // The yellow button is the one that opens the thing, unless the quick action is the fix itself.
    const lead = !!r.quick?.lead;
    // A small screen's list folds itself away once one of its rows has been dealt with.
    const dealt = () => { unfolded = false; needsSig = ''; slowAt = -Infinity; };
    const see = h(`button.hud-btn${lead ? '' : '.hud-turn'}`, { type: 'button', text: r.verb, onclick: () => { dealt(); go(r.go); } });
    const quick = r.quick ? h(`button.hud-btn${lead ? '.hud-turn' : ''}`, { type: 'button', text: r.quick.label, onclick: () => { dealt(); ui.act(r.quick.action); } }) : null;
    return h(`div.hud-row.hud-t-${r.tone}`, { 'data-need-key': r.key }, pic,
      h('div.hud-rowbody', null, h('b', { text: r.title }), r.note ? h('span', { text: r.note }) : null,
        h('div.hud-acts', null,
          ...(lead ? [quick, see] : [see, quick]),
          // The row leads to the product, so a hidden outage card has its own way back.
          r.key === 'outage' && ui.incidentHidden?.() ? h('button.hud-btn', { type: 'button', text: 'Show the card', onclick: () => { closeDrawer(); ui.showIncident(); if (root.dataset.size === 'phone') unfolded = false; needsSig = ''; slowAt = -Infinity; } }) : null,
          r.tone !== 'danger' && !r.stays ? h('button.hud-btn', { type: 'button', text: 'Leave it', onclick: () => { left.leave(r.leave, r.level); dealt(); } }) : null)));
  }

  // `said`: a row an open card is already saying, so the folded line leads with something else, or goes.
  function renderNeeds(s, rows, folded, said = null) {
    const lead = folded ? rows.find((r) => r.key !== said) : rows[0];
    setHidden(needs, !lead);
    toggleClass(needs, 'hud-folded', folded);
    if (!lead) return needs.replaceChildren();
    const head = h('button.hud-needhead', { type: 'button', onclick: () => { unfolded = !unfolded; needsSig = ''; } },
      h('span.hud-count', { text: String(rows.length) }), h('b', { text: folded ? lead.title : `${rows.length === 1 ? 'thing needs' : 'things need'} you` }),
      root.dataset.size === 'desktop' ? null : h('span.hud-fold', { 'aria-hidden': 'true', text: folded ? '▾' : '▴' }));
    head.setAttribute('aria-expanded', String(!folded));
    const shown = allRows ? rows : rows.slice(0, SHOWN);
    const rest = rows.length - SHOWN;
    const more = rest > 0 ? h('button.hud-btn.hud-more', { type: 'button', text: allRows ? 'Show fewer' : `and ${rest} more`, onclick: () => { allRows = !allRows; needsSig = ''; } }) : null;
    needs.replaceChildren(head, ...(folded ? [] : [...shown.map((r) => needRow(s, r)), ...(more ? [more] : [])]));
  }

  let partyUntil = 0;
  let measured = -Infinity;
  let inScene = false;
  let barUnder = 0, barFoot = 0;
  let phoneClear = 0, turnUnder = 0;
  let keysUnder = 0;
  let underKeys = 0;
  let keysWide = 0;
  let notedTop = 0;
  let menuUp = 0;
  let capUp = 0;
  // The people picked in the new product form, while it is on screen.
  const picked = () => pickedIn(layer);
  // The desk the next hire would take offers it, while somebody could be taken on and nothing is being asked.
  const deskOffer = (s) => (!s.pendingDecision && !needsDesk(s) && s.candidates?.some((c) => !hireBlocker(s, c)) ? nextDesk(s) : null);
  const peopleOpen = () => ui.currentMenu?.() === 'staff';
  // The camera is filming: a loop on the floor would lie across the picture.
  const filming = () => !!(controls.renderer ?? controls.getRenderer?.())?.spotlight?.();
  function renderOffice(s) {
    // Nothing is asked for behind the title screen.
    if (!running()) return office.set([]);
    if (question.open) {
      const cost = previewView?.cells.strain;
      const inside = (id) => !s.staff.find((p) => p.id === id)?.remote;
      const own = (id) => (cost ? shortAmount({ ...cost, amount: previewView.each.get(id) ?? cost.amount }) : '');
      return office.set(previewView ? previewView.who.filter(inside).map((id, i) => ({ id, ring: true, text: i < WORDS ? own(id) : '' })) : []);
    }
    const job = watched && lastS?.projects.find((j) => j.id === watched);
    if (job) return office.set(crewOf(s, job).filter((p) => !p.remote).map((p) => ({ id: p.id, ring: true, text: '' })));
    // While a new product is being put together, the loops show who it would take.
    const chosen = picked();
    if (chosen) return office.set(s.staff.filter((p) => !p.remote && chosen.includes(p.id)).map((p) => ({ id: p.id, ring: true, text: '' })));
    // The office's own asks would lie across a film. The loops above answer what the player is looking at, so they stay.
    if (filming()) return office.set([]);
    if (beforeFirstProduct(s)) {
      const founder = s.staff.find((p) => p.founder && !p.remote && p.mood !== 'away');
      return office.set(founder ? [{ id: founder.id, ring: true, text: 'What are we making?', onClick: () => open('build') }] : []);
    }
    // One person speaks for all who are idle (the list counts the rest), and not over a party.
    const isLeft = left.for(s);
    const held = breathing(s);
    const idle = performance.now() < partyUntil ? [] : idlePeople(s).filter((p) => !p.remote && !held.has(p.id) && !isLeft(`idle:${p.id}`)).slice(0, 1);
    const marks = idle.map((p) => ({ id: p.id, ring: true, text: `Give ${firstName(p)} work`, onClick: () => open('staff', { tab: 'team' }) }));
    const desk = deskOffer(s);
    if (desk) marks.push({ seat: desk, plus: !peopleOpen(), text: 'Hire for this desk', onClick: () => open('staff', { tab: 'hire', desk: true }) });
    office.set(marks);
  }

  let slowAt = -Infinity;
  let calSig = '';
  function update(s) {
    const now = performance.now();
    const d = barDate(s);
    const small = !phoneLayout() && (innerWidth < 1400 || innerHeight < 700);
    const size = phoneLayout() ? 'phone' : small ? 'small' : 'desktop';
    if (root.dataset.size !== size) { root.dataset.size = size; needsSig = ''; }
    calm.set(calmLayout(size));
    calm.update();
    // An upright tablet has no room for the keys beside the bar.
    toggleClass(root, 'hud-narrow', size === 'small' && innerWidth < 1024);
    const q = controls.getQuality?.() === 'low' ? 'low' : 'high';
    if (root.dataset.quality !== q) root.dataset.quality = q;
    const era = s.era?.id ?? 'classic';
    if (root.dataset.era !== era) root.dataset.era = era;

    setText(name, s.companyName || 'Your Lab');
    setText(date, `${d.year} Q${d.quarter} Wk ${d.week}`);
    const ends = endLine(s);
    if (date.dataset.tip !== ends) setTip(date, ends);
    const sum = `${Math.round(s.cash) < 0 ? '-' : ''}$${Math.abs(Math.round(s.cash)).toLocaleString('en-US')}`;
    setText(cash, sum);
    if (money.getAttribute('aria-label') !== `Money: ${sum}`) money.setAttribute('aria-label', `Money: ${sum}`);
    toggleClass(cash, 'hud-neg', s.cash < 0);
    toggleClass(cash, 'hud-long', sum.length > 7);
    const speed = controls.getSpeed?.() ?? 0;
    if (speed > 0) lastSpeed = speed;
    // Before time has started there is nothing to pause or hurry.
    const waiting = clockHeld(s);
    // A drawer can hold the clock at a running speed, so the keys and the line under them say it is stopped.
    heldByDrawer = !s.pendingDecision && !waiting && speed > 0 && !!drawerClose() && ui.isBusy?.() === true;
    speedBtns.forEach((b, i) => {
      toggleClass(b, 'hud-held', SPEEDS[i][0] === (s.pendingDecision || heldByDrawer ? 0 : speed));
      toggleClass(b, 'hud-other', SPEEDS[i][0] > 0 && SPEEDS[i][0] !== lastSpeed);
    });
    // An open panel has the room the line would take.
    const away = speed === 0 && !!controls.awayPaused && !drawerClose();
    toggleClass(root, 'hud-told', away && !s.pendingDecision);
    setHidden(stopped, !s.pendingDecision && !heldByDrawer && !away);
    setText(stopped, s.pendingDecision ? 'Stopped for your answer' : heldByDrawer ? 'Stopped while this is open' : 'Paused while you were away');
    toggleClass(root, 'hud-unstarted', waiting);
    lastS = s;
    builds.update(s, size);
    launchNote.update(s);
    unlockNote.update(s);
    // The notes share the builds' corner, so what steps aside for them steps aside for these.
    const noted = !launchNote.el.hidden || !unlockNote.el.hidden;
    toggleClass(root, 'hud-building', !builds.el.hidden || noted);
    toggleClass(root, 'hud-noted', noted);

    chrome.update(s);
    seedChat(s);
    readNews(now);
    frameOffice(s, now);
    // A scene starting or ending changes what stands under its caption, so it is measured at once.
    const scene = layer.classList.contains('s-spotcap');
    if (scene !== inScene) { inScene = scene; measured = -Infinity; }
    if (now - measured > 250) {
      measured = now;
      // Today's notices hang below `--topbar-h`, so it follows this screen's bar. A phone's notices sit at the
      // bottom, and its panels start under the bar alone.
      const low = size === 'phone' ? [top] : [top, time];
      const under = Math.round(Math.max(...low.map((el) => el.offsetTop + el.offsetHeight)));
      if (under && under !== barUnder) { barUnder = under; layer.style.setProperty('--topbar-h', `${under}px`); }
      // On an upright tablet the keys drop below the bar, which is taller while it carries its calendar row.
      const bar = Math.round(top.offsetTop + top.offsetHeight + 6);
      if ((size === 'small' || calm.on) && bar !== barFoot) { barFoot = bar; layer.style.setProperty('--hud-bar-foot', `${bar}px`); }
      clearNews();
      // A filmed scene's caption and its Skip stand just above the menu.
      const up = Math.round(layer.clientHeight - menu.offsetTop);
      // A hidden menu has no place to measure from.
      if (menu.offsetHeight && up > 0 && up !== menuUp) { menuUp = up; layer.style.setProperty('--hud-menu-up', `${up}px`); }
      // Below the desktop width the news line stands over the menu in the caption's way, so it goes above that too.
      // Upright, a row of keys stands over the menu, and the news over that.
      const over = calm.on ? up + 52 : up;
      // Folded, the chat is a key alone, which still stands there.
      const chat = size === 'desktop' ? [] : [yak, yakKey].filter((el) => el.offsetHeight).map((el) => el.offsetTop);
      const cap = chat.length ? Math.max(over, Math.round(layer.clientHeight - Math.min(...chat))) : over;
      if (menu.offsetHeight && cap > 0 && cap !== capUp) { capUp = cap; layer.style.setProperty('--hud-cap-up', `${cap}px`); }
      // The top bar stops short of the keys, however many there are.
      const wide = time.firstElementChild.offsetWidth;
      if (wide && wide !== keysWide) { keysWide = wide; layer.style.setProperty('--hud-keys-w', `${wide}px`); }
      // With a note up, an upright phone's needs list starts below the keys, the note and what is being built.
      const stands = builds.el.hidden ? time : builds.el;
      const clearOf = Math.round(stands.offsetTop + stands.offsetHeight + 6);
      if (size === 'phone' && (!launchNote.el.hidden || !unlockNote.el.hidden) && clearOf !== notedTop) { notedTop = clearOf; layer.style.setProperty('--hud-needs-top', `${clearOf}px`); }
      // An upright tablet's outage card hangs under the keys and what is being built.
      if (root.classList.contains('hud-narrow') && clearOf !== underKeys) { underKeys = clearOf; layer.style.setProperty('--hud-under-keys', `${clearOf}px`); }
      // A phone's sheet starts under the speed keys.
      const keys = Math.round(time.offsetTop + time.offsetHeight);
      if (size === 'phone' && keys !== keysUnder) { keysUnder = keys; layer.style.setProperty('--hud-keys', `${keys}px`); }
      // A phone's outage card hangs below the head of the needs list, or else below the keys. Sideways it
      // stands beside the keys, so with no list it starts under the bar.
      const head = needs.hidden ? null : needs.firstElementChild;
      // What is being built stands under the speed keys. An open panel moves it across, under the bar's end.
      const beside = size === 'desktop' && layer.classList.contains('s-drawer');
      const under2 = `${beside ? barUnder + 8 : Math.round(time.offsetTop + time.offsetHeight + 6)}px`;
      if (builds.el.style.top !== under2) builds.el.style.top = under2;
      const bare = innerWidth > 480 ? barUnder + 6 : time.offsetTop + time.offsetHeight + (builds.el.hidden ? 0 : builds.el.offsetHeight + 6);
      // Upright, a folded list is at the bottom and clears nothing at the top; an open one hangs from here.
      const atFoot = calm.on && needs.classList.contains('hud-folded');
      if (calm.on) layer.style.setProperty('--hud-list-top', `${Math.round(bare)}px`);
      const clear = head && !atFoot ? needs.offsetTop + head.offsetHeight + 8 : bare;
      if (size === 'phone' && clear !== phoneClear) { phoneClear = clear; layer.style.setProperty('--hud-clear', `${clear}px`); }
      // Upright, the turn and Walk buttons are the only way to turn the view by touch, so they stand under
      // whatever hangs from the top.
      if (size === 'phone' && innerWidth <= 480) {
        const hung = [time, builds.el, needs, layer.querySelector('.inccard')].filter((el) => el?.offsetHeight);
        const turn = Math.round(Math.max(...hung.map((el) => el.offsetTop + el.offsetHeight)) + 6);
        if (hung.length && turn !== turnUnder) { turnUnder = turn; layer.style.setProperty('--hud-turn', `${turn}px`); }
      }
    }
    // A menu holding a panel the player hasn't opened yet carries a dot.
    const fresh = [...(ui.newMenus ?? [])].map(menuFor);
    for (const m of MENUS) toggleClass(items[m.id], 'hud-new', fresh.includes(m.id));
    // A phone's big view closes itself, so the chat is let go only once it has.
    if (layer.classList.contains('hud-chat') && (chatClosed() || (chatFor && !openPrompts(s).length && !chatPanel.maximized))) {
      chatFor = false;
      layer.classList.remove('hud-chat');
    }
    setHidden(mail, !mailOn(s));
    if (!mail.hidden) { const unread = unreadCount(s); setHidden(mailCount, !unread); setText(mailCount, unread); }
    question.update(s, s.pendingDecision && handles(s.pendingDecision) ? s.pendingDecision : null);
    smallAsk.update(s);
    toggleClass(yak, 'hud-small-open', !smallAsk.el.hidden);
    toggleClass(layer, 'hud-asking', question.open);
    toggleClass(layer, 'hud-banded', question.big);
    const preview = previewView?.cells.cash;
    setHidden(delta, !preview);
    toggleClass(weekStat, 'hud-trying', !!preview);
    if (preview) setText(delta, shortAmount(preview));
    const here = arrived(s);
    const seen = seenYet.get(s) ?? seenYet.set(s, new Set()).get(s);
    for (const [k, yes] of Object.entries(here)) if (yes) seen.add(k);
    setHidden(incomeStat, !seen.has('income'));
    // A chat nobody has written in says so, and offers no reply.
    const silent = nothingSaid(s) && !chatList.childElementCount;
    setHidden(hush, !silent);
    setHidden(replyKey, silent);
    if (layer.classList.contains('hud-chat') || yakLevel() === 'off') unread = 0;
    for (const badge of [unreadKey, unreadBox]) { setHidden(badge, !unread); setText(badge, unread > 99 ? '99+' : unread); }
    for (const [m, part, key] of meters) {
      const moved = previewView?.moved[part];
      // A choice that would move a meter brings it up, so the consequence is on screen.
      setHidden(m.el, !seen.has(part) && !moved);
      m.set(s[key], { now, jump: speed >= 4, preview: moved ? s[key] + moved : null });
    }

    if (now - slowAt >= 250) {
      slowAt = now;
      ui.productPage?.update(s);
      const net = weeklyNet(s);
      setText(week, net == null ? '' : fmtMoney(net, { sign: true }));
      toggleClass(week, 'hud-bad', net < 0);
      // Box sales are weekly and not part of the monthly income, so they are named apart from it, or in its
      // place when nothing else earns.
      const live = liveProducts(s);
      const boxed = live.some((p) => p.boxed), boxesOnly = boxed && live.every((p) => p.boxed);
      const sales = boxed ? `${fmtMoney(boxRevenue(s))}/wk` : '';
      setText(incomeName, boxesOnly ? 'Boxes' : 'Income');
      setText(income, boxesOnly ? sales : `${fmtMoney(totalMrr(s))}/mo`);
      setText(boxes, boxed && !boxesOnly ? `+${sales} boxes` : '');
      setHidden(boxes, !boxed || boxesOnly);
      setText(team, `${s.staff.length} of ${capacityOf(s)}`);
      // One face for the team: flat as soon as anyone here is burnt out, coasting or worn out.
      const unhappy = s.staff.filter((p) => p.mood === 'burnout' || p.mood === 'coasting').length;
      const worn = s.staff.filter(wornOut).length;
      const says = unhappy ? `${unhappy} unhappy` : worn ? `${worn} worn out` : null;
      if (says !== moodShown) teamMood.replaceChildren(moodFace(says ? 'coasting' : 'ok', 20, says));
      moodShown = says;
      const flow = s.debtFlow?.net;
      setText(debt.rate, Number.isFinite(flow) && Math.abs(flow) >= 0.05 ? `${flow > 0 ? '+' : ''}${flow.toFixed(1)}/wk` : '');

      const signals = needsSignals(s);
      const broke = s.cash < 0;
      const weeksLeft = broke ? signals.redWeeksLeft : signals.runwayWeeks;
      const counted = weeksLeft != null && (broke || weeksLeft <= RUNWAY_SHOWN);
      setHidden(runway, !counted);
      // Only losing weeks in the red count toward folding, so a week that earns there is holding.
      const holding = broke && net > 0;
      toggleClass(weekStat, 'hud-counted', counted);
      const words = !counted ? '' : holding ? `holding, ${weeksLeft} wk left` : broke ? `${weeksLeft} losing wk left` : weeksLeft ? `${weeksLeft} wk left` : 'under 1 wk left';
      // Measured only when the words or the room for them change. Where an upright phone has no line for
      // them, holding says it shorter.
      const runSig = `${words}|${calm.on}|${innerWidth}|${cash.textContent}|${net}`;
      if (runSig !== runwaySig) {
        runwaySig = runSig;
        setText(runway, words);
        if (calm.on && holding && runway.offsetHeight > 1.5 * parseFloat(getComputedStyle(runway).lineHeight)) setText(runway, `holding ${weeksLeft} wk`);
      }
      toggleClass(runway, 'hud-bad', counted && !holding && (broke || weeksLeft <= 12));
      toggleClass(runway, 'hud-warn', counted && (holding || (!broke && weeksLeft > 12 && weeksLeft <= 30)));

      const list = dates(s, signals.committed);
      const effects = groupEffects(s, Infinity).length;
      // A market trend and Fame are on the card too, once there is something to sell into the market.
      const extra = !seen.has('income') ? null : s.market?.trend && s.market.trend !== 'steady' ? 'Market trend' : s.fame > 0 ? 'Fame' : null;
      const waits = effects > 0 || signals.committed.length > 0 || !!extra;
      // With nothing coming up and nothing to explain, the bar has no calendar strip.
      const coming = B.pace?.enabled && !waiting ? comingUp(s, builds.soonest(s)) : [];
      setHidden(calendar, !waiting && !list.length && !waits && !coming.length);
      setText(about, effects ? 'Effects' : signals.committed.length ? 'Payments' : extra ?? 'Payments');
      // A new company has nothing to put behind the phone's key.
      setHidden(more, !(waits || ['income', 'brand', 'ik'].some((k) => seen.has(k))));
      const sig = waiting ? 'unstarted' : `${waits}|${coming.join('|')}|${list.map((x) => `${x.text}${x.in}`).join('|')}`;
      if (sig !== calSig) {
        calSig = sig;
        calendar.replaceChildren(...(waiting ? [h('span.hud-now', { text: 'Time starts with your first product' })]
          : [...coming.map((text) => h('span.hud-date-mark.hud-coming', { text })),
            ...(coming.length ? [] : [h('span.hud-now', { text: 'Now' })]), ...(waits ? [about] : []), ...list.map((x) => h(`span.hud-date-mark.hud-t-${x.tone}`, { text: `${x.text} in ${x.in} wk` }))]));
      }
      const low = fallenNumbers(s, seen);
      const paid = signals.committed.length;
      const note = [effects && `${effects} effect${effects === 1 ? '' : 's'}`, paid && `${paid} payment${paid === 1 ? '' : 's'}`].filter(Boolean);
      if (`${low}|${note}` !== moreSig) {
        moreSig = `${low}|${note}`;
        toggleClass(more, 'hud-low', !!low.length);
        // With nothing low and nothing waiting, the key says only "Numbers", which the upright bar itself does.
        toggleClass(more, 'hud-plain', !low.length && !note.length);
        more.replaceChildren(...(low.length ? low.map((t) => h('b', { text: t })) : [h('b', { text: 'Numbers' })]),
          ...(low.length ? [] : note.map((t) => h('span', { text: t }))));
        more.setAttribute('aria-label', `Company numbers. ${[...low.map((t) => t.replace('▼', 'down ')), ...note].join('. ')}`);
      }

      // A small question is already on screen in the chat, so it has no row.
      const asked = new Set(openSmall(s).map((p) => `prompt:${p.id}`));
      const rows = firstWeekRows(s, needRows(s, ui.extraNeeds?.(s) ?? [], left.for(s))).filter((r) => !asked.has(r.key));
      // A product's open page already says what is wrong with it.
      const shown = ui.productPage?.openId();
      const danger = rows.find((r) => r.tone === 'danger' && !(r.go?.[0] === 'product' && r.go[1] === shown));
      setHidden(redline, !danger);
      if (danger) setText(redline, danger.note ? `${danger.title}. ${danger.note}` : danger.title);
      // Upright, new danger opens the list once. An outage already has its card, and the list would lie over
      // its costs: it folds as the card arrives, and what came meanwhile opens it when the card has gone.
      if (calm.on) {
        const card = layer.classList.contains('incident-open');
        if (card && !carded) { unfolded = false; needsSig = ''; }
        carded = card;
        const alarms = rows.filter((r) => r.tone === 'danger' && !(r.key === 'outage' && !ui.incidentHidden?.())).map((r) => r.key);
        if (!card) {
          if (alarms.some((k) => !alarmed.has(k))) { unfolded = true; needsSig = ''; }
          else if (alarmed.size && !alarms.length) unfolded = false;
          alarmed = new Set(alarms);
        }
      }
      const folded = question.open || !!drawerClose() || (size !== 'desktop' && !unfolded);
      // On an upright tablet the outage card stands near the line, which would only repeat it.
      const said = folded && root.classList.contains('hud-narrow') && layer.classList.contains('incident-open') && !ui.incidentHidden?.() ? 'outage' : null;
      toggleClass(needs, 'hud-alarm', rows.some((r) => r.tone === 'danger' && r.key !== said));
      const nsig = `${folded}|${said}|${!!ui.incidentHidden?.()}|${rows.map((r) => `${r.key}${r.title}${r.note}${r.verb}`).join(',')}`;
      if (nsig !== needsSig) { needsSig = nsig; renderNeeds(s, rows, folded, said); officeSig = ''; }

      numbers.update(rows);
      const absent = !!s.unlocks && s.unlocks.models == null;
      setHidden(items.models, absent);
      // Following a link into a menu that hasn't arrived brings it, for good.
      const into = menuFor(ui.currentMenu?.() ?? '');
      if (into && menuHidden(s, into, rows)) ui.act({ type: 'seeTip', key: `menu.${into}` });
      for (const id of ['office', 'reports']) setHidden(items[id], menuHidden(s, id, rows));
      // A small screen's opened list, chat question and outage card run down to where the tip sits, so it waits.
      const crowded = size !== 'desktop' && (unfolded || !smallAsk.el.hidden || layer.classList.contains('incident-open'));
      tips.update(s, { clear: running() && !question.open && !drawerClose() && !crowded && quiet() });
      for (const m of MENUS) toggleClass(items[m.id], 'hud-pointed', tips.menu === m.id);
      // It sits just above the menu bar, wherever this size puts that.
      // Where the chat stands in the tip's way (an upright phone, or a small window), the tip goes above the chat.
      // A low window has no room up there, so the chat narrows to stand beside the tip.
      yak.style.maxWidth = '';
      if (!tips.el.hidden) {
        const tip = tips.el.getBoundingClientRect();
        const room = tip.left - yak.getBoundingClientRect().left - 8;
        if (innerHeight <= 500 && room >= 220) yak.style.maxWidth = `${room}px`;
        const box = yak.offsetHeight ? yak.getBoundingClientRect() : null;
        const under = box && box.left < tip.right && box.right > tip.left;
        const floor = under ? Math.min(menu.offsetTop, yak.offsetTop) : menu.offsetTop;
        tips.el.style.bottom = `${root.offsetHeight - (calm.on ? Math.min(floor, menu.offsetTop - 52) : floor) + 10}px`;
      }
    }
    const osig = [watched, running(), filming(), now < partyUntil, question.open, !!previewView, idlePeople(s).map((p) => p.id).join(), left.signature(s), s.week, beforeFirstProduct(s), picked()?.join(), deskOffer(s), peopleOpen()].join('|');
    if (osig !== officeSig) {
      officeSig = osig;
      renderOffice(s);
    }
    office.place(now);
  }

  function say(e, s, { news = false, keep = false, urgent = false, soon = false, stillTrue } = {}) {
    // An open small question's own post is the question above the lines.
    if (openSmall(s).some((p) => p.chatId === e.id)) return;
    const who = s.staff.find((p) => p.id === e.fromId || p.name === e.from);
    const face = who ? portraitImg(who, 34) : h('div.hud-face', null, icon(e.from?.startsWith('@') ? (chatApp(s).id === 'yak' ? BOT_ICON[e.from] ?? 'bot.generic' : 'brand.desknet') : 'bot.news', { size: 24 }));
    // News that leads somewhere carries a button to go there.
    newsLines.push(h(`div.hud-line${news ? '.hud-news' : ''}${keep ? '.hud-kept' : ''}`, null, face,
      h('div', null, h('b', { text: who ? firstName(who) : String(e.from ?? 'News') }), h('span', { text: e.text })),
      e.action ? h('button.hud-btn.hud-show', { type: 'button', text: 'Show me', onclick: e.action }) : null), { keep, text: e.text, urgent, soon, stillTrue });
    yak.classList.remove('hud-quiet');
  }

  // The one line about sales: newer words are written into the line where it stands, so its button stays the one
  // being pressed. It joins the chat once a quarter, so once other news has passed it by it stays gone until the
  // next.
  let salesQuarter = null;
  let salesAction = null;
  function sales({ text, name, person, action, quarter }, s) {
    seedChat(s);
    salesAction = action;
    const face = person ? portraitImg(person, 34) : h('div.hud-face', null, icon('bot.news', { size: 24 }));
    const held = newsLines.find('sales');
    if (held) {
      salesQuarter = quarter;
      held.firstChild.replaceWith(face);
      setText(held.querySelector('b'), name);
      setText(held.querySelector('b + span'), text);
      return;
    }
    const el = h('div.hud-line.hud-news.hud-sales', { 'data-key': 'sales' }, face,
      h('div', null, h('b', { text: name }), h('span', { text })),
      h('button.hud-btn.hud-show', { type: 'button', text: 'Show me', onclick: () => salesAction() }));
    if (salesQuarter === quarter) return;
    salesQuarter = quarter;
    yak.classList.remove('hud-quiet');
    newsLines.push(el, { text });
    if (calm.on && !layer.classList.contains('hud-chat') && yakLevel() !== 'off') unread++;
    freshen();
  }

  // A small window keeps the chat folded, so fresh news unfolds its line for a while.
  const FRESH_MS = 9000;
  let freshUntil = 0;
  function freshen() {
    freshUntil = performance.now() + FRESH_MS;
    yak.classList.add('hud-fresh');
  }

  // The chat and the video call rise into the needs list's room, so the list ends above them. A desktop's chat
  // gives up its older lines first; `waySig` is what that was last worked out from.
  let needsCap = '';
  let waySig = '';
  let wayCap = '';
  function yakGivesWay(call) {
    const others = [call].filter(underNeeds);
    if (!underNeeds(yak) && !others.length) return '';
    const seen = () => [needs.scrollHeight, needs.offsetTop, yak.offsetTop, yak.offsetHeight, smallAsk.el.hidden, chatList.textContent, ...others.map((el) => el.offsetTop)].join('|');
    if (seen() !== waySig) {
      // An open question is what the box is for then, so every line under it may go.
      wayCap = giveWay(needs, yak, { lines: chatList, keep: smallAsk.el.hidden ? 1 : 0, others });
      waySig = seen();
    }
    return wayCap;
  }
  const underNeeds = (el) => el?.offsetHeight && el.offsetLeft < needs.offsetLeft + needs.offsetWidth && needs.offsetLeft < el.offsetLeft + el.offsetWidth;
  function clearNews() {
    const call = layer.querySelector(':scope > .callgrid');
    // Upright, the outage card stops above what rises from the bottom, and scrolls. It gives the turn
    // buttons a row too when that costs it no more than padding: its costs stay in view. Where that would
    // still hide a cost, the news and the call wait and the card runs down to the menu.
    const card = layer.querySelector('.inccard');
    let crowded = false;
    if (card?.offsetHeight) {
      let room = '';
      const under = [yak, call].filter((el) => el?.offsetHeight).map((el) => el.offsetTop);
      if (innerWidth <= 480) {
        // Measured at its full size: squeezed, it would seem to fit, and would be let go again.
        layer.classList.remove('hud-cardfirst');
        const whole = card.scrollHeight + card.offsetHeight - card.clientHeight;
        const floor = menu.offsetHeight ? menu.offsetTop - card.offsetTop - 8 : whole;
        const down = under.length ? Math.min(...under) - card.offsetTop : floor;
        crowded = needs.classList.contains('hud-folded') && whole - (down - 8) > 8;
        room = `${Math.max(0, crowded ? floor : whole - (down - 56) <= 8 ? down - 56 : Math.min(down - 8, floor))}px`;
        if (calm.on) {
          // The row over the menu is always left clear; the news over it waits where it would hide a cost.
          const row = [needs.classList.contains('hud-folded') ? needs : null, yakKey].filter((el) => el?.offsetHeight).map((el) => el.offsetTop);
          // A scene's Skip stands there too, and the card never runs under it.
          const skip = layer.querySelector(':scope > .moment-cap.show');
          const stops = skip?.offsetHeight ? [...row, skip.offsetTop] : row;
          const foot = Math.min(menu.offsetTop - 52, ...stops) - card.offsetTop - 8;
          const free = Math.min(foot, down - 8);
          crowded = needs.classList.contains('hud-folded') && whole - free > 8 && free < foot;
          room = `${Math.max(0, crowded ? foot : free)}px`;
        }
      }
      if (room !== card.style.maxHeight) card.style.maxHeight = room;
    }
    toggleClass(layer, 'hud-cardfirst', crowded);
    let cap = '';
    if (root.dataset.size === 'desktop') cap = yakGivesWay(call);
    else {
      waySig = '';
      for (const el of [chatList, ...chatList.children]) el.classList.remove(SHED);
      yak.classList.remove(BARE);
    }
    if (root.dataset.size !== 'desktop' && !calm.on) {
      // A small window's list ends above an open question too; a touch screen puts one of the two away.
      const news = yak.classList.contains('hud-small-open') && root.dataset.size !== 'small' ? null : yak;
      const tops = [news, call].filter(underNeeds).map((el) => el.offsetTop);
      if (tops.length) cap = listCap(needs, Math.min(...tops) - needs.offsetTop - 8, innerWidth <= 480);
    }
    if (cap === needsCap) return;
    needsCap = cap;
    needs.style.maxHeight = cap;
  }

  // A kept line's time runs only while it can be read: not under a question, a card or a drawer.
  // Asking whether a line shows makes the page lay out, so it is asked a few times a second, not every frame.
  const READ_EVERY_MS = 400;
  let readAt = 0, reading = null, newsAt = 0;
  function readNews(now) {
    // A scene puts the lines away, so a fresh one's time stands still until it ends.
    if (inScene && now - newsAt < 1000 && newsAt < freshUntil) freshUntil += now - newsAt;
    newsAt = now;
    const el = newsLines.holding;
    toggleClass(yak, 'hud-fresh', !!el || now < freshUntil);
    if (!el || el !== reading || !running() || question.open) {
      reading = el;
      readAt = now;
      return;
    }
    if (now - readAt < READ_EVERY_MS) return;
    const dt = Math.min(2 * READ_EVERY_MS, now - readAt);
    readAt = now;
    // A card's backdrop stays in the layer, hidden, between cards.
    if ([...layer.querySelectorAll(':scope > .announce-back, :scope > .modal-back:not(.generic)')].some((x) => x.checkVisibility?.())) return;
    if (el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) return;
    newsLines.seen(dt);
  }

  // A company's chat starts with the last lines of its saved log.
  let chatState = null;
  function seedChat(s) {
    if (s === chatState) return;
    chatState = s;
    unread = 0;
    newsLines.clear();
    salesQuarter = null;
    yak.classList.add('hud-quiet');
    for (const e of (s.chatLog ?? []).slice(-3)) say(e, s);
  }

  // On an upright phone the whole block is too far off to read faces, so an office opens closer in: once
  // for each office a company moves into, after the camera has settled on it. A question lifts the office
  // clear of the card, and puts it back. Sideways the bar and menu leave too little height to close in.
  const CLOSER = 2.4, LIFT = 0.16, SETTLE_MS = 2500;
  let framed = null, office0 = null, officeAt = 0, lifted = null;
  function frameOffice(s, now) {
    if (root.dataset.size !== 'phone') return;
    const r = controls.renderer ?? controls.getRenderer?.();
    const v = r?.view?.();
    if (!v) return;
    if (innerWidth > innerHeight) {
      // A phone turned on its side goes back out; upright again, it closes in again.
      if (framed) r.easeTo(v.x, v.z, v.zoom / CLOSER, 6);
      framed = office0 = lifted = null;
      return;
    }
    const key = `${s.companyName}|${s.officeStage}`;
    if (key !== office0) { office0 = key; officeAt = now; }
    if (framed !== key && now - officeAt > SETTLE_MS) {
      framed = key;
      r.easeTo(v.x, v.z, Math.min(v.zoomMax ?? v.zoom * CLOSER, v.zoom * CLOSER), 6);
      return;
    }
    if (framed !== key) return;
    if (s.pendingDecision && !lifted) {
      lifted = { x: v.x, z: v.z, zoom: v.zoom };
      const by = (innerHeight / 40 / v.zoom) * LIFT * v.officeScale;
      r.easeTo(v.x + by, v.z + by, v.zoom, 6);
    } else if (!s.pendingDecision && lifted) {
      r.easeTo(lifted.x, lifted.z, lifted.zoom, 6);
      lifted = null;
    }
  }

  return {
    update,
    closeDrawer,
    // A question the game has just put forward. Today's chat opens itself for it while it is still open, so
    // this only lets the chat be seen.
    launched(e) { builds.launched(e.productId, e.prevAudienceFit); },
    presented() {
      layer.classList.add('hud-chat');
      chatFor = true;
    },
    handleEvents(events, s) {
      seedChat(s);
      for (const e of events) {
        if (e.type === 'chat') {
          say(e, s);
          if (!layer.classList.contains('hud-chat') && countsAsNew(e, e.channel, yakLevel())) unread++;
        }
        else if (e.type === 'award' || (e.type === 'celebrate' && !e.staffId)) partyUntil = performance.now() + PARTY_MS;
      }
    },
    // The game's news is a line in the chat.
    // urgent (a warning) and important (news with no other home: an unlock, a company moment) wait until they
    // have been readable, under a panel or not. Routine news passes by as an ordinary line.
    news(text, s, action, { urgent = false, important = false, soon = false, stillTrue } = {}) { seedChat(s); if (calm.on && !layer.classList.contains('hud-chat') && yakLevel() !== 'off') unread++;say({ from: 'News', text, action }, s, { news: true, keep: urgent || important || soon, urgent, soon, stillTrue }); freshen(); },
    sales,
    // Whether the player can read this award in the chat: only a full screen shows the chat's lines.
    showsAward: (e) => root.dataset.size === 'desktop' && chatCarriesAward(e),
    handles,
    onKey: (e) => question.onKey(e),
  };
}
