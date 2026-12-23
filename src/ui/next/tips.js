// The one-sentence tips of a new company, each shown once, at the moment it is about. The save remembers which
// were seen (state.tipsSeen); a company without that record is shown none.
import { h, setHidden, setText } from '../dom.js';
import { capacityOf } from '../content.js';

// `menu` marks a tip about a menu that has just arrived: it only shows where menus wait to be earned.
const TIPS = [
  { key: 'clock', when: (s) => s.stats.launches === 0 && s.projects.some((p) => p.kind === 'new'), text: () => 'Time is running. Pause whenever you like.' },
  { key: 'shipped', when: (s) => s.stats.launches === 1, text: () => 'Somebody paid for it.' },
  { key: 'broke', when: (s) => !!s.outage, text: () => 'Something broke. It costs money every week until it is fixed.' },
  { key: 'office', menu: 'office', when: (s) => s.unlocks.office > 0,
    text: (s) => (capacityOf(s) > s.staff.length ? 'Desks, coffee and comfort live here.' : 'A third person needs a third desk.') },
  { key: 'company', menu: 'reports', when: (s) => s.unlocks.company > 0, text: () => 'Money, goals and history live here.' },
  { key: 'ai', menu: 'models', when: (s) => s.unlocks.models > 0, text: () => 'They will work for you. Decide how much.' },
];

export function dueTip(s, { menus = false } = {}) {
  if (!s?.tipsSeen || !s.unlocks) return null;
  const tip = TIPS.find((t) => !Object.hasOwn(s.tipsSeen, t.key) && (menus || !t.menu || t.menu === 'models') && t.when(s));
  return tip ? { key: tip.key, menu: tip.menu ?? null, text: tip.text(s) } : null;
}

export function createTips({ root, seen }) {
  const text = h('span');
  const el = h('div.nx-frame.nx-tip', { 'data-occludes': '', role: 'status', hidden: true },
    text, h('button.nx-btn', { type: 'button', text: 'Got it', onclick: () => done() }));
  root.append(el);
  let up = null;

  function done() {
    if (!up) return;
    const { key } = up;
    up = null;
    setHidden(el, true);
    seen(key);
  }

  return {
    el,
    get menu() { return up?.menu ?? null; },
    // A tip that is up stays until it is read; it steps aside while something else has the screen.
    update(s, { clear, menus }) {
      if (up && !Object.hasOwn(s.tipsSeen ?? {}, up.key)) { setHidden(el, !clear); return; }
      up = clear ? dueTip(s, { menus }) : null;
      setHidden(el, !up);
      if (up) setText(text, up.text);
    },
  };
}
