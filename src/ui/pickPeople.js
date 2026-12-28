// The short list behind a "things need you" button: the people who can do the job, whoever fits best and is
// free at the top.
import { h } from './dom.js';
import { B, roleName } from './content.js';
import { portrait } from './widgets.js';
import { doingText } from './panels/common.js';
import { jobDoes, worthLine, worthOf } from './jobWorth.js';
import { idleStaff, exhaustedStaff, dueRows } from './needs.js';
import { personPoints } from '../sim/work.js';
import { overseerCandidates, overseerHours } from './panels/automation.js';

const onIt = (p) => p.assignment?.type === 'maintenance';
const output = (s, p) => { const pts = personPoints(s, p); return pts.features + pts.reliability; };
// The same people the row counted.
const counted = (kind, people) => (s) => { const due = dueRows(s); return people(s).filter((p) => due(`${kind}:${p.id}`)); };

// Engineers who are in: those with nothing to do first, then whoever would get most done. Those already on
// maintenance go last.
export function maintainers(s) {
  const rank = (p) => (onIt(p) ? 2 : p.assignment?.type === 'idle' ? 0 : 1);
  return s.staff.filter((p) => p.role === 'engineer' && p.mood !== 'away')
    .sort((a, b) => rank(a) - rank(b) || output(s, b) - output(s, a));
}

const KINDS = {
  maintenance: {
    title: 'Who looks after your products?', icon: 'menu.staff', people: maintainers,
    none: 'Nobody here can do maintenance. It takes an engineer.',
    button: (ctx, s, p, redraw) => h('button.btn.go', {
      type: 'button', disabled: onIt(p), text: onIt(p) ? 'On maintenance' : 'Put on maintenance',
      onclick: () => { if (ctx.act({ type: 'assign', staffId: p.id, assignment: { type: 'maintenance', targetId: null } }).ok) redraw(); },
    }),
  },
  oversight: {
    title: 'Who checks the agents?', icon: 'menu.staff', people: (s) => overseerCandidates(s).map((c) => c.p),
    none: 'Nobody is free to check right now.',
    adds: (s, p) => {
      if (p.assignment?.type === 'oversight') return '';
      const n = Math.round(overseerHours(s, p));
      return `. Adds ${n} ${n === 1 ? 'hour' : 'hours'} of checking`;
    },
    button: (ctx, s, p, redraw) => h('button.btn.go', {
      type: 'button', disabled: p.assignment?.type === 'oversight', text: p.assignment?.type === 'oversight' ? 'Checking the agents' : 'Check the agents',
      onclick: () => { if (ctx.act({ type: 'assign', staffId: p.id, assignment: { type: 'oversight', targetId: null } }).ok) redraw(); },
    }),
  },
  idle: {
    title: 'Who has nothing to do?', icon: 'menu.staff', people: counted('idle', idleStaff),
    none: 'Everyone has work.',
    button: (ctx, s, p, redraw, close) => h('button.btn.go', { type: 'button', text: 'Give work', onclick: () => { close(); ctx.open('staff', { staffId: p.id }); } }),
  },
  exhausted: {
    title: 'Who is exhausted?', icon: 'menu.staff', people: counted('strain', exhaustedStaff),
    none: 'Nobody is exhausted now.',
    button: (ctx, s, p, redraw, close) => h('div.pk-acts', null,
      h('button.btn.go', { type: 'button', text: `Give ${B.timeOffWeeks} weeks off`, onclick: () => { if (ctx.act({ type: 'timeOff', staffId: p.id }).ok) redraw(); } }),
      h('button.btn', { type: 'button', text: 'See', onclick: () => { close(); ctx.open('staff', { staffId: p.id }); } })),
  },
};

export function createPickPeople(ctx) {
  return function pickPeople(kind) {
    const def = KINDS[kind];
    if (!def) return;
    const body = h('div.pk-list');
    let close = () => {};
    const redraw = () => {
      const s = ctx.getState();
      const people = def.people(s);
      const worth = worthOf(s, kind);
      body.replaceChildren(...(worth ? [h('p', null, h('span.jw-does', { text: `${jobDoes(kind)} ` }), worthLine(worth))] : []), ...(people.length ? people.map((p) => h('div.pk-row', null,
        portrait(p, 44),
        h('div.pk-who', null, h('b', { text: p.name }), h('span', { text: `${roleName(p.role)}. ${doingText(s, p)}${def.adds?.(s, p) ?? ''}` })),
        def.button(ctx, s, p, redraw, close)))
        : [h('p', { text: def.none }), h('button.btn.go', { type: 'button', text: 'See who you can hire', onclick: () => { close(); ctx.open('staff', { tab: 'hire' }); } })]));
    };
    close = ctx.openModal({ title: def.title, iconName: def.icon, body, cls: 'pickpeople' });
    redraw();
  };
}
