// A small question, asked in the chat: who it is about, its replies with what each does, and what happens if it
// is left alone. The clock runs on while it is open.
import * as sim from '../../sim/index.js';
import { EVENTS } from '../../data/events.js';
import { h, setText, setHidden } from '../dom.js';
import { icon } from '../icons.js';
import { portraitImg } from '../widgets.js';
import { promptSig } from '../chatPrompts.js';
import { openSmall, ifLeft, timeLeft } from '../smallPrompt.js';
import { meaningShown } from '../v2content.js';
import { choiceView, shortAmount } from './model.js';

const NAMES = { cash: 'Cash', strain: 'Energy', brand: 'Brand', score: 'Final score' };

// What a reply moves, as short figures: "Cash -$2,000 · Energy -4".
function figures(parts, here, named, hint) {
  const v = choiceView(parts, here, named, hint);
  return [
    ...Object.entries(v.cells).map(([key, cell]) => `${NAMES[key] ?? key} ${shortAmount(cell)}`),
    ...v.notes,
    v.vague ? 'hard to say' : null,
  ].filter(Boolean).join(' · ');
}

export function createSmallQuestion({ answer, shown, secondsLeft }) {
  const el = h('div.hud-small', { hidden: true, role: 'group' });
  let sig = '';
  let left = null;
  // By object: prompt ids start over in a new company.
  const seen = new WeakSet();

  function build(s, p, more) {
    const ev = EVENTS[p.kind];
    const text = (s.chatLog ?? []).find((m) => m.id === p.chatId)?.text ?? '';
    const titled = ev && text.startsWith(`${ev.title}: `);
    const who = s.staff.find((x) => x.id === p.subjectId);
    const parts = sim.choiceEffects(s, p);
    const here = new Set(s.staff.map((x) => x.id));
    left = h('span.hud-left');
    el.setAttribute('aria-label', titled ? ev.title : 'A question');
    el.replaceChildren(
      h('div.hud-who', null, who ? portraitImg(who, 34) : h('div.hud-face', null, icon('bot.generic', { size: 24 })),
        h('div', null, titled ? h('b', { text: ev.title }) : null, h('span', { text: titled ? text.slice(ev.title.length + 2) : text }))),
      h('div.hud-replies', null, ...p.options.map((o, i) => {
        const off = o.available === false;
        const moves = off ? '' : figures(parts[i] ?? [], here, meaningShown(s), o.hint);
        return h('div.hud-reply', null,
          h('button.hud-btn', { type: 'button', disabled: off, text: o.label, onclick: () => answer(p.id, i) }),
          h('span.hud-sub', { text: off ? o.reason ?? 'Not available' : o.hint ?? '' }),
          moves ? h('span.hud-fig', { text: moves }) : null);
      })),
      h('div.hud-if', null, h('span', { text: ifLeft(s, p) }), left),
      ...(more ? [h('div.hud-if', { text: `${more} more waiting` })] : []));
  }

  return {
    el,
    update(s) {
      const open = openSmall(s);
      const p = open[0];
      setHidden(el, !p);
      if (!p) { sig = ''; return; }
      const now = `${open.length}:${promptSig(p)}`;
      if (now !== sig) { sig = now; build(s, p, open.length - 1); }
      setText(left, timeLeft(s, p, secondsLeft(p.id)));
      // Its time starts once it is really on screen.
      if (!seen.has(p) && !document.hidden && el.offsetParent !== null) { seen.add(p); shown(p.id); }
    },
  };
}
