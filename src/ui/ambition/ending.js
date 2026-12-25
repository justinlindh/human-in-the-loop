// The card under the closing scene, once the last step is reached.
//
// ending({ name, line, canRetire, canFail, retireLater }, { onRetire, onKeep })
import { h } from '../dom.js';
import './ambition.css';

export function createAmbitionEnding({ name, line, canRetire, canFail, retireLater }, { onRetire, onKeep }) {
  const choice = (cls, label, sub, onclick) => h(`button.btn.big${cls}`, { type: 'button', onclick },
    h('b', { text: label }), sub ? h('small', { text: sub }) : null);
  return h('div.card.amb-end', { role: 'dialog', 'data-occludes': '' },
    h('h2', { text: name }),
    h('div', { text: line }),
    h('div.amb-btns', null,
      canRetire ? choice('.go', 'Retire here', 'A win. Final score +10%.', onRetire) : null,
      choice('', 'Keep going', canFail ? 'The company can still fail.' : null, onKeep)),
    !canRetire && retireLater ? h('div.small.muted', { text: retireLater }) : null);
}
