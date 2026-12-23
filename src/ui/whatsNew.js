// The What's new card: what changed in this version, with a picture each. The build writes whats-new/card.json
// (version, and items of title, line and picture); with no file, or nothing a player would notice, there is
// no card.
import { h } from './dom.js';
import { icon } from './icons.js';

const SEEN_KEY = 'hitl.whatsnew.seen';
export const MAX_ITEMS = 3;

// The card for this version, or null when the file is missing, for another version or has nothing to show.
export function readCard(data, version) {
  if (!data || data.version !== version || !Array.isArray(data.items)) return null;
  const items = data.items.filter((i) => i?.title && i.line && i.image).slice(0, MAX_ITEMS);
  return items.length ? { version, items } : null;
}

export function createWhatsNew({ layer, sfx = () => {}, version, base = import.meta.env.BASE_URL, fetcher = (url) => fetch(url) }) {
  let card = null;
  let back = null;

  const seen = () => { try { return localStorage.getItem(SEEN_KEY); } catch { return version; } };
  const markSeen = () => { try { localStorage.setItem(SEEN_KEY, version); } catch { /* private mode or blocked storage */ } };

  const loaded = (async () => {
    try {
      const res = await fetcher(`${base}whats-new/card.json`);
      if (res.ok) card = readCard(await res.json(), version);
    } catch { /* offline with no copy, or a build that carries no card */ }
    return card;
  })();

  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.stopImmediatePropagation();
    close();
  }

  function close() {
    if (!back) return;
    back.remove();
    back = null;
    removeEventListener('keydown', onKey, true);
    sfx('close');
  }

  function open() {
    if (!card || back) return;
    markSeen();
    const done = h('button.btn.go.wn-done', { type: 'button', onclick: close }, 'Close');
    back = h('div.modal-back.wn-back', null,
      h('div.modal.wn', { role: 'dialog', 'aria-label': "What's new" },
        h('div.mhead', null, h('h2', { text: "What's new" }), h('span.wn-ver', { text: card.version }), h('span.spacer'),
          h('button.btn.x', { type: 'button', title: 'Close (Esc)', onclick: close }, icon('close'))),
        h('div.mbody', null, ...card.items.map((i) => h('div.wn-item', null,
          h('img.wn-pic', { src: `${base}whats-new/${i.image}`, alt: '' }),
          h('div.wn-text', null, h('b', { text: i.title }), h('span', { text: i.line }))))),
        h('div.wn-foot', null, done)));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    addEventListener('keydown', onKey, true);
    layer.append(back);
    done.focus({ preventScroll: true });
  }

  return {
    loaded,
    has: () => !!card,
    open,
    close,
    // Opens once for a version, for someone who has played before. `still()` says they are still where it was asked.
    offer: (still = () => true) => loaded.then(() => { if (card && still() && seen() !== version) open(); }),
    // A first visit has nothing to be told: this version counts as seen.
    firstVisit: markSeen,
  };
}
