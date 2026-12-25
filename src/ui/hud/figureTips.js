// What a top bar figure or meter does, said under it when it is pressed. A second press, a press anywhere
// else or Escape puts it away.
import { h, setHidden, setText } from '../dom.js';

export function createFigureTips({ root, figures }) {
  const text = h('span');
  const box = h('div.hud-frame.hud-figtip', { 'data-occludes': '', role: 'status', hidden: true }, text);
  root.append(box);
  let open = null;

  const close = () => {
    if (!open) return;
    open.setAttribute('aria-expanded', 'false');
    open = null;
    setHidden(box, true);
  };

  function toggle(el, says) {
    if (open === el) return close();
    close();
    open = el;
    el.setAttribute('aria-expanded', 'true');
    setText(text, typeof says === 'function' ? says() : says);
    setHidden(box, false);
    const at = el.getBoundingClientRect(), frame = root.getBoundingClientRect();
    const left = Math.min(Math.max(8, at.left + at.width / 2 - box.offsetWidth / 2), frame.width - box.offsetWidth - 8);
    box.style.left = `${Math.round(left - frame.left)}px`;
    box.style.top = `${Math.round(at.bottom - frame.top + 8)}px`;
  }

  for (const [el, says] of figures) {
    el.classList.add('hud-explains');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-expanded', 'false');
    el.tabIndex = 0;
    el.addEventListener('click', () => toggle(el, says));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      toggle(el, says);
    });
  }
  addEventListener('pointerdown', (e) => { if (open && !open.contains(e.target)) close(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, true);
  return { close };
}
