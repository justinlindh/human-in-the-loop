import { pTick, pnow } from './pclock.js';
import { phoneLayout, phoneMedia } from './media.js';
import { trendSummary } from './content.js';
import { availableItems } from './panels/office.js';
// Stylesheets load in file-name order, which is their cascade order.
import.meta.glob('./styles/*.css', { eager: true });
import { h, calendarDate, fmtMoney } from './dom.js';
import { lineChart, sample } from './charts.js';
import { calendarWeek } from '../sim/util.js';
import { endYear } from './storyEnd.js';
import { clockHeld } from '../sim/clock.js';
import { createToasts, toastCondition } from './toasts.js';
import { createChat } from './chat.js';
import { createMenu, MENU } from './menu.js';
import { createHud } from './hud/index.js';
import { sectionsFor, menuHidden, menuFor } from './hud/model.js';
import { PANELS } from './panels/index.js';
import { forgetOverseers } from './panels/automation.js';
import { createPopups, launchToastCarded } from './popups.js';
import { launchHasNoCard } from './launchCard.js';
import { splitUnlocks, pipToast, officePipText } from './unlockPips.js';
import { bringAsk } from './askPresent.js';
import { createSpacing } from './spacing.js';
import { guardPresses } from './pressGuard.js';
import { goalList, goalsCount, endRow } from './panels/goals.js';
import { createGrowth, groupToast, growthToast, growthToastCarded } from './growth.js';
import { createAdvisors } from './advisor.js';
import { createOfficePrompt } from './officePrompt.js';
import { createNewMarks, openedMarks } from './newMarks.js';
import { alreadyKnown, hasNote } from './hud/unlockNote.js';
import { newNotes } from './newNotes.js';
import { createLeftNeeds } from './leftNeeds.js';
import { createPickPeople } from './pickPeople.js';
import { worthChanged } from './jobWorth.js';
import { createProductPage } from './productPage.js';
import { createRunwaySlow, runwaySlowText } from './runwaySlow.js';
import { roleName } from './content.js';
import { icon } from './icons.js';
import { createSettings } from './settings.js';
import { watchFullscreen } from './fullscreen.js';
import { pacingOn } from './pacing.js';
import { createAmbient, routeAmbient } from './ambient.js';
import { createTitle, BUILD_VERSION } from './title.js';
import { createWhatsNew } from './whatsNew.js';
import { createGameOver } from './gameover.js';
import { createBuildMode } from './buildmode.js';
import { createCamRotate } from './camrot.js';
import { createFirstPerson } from './firstPerson.js';
import { createIncidentCard, createResolutions, resolutionBlock, backUpTitle, recoveryText, fixedAfter } from './incident.js';
import { outageHeadline } from '../sim/incidents.js';
import { openTarget } from './openTarget.js';
import { setPortraitSource } from './widgets.js';
import { createAnnouncer } from './announce.js';
import { toastUnlocks } from '../sim/unlocks.js';
import { goalText } from '../sim/goals.js';
import { cashBreakdown } from './cashBreakdown.js';
import { createCallGrid } from './callgrid.js';
import { featUnlock } from './packs.js';
import { createTooltips } from './tooltip.js';
import { createSceneTips } from './sceneTips.js';
import { createMomentCaptions } from './moments.js';
import { createCardHold, isFirstTest } from './firstTest.js';
import { createSwoopFade } from './swoop.js';
import { createTrainingCard } from './trainingCard.js';
import { createGrowthCard } from './growthCard.js';
import { createStopWatch } from './stopWatch.js';
import { retireOptions } from './retire.js';
import { createSalesBeats } from './deals.js';
import { letterArrived, mailOn } from './mail.js';
import { pressesControl, letGoIn, tabWithin } from './switch.js';
import { watchStateClasses } from './stateClasses.js';
import { cardOptions, showCard } from './cards.js';
import { B } from '../sim/balance.js';
import { watchPresses, pressCue } from './pressSound.js';
import { GOALS, GOAL, goalReward, unlockInfo, CATALOG, agentsHere, meaningShown } from './v2content.js';

// UI sound cues go out as window events so the audio lane needs no reference to the UI.
export function sfx(name) {
  window.dispatchEvent(new CustomEvent('hitl:sfx', { detail: pressCue(name) }));
}
watchPresses();

const PANEL_REFRESH_MS = 150;
const ALARM_HOLD_LIMIT_MS = 10000;

export function createUI({ root, getState, dispatch, controls }) {
  const layer = h('div.hitl');
  root.append(layer);
  letGoIn(layer);
  watchStateClasses(layer);
  const cardOpts = cardOptions(globalThis.location?.search);
  if (cardOpts) showCard(layer, cardOpts);
  setPortraitSource(() => controls.renderer ?? controls.getRenderer?.() ?? null);
  const tooltips = createTooltips(layer);
  const captions = createMomentCaptions(layer, {
    getRenderer: () => controls.renderer ?? controls.getRenderer?.() ?? null,
    getSpeed: () => controls.getSpeed?.() ?? 1,
    toast: (text, tone) => toasts.push(text, tone),
    sfx: (k) => ctx.sfx?.(k),
  });

  // Whether a spotlight holds the clock now. main.js knows (a menu lets a moment go while it plays on);
  // a host without that answer falls back to whether one plays.
  const spotlightActive = () => (controls.spotlightHeld ? controls.spotlightHeld() : !!(controls.renderer ?? controls.getRenderer?.())?.spotlight?.());
  // What the player opened (a panel, a modal, build mode, Settings, the big Yak), not the game's own cards.
  const playerMenuOpen = () => !!(menu.current || ctx.modal || buildMode.on || settings.isOpen || chat.maximized);
  // Cards, launch results and the game's toasts wait while a spotlight holds the clock,
  // and while a scene the player let go by opening a menu still plays behind that menu.
  // The score screen is waiting for the end of the run to be filmed: everything else waits behind it.
  let endingHeld = () => false;
  const holdForMoment = () => endingHeld() || spotlightActive() || (playerMenuOpen() && !!(controls.renderer ?? controls.getRenderer?.())?.spotlight?.());
  // Nothing is toasted over an open decision; it waits (a warning stays queued first).
  let decisionOpen = () => false;
  // Set when the screen is on: it takes the game's good news into its chat instead of a toast.
  let chatNews = null;
  const toasts = createToasts(layer, { canShow: () => !holdForMoment() && !decisionOpen(), news: (text, opts) => !!chatNews?.(text, opts), patient: () => !!chatNews });
  const ambient = createAmbient();
  let lastSpeed = 1;

  const ui = {
    setSpeed(k) {
      // While time has not started there is no speed to choose, and nothing to remember for later.
      if (getState() && clockHeld(getState())) return;
      if (B.pace?.enabled) k = Math.min(k, 1);
      if (k > 0) lastSpeed = k;
      controls.setSpeed(k);
      sfx('click');
    },
    togglePause() {
      const cur = controls.getSpeed?.() ?? 0;
      ui.setSpeed(cur === 0 ? lastSpeed || 1 : 0);
    },
    open: (id, arg) => menu.open(id, arg),
    close: () => menu.close(),
  };

  // Every player action goes through here: failures surface their reason as a warn toast.
  // quiet: a caller trying a fallback next handles a refusal itself (no toast or error sound).
  function act(action, { quiet = false } = {}) {
    let res;
    try {
      res = dispatch(action);
    } catch (e) {
      console.warn('dispatch threw', e);
      res = { ok: false, reason: 'Something went wrong' };
    }
    if (res?.ok) worthChanged();
    if ((!res || !res.ok) && quiet) return res ?? { ok: false };
    if (!res || !res.ok) {
      toasts.push(res?.reason ?? 'That did not work', 'warn', { player: true });
      sfx('error');
    }
    return res ?? { ok: false };
  }

  ui.act = (a) => { const r = act(a); if (r.ok) sfx('confirm'); return r; };
  const ctx = {
    getState,
    act,
    toast: (text, tone) => toasts.push(text, tone),
    open: (id, arg) => menu.open(id, arg),
    close: () => menu.close(),
    // Folds the big Yak, so a mode it started (desk placement) isn't hidden under it.
    unmaxYak: () => { if (chat?.maximized) chat.setMax(false); },
    currentMenu: () => menu.current,
    controls,
    sfx,
    meaningLog: new Map(),
    modal: null,
    // A simple modal card for panel-owned dialogs (career paths, training). Returns a close function.
    // `back` adds a button beside the close button that closes the card and then runs it.
    openModal({ title, iconName, body, cls = '', onClose = null, back: goBack = null }) {
      ctx.modal?.close();
      const back = h('div.modal-back.generic');
      const dock = h('div.modal-dock');
      const close = () => {
        back.remove();
        if (ctx.modal?.back === back) { ctx.modal = null; toasts.setDock(menu.current ? menu.dockEl : null); }
        onClose?.();
        sfx('close');
      };
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
      back.append(h(`div.modal${cls ? `.${cls}` : ''}`, null,
        h('div.mhead', null, iconName ? icon(iconName, { size: 24 }) : null, h('h2', { text: title }), h('span.spacer'),
          goBack ? h('button.btn.mback', { type: 'button', text: 'Back', onclick: () => { close(); goBack(); } }) : null,
          h('button.btn.x', { title: 'Close (Esc)', onclick: close }, icon('close'))),
        h('div.mbody', null, body), dock));
      layer.insertBefore(back, toasts.el);
      ctx.modal = { back, close };
      toasts.setDock(dock);
      sfx('open');
      return close;
    },
  };

  const advisors = createAdvisors({
    ctx, getRenderer: () => controls.renderer ?? controls.getRenderer?.() ?? null, panels: PANELS, getSpeed: () => controls.getSpeed?.() ?? 1, held: () => holdForMoment(),
    openGoals: () => goalsModal(),
  });
  ui.advisorButton = advisors.button;
  ui.openAdvisors = () => advisors.open();
  const officePrompt = createOfficePrompt();
  ui.extraNeeds = (s) => officePrompt.rows(s);
  ui.leftNeeds = createLeftNeeds({ act: (a) => act(a, { quiet: true }), live: getState });
  ui.currentMenu = () => menu.current;
  ui.pickPeople = createPickPeople(ctx);
  ui.productPage = createProductPage(ctx);
  ctx.productPage = ui.productPage;
  ctx.leftNeeds = ui.leftNeeds;
  const runwaySlow = createRunwaySlow();

  const bottom = h('div.bottom');
  layer.append(bottom);
  // The bottom row's real height, so the tray can stop above it on short screens.
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => requestAnimationFrame(() => layer.style.setProperty('--bottom-h', `${bottom.offsetHeight}px`))).observe(bottom);
  }
  // An option's opens (a panel, or an item to place) is acted on once the answer succeeds.
  ui.answerPrompt = (promptId, choice) => {
    const opens = getState()?.chatPrompts?.find((p) => p.id === promptId)?.options?.[choice]?.opens;
    if (!act({ type: 'answerPrompt', promptId, choice }).ok) return;
    sfx('confirm');
    if (opens) openTarget(ctx, opens);
  };
  // The first time a reply prompt is actually on screen its expiry may start (shownExpiry, with or without the queue).
  ui.promptShown = (promptId) => { if (pacingOn('shownExpiry')) act({ type: 'promptShown', promptId }); };
  // Going somewhere from the chat or a notice: whatever covers the screen is put away, so the place shows.
  // A question or letter card stays until it is answered, and the place opens after it.
  let goLater = null;
  // The pressed "Show me" whose place is waiting on an answer: its label says so.
  let waitingShow = null;
  const markWaiting = (button) => {
    if (waitingShow) waitingShow.textContent = 'Show me';
    waitingShow = button;
    if (button) button.textContent = 'Opens next';
  };
  const uncover = (go) => {
    markWaiting(null);
    if (popups.asking || announcer.open) { goLater = go; return; }
    popups.dismiss(); chat.setMax(false); ctx.modal?.close(); settings.close(); whatsNew.close(); go();
  };
  const goTo = (panel, arg) => uncover(() => menu.open(panel, arg));
  // "Show me" on a newly opened system: the exact place, down to the tab.
  ui.showUnlock = (key) => {
    if (key === 'research') goTo('build', { tab: 'research' });
    else if (key === 'standups') goTo('policies', { policy: 'daily_standups' });
    else if (key === 'learning') goTo('staff', { tab: 'training' });
    else if (key === 'paths') {
      const senior = getState().staff.find((p) => p.pathPending);
      goTo('staff', senior ? { staffId: senior.id } : undefined);
    } else goTo(key);
  };
  const chat = createChat(bottom, {
    getState,
    onName: (id) => { controls.focusStaff?.(id); goTo('staff', { staffId: id }); },
    onAnswer: ui.answerPrompt,
    onPost: (id) => { const r = act({ type: 'postMessage', id }); if (r.ok) sfx('confirm'); return r; },
    onShown: ui.promptShown,
    secondsLeft: (id) => controls.openLeft?.('prompt', id) ?? null,
  });
  const menu = createMenu({
    panelRoot: layer, panels: PANELS, ctx,
    sections: (id) => {
      const group = sectionsFor(id, getState());
      return group && { ...group, tabs: group.tabs.map((t) => ({ ...t, isNew: t.id !== id && newMenus.has(t.id) })) };
    },
    onChange: (id) => {
      if (id === 'office') officePrompt.opened(getState());
      // The screen has one key over several panels, and opening it takes the key's mark off whichever
      // of them it was about.
      const opened = openedMarks(newMenus, id, menuFor);
      if (opened.length) {
        const notes = opened.flatMap((m) => {
          newMenus.delete(m);
          return marks.opened(m);
        });
        // The screen says at the top of the panel what the mark was about.
        const body = notes.length ?layer.querySelector(':scope > .panel-wrap > .panel .panel-body') : null;
        body?.prepend(...newNotes(notes, { phone: phoneLayout() }));
      }
      sfx(id ? 'open' : 'close');
      if (!popups.open) toasts.setDock(id ? menu.dockEl : null);
    },
  });
  bottom.append(h('div'));

  const buildMode = createBuildMode({ layer, ctx, controls });
  const camRot = createCamRotate({ layer, controls, sfx });
  // In a first-person view only the card on screen takes keys, in the same order as the global handler.
  const firstPerson = createFirstPerson({ layer, controls, ctx, sfx, cardKey: (e) => announcer.onKey(e) || popups.onKey(e) });
  ctx.firstPerson = firstPerson;
  ctx.closeAll = () => { menu.close(); ctx.modal?.close(); buildMode.exit(); };
  ctx.rotateHint = () => camRot.buildHint();
  ctx.rotateHintHide = () => camRot.hideHint();
  // Hover or long-press a person or an item in the office for its tooltip.
  ctx.sceneTips = createSceneTips({
    tooltips, getState, getRenderer: () => controls.renderer ?? null,
    isBlocked: () => buildMode.on || layer.classList.contains('title-mode'),
  });
  const callGrid = createCallGrid({ layer, openStaff: (id) => menu.open('staff', { staffId: id }) });
  const spacing = createSpacing({ attention: () => controls.attention ?? null });
  ctx.spacing = spacing;
  const growth = createGrowth();
  ctx.growth = growth;
  const announcer = createAnnouncer({ layer, sfx, held: holdForMoment });

  // Progressive unlocks. A state without unlocks (the v1 sim) shows every menu.
  const UNLOCK_HOST = { meaning: 'staff', marketing: 'marketing', ops: 'ops', models: 'models', automation: 'automation', research: 'build', paths: 'staff', standups: 'policies', learning: 'staff' };
  const hostOf = (key) => UNLOCK_HOST[key] ?? (key.startsWith('policy.') ? 'policies' : null);
  const newMenus = new Set();
  ui.newMenus = newMenus;
  const marks = createNewMarks();
  // The mark for something new, which stays until the player opens that menu.
  function markNew(id, note) {
    if (menu.current === id) return;
    newMenus.add(id);
    marks.add(id, note);
  }
  const unlockNote = (key) => { const u = unlockInfo(key); return `${/^New\b/.test(u.title) ? '' : 'New: '}${u.title}. ${u.why ?? ''}`.trim(); };
  let squadsToldWeek = null;
  let menuSig = null;
  function syncMenus(state) {
    const u = state.unlocks;
    const policiesIn = !!u && Object.keys(u).some((k) => k.startsWith('policy.') || k === 'standups');
    const sig = u ? Object.entries(u).map(([k, week]) => `${k}:${week}`).sort().join() : 'all';
    if (sig === menuSig) return;
    menuSig = sig;
    for (const id of ['marketing', 'ops', 'models']) menu.setVisible(id, !u || u[id] != null);
    // Policies and Automation each open once their first unlock arrives.
    menu.setVisible('policies', !u || policiesIn);
    menu.setVisible('automation', !u || u.automation != null);
  }
  // One tick's unlocks and era arrive together (both are immediate events). An era card lists the
  // unlocks that came with it; without an era, a whole new system is one news line.
  // A new policy after the first is a toast (the Policies NEW mark points the way); the
  // first one is news, since it brings the Policies menu itself.
  function onUnlocksAndEra(keys, era, state) {
    if (keys.length) syncMenus(state);
    const quiet = toastUnlocks(state, keys, era);
    for (const key of quiet) {
      markNew('policies', unlockNote(key));
      toasts.push(`${unlockInfo(key).title}. It's in Policies.`, 'good', { important: true, action: () => goTo('policies') });
    }
    keys = keys.filter((k) => !quiet.includes(k));
    let items = keys.map((key) => {
      const host = hostOf(key);
      if (host) markNew(host, unlockNote(key));
      const label = host ? (MENU.find((m) => m.id === host)?.label ?? host) : null;
      return { key, menuId: host, menuLabel: label };
    });
    // Only a whole new system (a menu appearing, Meaning) is news without an era;
    // the rest wait behind the menu's New pip and one toast.
    // A system with its own note is told there and nowhere else.
    items = items.filter((it) => !hasNote(state, it.key));
    keys = keys.filter((k) => !hasNote(state, k));
    const split = splitUnlocks(items, era);
    const pipped = pipToast(split.pip, (k) => unlockInfo(k).title);
    if (pipped) toasts.push(pipped.text, 'good', { important: true, action: pipped.menuId ? () => goTo(pipped.menuId) : undefined });
    items = split.card;
    keys = keys.filter((k) => items.some((it) => it.key === k));
    // Meaning is always told on its own, after the era card when they arrive together.
    const revealMeaning = keys.includes('meaning');
    if (era) {
      const d = state.pendingDecision;
      const own = d && d.eventId === `era_${era.eraId}` ? d.title : null;
      announcer.era(era.eraId, state.week, own, keys.filter((k) => k !== 'meaning'), calendarDate(state));
      if (revealMeaning) markNew('staff');
    }
    const told = era ? [] : items;
    if (era && revealMeaning) told.push({ key: 'meaning', menuId: 'staff', menuLabel: 'Staff' });
    if (!told.length) return;
    const [first] = told;
    const u = unlockInfo(first.key);
    const names = told.length === 1 ? u.title : told.map((it) => unlockInfo(it.key).title).join(', ');
    // Some titles already begin with "New".
    const lead = /^New\b/.test(names) ? '' : 'New: ';
    const text = `${lead}${names}. ${told.length === 1 ? u.why ?? '' : ''}`.trim();
    hud.news(text, state, first.menuId ? () => goTo(first.menuId) : null, { important: true });
  }

  const REWARD_TEXT = {
    finger_traps: (n) => `${n} won a Chinese finger trap. It is still on their finger.`,
    balloons: (n) => `${n} found balloons tied to their chair. Nobody will say who did it.`,
    melon_bar: (n) => `${n} earned a melon bar. It is exactly what it sounds like.`,
    music_night: (n, c) => `${c} had a music night. Someone brought a keytar.`,
    caricature: (n) => `${n} got a framed caricature. The nose is generous.`,
    waffle_party: (n, c) => `${c} threw a Waffle Party. Output dipped for an afternoon; nobody minded.`,
  };

  function goalsModal() {
    // Goals are a tab in Company, once that menu is there; until then, the box.
    const s = getState();
    if (!menuHidden(s, 'reports')) { menu.open('goals'); return; }
    ctx.openModal({ title: `Goals: ${goalsCount(s)}`, iconName: 'star', body: h('div', null, goalList(s), endRow(s)), cls: 'small' });
  }
  ui.openGoals = goalsModal;
  // The cash chip opens the full money chart: all the history there is, sampled to fit.
  function moneyModal() {
    const s = getState();
    const hist = sample(s.history ?? []);
    const body = h('div.moneychart', null, h('div.small.muted', { text: `Cash now ${fmtMoney(s.cash)}. Below the breakdown: cash at the end of each week.` }), cashBreakdown(s));
    ctx.openModal({ title: 'Money', iconName: 'money', body, cls: 'small' });
    // The chart is drawn once the card is on screen, so it fits the card's real width.
    const W = Math.max(240, Math.floor(body.clientWidth || 320) - 4);
    body.append(lineChart({ weeks: hist.map((x) => calendarWeek(s, x.week)), w: W, h: Math.round(W * 0.55), fmt: (v) => fmtMoney(v), series: [{ color: '#e8930c', values: hist.map((x) => x.cash) }] }));
  }
  ui.openMoney = moneyModal;
  ui.openNumbers = (body) => ctx.openModal({ title: 'Company numbers', iconName: 'money', body, cls: 'small hud-sheetmodal' });
  ctx.build = buildMode;
  ctx.isBusy = () => isBusy();

  const resolutions = createResolutions();
  const incidentCard = createIncidentCard({ layer, ctx });
  // The tray's outage card brings a hidden incident card back, else opens Ops.
  ui.showIncident = () => { if (incidentCard.hidden) incidentCard.reveal(); else menu.open('ops'); };
  ui.incidentHidden = () => incidentCard.hidden;
  // Where an incident notice leads: the live card while that outage runs, else the log in Ops, or the
  // product's page before Ops opens.
  function showIncidentOf(productId) {
    uncover(() => {
      const live = productId != null && getState().outage?.productId === productId;
      if (live && (incidentCard.hidden || menu.current)) { menu.close(); incidentCard.reveal(); }
      else if (menu.isVisible('ops')) menu.open('ops');
      else if (productId != null) ctx.productPage.open(productId);
    });
  }
  const hud = createHud({
    layer, getState, controls, ui, chatPanel: chat, running: () => !title.isOpen,
    resolutionFor: (d, s) => resolutions.forDecision(d, s),
    choose: (i) => { if (act({ type: 'resolveDecision', choice: i }).ok) sfx('confirm'); },
    // No card, film or placement has the screen, so a tip can be read.
    // A result line stands where a phone's tip does.
    quiet: () => !(captions.resultUp || holdForMoment() || spotlightActive() || ctx.modal ||buildMode.on || announcer.open || popups.open || popups.launchOpen || popups.letterOpen || settings.isOpen),
  });
  ctx.closeDrawer = hud.closeDrawer;
  chatNews = (text, opts) => {
    if (title.isOpen || !getState()) return false;
    hud.news(text, getState(), opts.action, { important: opts.important, stillTrue: opts.stillTrue });
    return true;
  };
  const popups = createPopups({ layer, ctx, toasts, resolutionFor: (d, s) => resolutions.forDecision(d, s), restoreDock: () => toasts.setDock(menu.current ? menu.dockEl : null), elsewhere: (d) => !!hud.handles(d), decisionKey: (e) => !!hud.onKey(e) });
  decisionOpen = () => popups.open;
  ui.openLaunch = (productId) => popups.openLaunch(productId);
  ui.missedLaunches = popups.missed;
  const testHold = createCardHold(() => controls.renderer ?? controls.getRenderer?.() ?? null);
  let testResult = false; // the next toast is the user test's result, shown by the caption instead
  const gameover = createGameOver({ layer, controls, sfx, act, onHold: () => swoopFade.hide(), parts: () => true, putAway: () => toasts.clear() });
  endingHeld = () => gameover.holding;
  const trainingCard = createTrainingCard(layer, { getState, getRenderer: () => controls.renderer ?? controls.getRenderer?.() ?? null });
  const growthCard = createGrowthCard(layer, { getState, getRenderer: () => controls.renderer ?? controls.getRenderer?.() ?? null });
  const stopWatch = createStopWatch({ getState, getSpeed: () => controls.getSpeed?.() ?? 1 });
  ctx.pathPicked = stopWatch.pathPicked;
  // True while the camera is close on an incident: its question waits for the shot to end. A hold that
  // outlasts the limit is not believed, since the clock is stopped on a question nobody can see.
  let alarmSince = null;
  const alarmHold = () => {
    if ((controls.renderer ?? controls.getRenderer?.())?.alarmHold?.() !== true) { alarmSince = null; return false; }
    alarmSince ??= pnow();
    return pnow() - alarmSince < ALARM_HOLD_LIMIT_MS;
  };
  const swoopFade = createSwoopFade(layer, () => !!(popups.open || announcer.open || (getState()?.pendingDecision && !alarmHold()) || getState()?.gameOver) && !gameover.veiled, () => gameover.veiled);
  const whatsNew = createWhatsNew({ layer, sfx, version: BUILD_VERSION });
  const settings = createSettings({ layer, controls, sfx, getState, toast: (text, tone) => toasts.push(text, tone), whatsNew });
  watchFullscreen(layer);
  ui.openSettings = () => settings.open();
  ui.isMuted = () => settings.isMuted();
  ui.toggleMute = () => { settings.setMuted(!settings.isMuted()); sfx('click'); };
  const title = createTitle({
    getState,
    layer, controls, sfx,
    whatsNew,
    leftNeeds: ui.leftNeeds,
    toast: (text, tone) => toasts.push(text, tone),
    openSettings: () => settings.open(),
    // Continue goes straight back to the game: the title card already said what waits.
    onStart: () => {
      title.hide();
      controls.setSpeed(B.pace?.enabled ? 1 : settings.values.speed ?? 1);
    },
  });

  // Overlays take keys in stacking order: settings, title, popups, game over.
  ui.modalKey = (e) => {
    if (ctx.modal) { if (e.key === 'Escape') ctx.modal.close(); if (e.key === 'Tab') tabWithin(ctx.modal?.back ?? layer, e.shiftKey); if (!pressesControl(e)) e.preventDefault(); return true; }
    if (settings.isOpen) { if (e.key === 'Escape') settings.close(); if (e.key === 'Tab') settings.tab(e.shiftKey); if (!pressesControl(e)) e.preventDefault(); return true; }
    if (title.isOpen) return true;
    if (chat.onKey(e)) return true;
    if (popups.onKey(e)) return true;
    if (gameover.open || gameover.holding) { if (e.key === 'Tab') tabWithin(gameover.el, e.shiftKey); if (!pressesControl(e)) e.preventDefault(); return true; }
    return false;
  };

  // Toasts paint above panels and the modal backdrop.
  layer.append(toasts.el);

  // A card's backdrop covers the news lines, which stay readable through it, so a press on a line's
  // button belongs to the button and not to the backdrop.
  const BACKDROPS = '.modal-back, .announce-back';
  const showUnder = (e) => {
    if (!e.target.matches?.(BACKDROPS)) return null;
    const under = document.elementsFromPoint?.(e.clientX, e.clientY).find((el) => !el.closest(BACKDROPS));
    return under?.closest('.hud-show, .hud-morenews') ?? null;
  };
  guardPresses(layer);
  layer.addEventListener('pointerdown', (e) => { if (showUnder(e)) e.stopPropagation(); }, true);
  layer.addEventListener('click', (e) => {
    const button = showUnder(e);
    if (!button) return;
    button.click();
    if ((popups.asking || announcer.open) && button.classList.contains('hud-show')) markWaiting(button);
  });

  function onKey(e) {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
      if (e.key === 'Escape') t.blur();
      return;
    }
    if (!ctx.modal && announcer.onKey(e)) return;
    if (ui.modalKey?.(e)) return;
    if (buildMode.onKey(e)) return;
    if (menu.onKey(e)) { e.preventDefault(); return; }
    if (e.key === 'Escape') { if (menu.close()) e.preventDefault(); return; }
    if (e.code === 'Space' && !pressesControl(e)) { e.preventDefault(); ui.togglePause(); return; }
    if (e.key === '1') return ui.setSpeed(1);
    if (e.key === '2') return ui.setSpeed(2);
    if (e.key === '3') return ui.setSpeed(4);
    if (e.key === 'c' || e.key === 'C') return chat.toggle();
    if (e.key === 'h' || e.key === 'H') return advisors.open();
    if ((e.key === 'i' || e.key === 'I') && mailOn(getState())) return menu.toggle('mail');
    const m = MENU.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
    if (m) { e.preventDefault(); buildMode.exit(); menu.toggle(m.id); }
  }
  addEventListener('keydown', onKey);


  // Per-person meaning samples, one per week, for the staff sparkline. UI-side only.
  let loggedWeek = -1;
  let loggedState = null;
  function logMeaning(state) {
    // A new or loaded game is a new state object whose staff ids restart, so drop old samples.
    if (state !== loggedState) {
      loggedState = state; ctx.meaningLog.clear(); loggedWeek = -1; chat.reset(state);
      announcer.reset(); spacing.reset(); growth.reset(); trainingCard.clear(); growthCard.clear(); stopWatch.reset(); forgetOverseers(); advisors.reset(); officePrompt.reset(); runwaySlow.reset(); buildMode.exit(); menuSig = null; goLater = null;
      newMenus.clear();
      for (const id of marks.load(state)) newMenus.add(id);
      for (const key of alreadyKnown(state)) act({ type: 'seeTip', key }, { quiet: true });
    }
    marks.sync(state);
    if (state.week === loggedWeek) return;
    loggedWeek = state.week;
    const log = ctx.meaningLog;
    for (const p of state.staff) {
      let arr = log.get(p.id);
      if (!arr) log.set(p.id, (arr = []));
      arr.push(p.meaning);
      if (arr.length > 52) arr.shift();
    }
    if (log.size > state.staff.length + 20) {
      const ids = new Set(state.staff.map((p) => p.id));
      for (const id of log.keys()) if (!ids.has(id)) log.delete(id);
    }
  }

  // The stylesheet's phone layout (narrow, or short in landscape).
  const PHONE = phoneMedia();

  // New office items: when the stage, the first award, or the era opens items up, announce them.
  // A different state object (a new game or a load) resets the baseline without announcing.
  let itemsState = null, itemsSig = null, itemsSeen = null;
  function checkNewItems(state) {
    if (state !== itemsState) { itemsState = state; itemsSig = null; itemsSeen = null; }
    const sig = `${state.office?.stage ?? state.officeStage ?? 0}|${(state.stats?.awards ?? 0) > 0}|${state.era?.id}`;
    if (sig === itemsSig) return;
    itemsSig = sig;
    const now = availableItems(state);
    const fresh = itemsSeen ? now.filter((id) => !itemsSeen.has(id)) : [];
    itemsSeen = new Set(now);
    if (!fresh.length) return;
    // New items are a New pip on Office and one toast, not a card.
    const text = officePipText(fresh.map((id) => CATALOG[id]?.name).filter(Boolean));
    if (!text) return;
    if (menu.current !== 'office') newMenus.add('office');
    toasts.push(text, 'good', { action: () => goTo('office', { focus: fresh[0] }) });
  }

  let lastPanelAt = -Infinity;
  let lastFrame = null;
  let lastMovePip = false;
  // The title can show a company behind it: a save, or the one being founded. Nothing here reads it, so
  // it raises no notice or sound and leaves no record. Only what the last game left up is closed.
  let quietedFor = null;
  function onTitle(state) {
    if (state !== quietedFor) {
      quietedFor = state;
      const calm = { ...state, pendingDecision: null, gameOver: null, outage: null };
      gameover.update(calm);
      incidentCard.update(calm, true);
    }
    toasts.prune();
    const quality = controls.getQuality?.() === 'low' ? 'low' : 'high';
    if (layer.dataset.quality !== quality) layer.dataset.quality = quality;
  }
  function update(state) {
    const frameAt = performance.now();
    const dt = lastFrame === null ? 0 : Math.min(250, frameAt - lastFrame);
    lastFrame = frameAt;
    pTick(dt);
    if (layer.classList.contains('title-mode')) { onTitle(state); return; }
    quietedFor = null;
    const running = !holdForMoment() && (ctx.controls?.getSpeed?.() ?? 1) > 0 && !isBusy() && !state.pendingDecision && !state.gameOver;
    spacing.tick(dt, running, !!(popups.open || announcer.open || state.pendingDecision), state.week);
    const slow = running ? runwaySlow.check(state, ctx.controls?.getSpeed?.() ?? 1) : null;
    if (slow) {
      lastSpeed = 1;
      ctx.controls.setSpeed(1);
      toasts.push(runwaySlowText(slow.weeks), 'warn', { player: true, action: () => ui.openMoney?.() });
    }
    captions.update();
    if (!holdForMoment()) announcer.pump();
    checkNewItems(state);
    // Phones hide toasts while a card is up (the stylesheet reads this class).
    if (layer.classList.contains('popup-open') !== !!popups.open) layer.classList.toggle('popup-open', !!popups.open);
    toasts.prune();
    // An upright phone's camera keys stand where the notices do; an open panel shows them in its own strip.
    const camOut = layer.classList.contains('hud-camopen') && !layer.classList.contains('s-drawer');
    toasts.setHidden(swoopFade.hiding || (PHONE.matches && (buildMode.on || !!popups.open || camOut)));
    toasts.setWeek(state.week);
    advisors.update(state);
    // The office move's New pip follows its Needs you row, as a mark that opening Office takes off.
    const movePip = !!officePrompt.current(state);
    if (movePip !== lastMovePip) {
      lastMovePip = movePip;
      if (movePip) markNew('office');
    }
    // Low quality is read by the stylesheet (beads lose their shine).
    const quality = controls.getQuality?.() === 'low' ? 'low' : 'high';
    if (layer.dataset.quality !== quality) layer.dataset.quality = quality;
    gameover.update(state);
    // A question from the week the run ended comes up once the score has.
    // The first user test's card waits while the player watches the stranger.
    const asked = testHold.holds(state) || alarmHold() ? { ...state, pendingDecision: null } : state;
    if (!gameover.holding) popups.update(asked, { holdLaunch: holdForMoment() || settings.isOpen });
    if (goLater && !popups.open && !announcer.open) { const go = goLater; goLater = null; uncover(go); }
    // The chat's "Reply" cannot open over a card that waits for an answer, so it is not offered then.
    if (layer.classList.contains('card-asks') !== popups.asking) layer.classList.toggle('card-asks', popups.asking);
    // A phone's card gets the room between the top bar and the bottom row, so Yak folds while one is up.
    chat.hold(PHONE.matches && !!(popups.open || announcer.open));
    swoopFade.update();
    hud.update(asked);
    buildMode.update(state);
    const covered = !!(menu.current || ctx.modal || announcer.open || popups.open || settings.isOpen || chat.maximized);
    incidentCard.update(state, covered || buildMode.on || gameover.open);
    // On a narrow upright phone the pad stands below the card, so it stays.
    camRot.update(covered || (incidentCard.open && PHONE.matches && innerWidth > 480));
    firstPerson.update(covered || buildMode.on || gameover.open || firstPerson.active, popups.open || announcer.open || gameover.open);
    syncMenus(state);
    callGrid.update(state, !!(menu.current || ctx.modal || buildMode.on || announcer.open || popups.open || gameover.open));
    logMeaning(state);
    const now = pnow();
    if (now - lastPanelAt >= PANEL_REFRESH_MS) {
      lastPanelAt = now;
      menu.update(state);
      chat.update(state);
    }
  }

  // Growth (#549): level-ups only mark Staff as new; a promotion, trait or trained skill gets one
  // toast per person with their portrait, which opens their card.
  const GROWTH = new Set(['levelUp', 'promoted', 'traitEarned', 'skillTrained', 'trainingLanded']);
  function onGrowth(events, state) {
    const carded = trainingCard.carded(state.week);
    const evs = events.filter((e) => GROWTH.has(e.type));
    if (!evs.length) return;
    const told = growthCard.carded(state.week);
    // A group back from a big training is one message, unless a card already tells it.
    const groups = new Map();
    for (const e of evs) {
      if (e.type !== 'trainingLanded' || !e.group) continue;
      if (!groups.has(e.group)) groups.set(e.group, []);
      groups.get(e.group).push(e);
    }
    const together = new Set();
    for (const landed of groups.values()) {
      for (const e of landed) together.add(e.staffId);
      if (landed.some((e) => carded.has(e.staffId))) continue;
      const nameOf = (id) => state.staff.find((x) => x.id === id)?.name ?? 'Someone';
      const p = state.staff.find((x) => x.id === landed[0].staffId);
      toasts.push(groupToast(landed, nameOf), 'good', { person: p, important: true, action: () => goTo('staff', { staffId: landed[0].staffId }) });
    }
    for (const b of growth.add(evs, state.week, carded, told)) {
      const p = state.staff.find((x) => x.id === b.staffId);
      if (!p || together.has(b.staffId)) continue;
      const text = growthToast(p.name, b, roleName(p.role));
      if (text) toasts.push(text, 'good', { person: p, action: () => goTo('staff', { staffId: p.id }) });
    }
    // News the growth card tells raises no "new" mark either.
    if (evs.every((e) => told.has(e.staffId))) return;
    if (menu.current !== 'staff') newMenus.add('staff');
  }

  // Sales: every week goes in #wins, and a deal that matters updates the small chat's one sales line.
  const salesBeats = createSalesBeats();
  function onDeals(events, state) {
    const { line, wins } = salesBeats(events, state);
    wins.forEach((text, i) => chat.add({ channel: 'wins', from: '@sales', text, id: `deal${state.week}-${i}` }, state.week));
    if (line && !title.isOpen) hud.sales({ ...line, action: () => goTo('reports', { productId: line.productId }) }, state);
  }

  function handleEvents(events, state) {
    const unlockKeys = events.filter((e) => e.type === 'unlock').map((e) => e.key);
    const era = events.find((e) => e.type === 'era') ?? null;
    if (unlockKeys.length || era) onUnlocksAndEra(unlockKeys, era, state);
    hud.handleEvents(events, state);
    onGrowth(events, state);
    onDeals(events, state);
    // A letter arrives with a soft ping only: the Mail button counts it.
    if (letterArrived(events, state)) sfx('blip');
    // The sim records the squads unlock without an event; the week it lands gets one toast.
    if (state.unlocks?.squads === state.week && squadsToldWeek !== state.week && state.week > 0) {
      squadsToldWeek = state.week;
      toasts.push('Squads are here: group people into teams that work as a unit. They are in Staff.', 'good', { action: () => goTo('staff', { tab: 'squads' }) });
      if (menu.current !== 'staff') newMenus.add('staff');
    }
    // The launch card carries the news, so the sim's "<name> launched!" toast is dropped
    // for a product the card is about.
    const carded = [];
    for (const e of events) {
      switch (e.type) {
        case 'squadFreed': {
          const sq = state.squads?.find((x) => x.id === e.squadId);
          if (!sq) break;
          const crew = (e.crewIds ?? []).map((id) => state.staff.find((p) => p.id === id)?.name.split(' ')[0]).filter(Boolean);
          toasts.push(`${sq.name} is free: start something.${crew.length ? ` ${crew.join(', ')} ${crew.length === 1 ? 'stays' : 'stay'} on maintenance.` : ''}`, 'good',
            { action: () => goTo('staff', { tab: 'squads', squadId: sq.id }) });
          break;
        }
        case 'squadBenchEnded': {
          const sq = state.squads?.find((x) => x.id === e.squadId);
          if (sq) toasts.push(`${sq.name}'s break is over: back to their usual work.`, 'info', { action: () => goTo('staff', { tab: 'squads', squadId: sq.id }) });
          break;
        }
        case 'decisionResolved': testResult = isFirstTest(e) && e.choice === 0; break;
        case 'toast': {
          if (testResult) { testResult = false; captions.result(e.text); break; }
          // A new market trend's toast also says what it does to products.
          const trend = e.trendId ?? (/^Trend: /.test(e.text) ? state.market?.trend : null);
          const text = trend && trend !== 'steady' ? `${e.text} ${trendSummary(trend)}` : e.text;
          // Status news (progress, time off, moods, trends) goes to the world; a toast without a topic, or news
          // nothing draws, stays a toast.
          if (routeAmbient(ambient, e, state)) break;
          if (launchToastCarded(carded, e.text)) break;
          if (growthToastCarded(state, growthCard.carded(state.week), e.text)) break;
          const out = state.outage;
          const down = out && e.tone === 'bad' && e.text.startsWith(outageHeadline(state.products.find((x) => x.id === out.productId), out.kind));
          hud.news(text, state, down ? () => showIncidentOf(out.productId) : null, { urgent: e.tone === 'warn' || e.tone === 'bad', stillTrue: toastCondition(e.text, getState, e.subjectId) });
          break;
        }
        case 'chat': chat.add(e, e.week ?? state.week); break;
        case 'askPresented': {
          // A small question has a box of its own on the screen, so Yak stays shut for it.
          bringAsk(e, state, { openMail: ({ mailId }) => popups.openLetter(state, mailId), revealPrompt: (id) => { hud.presented(); chat.revealPrompt(id); }, smallBox: true });
          break;
        }
        case 'say': callGrid.say(e, state); break;
        case 'conferenceBack': {
          const p = state.staff.find((s) => s.id === e.staffId);
          const rose = Math.round(e.meaning.to) - Math.round(e.meaning.from);
          if (p) toasts.push(`${p.name} is back from the conference${meaningShown(state) && rose > 0 ? `: Meaning +${rose}` : ''}.`, 'good', { person: p, action: () => goTo('staff', { staffId: p.id }) });
          break;
        }
        // A card-less gag: a bubble over its subject. The sim's Yak line already names it, so an unclaimed one needs no toast.
        case 'quietEvent': routeAmbient(ambient, e, state); break;
        case 'hire': {
          const p = state.staff.find((s) => s.id === e.staffId);
          if (p) toasts.push(`${p.name} joined the team!`, 'good', { subject: String(p.id) });
          break;
        }
        case 'incidentResolved': {
          resolutions.add(e);
          // A severe incident's resolution heads the postmortem decision that follows; a minor one gets a toast.
          if (e.severity >= 4) break;
          if (routeAmbient(ambient, e, state)) break;
          const weeks = fixedAfter(state, e);
          toasts.push(`${recoveryText(state, e)}${weeks == null ? '' : weeks ? ` after ${weeks} week${weeks === 1 ? '' : 's'}` : ' within the week'}.`, 'good', {
            action: () => {
              let close = null;
              const ok = h('button.btn.go', { onclick: () => close?.() }, 'Got it');
              close = ctx.openModal({ title: backUpTitle(state, e), iconName: 'check', cls: 'small incdone',
                body: h('div', null, resolutionBlock(ctx.getState(), e), h('div.row', null, h('span.spacer'), ok)) });
            },
          });
          break;
        }
        case 'incident': {
          const p = state.products.find((x) => x.id === e.productId);
          if (routeAmbient(ambient, e, state)) break;
          toasts.push(e.caught ? `Someone checking the ${agentsHere(state) ? 'agents' : 'work'} caught an incident${p ? ` on ${p.name}` : ''}!` : `Incident${p ? ` on ${p.name}` : ''} (SEV${6 - e.severity})`, e.caught ? 'good' : 'bad',
            { action: () => showIncidentOf(e.productId) });
          break;
        }
        case 'award':
          // Not said twice: the news line may already carry it.
          if (!hud.showsAward(e)) toasts.push(e.text, 'good', { always: true, glyph: 'award' }); break;
        case 'launch': {
          // A new product gets the launch card. An update never does: a "shipped" bubble over the team says it
          // (with the version before's score, when the sim gives one), and the sim's toast stays only when
          // nothing draws the bubble.
          const p = state.products.find((x) => x.id === e.productId);
          if (p && p.version > 1) {
            // The build card says how these people take it now.
            hud.launched(e);
            if (routeAmbient(ambient, e, state, { prevScore: e.prevScore ?? undefined })) carded.push(p.name);
            break;
          }
          // The HUD keeps a note instead of a card for the launches the sim marks as minor.
          if (!launchHasNoCard(e)) popups.queueLaunch(e.productId);
          if (p) carded.push(p.name);
          break;
        }
        case 'featEarned': {
          // A feat earned in this run unlocks a pack for the next companies; the record says whether it is new.
          const unlock = featUnlock(undefined, e.featId);
          if (unlock) {
            toasts.push(unlock.text, 'good');
            // After this batch reaches the audio director, so the sting waits for any stinger the batch starts.
            queueMicrotask(() => sfx(unlock.sound));
          }
          break;
        }
        case 'goal': {
          const g = GOAL[e.goalId];
          if (e.goalId === 'ten_years') {
            const open = retireOptions(state).ipo?.ok ? ' An IPO is available right now.' : '';
            const news = `Ten years in! You can now retire: go public or sell, from Company reports.${open} Or keep building: the story ends in ${endYear(state)}.`;
            markNew('reports', news);
            hud.news(news, state, () => goTo('reports'), { soon: true });
          }
          const reward = goalReward(g);
          toasts.push(`Goal complete: ${g ? goalText(state, g).name : e.goalId}${reward ? ` (${reward})` : ''}`, 'good', { action: () => uncover(goalsModal) });
          sfx('coin');
          break;
        }
        case 'incentive': {
          // Incentives Program moments: the small rungs toast, the Waffle Party gets a card.
          const who = state.staff.find((p) => p.id === e.staffId);
          const text = REWARD_TEXT[e.reward]?.(who?.name?.split(' ')[0] ?? 'Someone', state.companyName) ?? 'A little reward went out.';
          // The sim toasts each reward itself; only the top rung is news here.
          if (e.reward === 'waffle_party') { markNew('policies', text); hud.news(text, state, () => goTo('policies'), { soon: true }); }
          sfx('coin');
          break;
        }
        case 'advice': advisors.onEvent(e); break;
        case 'officeUpgrade':
          // The move is a big moment: clear the screen so it plays in view.
          menu.close(); ctx.modal?.close(); settings.close(); buildMode.exit(); if (chat.maximized) chat.setMax(false);
          toasts.push('Moved into a bigger office!', 'good');
          break;
        default: break;
      }
    }
  }

  // True while the player is busy in a menu, so main.js holds time. Not the title screen, and
  // not the decision popup (the sim already waits for decisions).
  function isBusy() {
    if (settings.values.pauseMenus === false) return false;
    return !!(menu.current || ctx.modal || buildMode.on || announcer.open || popups.launchOpen || popups.letterOpen || settings.isOpen || chat.maximized);
  }
  ui.isBusy = isBusy;

  const api = {
    // Whether the player opened something (a panel, a modal, build mode, Settings, the big Yak);
    // the game's own cards (announcements, launch results) don't count.
    playerMenu: playerMenuOpen,
    // Whether one of the game's own cards is up (announcement, launch, popups), whatever the pause setting.
    beatOpen: () => !!(announcer.open || popups.open || popups.launchOpen),
    get spacing() { return { wait: spacing.waitMs, play: spacing.playMs }; },
    // main.js asks this before it lets time run, so a stop that has just ended is told here. Behind the title
    // no clock is about to run.
    isBusy: () => { const busy = isBusy(); if (!layer.classList.contains('title-mode')) stopWatch.check(busy); return busy; },
    update,
    handleEvents,
    showTitle() { menu.close(); ctx.modal?.close(); popups.reset(); announcer.reset(); toasts.clear(); goLater = null; title.show(); },
    hideTitle() { title.hide(); },
    openStaff: (id) => menu.open('staff', { staffId: id }),
    openSettings: () => settings.open(),
    // Dev and tool hooks: open a tooltip without hovering (an element, a CSS selector, or text in
    // its tip), and close it. Returns the element shown, or null.
    showTip(target) {
      const bySelector = (sel) => { try { return document.querySelector(sel)?.closest?.('[data-tip]') ?? null; } catch { return null; } };
      const el = typeof target === 'string'
        ? (bySelector(target) ?? [...layer.querySelectorAll('[data-tip]')].find((e) => e.dataset.tip.includes(target)) ?? null)
        : target ?? null;
      if (!el?.dataset?.tip) return null;
      tooltips.show(el, 'dev');
      return el;
    },
    hideTip: () => tooltips.hide(),
    // Raises a toast as the interface does; the game's own messages are lines in the chat.
    toast: (text, tone) => toasts.push(text, tone),
    // Holds every toast on screen (true) or lets them time out again (false).
    freezeToasts: (on) => toasts.freeze(on),
    build: buildMode,
    openGoals: () => goalsModal(),
  };
  // Test hooks: ?title=1 shows the title screen.
  const q = new URLSearchParams(location.search);
  if (q.has('title')) api.showTitle();
  if (q.has('icons')) import('./iconboard.js').then((m) => m.showIconBoard(layer));
  if (import.meta.env?.DEV) window.__HITL_UI = api;
  return api;
}
