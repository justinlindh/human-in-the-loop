import { importantChat as important } from '../yak-pacing.js';
import { countsAsNew } from './yakCount.js';
import { phoneLayout, touchUI } from './media.js';
import { setTip } from './tooltip.js';
import { h, setText, toggleClass, calendarDate, clear } from './dom.js';
import { icon, reactionIcon } from './icons.js';
import { portraitImg } from './widgets.js';
import { CHAT_CHANNELS } from '../contract/events.js';
import { loadSettings, saveSetting, YAK_LEVELS, normalizeYak, yakLevel, setYakLevel } from './settings.js';
import { chatApp } from '../data/early-eras.js';
import { createPromptView } from './chatPrompts.js';
import { createSmallPreview } from './smallPreview.js';
import { createPostBar } from './yakPosts.js';
import { memeView, createMemeBox } from './memes.js';
import { companyKey } from './saveKey.js';
import { wire, setSwitch } from './switch.js';

const CHANNELS = CHAT_CHANNELS;
const MAX_PER_CHANNEL = 60;
const QUIET_WEEKS = 6;
// Sizes: the feed's height and the panel's width, in em. A dragged height overrides the preset's.
const SIZES = { small: { h: 12, w: null }, medium: { h: 20, w: 24 }, large: { h: 30, w: 30 } }; // small keeps the layout's width
const MIN_H = 6, MAX_H = 44;
// How long the big view stays after the one answer it was opened for.
export const ANSWER_READ_MS = 2200;
const LEVEL_ICON = { important: 'sound.on', off: 'sound.off' };
export const BOT_ICON = {
  '@pagerbot': 'bot.pager', '@vendorbot': 'bot.vendor', '@launchbot': 'bot.launch', '@shipbot': 'bot.launch', '@hr-bot': 'bot.hr',
  '@saasies': 'bot.awards', '@officebot': 'bot.office', '@hackerspewsbot': 'bot.hn', '@newsbot': 'bot.news', '@buildbot': 'bot.build',
};
const PERIOD_SENDERS = { '@officebot': 'Office notices', '@newsbot': 'News desk', '@newsdesk': 'Web directory', '@buildbot': 'Build server', '@pagerbot': 'Pager', '@launchbot': 'Release desk', '@shipbot': 'Release desk', '@hr-bot': 'Personnel' };
const EMOTICONS = { '😂': ':D', '😬': ':-S', '👀': 'o_o', '❤️': '<3', '🔥': '!', '👍': '+1', '🎉': '\\o/', '👏': 'clap', '💯': '100%', '🙌': '\\o/', '🙂': ':-)', '🫠': ':-/', '💀': 'X_X',
  '🚀': 'launch!', '🫡': 'aye', '💙': '<3', '😢': ":'(", '🐶': 'woof', '☕': 'coffee', '🌱': 'grow', '🍕': 'pizza', '🙃': '(-:', no_at_channel: 'no @' };

// Yak: the office's team chat. Channels with unread badges, threads, reactions, and names you
// can click to find the person. Messages stay bounded per channel in memory and in the DOM.
export function createChat(root, { getState, onName, onMaximize, onAnswer, onPost, onShown, secondsLeft } = {}) {
  const store = Object.fromEntries(CHANNELS.map((c) => [c, []]));
  const unread = Object.fromEntries(CHANNELS.map((c) => [c, 0]));
  let current = 'general';
  let collapsed = false;
  // Folded for as long as a card needs the room; what the player chose is left as it was.
  let held = false;
  let lastGeneralWeek = null;

  const totalBadge = h('span.count');
  // An open reply prompt, flagged on the header while Yak is collapsed. Tapping it goes to the
  // prompt: in the big view on touch screens, where the small Yak is too cramped to read one.
  const replyMark = h('button.ymark', { type: 'button', text: 'Reply', 'aria-label': 'Go to the reply prompt', onclick: (e) => { e.stopPropagation(); showPrompt(); } });
  const caret = h('span.caret', null, icon('caret.down'));
  // Size controls sit in the header; their clicks do not collapse the panel.
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  const sizeBtns = Object.keys(SIZES).map((k) => h('button.ysz', { title: `${k[0].toUpperCase()}${k.slice(1)} Yak`, 'aria-label': `${k} size`, onclick: stop(() => setSize(k, null)) }, k[0].toUpperCase()));
  const maxBtn = h('button.ysz.ymax', { title: 'Open Yak big', 'aria-label': 'Maximize Yak', onclick: stop(() => setMax(!maximized)) }, icon('expand', { size: 13 }));
  let level = yakLevel();
  const levelBtn = h('button.ysz.ylevel', { type: 'button', role: 'switch', onclick: stop(() => setYakLevel(level === 'off' ? 'important' : 'off')) });
  // A folded phone Yak with a small question waiting opens at it. Until the question is in view, folded or
  // not, a line says what is asked.
  const waiting = () => (phoneLayout() && folded() ? prompts.open().find((p) => p.size === 'small') : null);
  const preview = createSmallPreview({
    onOpen: (id) => showPrompt(id),
    onShown: (id) => { if (!shownSent.has(id)) { shownSent.add(id); onShown?.(id); } },
    secondsLeft,
  });
  const head = h('div.chat-head', { title: touchUI() ? 'Yak' : 'Yak (C)', onclick: () => {
    if (maximized || held) return;
    const p = waiting();
    if (p) showPrompt(p.id); else toggle();
  } },
    h('span.slogo', null, icon('brand.yak', { size: 18 })), h('b.sbrand', { text: 'Yak' }), replyMark, totalBadge,
    h('span.ysizes', null, levelBtn, ...sizeBtns, maxBtn), caret);
  // Drag the top edge to set any height between MIN_H and MAX_H.
  const grip = h('div.ygrip', { title: 'Drag to resize', 'aria-hidden': 'true' });

  const tabBtns = {};
  const tabLabels = {};
  const tabBadges = {};
  const tabsEl = h('div.chat-tabs', null, ...CHANNELS.map((c) => {
    tabBadges[c] = h('span.cbadge');
    tabLabels[c] = h('span', { text: `#${c}` });
    tabBtns[c] = h('button.ctab', { onclick: () => select(c) }, tabLabels[c], tabBadges[c]);
    return tabBtns[c];
  }));
  const quiet = h('div.chat-quiet.banner');
  const presence = h('b.period-presence');
  const away = h('span.period-away');
  const periodBar = h('div.period-chat-status', { hidden: true }, presence, away);
  const list = h('div.chat-body');
  const el = h('div.chat.yak', { dataset: { occludes: '', chatApp: 'yak' } }, grip, head, preview.el, periodBar, tabsEl, quiet, list);
  const prompts = createPromptView({ list, onAnswer, secondsLeft });
  // The founder's quick posts: a successful one shows its channel, scrolled to the new post.
  const posts = createPostBar({ layer: root.closest('.hitl') ?? root, getState, onPost: (o) => {
    const res = onPost?.(o.id) ?? { ok: false };
    if (res.ok) { select(CHANNELS.includes(o.channel) ? o.channel : 'general'); list.scrollTop = list.scrollHeight; }
    return res;
  } });
  el.append(posts.bar);
  head.insertBefore(posts.headBtn, head.querySelector('.ysizes'));
  root.append(el);

  const memeBox = createMemeBox(root.closest('.hitl') ?? root);
  const saved = loadSettings();
  let size = SIZES[saved.yakSize] ? saved.yakSize : 'small';
  let height = Number.isFinite(saved.yakHeight) ? saved.yakHeight : null;
  let maximized = false;
  const layerEl = () => root.closest('.hitl') ?? root;
  function applySize() {
    const sz = SIZES[size];
    const hgt = Math.max(MIN_H, Math.min(MAX_H, height ?? sz.h));
    if (sz.w) layerEl().style.setProperty('--yak-w', `${sz.w}em`); else layerEl().style.removeProperty('--yak-w');
    el.style.setProperty('--yak-h', `${hgt}em`);
    // The height nobody chose, which a short window may cut down.
    toggleClass(el, 'ydef', size === 'small' && height === null);
    sizeBtns.forEach((b, i) => toggleClass(b, 'on', Object.keys(SIZES)[i] === size && height === null));
  }
  function setSize(k, hgt) {
    size = k; height = hgt;
    saveSetting('yakSize', size);
    saveSetting('yakHeight', height);
    applySize();
    if (collapsed) toggle(false);
  }
  grip.addEventListener('pointerdown', (e) => {
    if (maximized || folded()) return;
    e.preventDefault();
    grip.setPointerCapture?.(e.pointerId);
    const em = parseFloat(getComputedStyle(list).fontSize) || 16;
    const startY = e.clientY, startH = list.getBoundingClientRect().height / em;
    const move = (ev) => { height = Math.max(MIN_H, Math.min(MAX_H, startH + (startY - ev.clientY) / em)); applySize(); };
    const up = () => { grip.removeEventListener('pointermove', move); saveSetting('yakHeight', Math.round(height * 10) / 10); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
    grip.addEventListener('pointercancel', up, { once: true });
  });

  // Maximized: the panel moves into a large overlay, and time holds like any open panel.
  const back = h('div.yak-back', { onpointerdown: (e) => { if (e.target === back) setMax(false); } });
  // An empty cell holds Yak's place in the bottom row, so the menu does not shift under the overlay.
  const slot = h('div.yak-slot');
  let wasFolded = false;
  // The small question the big view was opened to answer, while the player does nothing else in it: it closes
  // by itself once that one is answered and no other question waits.
  let onlyFor = null, closing = 0;
  const keepOpen = () => { onlyFor = null; clearTimeout(closing); closing = 0; };
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    el.addEventListener(type, (e) => {
      // Answering it is what the view was opened for.
      if (onlyFor && !e.target.closest?.(`.yprompt[data-prompt="${CSS.escape(onlyFor)}"] .yp-opt`)) keepOpen();
    }, { capture: true, passive: true });
  }
  function closeWhenAnswered() {
    if (!onlyFor || closing || prompts.open().length) return;
    // Long enough to read what happened.
    closing = setTimeout(() => setMax(false), ANSWER_READ_MS);
  }
  function setMax(on) {
    if (on === maximized) return;
    keepOpen();
    maximized = on;
    if (on) {
      wasFolded = collapsed;
      if (collapsed) toggle(false);
      el.replaceWith(slot);
      back.append(el);
      layerEl().append(back);
    } else {
      back.remove();
      slot.replaceWith(el);
      // On a phone, closing the big view leaves the corner as the player had it.
      if (phoneLayout() && wasFolded) collapsed = true;
    }
    globalThis.__hitlHooks?.opened?.(el);
    el.classList.toggle('max', on);
    paint();
    maxBtn.replaceChildren(icon(on ? 'close' : 'expand', { size: 13 }));
    setTip(maxBtn, on ? 'Back to the corner' : `Open ${appName} big`);
    list.scrollTop = list.scrollHeight;
    onMaximize?.(on);
  }

  function avatar(m) {
    if (m.from?.startsWith('@')) return h('span.av.bot', null, icon(chatApp(getState?.()).id === 'yak' ? BOT_ICON[m.from] ?? 'bot.generic' : 'brand.desknet', { size: 13 }));
    const p = m.fromId ? getState?.().staff.find((x) => x.id === m.fromId) : null;
    if (p) return portraitImg(p, 44);
    return h('span.av.gone', { text: (m.from ?? '?').slice(0, 1) });
  }

  // "@channel" and "@here" render as mention pills; the rest stays plain text.
  function withMentions(text) {
    const parts = String(text ?? '').split(/(@channel|@here)\b/);
    return parts.map((t, i) => (i % 2 ? h('span.mention', { text: t }) : t)).filter((x) => x !== '');
  }

  function node(m) {
    const bot = m.from?.startsWith('@');
    const period = chatApp(getState?.()).id !== 'yak';
    const from = period && bot ? PERIOD_SENDERS[m.from] ?? m.from : m.from;
    const name = h(`b.who${m.fromId ? '.link' : ''}`, { text: from, title: m.fromId ? 'Find them in the office' : '' });
    if (m.fromId) {
      name.tabIndex = 0;
      name.setAttribute('role', 'button');
      const go = (e) => { e.preventDefault(); e.stopPropagation(); onName?.(m.fromId); };
      name.addEventListener('click', go);
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
    }
    const reacts = Object.entries(m.reactions ?? {}).filter(([, n]) => n > 0);
    return h(`div.msg${bot ? '.bot' : ''}${m.replyTo ? '.reply' : ''}`, { dataset: { id: m.id ?? '', root: m.replyTo ?? m.id ?? '', tag: globalThis.__hitlHooks?.chatTag?.(m.id) ?? '' } },
      avatar(m),
      h('div.mcol', null,
        h('div.mline', null, name, m.week === null ? null : h('span.w.num', { text: `W${calendarDate(getState?.() ?? {}, m.week).week}` })),
        m.image ? (memeView(m.image, { onOpen: (im) => memeBox.open(im) }) ?? h('div.mtext', null, ...withMentions(m.text))) : h('div.mtext', null, ...withMentions(m.text)),
        reacts.length ? h('div.reacts', null, ...reacts.map(([emo, n]) => h('span.react', { 'aria-label': `${emo === 'no_at_channel' ? 'No broadcasts' : emo}: ${n}` }, period ? EMOTICONS[emo] ?? emo : reactionIcon(emo) ? icon(reactionIcon(emo), { size: 12 }) : emo, h('b.num', { text: ` ${n}` })))) : null));
  }

  // Replies go after the last message of their thread so threads stay together.
  function place(m, n) {
    if (m.replyTo) {
      const thread = list.querySelectorAll(`.msg[data-root="${CSS.escape(m.replyTo)}"]`);
      const after = thread[thread.length - 1];
      if (after) { after.after(n); return; }
    }
    list.append(n);
  }

  function renderChannel() {
    clear(list);
    const msgs = store[current];
    if (!msgs.length) list.append(h('div.chat-quiet.empty', { text: current === 'general' ? 'Quiet in here. Chatter shows up once the week gets going.' : `Nothing in #${current} yet.` }));
    for (const m of msgs) place(m, node(m));
    prompts.attach();
    follow();
  }

  // An open question is read whole: its post, the replies, what happens if it is left alone and the time left.
  // The feed grows to hold it, and stays on it while newer messages arrive.
  let asked = null; // id of the prompt last brought into view
  let askH = 0;
  function askedMsg() {
    const p = prompts.open().find((x) => (x.channel ?? 'general') === current && (x.size === 'small' || x.id === asked));
    return p ? list.querySelector(`.yprompt[data-prompt="${CSS.escape(p.id)}"]`)?.closest('.msg') ?? null : null;
  }
  // To the newest message, but never so far that the question's post leaves the top of the feed.
  function follow() {
    list.scrollTop = list.scrollHeight;
    const m = askedMsg();
    if (!m) return;
    const above = m.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (above < 0) list.scrollTop += above;
  }
  // Sets the room the question needs; true when that changed.
  function fitAsk() {
    const m = folded() || maximized ? null : askedMsg();
    const need = m ? m.offsetHeight : 0;
    if (need === askH) return false;
    askH = need;
    el.classList.toggle('yasking', need > 0);
    el.style.setProperty('--ask-h', `${need}px`);
    return true;
  }

  function refreshBadges() {
    let total = 0;
    for (const c of CHANNELS) {
      const n = unread[c];
      total += n;
      setText(tabBadges[c], n > 99 ? '99+' : n || '');
      toggleClass(tabBadges[c], 'show', n > 0);
      toggleClass(tabBtns[c], 'on', c === current);
    }
    if (level === 'off') { for (const c of CHANNELS) unread[c] = 0; total = 0; }
    setText(totalBadge, total > 99 ? '99+' : total || '');
    toggleClass(totalBadge, 'show', folded() && total > 0);
  }

  function select(c) {
    current = c;
    unread[c] = 0;
    renderChannel();
    refreshBadges();
  }

  // Brings an open prompt into view: its channel selected and Yak expanded (maximized on a phone).
  function showPrompt(id, opens = !maximized) {
    const list0 = prompts.open();
    const p = (id != null ? list0.find((x) => x.id === id || x.chatId === id) : null) ?? list0[0];
    if (!p) return;
    select(CHANNELS.includes(p.channel) ? p.channel : 'general');
    if (phoneLayout() || touchUI()) setMax(true); else toggle(false);
    if (opens && maximized && p.size === 'small') onlyFor = p.id;
    asked = p.id;
    requestAnimationFrame(() => { fitAsk(); follow(); });
  }

  function smallInView() {
    const p = folded() ? null : prompts.open().find((x) => x.size === 'small');
    if (!p || (p.channel ?? 'general') !== current) return false;
    const node = list.querySelector(`.yprompt[data-prompt="${CSS.escape(p.id)}"]`);
    return !!node && inView(node);
  }

  // The big view is never folded.
  function folded() { return !maximized && (collapsed || held); }
  function paint() {
    el.classList.toggle('collapsed', folded());
    caret.replaceChildren(icon(folded() ? 'caret.right' : 'caret.down'));
    if (!folded()) { unread[current] = 0; follow(); }
    refreshBadges();
  }
  function toggle(force) {
    collapsed = force ?? !collapsed;
    paint();
  }
  // Where a player who had scrolled up was reading, to come back to; null follows the newest.
  let readingAt = null;
  function hold(on) {
    if (on === held) return;
    if (on && !folded()) readingAt = list.scrollHeight - list.scrollTop - list.clientHeight < 60 ? null : list.scrollTop;
    held = on;
    paint();
    if (!on && !folded() && readingAt != null) list.scrollTop = readingAt;
  }

  // The status bar already shows the period app's away line, so a chat post that says the same thing is dropped.
  const awayCore = (t) => String(t ?? '').toLowerCase().replace(/^away( message)?:\s*/, '').trim();
  const repeatsAway = (t) => { const a = chatApp(getState?.() ?? {}).away; return !!a && awayCore(t) === awayCore(a); };

  // Whether a new message raises an unread count at the current level.
  const counts = (m, channel) => countsAsNew(m, channel, level);
  function add(e, week, { quiet: silent = false } = {}) {
    if (e.type === 'say' || repeatsAway(e.text)) return;
    noteShown(e.id);
    const channel = CHANNELS.includes(e.channel) ? e.channel : 'general';
    const m = { important: e.important === true, priority: e.priority === true, image: e.image?.id ? { id: e.image.id, alt: e.image.alt ?? e.text ?? '' } : null, id: e.id ?? null, from: e.from ?? '?', fromId: e.fromId ?? null, text: e.text ?? '', replyTo: e.replyTo ?? null, reactions: e.reactions ?? {}, week };
    const msgs = store[channel];
    msgs.push(m);
    const dropped = msgs.length > MAX_PER_CHANNEL ? msgs.shift() : null;
    if (channel === 'general' && week !== null) lastGeneralWeek = week;
    if (channel === current) {
      list.querySelector('.chat-quiet.empty')?.remove();
      if (dropped) (dropped.id ? list.querySelector(`.msg[data-id="${CSS.escape(dropped.id)}"]`) : list.querySelector('.msg'))?.remove();
      const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      place(m, node(m));
      prompts.attach();
      if (nearBottom) follow();
      if (folded() && !silent && counts(m, channel)) unread[channel]++;
    } else if (!silent && counts(m, channel)) {
      unread[channel]++;
    }
    refreshBadges();
  }

  const shownSent = new Set(); // prompt ids already reported as shown
  // Whether a block sits inside the feed's visible box; without layout (no sizes) it counts as in view.
  const inView = (node) => {
    const a = node.getBoundingClientRect();
    const b = list.getBoundingClientRect();
    if (!a.height || !b.height) return !b.height && !a.height;
    return a.bottom > b.top && a.top < b.bottom;
  };
  let reveal = null; // id of a presented prompt to bring into view on the next update, or '' for the first open one
  let revealOpens = null; // whether the caller opened the view for it, when it had done so already
  let quietText = '';
  let appName = 'Yak';
  let markSig = '';
  function update(s) {
    const app = chatApp(s);
    const name = app.name;
    if (name !== appName) {
      appName = name;
      el.dataset.chatApp = app.id;
      head.querySelector('.slogo').replaceChildren(icon(`brand.${app.id}`, { size: 18 }));
      periodBar.hidden = app.id === 'yak';
      setText(away, app.away ?? '');
      for (const c of CHANNELS) setText(tabLabels[c], app.channels?.[c] ?? `#${c}`);
      setText(head.querySelector('.sbrand'), name);
      setTip(head, touchUI() ? name : `${name} (C)`);
      setTip(maxBtn, maximized ? 'Back to the corner' : `Open ${name} big`);
      maxBtn.setAttribute('aria-label', `Maximize ${name}`);
      sizeBtns.forEach((b, i) => setTip(b, `${Object.keys(SIZES)[i]} ${name}`));
      renderChannel();
    }
    if (app.id !== 'yak') {
      const online = (s.staff ?? []).filter((p) => p.mood !== 'away').length;
      setText(presence, `${app.status} · ${online} online`);
    }
    prompts.sync(s);
    preview.update(phoneLayout() && !maximized && !smallInView() ? s : null);
    posts.update(s);
    // A prompt the attention queue just presented waits here until the view has it.
    if (reveal !== null && prompts.open().length) { const id = reveal; reveal = null; showPrompt(id, revealOpens ?? !maximized); }
    closeWhenAnswered();
    if (fitAsk()) follow();
    const open = prompts.open();
    // Tell the sim each prompt the first time it is really in front of the player: Yak expanded, the prompt's
    // channel selected and its block inside the visible part of the feed.
    if (onShown && !folded() && !document.hidden) {
      for (const p of open) {
        if (shownSent.has(p.id) || (p.channel ?? 'general') !== current) continue;
        const node = list.querySelector(`.yprompt[data-prompt="${CSS.escape(p.id)}"]`);
        if (!node || !inView(node)) continue;
        shownSent.add(p.id);
        if (shownSent.size > 200) shownSent.delete(shownSent.values().next().value);
        onShown(p.id);
      }
    }
    const sig = `${folded() ? 1 : 0}|${open.map((p) => p.channel).join(',')}`;
    if (sig !== markSig) {
      markSig = sig;
      toggleClass(replyMark, 'show', folded() && open.length > 0);
      for (const c of CHANNELS) toggleClass(tabBtns[c], 'prompt', open.some((p) => (p.channel ?? 'general') === c));
    }
    const weeks = lastGeneralWeek === null ? 0 : s.week - lastGeneralWeek;
    const text = current === 'general' && weeks >= QUIET_WEEKS ? `It's been quiet in ${app.channels?.general ?? '#general'} for ${weeks} weeks.` : '';
    if (text !== quietText) {
      quietText = text;
      setText(quiet, text);
      toggleClass(quiet, 'show', !!text);
    }
  }

  // Which logged posts Yak actually showed, per saved company, so a reload leaves out the routine ones
  // the pacer dropped. It lives in this browser; a save without a record shows its whole log.
  const shownKey = (company) => `hitl.yak.shown.${company}`;
  let shown = new Set();
  let shownTimer = 0;
  function writeShown() {
    clearTimeout(shownTimer); shownTimer = 0;
    const st = getState?.();
    const company = companyKey(st);
    if (!company) return;
    const ids = (st.chatLog ?? []).map((e) => e.id).filter((id) => id && shown.has(id));
    try { localStorage.setItem(shownKey(company), JSON.stringify(ids)); } catch { /* private mode or blocked storage */ }
  }
  function noteShown(id) {
    if (!id) return;
    shown.add(id);
    if (!shownTimer) shownTimer = setTimeout(writeShown, 2000);
  }
  addEventListener('pagehide', writeShown);
  function readShown(company) {
    if (!company) return null;
    try { const v = JSON.parse(localStorage.getItem(shownKey(company)) ?? 'null'); return Array.isArray(v) ? new Set(v) : null; } catch { return null; }
  }

  // A new or loaded game rebuilds the feed from the state's recent chat log.
  function reset(s) {
    for (const c of CHANNELS) { store[c] = []; unread[c] = 0; }
    shownSent.clear();
    lastGeneralWeek = null;
    renderChannel();
    const record = readShown(companyKey(s));
    // The pacer never drops important posts or a reply prompt's post, so those always come back.
    const anchors = new Set((s?.chatPrompts ?? []).map((p) => p.chatId));
    const dropped = (e) => record && e.id && !record.has(e.id) && !important(e) && !anchors.has(e.id);
    shown = new Set();
    // Spoken 'say' lines are office bubbles, never Yak messages.
    for (const e of s?.chatLog ?? []) {
      if (e.type === 'say' || dropped(e)) continue;
      add(e, Number.isFinite(e.week) ? e.week : null, { quiet: true });
    }
    refreshBadges();
  }

  function setLevel(v) {
    level = normalizeYak(v);
    const l = YAK_LEVELS.find((x) => x.v === level);
    levelBtn.replaceChildren(icon(LEVEL_ICON[level], { size: 13 }), wire());
    levelBtn.dataset.level = level;
    setSwitch(levelBtn, level !== 'off');
    setTip(levelBtn, `${l.tip}. Tap to change.`);
    levelBtn.setAttribute('aria-label', 'Yak');
    el.classList.toggle('yak-off', level === 'off');
    if (level === 'off' && !maximized) toggle(true);
    refreshBadges();
  }
  window.addEventListener('hitl:yakLevel', (e) => setLevel(e.detail?.level));

  renderChannel();
  setLevel(level);
  refreshBadges();
  // On phones Yak starts collapsed so it does not cover the tray and the office; the header's
  // unread badge still counts new messages.
  if (phoneLayout()) toggle(true);
  applySize();
  return { add, toggle, hold, update,reset, el, setMax, revealPrompt(id, { opened } = {}) { reveal = id ?? ''; revealOpens = opened ?? null; }, get maximized() { return maximized; },
    onKey(e) {
      if (e.key === 'Escape' && memeBox.close()) { e.preventDefault(); return true; }
      if (maximized && e.key === 'Escape') { e.preventDefault(); setMax(false); return true; }
      return false;
    } };
}
