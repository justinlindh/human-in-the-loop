// The Training tab in People, behind B.bigTraining: how much time the company gives to learning at work, and the
// big trainings on offer. Every price, absence and cost to the work stands above the button that causes it.
// Reads state; every change is a dispatch through ctx.act.
import { h, fmtMoney } from '../dom.js';
import { B } from '../content.js';
import { portrait, liveView } from '../widgets.js';
import { icon } from '../icons.js';
import { STAT } from '../stats.js';
import { skillName } from '../growth.js';
import { agentsHere, meaningShown } from '../v2content.js';
import { BIG_TRAININGS } from '../../data/big-trainings.js';
import { bigTrainingOn, trainingOpen } from '../../sim/learning.js';
import { taught, mostPeople } from '../../sim/big-training.js';
import { bigTrainingReason, bigTrainingPreview, learningPreview } from '../../sim/index.js';
import { worseText } from './personPage.js';
import { assignmentText, automatedProject, jobLabel, projectLabel } from './common.js';
import { crewOf } from '../hud/builds.js';

export const trainingShown = (s) => bigTrainingOn() && !!s?.bigTraining && trainingOpen(s);
// Training exists but the company is too small for it: said, locked, where the tab and the person's card will be.
export const trainingLocked = (s) => bigTrainingOn() && !!s?.bigTraining && !trainingOpen(s);

export const LEVELS = [
  { id: 'none', name: 'None', time: null },
  { id: 'little', name: 'A little', time: 'half an hour a week' },
  { id: 'regular', name: 'Regular', time: 'an hour a week' },
  { id: 'lot', name: 'A lot', time: 'an hour and a half a week' },
];

const PICTURES = {
  shipping_school: 'stat.features', design_school: 'stat.polish', reliability_camp: 'stat.reliability',
  idea_lab: 'stat.novelty', masterclass: 'training', grand_tour: 'sabbatical',
};

const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
const first = (p) => p.name.split(' ')[0];
const range = ([min, max], left = Infinity) => {
  const a = Math.min(min, left), b = Math.min(max, left);
  return a === b ? `+${b}` : `+${a} to +${b}`;
};

// What a training can do for this person, short: "Polish 62, +10 to +14".
export function rowGain(s, p, id) {
  const t = B.bigTraining.trainings[id];
  const out = taught(p, id).map((k) => `${skillName(k)} ${Math.round(p.skills[k])}, ${range(t.skill, Math.round(100 - p.skills[k]))}`);
  if (t.meaning && meaningShown(s)) out.push(`Meaning ${range(t.meaning, Math.round(100 - p.meaning))}`);
  return out.join(' · ');
}

// What everybody gets from it, for the line under its name.
function offerGain(s, id) {
  const t = B.bigTraining.trainings[id];
  const { skill, roleSkills } = BIG_TRAININGS[id];
  const what = skill ? STAT[skill].skill : roleSkills > 1 ? 'in their two main skills' : 'in their main skill';
  return [`${range(t.skill)} ${what}`, t.breakthrough ? 'a breakthrough for sure' : null,
    t.meaning && meaningShown(s) ? `${range(t.meaning)} Meaning` : null, t.brand ? `+${t.brand} brand for the company` : null].filter(Boolean).join(', ');
}

const worseLines = (worse) => worse.map((w) => h('div.small.warn-t', { text: worseText(w) }));

const HARDLY = 'Hardly slows anything down right now.';

// The changes somebody could notice: a number of 10 or more is read as a whole one, and a line whose two sides then
// read the same is left out.
export const felt = (worse) => worse.map((w) => (!w.project && Math.abs(w.from) >= 10 ? { ...w, from: Math.round(w.from), to: Math.round(w.to) } : w))
  .filter((w) => w.project || w.from !== w.to);

const jobNow = (s, p) => ((p.assignment?.type ?? 'idle') === 'idle' ? 'Nothing to do' : assignmentText(s, p));

// The projects and jobs that nobody works on while the picked people are gone.
export function leftEmpty(s, ids) {
  const out = [];
  const empties = (holders) => holders.some((p) => ids.has(p.id)) && holders.every((p) => ids.has(p.id) || p.mood === 'away' || p.training);
  for (const j of s.projects) {
    if (!automatedProject(s, j) && empties(crewOf(s, j))) out.push({ projectId: j.id, text: `Nobody works on ${projectLabel(s, j)} until they're back` });
  }
  for (const type of new Set(s.staff.map((p) => p.assignment?.type))) {
    if (!type || ['idle', 'project', 'sabbatical', 'hardProblem'].includes(type)) continue;
    if (empties(s.staff.filter((p) => p.assignment?.type === type))) out.push({ projectId: null, text: `${type === 'oversight' ? `Nobody checks the ${agentsHere(s) ? 'agents' : 'work'}` : `Nobody is on ${jobLabel(s, type)}`} until they're back` });
  }
  return out;
}

export function trainingView(ctx) {
  let chosen = null; // the offer being looked at
  let level = null; // the learning level being looked at, until it is set
  const picked = new Set();
  let opened = false; // a short screen's pinned footer showing every line

  const redraw = () => view.update(ctx.getState(), true);

  function learning(s) {
    const current = s.learning.level;
    const shown = level ?? current;
    const look = learningPreview(s, shown);
    // The wait after a change covers every other level, so any of them says it.
    const wait = learningPreview(s, LEVELS.find((l) => l.id !== current).id).reason;
    const l = LEVELS.find((x) => x.id === shown);
    const seg = h('div.seg.trn-seg', { role: 'group', 'aria-label': 'Learning at work' }, ...LEVELS.map((x) => h(`button.segb${x.id === shown ? '.on' : ''}`, {
      type: 'button', text: x.name, 'aria-pressed': String(x.id === shown), dataset: { level: x.id },
      onclick: () => { level = x.id === current ? null : x.id; redraw(); },
    })));
    const gives = shown === 'none' ? 'No time set aside, so nobody learns at work.'
      : `Everybody gives ${l.time}: about ${Math.round(look.workTime * 100)}% of their work time. +${look.skillAYear} skill and +${look.xpAYear} XP a year each, in what their job uses.`;
    const change = shown !== current;
    const costs = felt(look.worse);
    const more = LEVELS.findIndex((x) => x.id === shown) > LEVELS.findIndex((x) => x.id === current);
    return h('section.card.trn-learn', null,
      h('h3', { text: 'Learning at work' }),
      seg,
      h('div.small', { text: gives }),
      shown !== 'none' && look.full ? h('div.small.muted', { text: `${people(look.full)} ${look.full === 1 ? 'has' : 'have'} nothing left to learn.` }) : null,
      ...(change ? worseLines(costs) : []),
      more && !costs.length ? h('div.small.muted', { text: HARDLY }) : null,
      wait ? h('div.why.small', { text: wait }) : null,
      change && !wait ? h('div.small.muted', { text: `Once switched, it can't change again for ${weeks(B.bigTraining.learningGapWeeks)}.` }) : null,
      change ? h('button.btn.small.go', {
        type: 'button', disabled: !!look.reason,
        onclick: () => { if (ctx.act({ type: 'setLearning', level: shown }).ok) { ctx.sfx('confirm'); level = null; redraw(); } },
      }, `Switch to ${l.name}`) : null);
  }

  function running(s, cur) {
    const gone = cur.staffIds.map((id) => s.staff.find((p) => p.id === id)).filter(Boolean);
    return h('section.card.trn-running', null,
      h('div.row', null, icon(PICTURES[cur.trainingId], { size: 28 }), h('b', { text: BIG_TRAININGS[cur.trainingId].name })),
      h('div.trn-away', null, ...gone.map((p) => h('span.trn-who', null, portrait(p, 36), h('b', { text: first(p) })))),
      h('div', { text: `Back in ${weeks(Math.max(1, cur.landsWeek - s.week))}.` }));
  }

  function offerTiles(s, offers, id) {
    return h('div.trn-offers', null, ...offers.map((o) => {
      const t = B.bigTraining.trainings[o];
      return h(`button.tile.trn-offer${o === id ? '.on' : ''}`, {
        type: 'button', 'aria-pressed': String(o === id), dataset: { training: o },
        onclick: () => { if (chosen !== o) { chosen = o; picked.clear(); redraw(); } },
      }, icon(PICTURES[o], { size: 32 }), h('b', { text: BIG_TRAININGS[o].name }),
      h('span.small', { text: `${weeks(t.weeks)} · ${fmtMoney(t.cost)} each` }));
    }));
  }

  function offer(s, id) {
    const t = B.bigTraining.trainings[id];
    const most = mostPeople(s, id);
    const rows = s.staff.map((p) => ({ p, why: bigTrainingReason(s, id, p.id) }));
    for (const r of rows) if (r.why) picked.delete(r.p.id);
    for (const pid of [...picked]) if (!rows.some((r) => r.p.id === pid)) picked.delete(pid);
    // Who can go comes first, the one with most to gain at the top.
    const room = (p) => taught(p, id).reduce((n, k) => n + Math.min(t.skill[1], 100 - p.skills[k]), 0);
    rows.sort((a, b) => !!a.why - !!b.why || room(b.p) - room(a.p));
    const full = picked.size >= most;
    const list = h('div.picker.trn-people', null, ...rows.map(({ p, why }) => {
      const on = picked.has(p.id);
      // With one seat, pressing another name moves it; with more, a full list waits for one to come off.
      const waits = !on && full && most > 1;
      return h(`button.pick${on ? '.on' : ''}${why || waits ? '.trn-no' : ''}`, {
        type: 'button', disabled: !!why || waits, 'aria-pressed': String(on), dataset: { staff: p.id },
        onclick: () => {
          if (on) picked.delete(p.id);
          else { if (most === 1) picked.clear(); picked.add(p.id); }
          redraw();
        },
      }, h('span.check', null, icon('check')), portrait(p, 30),
      h('span.pn', null, h('b', { text: p.name }), h('span.small.trn-job', { text: jobNow(s, p) }),
        h('span.small', { class: why ? 'why' : 'faint', text: why ?? rowGain(s, p, id) })));
    }));

    const look = bigTrainingPreview(s, id, [...picked]);
    const n = picked.size;
    const blocked = bigTrainingReason(s, id);
    const empty = leftEmpty(s, picked);
    // A project that would stop outright is already said by its "nobody works on it" line.
    const raw = n ? look.worse.filter((w) => !(w.project?.stops && empty.some((e) => e.projectId === w.project.id))) : [];
    const worse = felt(raw);
    // Heaviest first: a project left with nobody, then a later ship date, then the rest.
    const emptyLine = (e) => h('div.small.warn-t.trn-empty', { text: e.text });
    const costs = [
      ...empty.filter((e) => e.projectId).map(emptyLine),
      ...worseLines(worse.filter((w) => w.project)),
      ...empty.filter((e) => !e.projectId).map(emptyLine),
      ...worseLines(worse.filter((w) => !w.project)),
    ];
    const extras = [look.brand && n ? `+${look.brand} brand for the company` : null, look.ideaChance ? `${Math.round(look.ideaChance * 100)}% chance they bring back a product idea` : null].filter(Boolean);
    const first = costs[0] ?? (n ? h('div.small.muted', { text: raw.length ? HARDLY : 'No project or job slips.' }) : null);
    const gains = extras.length ? h('div.small', { text: extras.join(' · ') }) : null;
    // Where the pinned footer would leave no room for the list (fitFoot), the heaviest cost stays and the rest
    // go behind a button that counts them. What the training adds goes with them, uncounted.
    const hidden = costs.length - 1;
    const folds = hidden > 0 || !n;
    const rest = [...costs.slice(1), folds ? gains : null].filter(Boolean);
    if (hidden < 1) opened = false;
    const label = () => (opened ? 'Less' : `${hidden} more ${hidden === 1 ? 'cost' : 'costs'}`);
    const more = hidden > 0 ? h('button.btn.small.trn-more', {
      type: 'button', 'aria-expanded': String(opened),
      onclick: () => {
        opened = !opened;
        foot.classList.toggle('trn-open', opened);
        more.setAttribute('aria-expanded', String(opened));
        more.textContent = label();
      },
    }, label()) : null;
    const foot = h(`div.trn-foot${opened ? '.trn-open' : ''}`, null,
      h('div.trn-sum', null,
        h('b.trn-cost', { text: n ? `${fmtMoney(look.cost)} · ${people(n)} away ${weeks(t.weeks)}` : `${fmtMoney(t.cost)} each · away ${weeks(t.weeks)}` }),
        first,
        folds ? null : gains,
        rest.length ? h('div.trn-rest', null, ...rest) : null),
      blocked ? h('div.why.small', { text: blocked }) : n && !look.ok ? h('div.why.small', { text: look.reason }) : null,
      h('div.trn-actions', null,
        h('button.btn.go.big.trn-send', {
          type: 'button', disabled: !look.ok,
          onclick: () => {
            if (!ctx.act({ type: 'startBigTraining', trainingId: id, staffIds: [...picked] }).ok) return;
            ctx.sfx('confirm');
            picked.clear();
            redraw();
          },
        }, n ? `Send ${people(n)}` : 'Pick who goes'),
        more));

    return [
      h('p.trn-desc.small', { text: BIG_TRAININGS[id].desc }),
      h('div.trn-gain', { text: `Each gets ${offerGain(s, id)}.` }),
      h('div.small.muted', { text: most === 1 ? 'One person can go.' : `Up to ${most} can go. ${n} picked.` }),
      list,
      foot,
    ];
  }

  function big(s) {
    const T = s.bigTraining;
    const next = T.until === null ? null : weeks(Math.max(1, T.until - s.week));
    const said = (text) => h('div.card.trn-none', { text });
    let body;
    if (T.current) body = [running(s, T.current)];
    else if (T.used) body = [said(`You've sent people this half-year. New trainings in ${next}.`)];
    else if (T.until === null) body = [said('The first trainings are announced next week.')];
    else if (!T.offers.length) body = [said(`Nothing on offer would help anybody enough. New trainings in ${next}.`)];
    else {
      const id = T.offers.includes(chosen) ? chosen : T.offers[0];
      if (id !== chosen) { chosen = id; picked.clear(); }
      const few = T.offers.length < B.bigTraining.offers;
      body = [
        h('div.small.muted', { text: `${few ? `Only ${T.offers.length} on offer: the rest would help nobody enough. ` : ''}Pick one. New trainings in ${next}.` }),
        offerTiles(s, T.offers, id),
        ...offer(s, id),
      ];
    }
    return h('section.trn-big', null, h('h3', { text: 'Big training' }), ...body);
  }

  // Fit again whenever the panel changes size, and after every rebuild.
  let watched = null;
  const fit = () => {
    const scroller = view.el.closest('.panel-body');
    if (!scroller) return;
    if (scroller !== watched && typeof ResizeObserver === 'function') {
      watched = scroller;
      new ResizeObserver(() => fitFoot(view.el, scroller)).observe(scroller);
    }
    fitFoot(view.el, scroller);
  };

  const view = liveView(
    (s) => [s.week, Math.floor(s.cash / 1000), s.learning.level, s.learning.changedWeek, s.bigTraining.used, s.bigTraining.offers.join(),
      s.bigTraining.current?.staffIds.join(), s.staff.map((p) => `${p.id}${p.mood}${p.assignment?.type}${p.assignment?.targetId}${p.training?.program ?? ''}`).join(), s.projects.map((j) => j.id).join()].join('|'),
    (s) => {
      queueMicrotask(fit);
      return trainingShown(s) ? h('div.col.trn', null, learning(s), big(s)) : null;
    });
  view.el.classList.add('trn-view');
  return view;
}

// The footer's lines all stand while two rows of the list still fit above it; below that it folds.
export function fitFoot(root, scroller) {
  const foot = root.querySelector('.trn-foot');
  if (!foot || !scroller.clientHeight) return;
  const open = foot.classList.contains('trn-open');
  foot.classList.remove('trn-fold', 'trn-open');
  const rows = [...root.querySelectorAll('.trn-people .pick')].slice(0, 2);
  const two = rows.reduce((h, r) => h + r.offsetHeight, 0);
  foot.classList.toggle('trn-fold', scroller.clientHeight - foot.offsetHeight < two);
  foot.classList.toggle('trn-open', open);
}
