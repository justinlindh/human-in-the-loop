// The chosen ambition in Reports: the thing it builds, stage by stage, its three steps, and changing your
// mind behind a second press.
//
// set({ id, name, steps: [{ id, name, now, met, beads? }], canChange, changeNote })
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { createChecklist } from '../hud/checklist.js';
import { STAGES, stageArt } from './copy.js';
import './ambition.css';

export function createAmbitionReport({ onChange }) {
  const stages = Array.from({ length: STAGES }, () => {
    const img = h('img', { alt: '' });
    const caption = h('figcaption');
    return { el: h('figure', null, img, caption), img, caption };
  });
  let list = null;
  let id = null;
  const listSlot = h('div');
  const change = h('button.btn', { type: 'button', text: 'Change your mind', onclick: () => confirm(true) });
  const yes = h('button.btn.danger', { type: 'button', text: 'Yes, start again from zero', onclick: () => { confirm(false); onChange(); } });
  const keep = h('button.btn', { type: 'button', text: 'Keep this one', onclick: () => confirm(false) });
  const note = h('span.small.muted');
  const warn = h('span.amb-warn', { text: 'All three steps restart at zero. A step already paid never pays again.' });

  function confirm(on) {
    setHidden(change, on);
    setHidden(note, on);
    setHidden(yes, !on);
    setHidden(keep, !on);
    setHidden(warn, !on);
  }
  confirm(false);

  const el = h('div.card.amb-report', null,
    h('div.amb-stages', null, ...stages.map((s) => s.el)),
    listSlot,
    h('div.amb-change', null, change, yes, keep, note, warn));

  return {
    el,
    set(model) {
      if (model.id !== id) {
        id = model.id;
        list = createChecklist(model.name);
        listSlot.replaceChildren(list.el);
        stages.forEach((s, i) => s.img.setAttribute('src', stageArt(id, i + 1)));
        confirm(false);
      }
      // The thing grows with each step reached, whichever step that was.
      const reached = model.steps.filter((s) => s.met).length;
      stages.forEach((s, i) => {
        toggleClass(s.el, 'amb-ahead', i >= reached);
        setText(s.caption, i < reached ? `Stage ${i + 1}: in the office` : `Stage ${i + 1}`);
      });
      list.set(model.steps.map((s) => ({ id: s.id, label: s.name, now: s.now, met: s.met, beads: s.beads })));
      change.disabled = !model.canChange;
      setText(note, model.changeNote ?? '');
      if (!model.canChange) confirm(false);
    },
  };
}
