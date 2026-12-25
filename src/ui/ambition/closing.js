// Keeps the ending card on screen while state.ambition.closing is set: after the office's own scene, and
// on a loaded game at once. The sim never stops for it.
import { h } from '../dom.js';
import { createAmbitionEnding } from './ending.js';
import { statusOf } from './model.js';
import { retireOptions } from '../retire.js';

export function createAmbitionClosing({ layer, act }) {
  let el = null;
  let shown = null;
  // While the ending shows, the screen is the scene's last picture and this card. The class is on the root
  // because the office's own labels stand outside the interface's layer.
  const clear = (on) => document.documentElement.classList.toggle('amb-ending', on);
  const drop = () => { if (!el) return; el.remove(); el = shown = null; clear(false); };
  return {
    // Holds the clock: nothing may happen behind a cleared screen.
    get up() { return !!el; },
    update(s, held) {
      const c = s.ambition?.closing;
      if (!c || held || s.gameOver) { drop(); return; }
      const retire = retireOptions(s).ambition;
      const sig = `${c.id}|${c.line}|${retire?.ok}`;
      if (sig === shown) return;
      drop();
      shown = sig;
      const status = statusOf(s, c.id);
      el = h('div.amb-endwrap', null, createAmbitionEnding({
        name: status?.name ?? '', line: c.line, bonus: status?.bonus, canRetire: !!retire?.ok, canFail: c.canFail,
        retireLater: retire && !retire.ok ? `${retire.reason}. You can retire on this in Company, Reports.` : null,
      }, {
        onRetire: () => act({ type: 'retire', via: 'ambition' }),
        onKeep: () => act({ type: 'closeAmbition' }),
      }));
      layer.append(el);
      clear(true);
      // Enter goes on playing: the focus never starts on the press that ends the run.
      el.querySelector('.amb-keep').focus({ preventScroll: true });
    },
  };
}
