// A system that opens leaves a "New" note with the launch notes: what it is, what it does for the player, and a
// way there. It stays until the player presses it or puts it away. state.tipsSeen keeps which were read, so it
// survives a reload; several waiting share one note.
import './unlockNote.css';
import { h, setHidden } from '../dom.js';
import { icon } from '../icons.js';
import { ASIDE_UNLOCKS, UNLOCKS } from '../../data/unlocks.js';

// The words on screen, and where "Show me" goes. An era's systems are told on its card instead.
export const NOTES = {
  marketing: { name: 'Marketing', pic: 'item.boombox', what: 'Run campaigns that bring you more customers.' },
  ops: { name: 'Ops', pic: 'item.monitoring_wall', what: 'See how safe you are, book audits and look after your products.' },
  research: { name: 'Internal tools', pic: 'research.ci_cd', what: 'Build your own tools, so every later project goes better.' },
  paths: { name: 'Career paths', pic: 'item.trophy_case', what: 'Give a senior a path, and they grow where you choose.' },
  standups: { name: 'Standups', pic: 'item.meeting_table', what: 'Keep your people from losing track of each other\u2019s work.' },
  learning: { name: 'Training', pic: 'training', what: 'Set aside time to learn at work, or send a few people on a big training.' },
};
const KEYS = [...UNLOCKS, ...ASIDE_UNLOCKS].filter((u) => !u.era && NOTES[u.key]).map((u) => u.key);

const seenKey = (key) => `new.${key}`;
// Marks a save as one whose notes are being kept, so a system it opened before then is not news.
const SINCE = 'new.since';

// Whether this company gets notes at all: one without a record of what was seen keeps the chat lines.
export const keepsNotes = (s) => !!s?.tipsSeen && !!s.unlocks;
export const hasNote = (s, key) => keepsNotes(s) && KEYS.includes(key);

// The keys waiting to be read, newest first. A system a company was founded with (week 0) is not news.
export function dueNotes(s) {
  if (!keepsNotes(s)) return [];
  return KEYS.filter((k) => s.unlocks[k] > 0 && !Object.hasOwn(s.tipsSeen, seenKey(k))).sort((a, b) => s.unlocks[b] - s.unlocks[a]);
}

// The place a system opened inside a panel stays marked until it has been looked at.
const lookedKey = (key) => `open.${key}`;
export const unlooked = (s, key) => keepsNotes(s) && s.unlocks[key] > 0 && !Object.hasOwn(s.tipsSeen, lookedKey(key));
export const looked = (key) => ({ type: 'seeTip', key: lookedKey(key) });

// The keys to record as seen when a company is first played with notes.
export function alreadyKnown(s) {
  if (!keepsNotes(s) || Object.hasOwn(s.tipsSeen, SINCE)) return [];
  return [...KEYS.filter((k) => s.unlocks[k] !== undefined).flatMap((k) => [seenKey(k), lookedKey(k)]), SINCE];
}

export function createUnlockNote({ show, seen }) {
  const tag = h('b.hud-untag', { text: 'New' });
  const title = h('b.hud-untitle');
  const rows = h('div.hud-unrows');
  const close = h('button.hud-btn.hud-unclose', { type: 'button', text: '\u2715' });
  const el = h('div.hud-frame.hud-unlocknote', { 'data-occludes': '', hidden: true, role: 'status' }, h('div.hud-unhead', null, tag, title, close), rows);
  let up = [];
  let sig = '';
  const read = (key) => seen(seenKey(key));
  close.onclick = () => { for (const k of [...up]) read(k); };

  const row = (key, single) => {
    const n = NOTES[key];
    return h('div.hud-unrow', { dataset: { unlock: key } },
      icon(n.pic, { size: single ? 40 : 26 }),
      h('span.hud-untext', null, single ? null : h('b', { text: n.name }), h('span.hud-unwhat', { text: n.what })),
      h('button.hud-btn.hud-unshow', { type: 'button', text: 'Show me', 'aria-label': `Show me ${n.name}`, onclick: () => { read(key); show(key); } }));
  };

  function update(s) {
    up = dueNotes(s);
    const next = up.join();
    if (next === sig) return;
    sig = next;
    setHidden(el, !up.length);
    const single = up.length === 1;
    el.classList.toggle('hud-unmany', !single);
    title.textContent = single ? NOTES[up[0]].name : up.length ? `${up.length} things opened` : '';
    close.setAttribute('aria-label', single ? 'Dismiss' : `Dismiss all ${up.length}`);
    rows.replaceChildren(...up.map((k) => row(k, single)));
  }

  return { el, update };
}
