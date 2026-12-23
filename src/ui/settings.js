import { h, setText, toggleClass } from './dom.js';
import { icon } from './icons.js';
import { SAVE_NOTE } from './saveNote.js';
import { downloadSave } from './saveFiles.js';
import { resetUnlocks } from '../save/unlocks.js';
import { pacingOn } from './pacing.js';
import { fullscreenAvailable, fullscreenActive, toggleFullscreen, onFullscreenChange } from './fullscreen.js';

const KEY = 'hitl.settings';
// Audio buses the engine mixes; 'volume' is the master level.
export const BUSES = [
  { id: 'music', label: 'Music' }, { id: 'ambience', label: 'Ambience' }, { id: 'sfx', label: 'Sound effects' },
  { id: 'ui', label: 'Interface' }, { id: 'voice', label: 'Voices' },
];
const DEFAULTS = { volume: 0.7, bus: { music: 0.8, ambience: 0.8, sfx: 1, ui: 1, voice: 1 }, muted: false, quality: 'auto', tiltShift: true, speed: 1, pauseMenus: true, autoPause: true, momentCamera: true, yakSize: 'small', yakHeight: null, yakLevel: 'all', advisors: 'on' };

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const v = JSON.parse(raw);
    const out = { ...DEFAULTS, ...(v && typeof v === 'object' ? v : {}) };
    out.bus = { ...DEFAULTS.bus, ...(v?.bus && typeof v.bus === 'object' ? v.bus : {}) };
    // Older builds stored 'high' without the player choosing it; move those to 'auto' once, so a
    // slow GPU gets Low. A choice made in this build is kept (qualityChosen).
    if (out.quality === 'high' && !out.qualityChosen) out.quality = 'auto';
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}

function write(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or blocked storage */ }
}
// Keys the UI remembers outside the Settings panel; the panel's own saves keep what is stored.
const OUTSIDE = ['yakSize', 'yakHeight', 'yakLevel', 'advisors'];
function saveSettings(s) {
  const cur = loadSettings();
  write({ ...s, ...Object.fromEntries(OUTSIDE.map((k) => [k, cur[k]])) });
}

// How much Yak asks for attention: every message, only the ones that matter, or nothing but prompts.
export const YAK_LEVELS = [
  { v: 'all', label: 'All', tip: 'Yak: every message counts as new' },
  { v: 'important', label: 'Important', tip: 'Yak: only incidents, wins, launches and bots count as new' },
  { v: 'off', label: 'Off', tip: 'Yak: kept shut and quiet; replies it needs still show' },
];
// Under quietYak chatter never counts as new, so All and Important are the same thing: one level, On.
const QUIET_YAK_LEVELS = [
  { v: 'important', label: 'On', tip: 'Yak: incidents, wins, replies and important posts count as new; chatter shows but never counts' },
  YAK_LEVELS[2],
];
export const yakLevels = () => (pacingOn('quietYak') ? QUIET_YAK_LEVELS : YAK_LEVELS);
// A stored level as the current levels read it: a stored All or Important reads as On under quietYak.
export const normalizeYak = (v) => {
  const levels = yakLevels();
  if (levels.some((l) => l.v === v)) return v;
  return levels === QUIET_YAK_LEVELS && v === 'all' ? 'important' : levels[0].v;
};
export const yakLevel = () => normalizeYak(loadSettings().yakLevel);
// Saves the Yak level and tells an open Yak.
export function setYakLevel(v) {
  saveSetting('yakLevel', v);
  window.dispatchEvent(new CustomEvent('hitl:yakLevel', { detail: { level: v } }));
}

// The advisors: On, Quiet (the lightbulb's dot, no peek) or Off (no lightbulb).
export const ADVISOR_LEVELS = [{ v: 'on', label: 'On' }, { v: 'quiet', label: 'Quiet' }, { v: 'off', label: 'Off' }];
export const advisorLevel = () => (ADVISOR_LEVELS.some((l) => l.v === loadSettings().advisors) ? loadSettings().advisors : 'on');
export function setAdvisorLevel(v) {
  saveSetting('advisors', v);
  window.dispatchEvent(new CustomEvent('hitl:advisors', { detail: { level: v } }));
}

// Saves one remembered setting on top of whatever is stored.
export function saveSetting(key, value) {
  write({ ...loadSettings(), [key]: value });
}

// Pushes settings into the renderer and audio through the controls main.js provides.
export function applySettings(controls, s) {
  controls.setVolume?.(s.muted ? 0 : s.volume);
  controls.setBus?.('master', s.volume);
  for (const b of BUSES) controls.setBus?.(b.id, s.bus?.[b.id] ?? 1);
  (controls.setMuted ?? controls.setMute)?.(!!s.muted);
  // The audio engine also listens directly, so the mix follows Settings however main.js is wired.
  window.dispatchEvent(new CustomEvent('hitl:audioSettings', { detail: { master: s.volume, muted: !!s.muted, bus: { ...s.bus } } }));
  // A host without auto detection (no controls.autoQuality) gets 'high' for 'auto'.
  controls.setQuality?.(s.quality === 'auto' && controls.autoQuality === undefined ? 'high' : s.quality);
  controls.setTiltShift?.(s.tiltShift);
  (controls.setAutoPause ?? controls.setPauseOnBlur)?.(s.autoPause !== false);
  sendCamera(s);
}

// Camera swoops follow the player's own choice. Until they make one, they are off with the moment camera
// off or when the device asks for less motion.
const swoopsOn = (s) => s.swoops ?? (s.momentCamera !== false && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

// The renderer listens: with momentCamera off, staged moments do not move the camera; swoops is the close flight.
function sendCamera(s) {
  window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: s.momentCamera !== false, swoops: swoopsOn(s) } }));
}

export function createSettings({ layer, controls, sfx, getState = null, toast = null }) {
  const settings = loadSettings();
  applySettings(controls, settings);

  const back = h('div.modal-back.settings-back');
  back.style.display = 'none';
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  layer.append(back);

  function set(k, v) {
    settings[k] = v;
    saveSettings(settings);
    applySettings(controls, settings);
  }

  function seg(options, cur, onPick) {
    const btns = options.map((o) => h('button.segb', { onclick: () => { onPick(o.v); btns.forEach((b, i) => toggleClass(b, 'on', options[i].v === o.v)); sfx('click'); } }, o.label));
    btns.forEach((b, i) => toggleClass(b, 'on', options[i].v === cur));
    return h('div.seg', null, ...btns);
  }

  // A labelled 0..100 slider; setValue receives 0..1.
  function level(value, setValue) {
    const val = h('b.num', { text: `${Math.round(value * 100)}%` });
    const input = h('input.range', {
      type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(value * 100)),
      oninput: (e) => { setValue(Number(e.target.value) / 100); setText(val, `${e.target.value}%`); },
      onchange: () => sfx('click'),
    });
    return h('div.row.levelrow', null, input, val);
  }

  // Offline play (the public build only; window.__HITL_OFFLINE comes from src/dev/pwa.js): the control
  // starts the download of the whole game and shows its progress and size.
  let offlineUnsub = null;
  function offlineRow(offline, row) {
    const note = h('div.small.muted', { text: '' });
    const btn = h('button.btn.small', { onclick: () => { sfx('click'); offline.start(); } }, 'Download');
    const mb = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${Math.round(n / 1e6)} MB`);
    offlineUnsub?.();
    offlineUnsub = offline.subscribe((s) => {
      const pct = s.total ? Math.min(100, Math.floor((s.done / s.total) * 100)) : 0;
      const size = s.total ? ` (${mb(s.total)})` : '';
      if (s.state === 'downloading') { btn.style.display = 'none'; setText(note, `Downloading: ${pct}% of ${mb(s.needBytes || s.total)}`); }
      // The data saver held an update back: the player decides.
      else if (s.state === 'ready' && s.updatePending) { btn.style.display = ''; setText(btn, `Update (${mb(s.needBytes)})`); setText(note, 'Ready to play offline. A new version is available.'); }
      else if (s.state === 'ready') { btn.style.display = 'none'; setText(note, 'Ready to play offline.'); }
      else if (s.state === 'paused' || s.state === 'error') { btn.style.display = ''; setText(btn, 'Retry'); setText(note, s.error); }
      else { btn.style.display = ''; setText(btn, `Download${size}`); setText(note, ''); }
    });
    // The size comes from the build's file list, fetched only now that the player is looking.
    if (offline.state.state === 'off') offline.peek?.();
    return row('Play offline', 'Downloads the whole game, music included, so it plays without a network.', h('div', null, btn, note));
  }

  // Full screen: only where the browser offers it and the game isn't already installed. The label follows
  // the real state, since Esc or a system gesture can leave it too.
  let fsUnsub = null;
  function fullscreenRow(row) {
    const label = () => (fullscreenActive() ? 'Exit full screen' : 'Full screen');
    const btn = h('button.btn.small.fsbtn', {
      onclick: async () => {
        const err = await toggleFullscreen();
        if (err) { toast?.(err, 'warn'); sfx('error'); } else sfx('click');
      },
    }, label());
    fsUnsub?.();
    fsUnsub = onFullscreenChange(() => setText(btn, label()));
    return row('Full screen', 'Hides the browser bars so the office has the whole screen.', btn);
  }

  function render() {
    const setBus = (id, v) => { settings.bus = { ...settings.bus, [id]: v }; saveSettings(settings); applySettings(controls, settings); };
    const mute = h('button.switch', { onclick: () => { set('muted', !settings.muted); toggleClass(mute, 'on', settings.muted); } }, h('span.knob'));
    toggleClass(mute, 'on', settings.muted);
    const tilt = h('button.switch', { onclick: () => { set('tiltShift', !settings.tiltShift); toggleClass(tilt, 'on', settings.tiltShift); } }, h('span.knob'));
    toggleClass(tilt, 'on', settings.tiltShift);
    // A row whose control is an on/off toggle keeps it beside the label on a phone; wider controls may wrap under it.
    const isToggle = (ctl) => !!ctl?.matches && (ctl.matches('.switch') || (ctl.matches('.seg') && ctl.children.length === 2));
    const row = (label, hint, ctl) => h(isToggle(ctl) ? 'div.setrow.togglerow' : 'div.setrow', null, h('div', null, h('b', { text: label }), hint ? h('div.small.muted', { text: hint }) : null), ctl);
    back.replaceChildren(h('div.modal.settings', null,
      h('div.mhead', null, icon('settings', { size: 24 }), h('h2', { text: 'Settings' }), h('span.spacer'),
        h('button.btn.x', { title: 'Close (Esc)', onclick: () => close() }, icon('close'))),
      h('div.mbody', null,
        h('h3.sethead', { text: 'Audio' }),
        row('Master volume', null, level(settings.volume, (v) => set('volume', v))),
        ...BUSES.map((b) => row(b.label, null, level(settings.bus?.[b.id] ?? 1, (v) => setBus(b.id, v)))),
        row('Mute everything', null, mute),
        h('h3.sethead', { text: 'Game' }),
        row('Graphics quality', 'Low turns off ambient occlusion, bloom, and tilt-shift. Auto picks Low on a slow or software GPU.',
          seg([{ v: 'auto', label: controls.autoQuality ? `Auto (${controls.autoQuality === 'low' ? 'Low' : 'High'})` : 'Auto' }, { v: 'low', label: 'Low' }, { v: 'high', label: 'High' }],
            settings.quality, (v) => { settings.qualityChosen = true; set('quality', v); })),
        row('Tilt-shift blur', 'The miniature look.', tilt),
        (() => {
          const sw = h('button.switch', { onclick: () => { set('pauseMenus', !settings.pauseMenus); toggleClass(sw, 'on', settings.pauseMenus); } }, h('span.knob'));
          toggleClass(sw, 'on', settings.pauseMenus);
          return row('Pause while menus are open', 'Time stops while a panel or popup is open.', sw);
        })(),
        (() => {
          const sw = h('button.switch', { onclick: () => { set('autoPause', settings.autoPause === false); toggleClass(sw, 'on', settings.autoPause !== false); } }, h('span.knob'));
          toggleClass(sw, 'on', settings.autoPause !== false);
          return row('Pause when the window loses focus', 'Switching tabs or apps stops the clock.', sw);
        })(),
        (() => {
          const sw = h('button.switch', { onclick: () => { set('momentCamera', settings.momentCamera === false); toggleClass(sw, 'on', settings.momentCamera !== false); toggleClass(sw.closest('.setrow').nextElementSibling?.querySelector('.switch'), 'on', swoopsOn(settings)); } }, h('span.knob'));
          toggleClass(sw, 'on', settings.momentCamera !== false);
          return row('Camera follows big moments', 'Eases to things like a first user test. Any input takes the camera back.', sw);
        })(),
        (() => {
          const sw = h('button.switch', { onclick: () => { set('swoops', !swoopsOn(settings)); toggleClass(sw, 'on', swoopsOn(settings)); } }, h('span.knob'));
          toggleClass(sw, 'on', swoopsOn(settings));
          return row('Camera swoops', 'Fly in close for a few big moments.', sw);
        })(),
        row('Yak', pacingOn('quietYak')
          ? 'On shows every message but only lights up for incidents, wins and replies; Off keeps Yak shut. Prompts that need your reply always show.'
          : 'Important keeps incidents, wins, launches and bots; Off keeps Yak shut. Prompts that need your reply always show.',
          seg(yakLevels().map(({ v, label }) => ({ v, label })), yakLevel(), (v) => setYakLevel(v))),
        row('Advisors', 'Quiet keeps them to the lightbulb and its dot; Off hides the lightbulb.',
          seg(ADVISOR_LEVELS, advisorLevel(), (v) => setAdvisorLevel(v))),
        row('Default speed', 'Speed the game starts at.', seg([{ v: 1, label: '1x' }, { v: 2, label: '2x' }, { v: 4, label: '4x' }], settings.speed, (v) => set('speed', v))),
        fullscreenAvailable() ? fullscreenRow(row) : null,
        window.__HITL_OFFLINE && window.__HITL_OFFLINE.state.state !== 'unsupported' ? h('h3.sethead', { text: 'Offline' }) : null,
        window.__HITL_OFFLINE && window.__HITL_OFFLINE.state.state !== 'unsupported' ? offlineRow(window.__HITL_OFFLINE, row) : null,
        h('h3.sethead', { text: 'Saving' }),
        h('div.small.muted.setnote', { text: SAVE_NOTE }),
        canExport() ? row('Export a copy', 'Saves this company as a file. Import it on the title screen in another browser or device.',
          h('button.btn.small', { onclick: () => exportNow() }, icon('save.export'), ' Export')) : null,
        ...(canLeave() ? backToTitle(row) : []),
        h('h3.sethead', { text: 'Unlocks' }),
        ...resetUnlocksRow(row),
        h('div.small.muted.keyhelp', null, 'Keys: ', h('span.kbd', { text: 'Space' }), ' pause, ', h('span.kbd', { text: '1' }), h('span.kbd', { text: '2' }), h('span.kbd', { text: '3' }),
          ' speed, letters open panels, ', h('span.kbd', { text: 'Esc' }), ' closes.'))));
  }

  // Theme packs earned by play live outside any save; this forgets them (the base packs stay). The confirm is in
  // the panel, so it works by touch and says what is lost.
  function resetUnlocksRow(row) {
    const ask = h('button.btn.small', { type: 'button', onclick: () => arm(true) }, 'Reset unlocks');
    const go = h('button.btn.small.danger', { type: 'button', onclick: () => {
      resetUnlocks();
      arm(false);
      toast?.('Unlocks reset: the earned theme packs are locked again.', 'info');
      sfx('confirm');
    } }, 'Reset');
    const keep = h('button.btn.small', { type: 'button', onclick: () => arm(false) }, 'Keep them');
    const confirm = h('div.backconfirm', { role: 'group', 'aria-label': 'Reset unlocks' },
      h('div.small', { text: 'Every theme pack you earned is locked again until you earn it. Companies already founded keep their packs.' }),
      h('div.row', null, go, keep));
    confirm.style.display = 'none';
    function arm(on) {
      confirm.style.display = on ? '' : 'none';
      ask.style.display = on ? 'none' : '';
      if (on) confirm.scrollIntoView?.({ block: 'nearest' });
      sfx('click');
    }
    return [row('Reset unlocks', 'Forgets the theme packs earned across companies, so you can earn them again.', ask), confirm];
  }

  // Only for a game in progress that the host can save and read back.
  const canExport = () => !!(controls.save && controls.exportSave && getState?.()?.companyName && !layer.classList.contains('title-mode'));
  // Back to the title from a game in progress: the same save the autosave writes, then the title (Continue
  // there picks this company up). The confirm is in the panel, so it works by touch and says what happens.
  const canLeave = () => !!(controls.save && controls.newGame && getState?.()?.companyName && !layer.classList.contains('title-mode'));
  function backToTitle(row) {
    const ask = h('button.btn.small.backtitle', { type: 'button', onclick: () => arm(true) }, 'Back to title');
    const go = h('button.btn.small.go.main', { type: 'button', onclick: () => leave() }, 'Save and go');
    const stay = h('button.btn.small', { type: 'button', onclick: () => arm(false) }, 'Stay');
    const confirm = h('div.backconfirm', { role: 'group', 'aria-label': 'Back to title' },
      h('div.small', { text: 'Your game is saved first. Continue on the title picks it up where you left off.' }),
      h('div.row', null, go, stay));
    confirm.style.display = 'none';
    function arm(on) {
      confirm.style.display = on ? '' : 'none';
      ask.style.display = on ? 'none' : '';
      // At the bottom of the scrolling panel the confirm opens below the fold: bring it into view.
      if (on) confirm.scrollIntoView?.({ block: 'nearest' });
      sfx('click');
    }
    function leave() {
      if (controls.save() === false) { toast?.('Could not save: this browser is not saving, so the game stays open', 'warn'); sfx('error'); arm(false); return; }
      close();
      controls.newGame();
    }
    return [row('Back to title', 'Saves this company, then shows the title screen.', ask), confirm];
  }
  function exportNow() {
    controls.save();
    const s = getState();
    const text = controls.exportSave(s.flags?.saveSlot);
    if (!text) { toast?.('Could not export: this browser is not saving', 'warn'); sfx('error'); return; }
    downloadSave(text, s.companyName, s.flags?.saveSlot);
    sfx('confirm');
    toast?.('Save exported as a file.', 'good');
  }

  function open() { render(); back.style.display = ''; sfx('open'); }
  function close() { if (back.style.display === 'none') return false; back.style.display = 'none'; offlineUnsub?.(); offlineUnsub = null; fsUnsub?.(); fsUnsub = null; sfx('close'); return true; }

  // The HUD's quick mute: muted, or master volume at zero, counts as muted; unmuting from zero
  // brings the volume back to its default so the button always makes sound audible again.
  const isMuted = () => !!settings.muted || !(settings.volume > 0);
  function setMuted(on) {
    set('muted', !!on);
    if (!on && !(settings.volume > 0)) set('volume', DEFAULTS.volume);
  }
  return { open, close, get isOpen() { return back.style.display !== 'none'; }, get values() { return settings; }, isMuted, setMuted };
}
