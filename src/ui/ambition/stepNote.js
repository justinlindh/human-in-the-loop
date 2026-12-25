// A reached step of the company's ambition leaves a note where a launch's note stands, until the player
// closes it: which step it was, what it was and paid, and what comes next, in the sim's words.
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
  const title = h('b.hud-lnname');
  const did = h('span.hud-lnwhy');
  const next = h('span.hud-lnwhy');
  const body = h('button.hud-btn.hud-lnbody', { type: 'button', onclick: () => open() },
    img, h('span.hud-lntext', null, title, did, next));
  const show = h('button.hud-btn.hud-stepshow', { type: 'button', text: 'Show me', hidden: true, onclick: () => getRenderer()?.showAmbitionPiece?.() });
  const close = h('button.hud-btn.hud-lnclose', { type: 'button', 'aria-label': 'Dismiss', text: '✕', onclick: () => clear() });
  const el = h('div.hud-frame.hud-launchnote.hud-stepnote', { 'data-occludes': '', hidden: true }, body, close, show);

  function clear() {
    note = null;
    setHidden(el, true);
  }

  // Two steps in one week make one note, with both steps and both pays.
  function reached(s, e) {
    const carried = note?.id === e.id && note.week === s.week ? note : null;
    note = {
      id: e.id, stage: e.stage, week: s.week, seed: s.seed,
      steps: [...(carried?.steps ?? []), { step: e.step, name: e.name }],
      paid: (e.paid ?? 0) + (carried?.paid ?? 0),
    };
  }

  function update(s) {
    // Another company, another ambition, or the last step (which has its own ending) puts it away.
    if (note && (s.seed !== note.seed || s.week < note.week || s.ambition?.id !== note.id || s.ambition.closing)) note = null;
    setHidden(el, !note);
    if (!note) return;
    const status = pickedStatus(s);
    const ahead = status?.next == null ? null : status.steps[status.next];
    const src = stageArt(note.id, note.stage);
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    const numbers = note.steps.map((x) => x.step + 1).join(' and ');
    setText(title, `${note.steps.length > 1 ? 'Steps' : 'Step'} ${numbers} of ${status?.steps.length ?? 3} done`);
    setText(did, [`${note.steps.map((x) => x.name).join(' and ')}.`, note.paid ? `Paid ${fmtMoney(note.paid)}.` : ''].filter(Boolean).join(' '));
    setText(next, ahead ? `Next: ${ahead.name}` : '');
  }

  // Measuring the piece costs more than the words, so the screen asks for it less often.
  function look(s) {
    if (!note) return;
    const renderer = getRenderer();
    setHidden(show, !renderer?.showAmbitionPiece || pieceReadable(s, renderer));
  }

  return { el, reached, update, look, clear };
}
