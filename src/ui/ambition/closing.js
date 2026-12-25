// Keeps the ending card on screen while state.ambition.closing is set: after the office's own scene, and
// on a loaded game at once. The sim never stops for it.
import { h } from '../dom.js';
import { createAmbitionEnding } from './ending.js';
import { statusOf } from './model.js';
import { retireOptions } from '../retire.js';

export function createAmbitionClosing({ layer, act }) {
  let el = null;
  let shown = null;
  const drop = () => { el?.remove(); el = shown = null; };
  return {
    update(s, held) {
      const c = s.ambition?.closing;
      if (!c || held || s.gameOver) { drop(); return; }
      const retire = retireOptions(s).ambition;
      const sig = `${c.id}|${c.line}|${retire?.ok}`;
      if (sig === shown) return;
      drop();
      shown = sig;
      el = h('div.amb-endwrap', null, createAmbitionEnding({
        name: statusOf(s, c.id)?.name ?? '', line: c.line, canRetire: !!retire?.ok, canFail: c.canFail,
        retireLater: retire && !retire.ok ? `${retire.reason}. You can retire on this in Company, Reports.` : null,
      }, {
        onRetire: () => act({ type: 'retire', via: 'ambition' }),
        onKeep: () => act({ type: 'closeAmbition' }),
      }));
      layer.append(el);
    },
  };
}
