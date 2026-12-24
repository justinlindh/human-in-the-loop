// The era arrival card. Esc, the backdrop, or the button dismisses; the game waits while one is up.
import { h, dateOf } from './dom.js';
import { icon } from './icons.js';
import { moreBelow } from './moreBelow.js';
import { ERA, unlockShort } from './v2content.js';

export function createAnnouncer({ layer, sfx, held = () => false }) {
  const queue = [];
  let cur = null; // { back }

  function show() {
    if (held()) return;
    if (cur || !queue.length) return;
    const item = queue.shift();
    const back = h('div.announce-back.docked');
    const done = () => { if (cur?.back !== back) return; back.remove(); cur = null; layer.classList.remove('announcing'); sfx('close'); show(); };
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(); });
    back.append(eraCard(item, done));
    layer.append(back);
    layer.classList.add('announcing');
    cur = { back, done };
    sfx('confirm');
  }

  function eraCard({ eraId, week, decision, keys = [], date }, done) {
    const e = ERA[eraId] ?? { name: eraId, blurb: '', changes: [] };
    const d = date ?? dateOf(week ?? 0);
    const go = h('button.btn.go.big', { onclick: done }, decision ? 'See the decision' : 'Onward');
    // Focus leaves a small screen's card at its top.
    queueMicrotask(() => go.focus({ preventScroll: true }));
    const card = h(`div.announce.era.${eraId}`, null,
      h('div.erahead', null,
        h('div.eraemblem', null, icon(`era.${eraId}`, { size: 72 })),
        h('div.eratitle', null,
          h('div.kicker', null, icon('clock', { size: 14 }), ' A new era'),
          h('h2', { text: e.name }),
          h('div.year', { text: `${d.year} · Q${d.quarter}` }))),
      h('div.erabody', null,
        e.blurb ? h('div.ablurb', { text: e.blurb }) : null,
        e.changes?.length ? h('div', null, h('b', { text: 'What changes' })) : null,
        e.changes?.length ? h('ul.changes', null, ...e.changes.map((c) => h('li', { text: c }))) : null,
        keys.length ? h('div.eranew', null, icon('new', { size: 16 }), h('b', { text: ' New: ' }), keys.map(unlockShort).join(', ')) : null,
        decision ? h('div.eranote', null, icon('decision', { size: 16 }), ` A decision is waiting: ${decision}`) : null,
        h('div.row.acts', null, go)));
    card.append(moreBelow(card));
    return card;
  }

  return {
    get open() { return !!cur; },
    get waiting() { return queue.length; },
    pump: () => show(),
    era(eraId, week, decision, keys = [], date) {
      queue.push({ eraId, week, decision, keys, date });
      show();
    },
    onKey(e) {
      if (!cur) return false;
      if (e.key === 'Escape') { cur.done(); e.preventDefault(); }
      // A card with one button answers to Enter wherever the focus is.
      else if (e.key === 'Enter' && !cur.back.contains(e.target)) {
        const all = cur.back.querySelectorAll('button');
        if (all.length === 1) { all[0].click(); e.preventDefault(); }
      }
      return true;
    },
    reset() { queue.length = 0; cur?.back.remove(); cur = null; layer.classList.remove('announcing'); },
  };
}
