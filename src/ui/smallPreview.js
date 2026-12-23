// A small question on a phone, where opening the chat would cover the game: one button by the chat button
// saying what is asked and how long is left. The clock runs on; a tap opens the chat at the question.
import { h, setText, setHidden } from './dom.js';
import { openSmall, timeLeft } from './smallPrompt.js';

export function createSmallPreview({ onOpen, onShown, secondsLeft = () => null }) {
  let cur = null;
  // By object: prompt ids start over in a new company.
  const seen = new WeakSet();
  const words = h('span.sprev-words');
  const left = h('span.sprev-left');
  const el = h('button.sprev', { type: 'button', hidden: true, onclick: (e) => { e.stopPropagation(); if (cur) onOpen(cur.id); } }, words, left);

  // `s` is null while the preview has no place on screen. Returns whether there is a question to show.
  function update(s) {
    const open = openSmall(s);
    const p = open[0] ?? null;
    setHidden(el, !p);
    cur = p;
    if (!p) return false;
    const post = (s.chatLog ?? []).find((m) => m.id === p.chatId)?.text ?? '';
    setText(words, open.length > 1 ? `${post} (${open.length - 1} more waiting)` : post);
    setText(left, timeLeft(s, p, secondsLeft(p.id)));
    // Its time starts once it is really on screen.
    if (!seen.has(p) && !document.hidden && el.offsetParent !== null) { seen.add(p); onShown?.(p.id); }
    return true;
  }

  return { el, update };
}
