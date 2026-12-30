// A person's page on the screen: how rested they are and where that is heading, what would
// help, their skills, and the rest behind two buttons. Reads state; acts through ctx.act.
import { h, setText, fmtMoney } from '../dom.js';
import { MOOD_INFO, roleName } from '../content.js';
import { portraitLive, withMood } from '../widgets.js';
import { createWire } from '../hud/beads.js';
import { createTube } from '../hud/tube.js';
import { STATS } from '../stats.js';
import { offerLines } from '../trainingCard.js';
import { restOptions, weeksToBurnout } from '../../sim/rest.js';
import { trainOffer } from '../../sim/training.js';
import { wornOut, faceOf, jobTitle, changeText } from './peopleList.js';
import { energyOf, meaningShown } from '../v2content.js';
import { doingText, mentoringText, countsMostIn } from './common.js';

// A mock game (?mock=) keeps no pets list, which the sim's reads expect.
const whole = (s) => ({ pets: [], ...s });
const weeks = (n) =>`${n} ${n === 1 ? 'week' : 'weeks'}`;
const COUNT = ['', 'One thing would help', 'Two things would help', 'Three things would help'];

// The page's heading for them: how they are when that needs saying, otherwise what they are doing.
export function stateOf(s, p) {
  // What they are away on says when they are back.
  if (p.mood === 'away') return doingText(s, p);
  if (p.mood === 'burnout') return 'Burnt out';
  if (wornOut(p)) return 'Worn out';
  return doingText(s, p);
}

// Where their state is heading, or null when the game has no forecast to give. `named`: the game has
// brought Meaning in, so it can be spoken of.
export function forecastText(p, ahead, named = true) {
  const why = ahead?.why !== 'meaning' ? '' : named ? ' The work has stopped meaning much to them, and rest alone won\'t fix that.' : ' Rest alone won\'t fix it.';
  // A founder never resigns.
  const quits = (words) => (p.founder ? '' : words);
  if (p.mood === 'burnout' || ahead?.weeks === 0) return `Still working, at a fraction of their usual pace${quits(', and they may quit')}.${why}`;
  if (ahead) return `Burns out in about ${weeks(ahead.weeks)} at this rate${quits(', and after that they may quit')}.${why}`;
  return wornOut(p) ? `Running on empty. Keep this up and they burn out${quits(', and after that they may quit')}.` : null;
}

export function costText({ cash, weeksAway, startsIn }) {
  return [cash ? fmtMoney(cash) : 'No cost', weeksAway ? `${weeks(weeksAway)} away` : 'no time away', startsIn ? `starts in ${weeks(startsIn)}` : null].filter(Boolean).join(', ');
}

// What waits while they are on it. A project says when it ships; the rest read as a change.
export function worseText(w) {
  if (!w.project) return changeText(w);
  return w.project.stops ? `Nobody is left on ${w.project.name}` : `${w.project.name} ships ${weeks(w.to - w.from)} later`;
}

export function gainText(o, named = true) {
  const [energy, ...rest] = o.change.filter((c) => named || c.label !== 'Meaning');
  const first = o.kind !== 'job' ? changeText(energy)
    : `${energy.to > 0 ? 'Rests them' : 'Tires them less'}: ${changeText(energy)}`;
  return [first, ...rest.map(changeText)].join(' · ');
}

function option(ctx, s, p, o, done) {
  // What a course teaches comes from the same read the program picker uses.
  const offer = o.kind === 'course' ? trainOffer(s, p.id, 'course') : null;
  const named = meaningShown(s);
  return h('button.btn.hud-pp-opt', {
    type: 'button', dataset: { kind: o.kind },
    onclick: () => { if (ctx.act(o.action).ok) { ctx.sfx('confirm'); done(); } },
  },
  h('b', { text: o.kind === 'job' ? `Lighter job: ${o.label}` : o.label }),
  h('span', { text: gainText(o, named) }),
  offer ? h('span', { text: offerLines(named ? offer : { ...offer, meaning: null }).join(' · ') }) : null,
  o.worse.length ? h('span.hud-pp-worse', { text: `Meanwhile: ${o.worse.map(worseText).join(' · ')}` }) : null,
  h('span.hud-pp-cost', { text: costText(o.cost) }));
}

function skill(bind, p, st, counts) {
  const wire = createWire('know');
  const value = h('b.num');
  bind((now) => {
    const c = now.staff.find((x) => x.id === p.id);
    if (!c) return;
    wire.tint(st.color);
    wire.set(c.skills[st.id], { jump: true });
    setText(value, Math.round(c.skills[st.id]));
  });
  return h(`div.hud-pp-skill${counts ? '.hud-counts' : ''}`, null, h('span', { text: st.skill }), value, wire.el,
    counts ? h('span.hud-countsline', { text: counts }) : null);
}

// What learning at work has added this game year, a line for each skill.
export const learnedLines = (p) => Object.entries(p.learned?.year ?? {}).filter(([, n]) => n > 0)
  .map(([k, n]) => `Better at ${STATS.find((st) => st.id === k)?.skill ?? k} this year: +${n}`);

// parts: what the old card already builds, so both screens act the same way. { back, landing, path, assign,
// acts, leave, growth, open: 'growth' | 'work' | null, toggle(which), done(), locked }.
export function personPage(ctx, s, p, bind, parts) {
  const tube = createTube('lg');
  const energy = h('b.num.hud-pp-energy');
  const forecast = h('p.hud-pp-forecast');
  const title = h('b.hud-pp-state');
  const pay = h('b.num');
  bind((now) => {
    const c = now.staff.find((x) => x.id === p.id);
    if (!c) return;
    setText(pay, `${fmtMoney(c.salary ?? 0)}/wk`);
    tube.set(energyOf(c));
    setText(energy, Math.round(energyOf(c)));
    setText(title, stateOf(now, c));
    const text = c.mood === 'away' ? null : forecastText(c, weeksToBurnout(whole(now), c.id), meaningShown(now));
    setText(forecast, text ?? '');
    forecast.hidden = !text;
  });

  const troubled = p.mood !== 'away' && (wornOut(p) || !!weeksToBurnout(whole(s), p.id) || parts.wantsHelp);
  const options = troubled ? restOptions(whole(s), p.id) : [];
  const help = !troubled ? null : h('section.hud-pp-help', null,
    h('h3', { text: COUNT[options.length] ?? COUNT[3] }),
    ...(options.length ? options.map((o) => option(ctx, s, p, o, parts.done))
      : [h('p', { text: 'Nothing can start now. Every job is still under Other work.' })]));

  const toggle = (which, label) => h('button.btn.small', { type: 'button', 'aria-expanded': String(parts.open === which), onclick: () => parts.toggle(which) }, label);
  const mood = MOOD_INFO[p.mood];
  const see = ctx.firstPerson?.available()
    ? h('button.btn.small.seeas', { type: 'button', onclick: () => ctx.firstPerson.seeAs(p.id, p.name.split(' ')[0]) }, `See as ${p.name.split(' ')[0]}`) : null;

  return [
    h('div.hud-pp-head', { dataset: { staff: p.id } }, parts.back, h('h2', { text: p.name }), parts.pager),
    parts.landing,
    h('div.hud-pp-card', null,
      withMood(portraitLive(p, 72), faceOf(p), 26),
      h('div.hud-pp-now', null, title,
        // Coasting has no number of its own, so it is named.
        p.mood === 'coasting' ? h('span.hud-p-flag', { text: mood.name }) : null,
        forecast,
        mentoringText(s, p) ? h('p.hud-pp-mentoring', { text: mentoringText(s, p) }) : null,
        h('div.hud-pp-meter', null, tube.el, h('span', { text: 'Energy' }), energy),
        h('div.hud-pp-pay', null, h('span', { text: 'Pay ' }), pay))),
    parts.path,
    help,
    h('section', null,
      h('h3', null, h('span', { text: 'Skills' }), h('span.hud-pp-aside', { text: `${p.seniority} ${roleName(p.role).toLowerCase()}, level ${p.level}` })),
      h('p.hud-pp-levelwhat', { text: 'Each level: more work done, and better at fixing outages.' }),
      h('div.hud-pp-skills', null, ...STATS.map((st) => skill(bind, p, st, countsMostIn(s, p.assignment.type, st.id)))),
      ...learnedLines(p).map((text) => h('p.hud-pp-learned', { text }))),
    h('div.hud-pp-foot', null, toggle('growth', 'Growth'), toggle('work', p.assignment?.type === 'idle' && p.mood !== 'away' ? 'Give work' : 'Other work'), see, parts.leave),
    parts.open === 'work' ? h('div.hud-pp-more', null, h('p', null, h('b', { text: `${jobTitle(p)}. Doing: ` }), doingText(s, p)), parts.assign, parts.acts) : null,
    parts.open === 'growth' ? h('div.hud-pp-more', null, ...parts.growth) : null,
    parts.locked,
  ].filter(Boolean);
}
