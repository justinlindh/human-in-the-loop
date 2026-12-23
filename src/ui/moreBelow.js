// A "More below" mark for a card that scrolls on a small screen, shown while something is still under its
// bottom edge. Put the mark last inside the scrolling element, or in a foot pinned to its bottom.
import { h } from './dom.js';

export function moreBelow(scroller) {
  const mark = h('div.more-below', { 'aria-hidden': 'true', hidden: true }, h('span', { text: 'More below ▾' }));
  const check = () => { mark.hidden = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 8; };
  scroller.addEventListener('scroll', check, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(check).observe(scroller);
  requestAnimationFrame(check);
  return mark;
}
