// The chosen ambition in Reports: the thing it builds, stage by stage, its three steps, retiring on a
// finished one, and changing your mind (which one, then a second press).
//
// set(reportModel(...)), see model.js
import { h, setText, setHidden, toggleClass } from '../dom.js';
import { confirmButton } from '../widgets.js';
import { createChecklist } from '../hud/checklist.js';
import { STAGES, stageArt } from './copy.js';
import './ambition.css';

export function createAmbitionReport({ onChange, onRetire }) {
  const stages = Array.from({ length: STAGES }, () => {
    const img = h('img', { alt: '' });
    const caption = h('figcaption');
    return { el: h('figure', null, img, caption), img, caption };
  });
  let list = null;
  let id = null;
  let picked = null;
  const listSlot = h('div');
  const rule = h('div.small.muted');
  const warn = h('div.amb-warn');
  const noRoom = h('div.amb-warn', { text: 'No room for it in the office yet: free 2 by 2 tiles' });
  const retire = confirmButton('Retire here', 'Press again: the run ends', 'go', () => onRetire());
  const retireNote = h('span.small.muted');
  const retireRow = h('div.amb-change', null, retire, retireNote);
  const change = h('button.btn', { type: 'button', text: 'Change your mind', onclick: () => ask('which') });
  const others = h('div.amb-others');
  const yes = h('button.btn.danger', { type: 'button', text: 'Yes, start again from zero', onclick: () => { const to = picked; ask(null); onChange(to); } });
  const keep = h('button.btn', { type: 'button', text: 'Keep this one', onclick: () => ask(null) });
  const note = h('span.small.muted');
  const cost = h('span.amb-warn');
  let targets = [];

  // Nothing, which one, or are you sure. What it costs is said for the one named, and brought into sight.
  function ask(step, to = null) {
    setText(cost, targets.find((t) => t.id === to)?.cost ?? 'All three steps restart at zero. Name one to see the whole cost.');
    picked = to;
    setHidden(change, !!step);
    setHidden(note, !!step);
    setHidden(others, !step);
    setHidden(yes, step !== 'sure');
    setHidden(keep, !step);
    setHidden(cost, !step);
    [...others.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === to)));
    if (step) cost.scrollIntoView?.({ block: 'nearest' });
  }

  const el = h('div.card.amb-report', null,
    h('div.amb-stages', null, ...stages.map((s) => s.el)),
    noRoom, listSlot, rule, warn, retireRow,
    h('div.amb-change', null, change, others, yes, keep, note, cost));
  ask(null);

  return {
    el,
    set(model) {
      targets = model.others;
      if (model.id !== id) {
        id = model.id;
        list = createChecklist(model.name);
        listSlot.replaceChildren(list.el);
        stages.forEach((s, i) => s.img.setAttribute('src', stageArt(id, i + 1)));
        others.replaceChildren(...model.others.map((o) => h('button.btn.small', { type: 'button', 'data-id': o.id, text: o.name, onclick: () => ask('sure', o.id) })));
        ask(null);
      }
      // The thing grows with each step reached, whichever step that was.
      const reached = model.steps.filter((s) => s.met).length;
      stages.forEach((s, i) => {
        toggleClass(s.el, 'amb-ahead', i >= reached);
        setText(s.caption, i < reached ? `Stage ${i + 1}: ${model.noRoom ? 'earned' : 'in the office'}` : `Stage ${i + 1}`);
      });
      setHidden(noRoom, !model.noRoom);
      list.set(model.steps.map((s) => ({ id: s.id, label: s.name, now: s.now, met: s.met })));
      setText(rule, model.rule ? `Next: ${model.rule}` : '');
      setText(warn, model.warn);
      setHidden(warn, !model.warn);
      setHidden(retireRow, !model.retire);
      retire.disabled = !model.retire?.ok;
      setText(retireNote, model.retire && !model.retire.ok ? model.retire.reason : '');
      change.disabled = !model.canChange || !model.others.length;
      setText(note, model.changeNote ?? '');
      if (!model.canChange) ask(null);
    },
  };
}
