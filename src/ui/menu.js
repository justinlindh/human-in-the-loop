import { h, setText, clear } from './dom.js';
import { icon } from './icons.js';
import { lockedKey } from './locked.js';

// The panels a player can open by name or key: the four every game starts with, then the ones that unlock.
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

function markEdges(el) {
  const max = el.scrollWidth - el.clientWidth;
  el.classList.toggle('more-right', max > 2 && el.scrollLeft < max - 2);
  el.classList.toggle('more-left', max > 2 && el.scrollLeft > 2);
}

// The single open panel. Panels are { title, icon, accent, wide?, build(ctx, arg) -> { el, update?(state), foot? , destroy?() } }.
// sections(id): { title, tabs: [{ id, label, isNew? }] } when the panel shares a menu with others.
export function createMenu({ panelRoot, panels, ctx, onChange, sections }) {
  const hidden = new Set();
  const wrap = h('div.panel-wrap');
  panelRoot.append(wrap);

  let current = null; // { id, inst, el }

  function close() {
    if (!current) return false;
    current.inst.destroy?.();
    current.el.remove();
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
    const lockLines = [];
    const section = (s) => {
      if (s.locked) {
        const key = lockedKey('btn.small', s.label, s.locked);
        key.btn.dataset.locked = s.id;
        lockLines.push(key.note);
        return key.btn;
      }
      return h('button.btn.small', { type: 'button', 'aria-pressed': String(s.id === id), dataset: { section: s.id }, onclick: () => { if (s.id !== id) open(s.id); } },
        s.label, s.isNew ? h('span.section-new', { title: 'New' }) : null);
    };
    const switcher = group && group.tabs.length > 1 ? h('div.panel-tabs.panel-sections', null, ...group.tabs.map(section)) : null;
    const head = h('div.panel-head', null,
      h('span.ico', null, icon(def.icon ?? `menu.${id}`, { size: 24 })), title,
      h('button.btn.x', { title: 'Close (Esc)', onclick: () => close() }, icon('close')));
    const body = h('div.panel-body', null, inst.el);
    const dock = h('div.panel-dock');
    const el = h(`div.panel${def.wide ? '.wide' : ''}`, { dataset: { occludes: '' }, style: { '--accent': def.accent ?? meta.accent ?? '#4f8cff' } },
      head, switcher, ...lockLines, inst.tabs ?? null, inst.tabsNote ?? null, body, inst.foot ?? null, dock);
    inst.setTitle = (t) => setText(title, t);
    inst.body = body;
    wrap.append(el);
    current = { id, inst, el, dock };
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

  // Progressive unlocks: a panel that is not yet visible does not open.
  function setVisible(id, on) {
    if (on) hidden.delete(id); else { hidden.add(id); if (current?.id === id) close(); }
  }

  return { onKey: (e) => !!current?.inst.onKey?.(e), open, close, toggle, update, setVisible, isVisible: (id) => !hidden.has(id), get current() { return current?.id ?? null; }, get dockEl() { return current?.dock ?? null; }, clearAll: () => { close(); clear(wrap); } };
}
