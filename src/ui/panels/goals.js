// Every goal the company has, in the order it matters now, with progress on the ones that count something.
// The list is a tab in Company, or a box before that menu is there.
import { h, calendarDate } from '../dom.js';
import { GOALS, goalReward } from '../v2content.js';
import { goalText } from '../../sim/goals.js';
import { orderGoals } from '../goalOrder.js';
import { goalProgress, progressBar, goalsDoneText } from '../goalProgress.js';
import { endLine, reachedEnd } from '../storyEnd.js';

const listed = (s) => orderGoals(GOALS, s).filter((g) => s.goals?.[g.id]);

export function goalsCount(s) {
  const open = listed(s).filter((g) => !s.goals[g.id].skipped);
  return goalsDoneText(open.filter((g) => s.goals[g.id].done).length, open.length);
}

export function goalList(s, goals = listed(s)) {
  let group = null;
  return h('div.goallist', null, ...goals.flatMap((g) => {
    const st = s.goals[g.id];
    const head = g.group && g.group !== group ? h('div.ggroup', { text: (group = g.group) }) : null;
    const reward = goalReward(g);
    const wk = st.done && st.week != null ? calendarDate(s, st.week) : null;
    const t = goalText(s, g);
    return [head, h(`div.goal${st.done ? '.done' : ''}`, null, h('span.gbox'),
      h('div.gwords', null, h('b', { text: t.name }), h('div.small.muted', { text: st.skipped ? 'Skipped by starting era' : t.desc ?? '' }), st.done || st.skipped ? null : progressBar(s, g), reward && !st.skipped ? h('div.small', { text: `Reward: ${reward}` }) : null),
      wk ? h('span.gwk', { text: `${wk.year} Q${wk.quarter}` }) : null)].filter(Boolean);
  }));
}

// What the list shows, so it is rebuilt only when that changes.
const signature = (s) => listed(s).map((g) => { const st = s.goals[g.id], p = st.done ? null : goalProgress(s, g); return `${g.id}${st.done ? 'd' : ''}${st.skipped ? 's' : ''}${p ? p.n : ''}`; }).concat(endLine(s)).join('|');

// The list's last line: when the story ends.
export const endRow = (s) => h(`div.goal.goalend${reachedEnd(s) ? '.done' : ''}`, null, h('span.gbox'), h('div.gwords', null, h('b', { text: endLine(s) })));

// A finished or skipped goal, by name and when.
function pastRow(s, g) {
  const st = s.goals[g.id];
  const wk = st.done && !st.skipped && st.week != null ? calendarDate(s, st.week) : null;
  return h(`div.goal${st.skipped ? '' : '.done'}`, null, h('span.gbox'), h('div.gwords', null, h('b', { text: goalText(s, g).name })),
    h('span.gwk', { text: st.skipped ? 'skipped' : wk ? `${wk.year} Q${wk.quarter}` : '' }));
}

// The tab: what is left to aim for, then the finished ones folded into one line.
export function goalsPanel() {
  const el = h('div.goalspanel');
  let sig = null;
  let unfolded = false;
  let state = null;
  function draw() {
    const s = state;
    const all = listed(s);
    const open = all.filter((g) => !s.goals[g.id].done && !s.goals[g.id].skipped);
    const past = all.filter((g) => !open.includes(g));
    const skipped = past.filter((g) => s.goals[g.id].skipped).length;
    const words = [past.length > skipped ? `${past.length - skipped} done` : null, skipped ? `${skipped} skipped` : null].filter(Boolean).join(', ');
    const fold = past.length ? h('button.btn.small.goalfold', { type: 'button', 'aria-expanded': String(unfolded), onclick: () => { unfolded = !unfolded; draw(); el.querySelector('.goalfold').focus(); } },
      `${unfolded ? '▾' : '▸'} ${words}`) : null;
    el.replaceChildren(...[h('b.goalcount', { text: goalsCount(s) }), goalList(s, open), fold,
      fold && unfolded ? h('div.goallist.goalpast', null, ...past.map((g) => pastRow(s, g))) : null,
      h('div.goallist', null, endRow(s))].filter(Boolean));
  }
  return {
    el,
    update(s) {
      state = s;
      const now = signature(s);
      if (now === sig) return;
      sig = now;
      draw();
    },
  };
}
