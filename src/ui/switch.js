import { h, toggleClass } from './dom.js';

// The one control for anything that is on or off: a bead on a wire, right and yellow when on, left and
// grey when off. It is a button with role="switch", so touch, Enter and Space all work it.
export function setSwitch(el, on) {
  // Not on a .btn carrying a switch: there `on` is the held-down look of a selected key.
  if (el.classList.contains('switch')) toggleClass(el, 'on', !!on);
  const checked = String(!!on);
  if (el.getAttribute('aria-checked') !== checked) el.setAttribute('aria-checked', checked);
}

export const wire = () => h('span.wire', { 'aria-hidden': 'true' }, h('span.knob'));

const CONTROL = 'button, a[href], summary, [role="button"], [role="switch"], [tabindex="0"]';

// Whether the player is using the pointer. A script may focus a button they never chose (the first post in
// a picker they clicked open), so until they move with the keys, Space is not that button's.
let byPointer = false;

// Enter or Space on a focused control belongs to it, so the game's own key handling must let it through.
export const pressesControl = (e) => (e.key === 'Enter' || (e.code === 'Space' && !byPointer)) && !!e.target?.closest?.(CONTROL);

// Tab goes round `root`'s own controls, never out to the game behind it.
export function tabWithin(root, backwards) {
  const all = [...root.querySelectorAll(`${CONTROL}, input, select`)].filter((x) => !x.disabled && x.getClientRects().length);
  if (!all.length) return;
  const at = all.indexOf(root.ownerDocument.activeElement);
  all[at < 0 ? (backwards ? all.length - 1 : 0) : (at + (backwards ? -1 : 1) + all.length) % all.length].focus();
}

// A press by pointer gives the focus back, so Space goes on pausing the game. A press by key keeps it.
// On the way down, so a handler that stops the click still lets go, and one that moves focus wins.
export function letGoIn(root) {
  root.addEventListener('click', (e) => {
    byPointer = e.detail > 0;
    if (byPointer) e.target.closest?.(CONTROL)?.blur();
  }, true);
  root.ownerDocument.addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key?.startsWith('Arrow')) byPointer = false; }, true);
}

// `label` names the thing that is on or off. The caller's onclick changes it and calls setSwitch.
export function switchEl({ label, on = false, ...attrs }) {
  const el = h('button.switch', { type: 'button', role: 'switch', 'aria-label': label, ...attrs }, wire());
  setSwitch(el, on);
  return el;
}
