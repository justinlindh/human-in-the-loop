// A launch without its own card leaves this under the speed keys until the player puts it away. It shows
// the newest, with a count of the ones behind it. Pressing it asks for that launch's full card.
import './launchNote.css';
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { icon } from '../icons.js';

export const notedLaunches = (s) => (s.products ?? []).filter((p) => p.launchNote && !p.killed)
  .map((p, i) => [p, i]).sort(([a, i], [b, j]) => b.launchedWeek - a.launchedWeek || j - i).map(([p]) => p);

export function createLaunchNote({ open, dismiss }) {
  let id = null;
  const name = h('b.nx-lnname');
  const score = h('span.nx-lnscore');
  const why = h('span.nx-lnwhy');
  const behind = h('span.nx-badge.nx-lnmore', { hidden: true });
  const body = h('button.nx-btn.nx-lnbody', { type: 'button', onclick: () => { const at = id; if (at && open(at)) dismiss(at); } },
    icon('launch', { size: 22 }), h('span.nx-lntext', null, h('span.nx-lnhead', null, h('span.nx-lnwhat', null, name, h('b.nx-lnword', { text: ' launched' })), score), why));
  const close = h('button.nx-btn.nx-lnclose', { type: 'button', 'aria-label': 'Dismiss', text: '✕', onclick: () => { if (id) dismiss(id); } });
  const el = h('div.nx-frame.nx-launchnote', { 'data-occludes': '', hidden: true }, body, close, behind);

  function update(s) {
    const list = notedLaunches(s);
    setHidden(el, !list.length);
    const p = list[0];
    id = p?.id ?? null;
    if (!p) return;
    setText(name, p.name);
    setText(score, p.score.toFixed(1));
    toggleClass(score, 'nx-low', p.score < 6.5);
    setText(why, p.scoreReason?.text ?? '');
    setHidden(behind, list.length < 2);
    setText(behind, `+${list.length - 1}`);
  }

  return { el, update };
}
