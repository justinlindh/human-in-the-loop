// The four ambitions on the "What are we for?" card. Wide windows show them side by side; a phone shows
// four picture tabs and the chosen one in full, so its picture is large enough to read.
//
// An ambition: { id, name, purpose, today, note?, steps: [{ name, rule, locked? }] }
import { h, setText, toggleClass } from '../dom.js';
import { icon } from '../icons.js';
import { AMBITION_LINES, AMBITION_TAGS, STAGES, stageArt } from './copy.js';
import './ambition.css';

const ORDER_ONLY = /^Opens after step \d+$/;

export function createAmbitionChoices(ambitions, { pay, bonus, waits } = {}) {
  const picture = (a, cls) => h(`img.${cls}`, { src: stageArt(a.id, STAGES), alt: '' });
  const rule = h('div.amb-rule', { hidden: true, 'aria-live': 'polite' });
  const ruleName = h('b');
  const ruleText = h('div');
  rule.append(ruleName, ruleText);
  let open = null;

  // The rule opens under the step that was pressed and is scrolled to, so a short screen shows it.
  function showRule(a, step, key, under) {
    open = open === key ? null : key;
    rule.hidden = !open;
    setText(ruleName, `${a.name}. ${a.purpose}.`);
    setText(ruleText, step.name === step.rule ? step.rule : `${step.name}: ${step.rule}`);
    if (!open) return;
    under.after(rule);
    rule.scrollIntoView?.({ block: 'nearest' });
  }

  const body = (a, i) => h('div.amb-body', null,
    h('div.amb-say', null,
      h('div.amb-line', { text: AMBITION_LINES[a.id] ?? '' }),
      AMBITION_TAGS[a.id] ? h('span.amb-tag', { text: AMBITION_TAGS[a.id] }) : null),
    h('div.amb-today', { text: a.today }),
    a.now ? h('div.amb-now', { text: `Right away: ${a.now}` }) : null,
    a.note ? h('div.amb-note', { text: a.note }) : null,
    h('div.amb-steps', null, ...a.steps.map((step, j) => h('button.amb-step', { type: 'button', onclick: (e) => showRule(a, step, `${i}.${j}`, e.currentTarget) },
      h('span.amb-n', { text: String(j + 1) }),
      h('span.amb-what', { text: step.name }),
      // The numbers give the order, so a wait that only names the step before is left out here.
      step.locked && !ORDER_ONLY.test(step.locked) ? h('span.amb-locked', null, icon('lock', { size: 11 }), step.locked) : null))));

  const buttons = ambitions.map((a, i) => h('button.amb-head', { type: 'button', 'aria-pressed': 'false' },
    h('span.amb-key', { text: String(i + 1) }), picture(a, 'amb-pic'), h('b', { text: a.name })));
  const columns = ambitions.map((a, i) => h('div.amb-pick', null, buttons[i], body(a, i)));
  const detail = h('div.amb-detail');
  let shown = -1;

  function select(i) {
    if (i === shown || !ambitions[i]) return;
    shown = i;
    open = null;
    rule.hidden = true;
    columns.forEach((c, j) => toggleClass(c, 'amb-on', i === j));
    detail.replaceChildren(picture(ambitions[i], 'amb-big'), body(ambitions[i], i));
  }
  select(0);
  // Nothing is chosen until the player presses one: the first is only what the phone shows.
  columns[0].classList.remove('amb-on');

  const el = h('div.amb-card', null,
    pay || bonus ? h('div.amb-pays', null,
      pay ? h('span', null, icon('check', { size: 14 }), `Each step pays ${pay}`) : null,
      bonus ? h('span', null, icon('award', { size: 14 }), `All three: a win, ${bonus}`) : null,
      waits ? h('span.amb-waits', { text: waits }) : null) : null,
    h('div.amb-cols', null, ...columns),
    detail,
    rule);

  return {
    el,
    buttons,
    select(i) {
      select(i);
      columns.forEach((c, j) => toggleClass(c, 'amb-on', i === j));
      buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    },
  };
}
