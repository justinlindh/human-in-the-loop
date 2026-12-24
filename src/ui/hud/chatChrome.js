// The corner chat's name and emblem, which follow the chat app of the company's era.
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { chatApp } from '../../data/early-eras.js';

// yak is the chat box, mascot(size) draws the yak's head, onReply opens the full chat. key is the phone's
// chat button, with keyPic the place for the app's picture in it.
export function createChatChrome({ yak, mascot, onReply, key = null, keyPic = null }) {
  const name = h('b');
  const head = h('div.hud-yakhead', null, name, h('button.hud-btn', { type: 'button', text: 'Reply', onclick: onReply }));
  let shown = null;
  let emblem = null;
  function update(s) {
    const app = chatApp(s);
    if (app.id === shown) return false;
    shown = app.id;
    yak.dataset.chatApp = app.id;
    name.textContent = app.name;
    key?.setAttribute('aria-label', `Open ${app.name}`);
    keyPic?.replaceChildren(app.id === 'yak' ? mascot(40) : icon(`brand.${app.id}`, { size: 30 }));
    const next = app.id === 'yak' ? mascot(92) : h('div.hud-mascot.hud-emblem', null, icon(`brand.${app.id}`, { size: 46 }));
    if (emblem) emblem.replaceWith(next);
    else yak.prepend(next);
    emblem = next;
    return true;
  }
  return { head, update };
}
