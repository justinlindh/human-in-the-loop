// The What's new card: the newest changes, with a picture each. The build writes whats-new/card.json
// (version, id of the changelog day, and items of title, line and picture); with no file, or nothing a player
// would notice, there is no card. A player is shown each id once, however many versions carry it. A `note`
// ({ id, text }) is a line the game itself has to tell returning players; it makes a card on its own.
import { h } from './dom.js';
import { icon } from './icons.js';

const SEEN_KEY = 'hitl.whatsnew.seen';
const NOTE_KEY = 'hitl.whatsnew.note';
export const MAX_ITEMS = 3;

// The card for this version, or null when the file is missing, for another version or has nothing to show.
export function readCard(data, version) {
  if (!data || data.version !== version || !data.id || !Array.isArray(data.items)) return null;
  const items = data.items.filter((i) => i?.title && i.line && i.image).slice(0, MAX_ITEMS);
  return items.length ? { version, id: String(data.id), older: data.older === true, items } : null;
}

// What the card's header says beside its title: the version, or the changelog day when that day is older than
// the version and so says nothing of it.
function label(card, version) {
  const day = card?.older ? new Date(`${card.id}T00:00:00Z`) : null;
  if (!day || Number.isNaN(day.getTime())) return version;
  return `New on ${day.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`;
}

export function createWhatsNew({ layer, sfx = () => {}, version, note = null, base = import.meta.env.BASE_URL, fetcher = (url) => fetch(url) }) {
  let card = null;
  let back = null;

  // With storage blocked nothing can be remembered, so the card counts as seen rather than opening every time.
  const unseen = (key, id) => { try { return localStorage.getItem(key) !== id; } catch { return false; } };
  const due = () => !!(card && unseen(SEEN_KEY, card.id)) || !!(note && unseen(NOTE_KEY, note.id));
  const markSeen = () => {
    try {
      if (card) localStorage.setItem(SEEN_KEY, card.id);
      if (note) localStorage.setItem(NOTE_KEY, note.id);
    } catch { /* private mode or blocked storage */ }
  };
  const has = () => !!(card || note);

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
    if (!has() || back) return;
    markSeen();
    const done = h('button.btn.go.wn-done', { type: 'button', onclick: close }, 'Close');
    back = h('div.modal-back.wn-back', null,
      h('div.modal.wn', { role: 'dialog', 'aria-label': "What's new" },
        h('div.mhead', null, h('h2', { text: "What's new" }), h('span.wn-ver', { text: label(card, version) }), h('span.spacer'),
          h('button.btn.x', { type: 'button', title: 'Close (Esc)', onclick: close }, icon('close'))),
        h('div.mbody', null, note ? h('p.wn-note', { text: note.text }) : null, ...(card?.items ?? []).map((i) => h('div.wn-item', null,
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
    has,
    open,
    close,
    // Opens once for an id, for someone who has played before. `still()` says they are still where it was asked.
    offer: (still = () => true) => loaded.then(() => { if (still() && due()) open(); }),
    // A first visit has nothing to be told: what the card holds now counts as seen.
    firstVisit: () => loaded.then(markSeen),
  };
}
