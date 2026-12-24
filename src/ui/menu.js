import { touchUI } from './media.js';
import { setTip } from './tooltip.js';
import { h, toggleClass, setText, clear } from './dom.js';
import { icon } from './icons.js';

// The four menus every game starts with, then the ones that unlock. On the bar an unlocked menu goes
// after the ones already there (menuOrder), so a button never moves from under the pointer.
export const MENU = [
  { id: 'build', label: 'Build', key: 'B', accent: '#4f8cff' },
  { id: 'staff', label: 'Staff', key: 'T', accent: '#34c38f' },
  { id: 'office', label: 'Office', key: 'F', accent: '#d98c5f' },
  { id: 'reports', label: 'Reports', key: 'R', accent: '#5b6cff' },
  { id: 'marketing', label: 'Marketing', key: 'M', accent: '#ffb020' },
  { id: 'policies', label: 'Policies', key: 'P', accent: '#8a6fd1' },
  { id: 'ops', label: 'Ops', key: 'O', accent: '#e5484d' },
  { id: 'models', label: 'Models', key: 'V', accent: '#9b6bff' },
  { id: 'automation', label: 'Automation', key: 'U', accent: '#3fb6b0' },
];

// The week a menu's first unlock arrived; 0 for the menus every game has.
function unlockWeek(id, unlocks) {
  if (id === 'policies') {
    const weeks = Object.entries(unlocks).filter(([k]) => k.startsWith('policy.') || k === 'standups').map(([, week]) => week);
    return weeks.length ? Math.min(...weeks) : Infinity;
  }
  if (['marketing', 'ops', 'models', 'automation'].includes(id)) return unlocks[id] ?? Infinity;
  return 0;
}

function markEdges(el) {
  const max = el.scrollWidth - el.clientWidth;
  el.classList.toggle('more-right', max > 2 && el.scrollLeft < max - 2);
  el.classList.toggle('more-left', max > 2 && el.scrollLeft > 2);
}

// Menu ids in bar order: by unlock week, so a new menu appends. Without unlocks, the order of MENU.
export function menuOrder(unlocks) {
  const ids = MENU.map((m) => m.id);
  if (!unlocks) return ids;
  const week = Object.fromEntries(ids.map((id) => [id, unlockWeek(id, unlocks)]));
  return ids.sort((a, b) => (week[a] === week[b] ? 0 : week[a] < week[b] ? -1 : 1));
}

// Bottom menu plus the single open panel. Panels are { title, icon, accent, wide?, build(ctx, arg) -> { el, update?(state), foot? , destroy?() } }.
// sections(id): { title, tabs: [{ id, label, isNew? }] } when the panel shares a menu with others.
export function createMenu({ bottom, panelRoot, panels, ctx, onChange, sections }) {
  const buttons = {};
  const badges = {};
  const labels = {};
  const newTags = {};
  const icos = {};
  const iconOf = {}; // menu id -> icon id when it differs from menu.<id>
  const hidden = new Set();
  const menu = h('div.menu', { dataset: { occludes: '' } });
  for (const m of MENU) {
    const badge = h('span.badge');
    badges[m.id] = badge;
    labels[m.id] = h('span.lbl', { text: m.label });
    newTags[m.id] = h('span.newtag', { text: 'New!' });
    // The label stays the accessible name when phones show the icon alone.
    buttons[m.id] = h('button.mbtn', { title: touchUI() ? m.label : `${m.label} (${m.key})`, 'aria-label': m.label, dataset: { menu: m.id }, onclick: () => toggle(m.id) },
      badge, newTags[m.id], h('span.key', { text: m.key }), icos[m.id] = h('span.ico', null, icon(`menu.${m.id}`)), labels[m.id]);
    menu.append(buttons[m.id]);
  }
  // The bar sits where it would with every button on it, so it grows to the right (05-bottom-row.css).
  menu.style.setProperty('--slots', String(MENU.length));
  bottom.append(menu);
  // When the menu scrolls sideways (phones), fade the edge that has more buttons past it.
  const edges = () => markEdges(menu);
  menu.addEventListener('scroll', edges, { passive: true });
  addEventListener('resize', edges);
  requestAnimationFrame(edges);
  setTimeout(edges, 500);

  const wrap = h('div.panel-wrap');
  panelRoot.append(wrap);

  let current = null; // { id, inst, el }

  function close() {
    if (!current) return false;
    current.inst.destroy?.();
    current.el.remove();
    if (buttons[current.id]) toggleClass(buttons[current.id], 'active', false);
    const was = current.id;
    current = null;
    onChange?.(null, was);
    return true;
  }

  // A strip of tabs on one line can open on a tab that is off its end.
  function showHeldTab(strip) {
    const held = strip?.querySelector('.tab.on');
    if (!held) return;
    // Clear of the faded edges, which are this wide.
    const fade = strip.scrollWidth > strip.clientWidth ? 3 * (parseFloat(getComputedStyle(strip).fontSize) || 0) : 0;
    const tab = held.getBoundingClientRect(), box = strip.getBoundingClientRect();
    const past = tab.right - box.right + fade;
    const short = box.left + fade - tab.left;
    if (past > 0) strip.scrollLeft += past;
    else if (short > 0) strip.scrollLeft -= short;
  }

  // A sideways strip says which ends go on past its edge, as it scrolls, resizes or refills.
  function watchEdges(strip) {
    if (!strip) return;
    const mark = () => markEdges(strip);
    strip.addEventListener('scroll', mark, { passive: true });
    if (globalThis.ResizeObserver) new ResizeObserver(mark).observe(strip);
    new MutationObserver(mark).observe(strip, { childList: true, characterData: true, subtree: true });
    mark();
  }

  function open(id, arg) {
    const def = panels[id];
    if (!def || hidden.has(id)) return;
    if (current) close();
    const meta = MENU.find((m) => m.id === id) ?? {};
    const inst = def.build(ctx, arg);
    const group = sections?.(id);
    const title = h('h2', { text: group?.title ?? def.title ?? meta.label });
    // The other panels of this menu, as tabs over this one's own.
    const switcher = group && group.tabs.length > 1 ? h('div.panel-tabs.panel-sections', null, ...group.tabs.map((s) =>
      h('button.btn.small', { type: 'button', 'aria-pressed': String(s.id === id), dataset: { section: s.id }, onclick: () => { if (s.id !== id) open(s.id); } },
        s.label, s.isNew ? h('span.section-new', { title: 'New' }) : null))) : null;
    const head = h('div.panel-head', null,
      h('span.ico', null, icon(iconOf[id] ?? def.icon ?? `menu.${id}`, { size: 24 })), title,
      h('button.btn.x', { title: 'Close (Esc)', onclick: () => close() }, icon('close')));
    const body = h('div.panel-body', null, inst.el);
    const dock = h('div.panel-dock');
    const el = h(`div.panel${def.wide ? '.wide' : ''}`, { dataset: { occludes: '' }, style: { '--accent': def.accent ?? meta.accent ?? '#4f8cff' } },
      head, switcher, inst.tabs ?? null, body, inst.foot ?? null, dock);
    inst.setTitle = (t) => setText(title, t);
    inst.body = body;
    wrap.append(el);
    current = { id, inst, el, dock };
    if (buttons[id]) toggleClass(buttons[id], 'active', true);
    inst.update?.(ctx.getState(), true);
    showHeldTab(inst.tabs);
    watchEdges(switcher);
    watchEdges(inst.tabs);
    inst.tabs?.addEventListener('click', () => requestAnimationFrame(() => showHeldTab(inst.tabs)));
    onChange?.(id, null);
  }

  function toggle(id, arg) {
    if (current?.id === id) close();
    else open(id, arg);
  }

  function update(state) {
    current?.inst.update?.(state, false);
  }

  function setBadge(id, n) {
    const b = badges[id];
    if (!b) return;
    toggleClass(b, 'show', n > 0);
    setText(b, n > 9 ? '9+' : n);
  }

  function setAlarm(id, on) {
    if (buttons[id]) toggleClass(buttons[id], 'alarm', on);
  }

  // Progressive unlocks: hidden buttons take no space; revealing one can slide it in.
  function setVisible(id, on, { animate = false } = {}) {
    const b = buttons[id];
    if (!b || on === !hidden.has(id)) return;
    if (on) hidden.delete(id); else { hidden.add(id); if (current?.id === id) close(); }
    b.style.display = on ? '' : 'none';
    if (on && animate) { b.classList.remove('slidein'); void b.offsetWidth; b.classList.add('slidein'); }
  }

  // Moves only the buttons that are out of place, so focus and animations on the rest are undisturbed.
  function setOrder(ids) {
    ids.forEach((id, i) => { if (menu.children[i] !== buttons[id]) menu.insertBefore(buttons[id], menu.children[i] ?? null); });
  }

  function setNew(id, on) {
    if (newTags[id]) toggleClass(newTags[id], 'show', on);
  }

  function setLabel(id, text) {
    const m = MENU.find((x) => x.id === id);
    if (!labels[id] || labels[id].textContent === text) return;
    setText(labels[id], text);
    setTip(buttons[id], touchUI() ? text : `${text} (${m?.key})`);
    buttons[id].setAttribute('aria-label', text);
  }

  // Swaps a menu button's icon (and its panel header's) while the button stands for something else.
  function setIcon(id, iconId) {
    const want = iconId === `menu.${id}` ? undefined : iconId;
    if (!icos[id] || iconOf[id] === want) return;
    iconOf[id] = want;
    icos[id].replaceChildren(icon(iconId));
  }

  return { onKey: (e) => !!current?.inst.onKey?.(e), open, close, toggle, update, setBadge, setAlarm, setVisible, setOrder, setNew, setLabel, setIcon, isVisible: (id) => !hidden.has(id), get current() { return current?.id ?? null; }, get dockEl() { return current?.dock ?? null; }, clearAll: () => { close(); clear(wrap); } };
}
