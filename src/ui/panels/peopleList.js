// The People drawer's team list on the new screen (?ui=next): whoever has nothing to do, with jobs they
// could take, then everyone by what they are doing, one bar each. Reads state; acts through ctx.act.
import { h, setText, fmtMoney } from '../dom.js';
import { capacityOf, MOOD_INFO, roleName } from '../content.js';
import { portrait, liveView, withMood } from '../widgets.js';
import { createTube } from '../next/tube.js';
import { strainOf, energyOf, STRAIN_WARN } from '../v2content.js';
import { idleStaff, upkeepShort, upkeepBeyond, cantAnswerTickets, TICKETS_NOTE } from '../needs.js';
import { jobSuggestions } from '../../sim/jobs.js';
import { supportLoad } from '../../sim/products.js';
import { needsSignals } from '../../sim/needs.js';
import { oversightRequired, oversightProvided } from '../../sim/automation.js';
import { mentorOf, mentoringText,stalledProject, projectLabel, doingText, jobLabel, countingSkill } from './common.js';

export const wornOut = (p) => p.mood !== 'away' && (p.mood === 'burnout' || strainOf(p) >= STRAIN_WARN);
// Which face someone wears: a worn-out person's own mood can still be the happy one.
export const faceOf = (p) => (p.mood !== 'burnout' && wornOut(p) ? 'worn' : p.mood);

const first = (p) => p.name.split(' ')[0];
const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());
export function jobTitle(p) {
  const role = roleName(p.role).toLowerCase();
  return cap(p.seniority === 'mid' ? role : `${p.seniority} ${role}`);
}

const amount = (v, unit) => (unit === 'pct' ? `${v}%` : `${v}`);
export const changeText = (c) => `${c.label} ${amount(c.from, c.unit)} → ${amount(c.to, c.unit)}`;

// This week's staffing, as the suggested jobs count it, so the heading and a job never disagree.
function supportCovered(s) {
  const { have, need } = supportLoad(s);
  return need > 0 ? Math.min(1, have / need) : 1;
}
function checkingCovered(s) {
  // Nothing to check until automation unlocks, as on the Ops screen.
  if (s.unlocks && s.unlocks.automation == null) return 1;
  const need = oversightRequired(s);
  return need > 0 ? oversightProvided(s) / need : 1;
}
// The share covered, said only when some of it is not.
const coveredNote = (share) => (share < 0.995 ? `${Math.round(share * 100)}% covered` : '');

// Everyone in the order the list shows them: [{ key, title, note, people }].
export function groupsOf(s) {
  const groups = new Map();
  const group = (key, title, note = '') => groups.get(key) ?? groups.set(key, { key, title, note, people: [] }).get(key);
  // The fixed order; a group nobody joins is dropped at the end.
  group('worn', 'Worn out');
  group('responding', 'On the outage');
  group('idle', 'Nothing to do');
  for (const j of s.projects) group(`project:${j.id}`, projectLabel(s, j), stalledProject(s, j) ? 'nobody on it' : '');
  const short = upkeepShort(s);
  group('maintenance', 'Maintenance', needsSignals(s).noMaintenance ? 'nobody on it' : !short ? '' : upkeepBeyond(s, short) ? 'not enough' : `needs ${short} more`);
  group('support', jobLabel(s, 'support'), coveredNote(supportCovered(s)));
  group('oversight', jobLabel(s, 'oversight'), coveredNote(checkingCovered(s)));
  const responders = s.outage?.responderIds ?? [];
  for (const p of s.staff) {
    const type = p.assignment?.type ?? 'idle';
    let g;
    if (p.mood === 'away' || type === 'sabbatical') g = group('away', 'Away');
    else if (wornOut(p)) g = groups.get('worn');
    else if (responders.includes(p.id)) g = groups.get('responding');
    else if (type === 'project') g = groups.get(`project:${p.assignment.targetId}`) ?? group('project', 'Project');
    else if (type === 'maintenance' || type === 'support' || type === 'oversight' || type === 'idle') g = groups.get(type);
    else g = group(type, jobLabel(s, type));
    g.people.push(p);
  }
  const away = groups.get('away');
  if (away) { groups.delete('away'); groups.set('away', away); }
  for (const g of groups.values()) g.people.sort((a, b) => energyOf(a) - energyOf(b) || a.name.localeCompare(b.name));
  // A group with something to say stays, even with nobody in it.
  return [...groups.values()].filter((g) => g.people.length || g.note);
}

export function peopleList(ctx, { openCard, compare }) {
  // On a small screen the banner offers "Give work", and the jobs open under it.
  let openFor = null;
  const view = liveView(
    (s) => [s.week, ctx.leftNeeds?.signature(s), openFor, s.outage?.responderIds?.join(), s.projects.map((j) => j.id).join(), upkeepShort(s), needsSignals(s).noMaintenance, coveredNote(supportCovered(s)), coveredNote(checkingCovered(s)), s.staff.length, capacityOf(s),
      s.staff.map((p) => `${p.id}${p.assignment.type}${p.assignment.targetId}${p.menteeId ?? ''}${p.mood}${p.remote ? 'r' : ''}${p.pathPending ? 'p' : ''}${wornOut(p) ? 'w' : ''}${ctx.growth?.hasUnseen(p.id) ? 'g' : ''}${p.salary}`).join()].join('|'),
    (s, bind) => render(s, bind));
  const redraw = () => view.update(ctx.getState(), true);

  function banner(s) {
    const left = ctx.leftNeeds?.for(s) ?? (() => false);
    const p = idleStaff(s).find((x) => !left(`idle:${x.id}`));
    if (!p) return null;
    // A mock game (?mock=) keeps no pets list.
    const jobs = jobSuggestions({ pets: [], ...s }, p.id);
    const open = openFor === p.id;
    const who = p.mood === 'burnout' ? `${jobTitle(p)}, burnt out` : jobTitle(p);
    const give = (job) => {
      if (!ctx.act({ type: 'assign', staffId: p.id, assignment: job.assignment }).ok) return;
      ctx.sfx('confirm');
      openFor = null;
      redraw();
    };
    return h(`div.nx-p-idle${open ? '.nx-p-open' : ''}`, null,
      h('div.nx-p-idlehead', null,
        portrait(p, 48),
        h('div.nx-p-who', null, h('b', { text: `${p.name} is idle` }),
          h('span', { text: jobs.length ? `${who}. ${jobs.length === 1 ? 'One job' : `${jobs.length} jobs`} would suit` : `${who}, ${doingText(s, p).toLowerCase()}` }),
          cantAnswerTickets(s, p) ? h('span', { text: TICKETS_NOTE }) : null),
        h('button.btn.small.go.nx-p-give', {
          type: 'button', 'aria-expanded': String(open),
          onclick: () => {
            openFor = open ? null : p.id;
            redraw();
            // On a short screen the jobs open below the edge.
            if (openFor) view.el.querySelector('.nx-p-jobs')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          },
        }, 'Give work'),
        h('button.btn.small.nx-p-leave', { type: 'button', onclick: () => { ctx.leftNeeds?.leave([`idle:${p.id}`]); redraw(); } }, 'Leave it')),
      h('div.nx-p-jobs', null,
        ...jobs.map((job) => h('button.btn.nx-p-job', { type: 'button', onclick: () => give(job) },
          h('b', { text: job.label }),
          countingSkill(p, job.assignment.type) ? h('span.nx-countsline', { text: countingSkill(p, job.assignment.type) }) : null,
          ...job.change.map((c) => h('span', { text: changeText(c) })),
          ...job.worse.map((c) => h('span.nx-p-worse', { text: changeText(c) })))),
        h('button.btn.nx-p-job.nx-p-else', { type: 'button', onclick: () => openCard(p.id, { work: true }) }, h('b', { text: 'Something else' }), h('span', { text: 'Every job they can do' }))));
  }

  function row(s, p, worn, bind) {
    const tube = createTube('sm');
    const value = h('b.num');
    bind((st) => {
      const c = st.staff.find((x) => x.id === p.id);
      if (!c) return;
      tube.set(energyOf(c));
      setText(value, Math.round(energyOf(c)));
    });
    const flags = [
      p.mood === 'burnout' ? ['Burnt out', 'bad'] : null,
      p.mood === 'coasting' ? [MOOD_INFO.coasting?.name, 'bad'] : null,
      p.pathPending ? ['Pick a path', 'do'] : null,
      p.remote ? ['At home', ''] : null,
      ctx.growth?.hasUnseen(p.id) ? ['Grew', 'do'] : null,
      p.menteeId ? [mentoringText(s, p), ''] : null,
    ].filter(Boolean);
    return h('button.nx-p-row', { type: 'button', dataset: { staff: p.id }, onclick: () => openCard(p.id) },
      withMood(portrait(p, 32), faceOf(p)),
      h('span.nx-p-who', null,
        h('span.nx-p-line', null, h('b', { text: p.name }), value),
        h('span.nx-p-line', null, h('span.nx-p-title', { text: jobTitle(p) })),
        // Out of their job's group, a worn-out person still says what they are on, and one who is away why.
        worn || p.mood === 'away' || p.assignment?.type === 'sabbatical' ? h('span.nx-p-doing', { text: doingText(s, p) }) : null,
        flags.length ? h('span.nx-p-flags', null, ...flags.map(([text, tone]) => h(`span.nx-p-flag${tone ? `.nx-p-${tone}` : ''}`, { text }))) : null),
      h('span.nx-p-energy', { title: 'Energy' }, tube.el));
  }

  function render(s, bind) {
    const unmentored = s.staff.filter((p) => p.seniority === 'junior' && !mentorOf(s, p)).length;
    return [
      banner(s),
      h('div.nx-p-tools', null,
        h('span', { text: `${s.staff.length} of ${capacityOf(s)} seats, ${fmtMoney(s.staff.reduce((n, p) => n + (p.salary ?? 0), 0))}/wk pay` }),
        unmentored ? h('span.nx-p-bad', { text: `${unmentored} ${unmentored === 1 ? 'junior has' : 'juniors have'} no mentor` }) : null,
        h('button.btn.small.nx-p-compare', { type: 'button', onclick: compare }, 'Compare')),
      h('div.nx-p-list', null, ...groupsOf(s).map((g) => h('section.nx-p-group', null,
        h('h3', null, h('span', { text: g.title }), g.note ? h('span.nx-p-note', { text: g.note }) : null),
        ...g.people.map((p) => row(s, p, g.key === 'worn', bind))))),
    ];
  }

  view.el.classList.add('nx-p');
  return view;
}
