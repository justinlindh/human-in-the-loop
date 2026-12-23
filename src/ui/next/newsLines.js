// The small chat's lines. A kept line (news that has no other home: an unlock, a company moment) holds the
// bottom place until it has been readable long enough, while other lines pass above it. Kept lines wait
// their turn, and the bottom line is the one a phone or a small window shows.
export const PLACES = 3;
const WAITING_MAX = 6;
export const readMs = (text) => Math.max(5000, String(text ?? '').length * 60);

export function createNewsLines(list) {
  let plain = [];
  let kept = [];

  const draw = () => {
    const now = kept[0];
    list.replaceChildren(...(now ? [...plain.slice(1 - PLACES), now.el] : plain.slice(-PLACES)));
  };

  return {
    push(el, { keep = false, text = '' } = {}) {
      if (!keep) plain = [...plain, el].slice(-PLACES);
      else {
        kept.push({ el, left: readMs(text) });
        if (kept.length > WAITING_MAX) kept.shift();
      }
      draw();
    },
    // ms: how long the bottom line has just been readable.
    seen(ms) {
      const now = kept[0];
      if (!now) return;
      now.left -= ms;
      if (now.left > 0) return;
      kept.shift();
      now.el.classList.add('nx-read');
      plain = [...plain, now.el].slice(-PLACES);
      draw();
    },
    clear() { plain = []; kept = []; draw(); },
    get holding() { return kept[0]?.el ?? null; },
  };
}
