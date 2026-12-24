// "Compare the team" on the screen: every person on one line, sorted by any column. Reads state;
// a row opens the person, and whoever has nothing to do is given a job where they stand.
import { h, setText, fmtMoney, toggleClass } from '../dom.js';
import { portrait, liveView, withMood } from '../widgets.js';
import { MOOD_INFO } from '../content.js';
import { icon } from '../icons.js';
import { STATS } from '../stats.js';
import { skillName } from '../growth.js';
import { energyOf, strainOf, STRAIN_WARN, meaningShown } from '../v2content.js';
import { idleStaff } from '../needs.js';
import { doingText, mentoringText } from './common.js';
import { jobTitle, faceOf } from './peopleList.js';

const SENIORITY = { junior: 0, mid: 1, senior: 2 };
const whole = (get) => ({ key: get, text: (p) => String(Math.round(get(p))) });

export function columns(s) {
  return [
    { id: 'name', label: 'Name', key: (p) => p.name },
    { id: 'job', label: 'Job', key: (p) => `${p.role} ${SENIORITY[p.seniority]}`, text: jobTitle },
    { id: 'doing', label: 'Doing', key: (p) => p.assignment?.type ?? 'idle' },
    { id: 'level', label: 'Level', num: true, ...whole((p) => p.level) },
    { id: 'pay', label: 'Pay a week', num: true, key: (p) => p.salary ?? 0, text: (p) => fmtMoney(p.salary ?? 0) },
    { id: 'energy', label: 'Energy', num: true, ...whole(energyOf) },
    meaningShown(s) ? { id: 'meaning', label: 'Meaning', num: true, ...whole((p) => p.meaning) } : null,
    ...STATS.map((x) => ({ id: x.id, label: skillName(x.id), num: true, ...whole((p) => p.skills?.[x.id] ?? 0) })),
  ].filter(Boolean);
}

export function compareView(ctx, { openCard, back, assign }) {
  // Words sort from A, numbers from the top.
  let sort = { col: 'pay', dir: -1 };

  const sortBy = (c) => {
    sort = { col: c.id, dir: sort.col === c.id ? -sort.dir : c.num ? -1 : 1 };
    view.update(ctx.getState(), true);
  };

  // The team in the order the columns are sorted.
  function order(s) {
    const cols = columns(s);
    const col = cols.find((c) => c.id === sort.col) ?? cols[0];
    return [...s.staff].sort((a, b) => {
      const x = col.key(a), y = col.key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.name.localeCompare(b.name);
    });
  }

  function render(s, bind) {
    const cols = columns(s);
    const col = cols.find((c) => c.id === sort.col) ?? cols[0];
    const rows = order(s);
    const idle = new Set(idleStaff(s).map((p) => p.id));
    const head = h('tr', null, ...cols.map((c) => {
      const on = c.id === col.id;
      return h(`th.hud-c-${c.id}${on ? '.on' : ''}`, { 'aria-sort': on ? (sort.dir > 0 ? 'ascending' : 'descending') : null },
        h('button.btn', { type: 'button', onclick: () => sortBy(c) }, c.label, on ? icon(sort.dir > 0 ? 'sort.up' : 'sort.down', { size: 12 }) : null));
    }));
    const body = h('tbody', null, ...rows.map((p) => {
      const cells = cols.map((c) => {
        if (c.id === 'name') {
          // The same tags the list gives, so the two never disagree about how someone is.
          const flag = p.mood === 'burnout' ? 'Burnt out' : p.mood === 'coasting' ? MOOD_INFO.coasting.name : null;
          return h('td.hud-c-name', null, h(`button.hud-c-open${flag ? '.hud-flagged' : ''}`, { type: 'button' }, withMood(portrait(p, 28), faceOf(p), 16), h('b', { text: p.name }),
            flag ? h('span.hud-p-flag.hud-p-bad', { text: flag }) : null));
        }
        if (c.id === 'doing') {
          // Choosing a job is not a press on the row.
          if (idle.has(p.id)) return h('td.hud-c-doing.hud-c-idle', { onclick: (e) => e.stopPropagation() }, assign(s, p));
          const text = h('span');
          bind((st) => { const cur = st.staff.find((x) => x.id === p.id); if (cur) setText(text, [doingText(st, cur), cur.menteeId ? mentoringText(st, cur) : null].filter(Boolean).join(', ')); });
          return h('td.hud-c-doing', null, text);
        }
        const td = h(`td.hud-c-${c.id}${c.num ? '.num' : ''}`);
        bind((st) => {
          const cur = st.staff.find((x) => x.id === p.id);
          if (!cur) return;
          setText(td, c.text(cur));
          if (c.id === 'energy') toggleClass(td, 'hud-c-low', strainOf(cur) >= STRAIN_WARN);
        });
        return td;
      });
      return h('tr', { dataset: { staff: p.id }, onclick: () => openCard(p.id) }, ...cells);
    }));
    const table = h('table.hud-cmp', null, h('thead', null, head), body);
    const wrap = h('div.hud-c-scroll', null, table);
    const more = h('span.hud-c-more', { hidden: true }, 'Swipe for more columns \u203A');
    watchWidth(wrap, table, more);
    return [
      h('div.hud-c-top', null,
        h('button.btn.small', { type: 'button', onclick: back }, icon('arrow.back'), ' Back'),
        h('h3', { text: 'Compare the team' }),
        more),
      wrap,
    ];
  }

  let watcher = null;
  function watchWidth(wrap, table, more) {
    watcher?.disconnect();
    if (typeof ResizeObserver !== 'function') return;
    watcher = new ResizeObserver(() => { more.hidden = table.offsetWidth <= wrap.clientWidth + 1; });
    watcher.observe(wrap);
    watcher.observe(table);
  }

  const view = liveView((s) => [meaningShown(s) ? 1 : 0, s.outage?.responderIds?.join(), idleStaff(s).map((p) => p.id).join(),
    ...s.staff.map((p) => `${p.id}${p.role}${p.seniority}${p.mood}${faceOf(p)}${p.assignment?.type}${p.assignment?.targetId}${p.menteeId ?? ''}`)].join('|'), render);
  view.el.classList.add('hud-c');
  view.order = order;
  return view;
}
