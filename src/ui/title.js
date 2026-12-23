import { h, setText, fmtMoney, dateOf, calendarDate } from './dom.js';
import { confirmButton } from './widgets.js';
import titlePerson from './next/assets/title-person.webp';
import { needRows } from './next/model.js';
import { lastMoment } from './lastMoment.js';
import { phoneLayout } from './media.js';
import { ERA, LOGO_COLORS } from './v2content.js';
import { icon } from './icons.js';
import { confirmGate } from './confirm-gate.js';
import { SAVE_NOTE_SHORT } from './saveNote.js';
import { downloadSave, pickSaveFile } from './saveFiles.js';
import { ERA_STARTS, CAREER_MODES } from '../data/era-modes.js';
import { B } from '../sim/balance.js';
import { OFFICE_STAGES } from '../data/office.js';
import { suggestCompany } from './companyNames.js';
import { createGame } from '../sim/state.js';
import { canTakeOver } from '../sim/takeover.js';
import { weeklyCosts, weeklyRevenue } from '../sim/economy.js';
import { defaultPacks } from './packs.js';
import { createFounding, TAGLINES } from './founding.js';

// The release version, injected at build time; 'dev' in a local build.
/* global __HITL_VERSION__ */
export const BUILD_VERSION = (typeof __HITL_VERSION__ !== 'undefined' && __HITL_VERSION__) || 'dev';

// A save the current build cannot read (older or newer): the loader says so with a flag or its reason text.
const isOldSave = (r) => !!r && r.ok === false && (r.stale === true || r.incompatible === true || r.code === 'incompatible' || /incompatible|(older|newer) build|older version/i.test(r.reason ?? ''));

const MAX_SAVES = 6;

// Title screen over the live diorama. A first visit offers Play; coming back, the last company comes first.
export function createTitle({ layer, controls, sfx, toast, onStart, openSettings, getState = null }) {
  const root = h('div.title');
  root.style.display = 'none';
  layer.append(root);
  let preparedTakeover = null;

  // The head of the older cards: the era step, a full save list and the takeover review.
  function lockup() {
    return h('div.lockup', null,
      h('h1.tl-name', null, h('span.w1', { text: 'Human' }), h('span.w2', { text: 'in the' }), h('span.w3', { text: 'Loop' })));
  }

  // Swaps the screen's content. `home` is the title itself; other views shade the office behind them.
  function view(name, ...nodes) {
    root.classList.toggle('home', name === 'home');
    root.classList.toggle('founding-on', name === 'founding');
    root.replaceChildren(...nodes);
  }

  // The title's card: a framed head with the game's name and the logo's person, then the body.
  // The menu key and the version line sit in the screen's corners.
  function shell(kind, head, ...body) {
    view('home',
      h('button.btn.tc-menu', { type: 'button', 'aria-label': 'Menu and settings', onclick: () => openSettings(), text: '☰' }),
      h(`div.tc-card.tc-${kind}`, null, head, h('div.tc-body', null, ...body)),
      h('div.tc-version', { text: `Early version ${BUILD_VERSION}. Saves may break.` }));
    frameOffice();
  }

  // Asks the renderer to centre the office in what the card leaves free: beside it, or above it on a phone
  // (the company card of a phone held sideways stands in the corner, so beside it).
  // Zeros give the ordinary framing back.
  function frameOffice(opts) {
    const card = root.style.display === 'none' ? null : root.querySelector('.tc-card, .fc-card');
    const right = !!card?.classList.contains('fc-card');
    const phone = root.dataset.size === 'phone' && !(right && 'side' in root.dataset);
    // No HUD is drawn on these screens, so the office may use the room normally kept clear for it.
    controls.renderer?.setViewInset?.(card ? {
      left: !phone && !right ? card.offsetLeft + card.offsetWidth : 0,
      right: !phone && right ? Math.max(0, innerWidth - card.offsetLeft) : 0,
      bottom: phone ? Math.max(0, innerHeight - card.offsetTop) : 0,
    } : {}, card ? { ...opts, hud: false } : opts);
  }

  // The game's name beside the logo's own person in the loop.
  function nameHead(stacked) {
    return h(`div.tc-head${stacked ? '.tc-stacked' : ''}`, null,
      h('h1.tc-name', { 'aria-label': 'Human in the Loop' }, h('span', { text: 'Human in the' }), ' ', h('span', { text: 'Loop' })),
      h('img.tc-person', { src: titlePerson, alt: '' }));
  }

  const plainHead = (text) => h('div.tc-head.tc-plain', null, h('h1.tc-title', { text }));
  const backButton = () => h('button.btn.tc-back', { type: 'button', onclick: () => { sfx('click'); menuView(); } }, 'Back');

  // Saves: controls.listSaves() -> [{ id, companyName, logoColor, week, year, eraId, over, savedAt }], most
  // recent first. Without it, the single save from loadStatus().
  function saveSlots() {
    const list = controls.listSaves?.();
    if (Array.isArray(list)) return list.map((m) => ({ id: m.id, ok: m.ok !== false, reason: m.reason, stale: m.stale, incompatible: m.incompatible, code: m.code, meta: m }));
    const st = controls.loadStatus?.() ?? { ok: false, reason: 'No save found' };
    return st.ok || isOldSave(st) ? [{ id: null, ...st }] : [];
  }

  const ago = (t) => {
    if (!Number.isFinite(t)) return '';
    const m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  };

  // What is behind the title: a save's id, 'founding' for the company being founded, or null for the
  // title's own new garage.
  let shownSave = null;
  function showScene(id) {
    if (id === shownSave) return;
    if (controls.previewScene?.(id ? { saveId: id } : null) != null) shownSave = id;
  }

  // The saved company itself, where the host can read a slot without loading it.
  const peek = (slot) => (slot.ok && slot.id && controls.peekSave ? controls.peekSave(slot.id) ?? null : null);

  function when(slot, state) {
    const m = slot.meta;
    const d = state ? calendarDate(state) : m && Number.isFinite(m.week) ? dateOf(m.week) : null;
    return d ? `${m?.year ?? d.year} Q${d.quarter} Wk ${d.week}` : '';
  }

  const logo = (m) => h('span.slogo', { style: { background: m?.logoColor ?? '' }, text: (m?.companyName || '?').slice(0, 1).toUpperCase() });

  function load(slot) {
    const res = controls.continueGame?.(slot.id ?? undefined);
    if (isOldSave(res)) { oldSaveView(slot); return; }
    if (res && res.ok === false) { toast(res.reason ?? 'Could not load the save', 'warn'); return; }
    if (res?.notice) toast(res.notice, 'info');
    sfx('confirm');
    onStart({ fresh: false });
  }

  // One company as a row that loads it. A save this build cannot read says why on the row.
  function companyRow(slot, state = null) {
    const m = slot.meta;
    const old = isOldSave(slot);
    const date = when(slot, state);
    const why = old ? 'From a different build. Tap to see your options.' : !slot.ok ? slot.reason ?? 'Cannot be loaded' : m?.over ? 'Finished' : '';
    return h('button.btn.tl-slot', {
      type: 'button', disabled: !slot.ok && !old, onclick: () => load(slot),
      'aria-label': `Continue ${m?.companyName ?? 'your company'}${date ? `, ${date}` : ''}${why ? `. ${why}` : ''}`,
    }, logo(m), h('span.sinfo', null, h('b', { text: m?.companyName ?? 'Your company' }), why ? h('span.tc-why', { text: why }) : null),
    h('span.tc-when', { text: date }));
  }

  // The last company, biggest on the screen: what it has, what needs the player, and Continue.
  function lastCompany(slot, state) {
    const m = slot.meta;
    const old = isOldSave(slot);
    const rows = state ? needRows(state) : [];
    const urgent = rows.find((r) => r.tone === 'danger');
    const last = state ? lastMoment(state) : null;
    const played = ago(m?.savedAt);
    const sub = [when(slot, state), m?.over ? 'finished' : null, played ? `played ${played}` : null].filter(Boolean).join(', ');
    return [
      h('div.tc-company', null, logo(m), h('span.sinfo', null, h('b', { text: m?.companyName ?? 'Your company' }), sub ? h('span.tc-note', { text: sub }) : null)),
      state ? h('div.tc-facts', null,
        h(`b.tc-fig${state.cash < 0 ? '.tc-neg' : ''}`, { text: `${state.cash < 0 ? '-' : ''}$${Math.abs(Math.round(state.cash)).toLocaleString('en-US')}` }),
        h('b.tc-fig', { text: `${state.staff.length} ${state.staff.length === 1 ? 'person' : 'people'}` }),
        rows.length ? h(`span.tc-needs${urgent ? '.tc-urgent' : ''}`, null, h('span.tc-count', { text: String(rows.length) }), h('b', { text: rows.length === 1 ? 'needs you' : 'need you' })) : null) : null,
      urgent ? h('div.tc-danger', { text: urgent.title }) : null,
      last ? h('div.tc-note.tc-last', { text: `Last: ${last}` }) : null,
      old ? h('div.tc-why', { text: 'From a different build. Tap to see your options.' }) : !slot.ok ? h('div.tc-why', { text: slot.reason ?? 'Cannot be loaded' }) : null,
      h('button.btn.main.tc-main.tl-slot', { type: 'button', disabled: !slot.ok && !old, 'aria-label': `Continue ${m?.companyName ?? 'your company'}`, onclick: () => load(slot) }, 'Continue'),
    ];
  }

  function menuView() {
    const slots = saveSlots();
    if (!slots.length) return firstVisitView();
    const [last, ...others] = slots;
    const state = peek(last);
    // The office behind the card is the last company's own.
    showScene(last.ok && last.id ? last.id : null);
    shell('back', nameHead(false),
      ...lastCompany(last, state),
      others.length ? h('div.tc-label', { text: 'Your other companies' }) : null,
      others.length ? h('div.tc-others', null, ...others.map((s) => companyRow(s))) : null,
      h('div.tc-pair', null,
        h('button.btn', { type: 'button', onclick: () => { sfx('click'); newGameView(); } }, 'New company'),
        h('button.btn', { type: 'button', onclick: () => { sfx('click'); filesView(); } }, 'Save files')));
  }

  function firstVisitView() {
    showScene(null);
    shell('first', nameHead(true),
      h('h2.tc-lead', { text: 'Run a software company, from a garage in 1990 to the AI years.' }),
      h('p.tc-note', { text: 'Hire people. Ship products. Decide what the machines do.' }),
      h('button.btn.main.tc-main', { type: 'button', onclick: () => { sfx('click'); newGameView(); } }, 'Play'),
      h('div.tc-pair', null,
        h('button.btn', { type: 'button', onclick: () => { sfx('click'); newGameView({ pickYear: true }); } }, 'Pick a year'),
        h('button.btn', { type: 'button', onclick: () => { sfx('click'); filesView(); } }, 'Load a save')),
      h('p.tc-note.tc-center', { text: 'Your game saves itself in this browser.' }));
  }

  // Every save with its Export and Delete, and Import: a save moves to another browser as a file.
  function filesView() {
    const slots = saveSlots();
    shell('files', plainHead('Save files'),
      slots.length ? h('div.tc-others', null, ...slots.map((slot) => {
        const m = slot.meta;
        const old = isOldSave(slot);
        const del = slot.id && controls.deleteSave ? deleteButton(() => {
          const res = controls.deleteSave(slot.id);
          if (res && res.ok === false) { toast(res.reason ?? 'Could not delete the save', 'warn'); return; }
          sfx('close');
          filesView();
        }, m?.companyName) : null;
        const exp = slot.id && !old && controls.exportSave ? h('button.btn.tl-exp', {
          type: 'button', 'aria-label': `Export ${m?.companyName ?? 'this save'} as a file`,
          onclick: () => {
            const text = controls.exportSave(slot.id);
            if (!text) { toast('Could not read that save', 'warn'); return; }
            downloadSave(text, m?.companyName, slot.id); sfx('confirm'); toast('Save exported as a file.', 'good');
          },
        }, 'Export') : null;
        return h('div.tl-slotrow', null, companyRow(slot), exp, del);
      })) : h('p.tc-note', { text: 'No saved companies in this browser yet. Import a save file to bring one here.' }),
      controls.importSave ? h('button.btn.tc-wide', { type: 'button', onclick: () => importFlow() }, 'Import a save') : null,
      backButton(),
      h('p.tc-note.tc-center', { text: SAVE_NOTE_SHORT }));
  }

  // An old save the current build cannot load: say so plainly and offer a fresh start.
  function oldSaveView(slot) {
    sfx('error');
    const name = slot.meta?.companyName;
    // Export keeps a copy of the save as a file; hidden when the host cannot read the slot's text.
    const text = slot.id ? controls.exportSave?.(slot.id) ?? null : null;
    shell('files', plainHead('This save is from a different build'),
      h('p', { text: `${name ? `${name} was` : 'It was'} saved by another version of the game, and this build cannot read it. That comes with an early version, sorry.${text ? ' You can export it to keep a copy.' : ''}` }),
      h('button.btn.main.tc-main', { type: 'button', onclick: () => { sfx('click'); newGameView(); } }, 'Start fresh'),
      h('div.tc-pair', null,
        text ? h('button.btn', { type: 'button', onclick: () => { downloadSave(text, name, slot.id); sfx('confirm'); toast('Save exported as a file.', 'good'); } }, 'Export') : null,
        slot.id && controls.deleteSave ? confirmButton('Delete it', 'Delete? Tap again', '', () => { controls.deleteSave(slot.id); sfx('close'); menuView(); }) : null),
      backButton());
  }

  function deleteButton(onConfirm, name) {
    const b = h('button.btn.tl-del', { 'aria-label': `Delete ${name ?? 'this save'}` }, icon('close'));
    const gate = confirmGate({
      outsideOf: b,
      onChange: (on) => { b.classList.toggle('armed', on); b.replaceChildren(on ? h('span', { text: 'Delete?' }) : icon('close')); },
    });
    b.addEventListener('click', () => { if (gate.tap()) onConfirm(); });
    return b;
  }

  // Import: pick a file, let the save module check it, and add it as a new slot. When every slot is
  // taken, the player picks which one to replace, and that takes a second tap.
  async function importFlow() {
    sfx('click');
    const got = await pickSaveFile();
    if (!got) return;
    if (!got.text) { sfx('error'); toast(got.reason, 'warn'); return; }
    finishImport(got.text);
  }

  function finishImport(text, replaceId = null) {
    let res;
    try { res = controls.importSave(text, replaceId ? { replaceId } : undefined); } catch { res = { ok: false, reason: 'Could not import that file' }; }
    if (res?.ok) {
      sfx('confirm');
      toast(`Imported ${res.meta?.companyName ?? 'the save'}.`, 'good');
      filesView();
      return;
    }
    if (res?.full) { importReplaceView(text); return; }
    sfx('error');
    toast(`That file can't be loaded: ${(res?.reason ?? 'unknown problem').replace(/^./, (c) => c.toLowerCase())}.`, 'warn');
  }

  // The companies to replace, in a box that scrolls on short screens; a fade at the bottom shows
  // while more rows are below.
  function replaceList(rows) {
    const box = h('div.tl-slots.tl-replacelist', null, ...rows);
    const cue = () => box.classList.toggle('more', box.scrollTop + box.clientHeight < box.scrollHeight - 2);
    box.addEventListener('scroll', cue, { passive: true });
    requestAnimationFrame(cue);
    return box;
  }

  function importReplaceView(text) {
    // A game loaded from this screen autosaves to its own slot, which would overwrite an import placed
    // there. A company only shown behind the title is not loaded.
    showScene(null);
    const live = getState?.()?.flags?.saveSlot ?? null;
    const list = (controls.listSaves?.() ?? []).filter((m) => m.id !== live);
    shell('files', plainHead('Every save slot is taken'),
      h('p', { text: `Pick a company to replace with the imported save. Its current save is lost, so export it first if you want to keep it.${live ? ' The company you have open is not listed: it keeps saving to its own slot.' : ''}` }),
      replaceList(list.map((m) => h('div.tl-slotrow', null,
        h('div.tl-slot.tl-replaceinfo', null, logo(m),
          h('span.sinfo', null, h('b', { text: m.companyName ?? 'A company' }), h('span.tc-note', { text: [m.year, ERA[m.eraId]?.name, ago(m.savedAt)].filter(Boolean).join(' · ') }))),
        confirmButton('Replace', 'Replace? Tap again', 'danger', () => finishImport(text, m.id))))),
      h('button.btn.tc-back', { type: 'button', onclick: () => { sfx('click'); filesView(); } }, 'Cancel'));
  }

  // ---- founding: one screen over the garage, with the year as its own step.
  let draft = null;
  let founding = null;
  let previewKey = null;
  let previewState = null;

  const randomSeed = () => Math.floor(Math.random() * 1e9);

  function gameOptions() {
    const raw = draft.seed.trim();
    const seed = /^\d+$/.test(raw) ? Number(raw) : draft.autoSeed;
    return {
      companyName: draft.companyName.trim(), seed, logoColor: draft.logoColor, tagline: draft.tagline.trim(),
      founders: [...draft.founders], funding: draft.funding, packs: [...draft.packs],
      startEra: draft.startEra,
      ...(draft.startMode === 'takeover' ? { startMode: 'takeover' } : {}),
    };
  }

  // The game these choices would start, shown in the office behind the card. A takeover shows its
  // founders' garage: running the whole predecessor waits until it is reviewed.
  function previewGame() {
    const { startMode: _mode, ...options } = gameOptions();
    const { companyName: _name, tagline: _tagline, ...looks } = options;
    const key = JSON.stringify(looks);
    if (key !== previewKey || shownSave !== 'founding') {
      const shown = controls.previewScene?.(options) ?? null;
      if (shown) shownSave = 'founding';
      previewState = shown ?? createGame(options);
      previewKey = key;
    }
    return previewState;
  }

  // Play and New company go straight to the company; Pick a year asks for the year first.
  function newGameView({ pickYear = false } = {}) {
    preparedTakeover = null;
    previewKey = null;
    draft = {
      companyName: suggestCompany(), logoColor: LOGO_COLORS[0], tagline: TAGLINES[0], seed: '', autoSeed: randomSeed(),
      founders: ['engineer', 'designer'], funding: 'bootstrapped', startEra: 'classic', startMode: 'garage',
      replaceId: null, packs: defaultPacks(), more: false,
    };
    founding = createFounding({
      draft, controls, sfx, preview: previewGame,
      onBack: menuView,
      onYear: () => eraStep(companyView),
      onOpen: (button) => {
        if (draft.startMode !== 'takeover') { start(); return; }
        prepare(button, () => {
          try {
            const options = gameOptions();
            const key = JSON.stringify(options);
            if (preparedTakeover?.key !== key) preparedTakeover = { key, state: createGame(options) };
            takeoverStep(preparedTakeover.state);
          } catch (e) { toast(e.message, 'warn'); sfx('error'); }
        });
      },
    });
    const next = () => (pickYear ? eraStep(menuView) : companyView());
    const list = controls.listSaves?.();
    if (Array.isArray(list) && list.length >= (controls.maxSaves ?? MAX_SAVES)) replaceView(list, next);
    else next();
  }

  function companyView() {
    view('founding', founding.el);
    founding.show();
    frameOffice();
  }

  // Every slot is taken: the player picks which company the new one replaces (the oldest by default).
  // Nothing is deleted until the founding steps finish.
  function replaceView(list, next) {
    const oldest = [...list].sort((a, b) => (a.savedAt ?? 0) - (b.savedAt ?? 0))[0];
    let pick = oldest.id;
    const label = (m) => `${m.companyName ?? 'A company'}, ${m.year ?? ''}`.replace(/, $/, '');
    const note = h('div.small');
    const rows = h('div.tl-slots', null, ...list.map((m) => {
      const b = h('button.btn.big.tl-btn.tl-slot.pickable', { onclick: () => { pick = m.id; sync(); } },
        logo(m),
        h('span.sinfo', null, h('b', { text: m.companyName ?? 'Company' }),
          h('span.small.muted', { text: [m.year, ERA[m.eraId]?.name, m.over ? 'finished' : null, ago(m.savedAt)].filter(Boolean).join(' · ') })));
      b.dataset.id = m.id;
      return b;
    }));
    const sync = () => {
      rows.querySelectorAll('.tl-slot').forEach((b) => b.classList.toggle('on', b.dataset.id === pick));
      const m = list.find((x) => x.id === pick);
      setText(note, `Starting a new company replaces ${label(m)}.`);
      sfx('click');
    };
    view('card', h('div.tl-card', null, lockup(),
      h('div.tl-form', null,
        h('b', { text: `All ${list.length} save slots are full` }),
        h('div.small.muted', { text: 'Pick the company to make room for. It is only replaced once you start the new one.' }),
        rows, note,
        h('div.row', null,
          h('button.btn.big', { onclick: () => { sfx('click'); menuView(); } }, icon('arrow.back'), ' Back'),
          h('span.spacer'),
          h('button.btn.go.big', { onclick: () => { draft.replaceId = pick; sfx('click'); next(); } }, 'Replace and continue')))));
    sync();
  }

  // A start's expected score against Classic's, from balance data, so x0.61 never reads as harder than x0.81.
  const routeOf = (startEra) => Object.values(CAREER_MODES).find((m) => m.startEra === startEra) ?? null;
  const takeoverNames = () => Object.keys(B.takeover.scoreShare).map((id) => ERA_STARTS[id]?.name ?? id).join(' or ');
  const shareText = (kit, long = false) => kit.scoreShare >= 1 ? (long ? 'the same as Classic' : 'full score') : `${Math.round(kit.scoreShare * 100)}% of Classic${long ? '' : ' score'}`;

  // Which era the company begins in, and whether to found it or take one over.
  function eraStep(back) {
    const garage = ['garage', 'Found a company', 'Start with your two founders in a garage.'];
    const takeover = ['takeover', 'Take over a company', 'Inherit the people, products and history of a company already running.'];
    const modeCards = h('div.takeover-choices', { role: 'group', 'aria-labelledby': 'start-mode-q' },
      ...[garage, takeover].map(([id, name, text]) =>
        h('button.start-mode', { dataset: { startMode: id }, onclick: () => { draft.startMode = id; sfx('click'); refresh(); } },
          h('b', { text: name }), h('span.small', { text }))));
    // A second question under its own rule, so the two choices don't read as two more eras.
    const modePick = h('div.start-pick', null, h('b', { id: 'start-mode-q', text: 'How do you start?' }), modeCards);
    const eraCards = h('div.era-starts', { role: 'group', 'aria-label': 'Starting era' }, ...Object.values(ERA_STARTS).map((e) =>
      h('button.era-start', { dataset: { era: e.id }, onclick: () => { draft.startEra = e.id; sfx('click'); refresh(); } },
        h('b', { text: e.name }), routeOf(e.id) ? h('span.pill.trait', { text: `Route: ${routeOf(e.id).name}` }) : null, h('span.small.eblurb', { text: e.blurb }),
        h('span.small'))));
    const refresh = () => {
      if (!canTakeOver(draft.startEra)) draft.startMode = 'garage';
      const takingOver = draft.startMode === 'takeover';
      modeCards.querySelectorAll('button').forEach((b) => {
        const selected = b.dataset.startMode === draft.startMode;
        b.disabled = b.dataset.startMode === 'takeover' && !canTakeOver(draft.startEra);
        if (b.dataset.startMode === 'takeover') setText(b.lastElementChild, b.disabled
          ? `Takeover is for ${takeoverNames()}. Pick one of those.`
          : 'Inherit the people, products and history of a company already running.');
        b.classList.toggle('on', selected);
        b.setAttribute('aria-pressed', String(selected));
      });
      eraCards.querySelectorAll('.era-start').forEach((card) => {
        const id = card.dataset.era;
        const selected = id === draft.startEra;
        card.classList.toggle('on', selected);
        card.setAttribute('aria-pressed', String(selected));
        const cardKit = B.eraStarts[id];
        const inherited = takingOver && canTakeOver(id);
        card.disabled = takingOver && !canTakeOver(id);
        setText(card.querySelector('.eblurb'), inherited
          ? 'Inherit a company built from Classic, with its existing people, products and history.'
          : card.disabled ? 'Choose Found a company to start in this era.' : ERA_STARTS[id].blurb);
        setText(card.lastElementChild, inherited
          ? `Existing company · ${shareText({ scoreShare: B.takeover.scoreShare[id] })}`
          : `${OFFICE_STAGES[cardKit.officeStage].name} · ${cardKit.desks} desks · ${shareText(cardKit)}`);
      });
    };
    view('card', h('div.tl-card.founding.fs-era', null, lockup(),
      h('div.tl-form', null,
        h('div.fbody', null,
          h('b', { text: 'When does your company begin?' }),
          h('div.small.muted', { text: 'Classic is the full modern run. Earlier starts trade score for their own kit; you can change this until you start.' }),
          eraCards, modePick),
        h('div.row', null,
          h('button.btn.big', { onclick: () => { sfx('click'); back(); } }, icon('arrow.back'), ' Back'),
          h('span.spacer'),
          h('button.btn.go.big', { onclick: () => { sfx('click'); companyView(); } }, 'Next: company')))));
    frameOffice();
    refresh();
  }

  async function prepare(button, build) {
    const card = button.closest('.founding');
    const buttons = [...card.querySelectorAll('button')].map((b) => [b, b.disabled]);
    const content = [...button.childNodes];
    buttons.forEach(([b]) => { b.disabled = true; });
    card.setAttribute('aria-busy', 'true');
    button.replaceChildren(h('span', { role: 'status', text: 'Reading the books...' }));
    // Give the progress label a painted frame before running the predecessor.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try { if (card.isConnected) build(); }
    finally {
      buttons.forEach(([b, disabled]) => { b.disabled = disabled; });
      card.removeAttribute('aria-busy');
      button.replaceChildren(...content);
    }
  }

  function takeoverStep(s) {
    const costs = Object.values(weeklyCosts(s)).reduce((a, b) => a + b, 0);
    const burn = costs - weeklyRevenue(s);
    const products = s.products.filter((p) => !p.killed);
    const factors = [];
    const funding = B.funding[s.founding.funding].scoreMult;
    if (funding < 1) factors.push(`funding x${funding}`);
    if (s.flags.diluted) factors.push(`VC dilution x${B.dilutionScoreMult}`);
    if (s.flags.incubatorCut) factors.push(`incubator cut x${1 - s.flags.incubatorCut}`);
    const fact = (label, value) => h('div.takeover-fact', null, h('span.small', { text: label }), h('b', { text: value }));
    view('card', h('div.tl-card.founding.takeover', null, lockup(),
      h('div.tl-form', null,
        h('h2', { text: `Take over ${s.companyName}` }),
        h('p.small', { text: `Built by the sensible manager from seed ${s.seed}. Your founders and original funding shaped this company. These are its actual books and people.` }),
        h('div.takeover-facts', null,
          fact('Entering', ERA_STARTS[draft.startEra].name), fact('Company age', `${s.week} weeks`),
          fact('People', String(s.staff.length)), fact('Live products', String(products.length)),
          fact('Cash', fmtMoney(s.cash)), fact('Weekly burn', burn > 0 ? `${fmtMoney(burn)}/wk` : `$0 (${fmtMoney(-burn)}/wk surplus)`),
          fact('Office', OFFICE_STAGES[s.officeStage].name), fact('Weekly costs', fmtMoney(costs))),
        h('details.takeover-detail', null, h('summary', { text: `Meet the team (${s.staff.length})` }),
          h('ul', { tabindex: 0, 'aria-label': 'Team' }, ...s.staff.map((p) => h('li', { text: `${p.name}, ${p.seniority} ${p.role}` })))),
        h('details.takeover-detail', null, h('summary', { text: `See the products (${products.length})` }),
          h('ul', { tabindex: 0, 'aria-label': 'Products' }, ...products.map((p) => h('li', { text: `${p.name}: ${p.customers} customers, ${fmtMoney(p.mrr)} MRR` })))),
        h('p.small', { text: `The company keeps its projects, policies, debts, incidents and history. Its twentieth-anniversary checkpoint is in ${Math.max(0, B.anniversaryWeek - s.week)} weeks.` }),
        h('p.small', { text: `Expected score ${shareText({ scoreShare: B.takeover.scoreShare[s.founding.takeoverEra] }, true)}${factors.length ? ` · ${factors.join(', ')}` : ''}.` }),
        s.pendingDecision ? h('p.small', { text: `Waiting for you: ${s.pendingDecision.title}` }) : null,
        h('div.row.takeover-actions', null,
          h('button.btn.big', { onclick: () => { sfx('click'); companyView(); } }, 'Back'),
          h('button.btn.go.big', { onclick: () => start(s) }, 'Take over and play')))));
    frameOffice();
  }

  function start(preparedState) {
    const options = gameOptions();
    sfx('confirm');
    if (draft.replaceId) controls.deleteSave?.(draft.replaceId);
    controls.newGame?.(options, preparedState);
    preparedTakeover = null;
    onStart({ fresh: true });
  }

  // The kit's sizes: phone by the stylesheet's own query, small under its width.
  // data-side marks a phone held sideways.
  const fit = () => {
    root.dataset.size = phoneLayout() ? 'phone' : innerWidth < 1400 || innerHeight < 700 ? 'small' : 'desktop';
    if (root.dataset.size === 'phone' && innerWidth > innerHeight) root.dataset.side = '';
    else delete root.dataset.side;
  };
  addEventListener('resize', () => { fit(); if (root.style.display !== 'none') frameOffice(); });

  return {
    // Showing the title starts from its own new garage, whatever was behind it before.
    show() { fit(); shownSave = null; root.style.display = ''; layer.classList.add('title-mode'); menuView(); frameOffice({ instant: true }); },
    hide() { preparedTakeover = null; root.style.display = 'none'; root.replaceChildren(); layer.classList.remove('title-mode'); frameOffice(); },
    get isOpen() { return root.style.display !== 'none'; },
  };
}
