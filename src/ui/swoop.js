// A camera swoop flies in close for a few seconds (window event hitl:swoop { active, kind }), and the
// interface fades out of the way. A card is never hidden by it: one that is up, or comes up, shows at once.
import { toggleClass } from './dom.js';

// A swoop whose end never arrives still gives the interface back.
const MAX_MS = 12000;

// `held` is true while a card waits for the shot: the interface then stays away, past the swoop's own
// end, until that card is up to cover it.
export function createSwoopFade(layer, cardUp = () => false, held = () => false) {
  let timer = 0, back = 0, over = false;
  const end = (fade) => {
    clearTimeout(timer);
    if (!layer.classList.contains('swooping')) return;
    toggleClass(layer, 'swoop-back', fade);
    layer.classList.remove('swooping');
    // Only for the fade in: afterwards everything has its own transitions back.
    clearTimeout(back);
    if (fade) back = setTimeout(() => layer.classList.remove('swoop-back'), 350);
  };
  const hide = () => {
    over = false;
    layer.classList.remove('swoop-back');
    layer.classList.add('swooping');
    clearTimeout(timer);
    timer = setTimeout(() => end(true), MAX_MS);
  };
  addEventListener('hitl:swoop', (e) => {
    if (!e.detail?.active) { if (held()) over = true; else end(!cardUp()); }
    else if (!cardUp()) hide();
  });
  return {
    // For a shot that announces itself after its swoop began.
    hide,
    update: () => {
      if (!layer.classList.contains('swooping')) return;
      // A shot that was waited for fades the interface back; a card cuts it straight in.
      if (over && !held()) end(true);
      else if (cardUp()) end(false);
    },
    // True while the interface is out of sight: notices wait rather than run out unread.
    get hiding() { return layer.classList.contains('swooping'); },
  };
}
