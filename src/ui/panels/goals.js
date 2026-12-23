// Every goal the company has, in the order it matters now, with progress on the ones that count something.
// Today's interface shows the list in a box; the new one gives it a tab in Company.
import { h, calendarDate } from '../dom.js';
import { GOALS, goalReward } from '../v2content.js';
import { goalText } from '../../sim/goals.js';
import { orderGoals } from '../goalOrder.js';
import { goalProgress, progressBar, goalsDoneText } from '../goalProgress.js';

const listed = (s) => orderGoals(GOALS, s).filter((g) => s.goals?.[g.id]);

export function goalsCount(s) {
  const open = listed(s).filter((g) => !s.goals[g.id].skipped);
  return goalsDoneText(open.filter((g) => s.goals[g.id].done).length, open.length);
}

export function goalList(s) {
  let group = null;
  return h('div.goallist', null, ...listed(s).flatMap((g) => {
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
const signature = (s) => listed(s).map((g) => { const st = s.goals[g.id], p = st.done ? null : goalProgress(s, g); return `${g.id}${st.done ? 'd' : ''}${st.skipped ? 's' : ''}${p ? p.n : ''}`; }).join('|');

export function goalsPanel() {
  const el = h('div.goalspanel');
  let sig = null;
  return {
    el,
    update(s) {
      const now = signature(s);
      if (now === sig) return;
      sig = now;
      el.replaceChildren(h('b.goalcount', { text: goalsCount(s) }), goalList(s));
    },
  };
}
