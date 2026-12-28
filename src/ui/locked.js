// A feature the company has not opened yet, shown where it will live: gray, with a lock and the one line that
// says what opens it. Pressing it shows the line and nothing else.
import './styles/74-locked.css';
import { h, setHidden } from './dom.js';
import { icon } from './icons.js';

// The line itself, with its lock; `name` leads it where the thing it is about is not beside it.
export const lockedRow = (line, name) => h('p.lockline', null, icon('lock', { size: 13 }), h('span', { text: name ? `${name}: ${line}` : line }));

// A tab-like key for a locked thing and the line it shows. The caller puts the line under the strip.
export function lockedKey(cls, label, line) {
  const note = lockedRow(line, label);
  note.hidden = true;
  const btn = h(`button.${cls}.lockkey`, {
    type: 'button', 'aria-expanded': 'false',
    onclick: () => {
      setHidden(note, !note.hidden);
      btn.setAttribute('aria-expanded', String(!note.hidden));
    },
  }, icon('lock', { size: 13 }), ' ', label);
  return { btn, note };
}
