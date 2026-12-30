// What a group brought back from a big training: one column each, in the order they stand on screen. trainingCard.js
// lights the columns on the renderer's beats.
import { h } from './dom.js';
import { icon } from './icons.js';
import { B } from './content.js';
import { headNote, statName, meansLines, breakthroughLine, ideaLine } from './trainingCard.js';

const gain = (s) => Math.round(s.to) - Math.round(s.from);

// A promotion, level or pay change, and nothing when there was none.
const changes = (e, name) => (e.legend || e.promoted || (e.level && e.level.to > e.level.from) || (e.salary && e.salary.to !== e.salary.from)
  ? meansLines(e, name) : []);

function column(e, name) {
  const rows = (e.stats ?? []).map((s) => {
    const flat = gain(s) === 0;
    return h(`div.trg-stat${flat ? '.trg-flat' : ''}`, null,
      h('span.trg-name', { text: statName(s.key) }),
      h('span.trg-nums', null, h('span.trg-was', { text: flat ? '' : `${Math.round(s.from)} \u203a ` }), h('b', { text: String(Math.round(s.to)) })),
      h('span.trg-up', { text: flat ? (Math.round(s.to) >= 100 ? 'max' : '') : `+${gain(s)}` }));
  });
  const extra = (iconName, text) => (text ? h('div.trg-extra', null, icon(iconName, { size: 16 }), h('span', { text })) : null);
  const breakthrough = extra('idea', breakthroughLine(e.breakthrough));
  const idea = extra('idea', ideaLine(e.idea));
  const lines = changes(e, name);
  const means = lines.length ? h('div.trg-changes', null, ...lines.map((t) => h('div', { text: t }))) : null;
  const el = h('div.trg-col', null, h('b.trg-who', { text: name.split(' ')[0] }), ...rows, means, breakthrough, idea);
  return { el, rows: e.stats ?? [], breakthrough, idea };
}

export function buildGroup(d, nameOf) {
  const cols = d.people.map((e) => column(e, nameOf(e.staffId)));
  const brand = B.bigTraining.trainings[d.group]?.brand;
  const means = brand ? h('div.trc-means', { text: `+${brand} brand for the company` }) : null;
  const card = h('div.trc-card', { role: 'status', 'aria-live': 'polite', dataset: { occludes: '' } },
    h('div.trc-head', null, h('b', { text: headNote({ ...d.people[0], program: d.group }) })),
    h('div.trc-body', null, h('div.trg-cols', { style: `--cols: ${cols.length}` }, ...cols.map((c) => c.el)), means));
  // The scene says how wide its row of people is on screen, so each stands above their own column.
  if (d.width > 0) {
    card.classList.add('trg-sized');
    card.style.setProperty('--row-w',`${d.width}px`);
  }
  return { card, cols, means };
}
