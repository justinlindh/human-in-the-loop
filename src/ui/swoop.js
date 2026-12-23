// A camera swoop flies in close for a few seconds (window event hitl:swoop { active, kind }), and the
// interface fades out of the way. A card is never hidden by it: one that is up, or comes up, shows at once.
import { toggleClass } from './dom.js';

// A swoop whose end never arrives still gives the interface back.
const MAX_MS = 12000;

export function createSwoopFade(layer, cardUp = () => false) {
  let timer = 0, back = 0;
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
    layer.classList.remove('swoop-back');
    layer.classList.add('swooping');
    clearTimeout(timer);
    timer = setTimeout(() => end(true), MAX_MS);
  };
  addEventListener('hitl:swoop', (e) => {
    if (!e.detail?.active) end(!cardUp());
    else if (!cardUp()) hide();
  });
  return {
    // For a shot that announces itself after its swoop began.
    hide,
    update: () => { if (layer.classList.contains('swooping') && cardUp()) end(false); },
    // True while the interface is out of sight: notices wait rather than run out unread.
    get hiding() { return layer.classList.contains('swooping'); },
  };
}
