// The small chat's lines. A kept line (a warning, or news that has no other home: an unlock, a company
// moment) waits its turn for the bottom place and holds it until it has been readable long enough, while
// ordinary lines pass above it. The bottom line is the one a phone or a small window shows, and it says
// how many wait behind it.
import { h } from '../dom.js';

export const PLACES = 3;
// Past this the oldest waiting warning passes by as an ordinary line, so a run of warnings cannot hold a
// company moment back for long. Nothing else that waits is ever dropped.
export const WARNINGS_WAITING = 4;
// After this many warnings in a row a waiting company moment takes its turn, so warnings cannot starve it.
export const WARNINGS_IN_A_ROW = 2;
export const readMs = (text) => Math.max(5000, String(text ?? '').length * 60);

export function createNewsLines(list) {
  let plain = [];
  let kept = [];
  let drawn = [];
  // Skips to the next one waiting, for a player who has read this one.
  const more = h('button.hud-btn.hud-morenews', { type: 'button', onclick: () => advance() });

  const drop = () => { more.parentNode?.classList.remove('hud-hasmore'); more.remove(); };

  const draw = () => {
    // News that has stopped being true is dropped unsaid.
    const front = kept[0];
    kept = kept.filter((k) => !k.stillTrue || k.stillTrue());
    if (front && front !== kept[0]) choose();
    const now = kept[0];
    const next = now ? [...plain.slice(1 - PLACES), now.el] : plain.slice(-PLACES);
    if (now && kept.length > 1) {
      more.textContent = `${kept.length - 1} more news`;
      more.setAttribute('aria-label', `${kept.length - 1} more news, show the next`);
      if (more.parentNode !== now.el) { drop(); now.el.append(more); now.el.classList.add('hud-hasmore'); }
    } else drop();
    if (next.length === drawn.length && next.every((el, i) => el === drawn[i])) return;
    list.replaceChildren(...(drawn = next));
  };

  const pass = (el) => {
    el.classList.add('hud-read');
    plain = [...plain, el].slice(-PLACES);
  };

  // Warnings shown since a company moment last had a turn.
  let run = 0;
  // Brings whoever is next to the front: a once-a-company moment, else a warning until enough have gone in a
  // row, else the oldest moment.
  function choose() {
    if (!kept.length) return;
    const warning = kept.findIndex((k) => k.urgent), moment = kept.findIndex((k) => !k.urgent);
    let at = kept.findIndex((k) => k.soon);
    if (at < 0) at = warning >= 0 && (run < WARNINGS_IN_A_ROW || moment < 0) ? warning : moment;
    const [picked] = kept.splice(at, 1);
    kept.unshift(picked);
    run = picked.urgent ? run + 1 : 0;
  }

  function advance() {
    const now = kept.shift();
    if (!now) return;
    drop();
    pass(now.el);
    choose();
    draw();
  }

  return {
    // urgent: a warning, which goes ahead of the other news still waiting.
    // soon: a once-a-company moment, which is next in line.
    push(el, { keep = false, text = '', urgent = false, soon = false, stillTrue } = {}) {
      if (!keep) plain = [...plain, el].slice(-PLACES);
      else {
        // The same warning is not queued twice.
        if (urgent && kept.some((k) => k.urgent && k.text === text)) return;
        // The line on screen keeps its place: the rest wait in the order they came.
        if (!kept.length) run = urgent ? 1 : 0;
        kept.push({ el, text, left: readMs(text), urgent, soon, stillTrue });
        const waiting = kept.slice(1).filter((k) => k.urgent);
        if (waiting.length > WARNINGS_WAITING) {
          kept.splice(kept.indexOf(waiting[0]), 1);
          pass(waiting[0].el);
        }
      }
      draw();
    },
    // Puts el where the ordinary line with its key stands. False when no line with that key is held.
    swap(el) {
      const at = plain.findIndex((x) => x.dataset.key === el.dataset.key);
      if (at < 0) return false;
      if (plain[at].classList.contains('hud-read')) el.classList.add('hud-read');
      plain = plain.with(at, el);
      draw();
      return true;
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
