// What a menu's marks were about, for the top of the panel it opens. A phone has no height for the notes
// themselves, so it shows one line that opens into them.
import { h } from './dom.js';

export function newNotes(notes, { phone = false } = {}) {
  const full = () => notes.map((text) => h('div.hud-newnote', { text }));
  if (!phone || !notes.length) return full();
  const line = h('button.hud-newnote.fold', {
    type: 'button',
    text: `${notes.length} new ${notes.length === 1 ? 'thing' : 'things'} in here`,
    onclick: () => line.replaceWith(...full()),
  });
  return [line];
}
