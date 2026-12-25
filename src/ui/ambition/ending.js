// The card under the closing scene, once the last step is reached.
//
// ending({ name, line, bonus, canRetire, canFail, retireLater }, { onRetire, onKeep })
import { h, setText } from '../dom.js';
import { confirmGate } from '../confirm-gate.js';
import './ambition.css';

export function createAmbitionEnding({ name, line, bonus, canRetire, canFail, retireLater }, { onRetire, onKeep }) {
  // Retiring ends the run, so it takes a second press.
  function retire() {
    const win = `A win. Final score +${bonus}%.`;
    const sub = h('small', { text: win });
    const b = h('button.btn.big.go.amb-retire', { type: 'button' }, h('b', { text: 'Retire here' }), sub);
    const gate = confirmGate({ outsideOf: b, onChange: (on) => setText(sub, on ? 'Press again: the run ends and the score is final.' : win) });
    b.addEventListener('click', () => { if (gate.tap()) onRetire(); });
    return b;
  }
  const keep = h('button.btn.big.amb-keep', { type: 'button', onclick: onKeep },
    h('b', { text: 'Keep going' }), canFail ? h('small', { text: 'The company can still fail.' }) : null);
  return h('div.card.amb-end', { role: 'dialog', 'data-occludes': '' },
    h('h2', { text: name }),
    h('div', { text: line }),
    h('div.amb-btns', null, canRetire ? retire() : null, keep),
    !canRetire && retireLater ? h('div.small.muted', { text: retireLater }) : null);
}
