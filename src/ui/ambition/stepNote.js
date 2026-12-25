// A reached step of the company's ambition leaves a note where a launch's note stands, until the player
// closes it: the step, what it paid and what comes next, all in the sim's words.
import { h, setText, setHidden, fmtMoney } from '../dom.js';
import { pickedStatus } from './model.js';
import { stageArt } from './copy.js';
import './ambition.css';

// The piece shorter than this on screen is too small to see it change.
export const READABLE_PX = 70;

export function pieceReadable(s, renderer) {
  const id = s.office?.placed?.find((p) => p.itemId === 'ambition_piece')?.id;
  const r = id && renderer?.screenRectOf?.({ kind: 'item', id });
  if (!r) return false;
  if (r.height < READABLE_PX || r.left < 0 || r.top < 0 || r.left + r.width > innerWidth || r.top + r.height > innerHeight) return false;
  // Behind a panel of the HUD it is not in sight either.
  return !document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-occludes]');
}

export function createStepNote({ open, getRenderer }) {
  let note = null;
  const img = h('img.hud-stepart', { alt: '' });
  const name = h('b.hud-lnname');
  const next = h('span.hud-lnwhy');
  const body = h('button.hud-btn.hud-lnbody', { type: 'button', onclick: () => open() },
    img, h('span.hud-lntext', null, h('span.hud-lnhead', null, h('span.hud-lnwhat', null, name, h('b.hud-lnword', { text: ' done' }))), next));
  const show = h('button.hud-btn.hud-stepshow', { type: 'button', text: 'Show me', hidden: true, onclick: () => getRenderer()?.showAmbitionPiece?.() });
  const close = h('button.hud-btn.hud-lnclose', { type: 'button', 'aria-label': 'Dismiss', text: '✕', onclick: () => clear() });
  const el = h('div.hud-frame.hud-launchnote.hud-stepnote', { 'data-occludes': '', hidden: true }, body, show, close);

  function clear() {
    note = null;
    setHidden(el, true);
  }

  // Two steps in one week make one note: the later step, with both pays.
  function reached(s, e) {
    const carried = note?.id === e.id && note.week === s.week ? note.paid : 0;
    note = { id: e.id, stage: e.stage, name: e.name, paid: (e.paid ?? 0) + carried, week: s.week, seed: s.seed };
  }

  function update(s) {
    // Another company, another ambition, or the last step (which has its own ending) puts it away.
    if (note && (s.seed !== note.seed || s.week < note.week || s.ambition?.id !== note.id || s.ambition.closing)) note = null;
    setHidden(el, !note);
    if (!note) return;
    const status = pickedStatus(s);
    const step = status?.next == null ? null : status.steps[status.next];
    const src = stageArt(note.id, note.stage);
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    setText(name, note.name);
    // The step's short name, not its rule: the note is two lines, and Reports has the rest.
    setText(next, [note.paid ? `Paid ${fmtMoney(note.paid)}.` : '', step ? `Next: ${step.name}` : ''].filter(Boolean).join(' '));
  }

  // Measuring the piece costs more than the words, so the screen asks for it less often.
  function look(s) {
    if (!note) return;
    const renderer = getRenderer();
    setHidden(show, !renderer?.showAmbitionPiece || pieceReadable(s, renderer));
  }

  return { el, reached, update, look, clear };
}
