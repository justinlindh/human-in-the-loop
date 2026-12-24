import { h } from './dom.js';
import { icon, ICONS } from './icons.js';

// An outlet's picture is named after it, without its "The": press.vergence. A period paper has its own.
const markOf = (name) => `press.${String(name).toLowerCase().replace(/^the /, '').replace(/[^a-z]/g, '')}`;

export function pressOutlet(name, { compact = false } = {}) {
  const mark = markOf(name);
  const logo = ICONS[mark] ? icon(mark, { size: compact ? 22 : 32 }) : null;
  if (logo) logo.setAttribute('aria-hidden', 'true');
  return h('span.outlet', null, logo, h('span.outlet-name', { text: name }));
}
