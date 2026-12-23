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

// `label` names the thing that is on or off. The caller's onclick changes it and calls setSwitch.
export function switchEl({ label, on = false, ...attrs }) {
  const el = h('button.switch', { type: 'button', role: 'switch', 'aria-label': label, ...attrs }, wire());
  setSwitch(el, on);
  return el;
}
