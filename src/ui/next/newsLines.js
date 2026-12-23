// The small chat's lines. A kept line (the game's news, which has no other home) waits its turn for the
// bottom place and holds it until it has been readable long enough, while other lines pass above it. The
// bottom line is the one a phone or a small window shows, and it says how many wait behind it.
import { h } from '../dom.js';

export const PLACES = 3;
const WAITING_MAX = 30;
export const readMs = (text) => Math.max(5000, String(text ?? '').length * 60);

export function createNewsLines(list) {
  let plain = [];
  let kept = [];
  let drawn = [];
  // Skips to the next one waiting, for a player who has read this one.
  const more = h('button.nx-btn.nx-morenews', { type: 'button', onclick: () => advance() });

  const draw = () => {
    // News that has stopped being true is dropped unsaid.
    kept = kept.filter((k) => !k.stillTrue || k.stillTrue());
    const now = kept[0];
    const next = now ? [...plain.slice(1 - PLACES), now.el] : plain.slice(-PLACES);
    if (now && kept.length > 1) {
      more.textContent = `${kept.length - 1} more news`;
      more.setAttribute('aria-label', `${kept.length - 1} more news, show the next`);
      if (more.parentNode !== now.el) now.el.append(more);
    } else more.remove();
    if (next.length === drawn.length && next.every((el, i) => el === drawn[i])) return;
    list.replaceChildren(...(drawn = next));
  };

  function advance() {
    const now = kept.shift();
    if (!now) return;
    more.remove();
    now.el.classList.add('nx-read');
    plain = [...plain, now.el].slice(-PLACES);
    draw();
  }

  return {
    // urgent: a warning, which goes ahead of the other news still waiting.
    push(el, { keep = false, text = '', urgent = false, stillTrue } = {}) {
      if (!keep) plain = [...plain, el].slice(-PLACES);
      else {
        let at = kept.length;
        if (urgent && at > 1) {
          at = 1;
          while (at < kept.length && kept[at].urgent) at++;
        }
        kept.splice(at, 0, { el, left: readMs(text), urgent, stillTrue });
        if (kept.length > WAITING_MAX) kept.splice(Math.max(1, kept.findIndex((k, i) => i > 0 && !k.urgent)), 1);
      }
      draw();
    },
    // ms: how long the bottom line has just been readable.
    seen(ms) {
      const now = kept[0];
      if (!now) return;
      if (now.stillTrue && !now.stillTrue()) { draw(); return; }
      now.left -= ms;
      if (now.left <= 0) advance();
    },
    clear() { plain = []; kept = []; draw(); },
    get holding() { return kept[0]?.el ?? null; },
  };
}
