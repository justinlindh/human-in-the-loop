// The corner chat's name and emblem, which follow the chat app of the company's era.
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { chatApp } from '../../data/early-eras.js';

// yak is the chat box, mascot() draws the yak's head, onReply opens the full chat.
export function createChatChrome({ yak, mascot, onReply }) {
  const name = h('b');
  const head = h('div.nx-yakhead', null, name, h('button.nx-btn', { type: 'button', text: 'Reply', onclick: onReply }));
  let shown = null;
  let emblem = null;
  function update(s) {
    const app = chatApp(s);
    if (app.id === shown) return false;
    shown = app.id;
    yak.dataset.chatApp = app.id;
    name.textContent = app.name;
    const next = app.id === 'yak' ? mascot() : h('div.nx-mascot.nx-emblem', null, icon(`brand.${app.id}`, { size: 46 }));
    if (emblem) emblem.replaceWith(next);
    else yak.prepend(next);
    emblem = next;
    return true;
  }
  return { head, update };
}
