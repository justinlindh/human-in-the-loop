// The moonshot's figures: on its three cards, and in Reports, where the check-in can be opened at any time.
// Read from the sim's moonshot object; nothing here shows while the calmer pace is off.
import * as sim from '../../sim/index.js';
import { calendarWeek, dateOf } from '../../sim/util.js';
import { h, fmtMoney } from '../dom.js';
import './moonshot.css';

export const moonshotStatus = (s) => sim.moonshotStatus?.(s) ?? null;
export const isMoonshot = (d) => !!d?.moonshot;

const weeksText = (n) => (n === null || n === undefined ? 'doesn\'t run out' : n <= 0 ? 'already out' : `${n} ${n === 1 ? 'week' : 'weeks'}`);
const dateText = (s, week) => {
  const d = dateOf(calendarWeek(s, week));
  return `${d.year} Q${d.quarter} Wk ${d.week}`;
};

// How many half years of the lab are behind it, out of how many.
export function halves(m) {
  const total = m.halfYear > 0 ? Math.round(m.total / m.halfYear) : 0;
  const done = m.halfYear > 0 ? Math.min(total, Math.floor(m.spent / m.halfYear + 1e-6)) : 0;
  return { done, total };
}

function progress(m) {
  const { done, total } = halves(m);
  if (!total) return null;
  return h('div.hud-halves', null,
    h('span.hud-pips', { 'aria-hidden': 'true' }, ...Array.from({ length: total }, (_, i) => h(`i${i < done ? '.hud-met' : ''}`))),
    h('b', { text: `Half ${done} of ${total} done.` }));
}

// columns: the two ways to go. Each row is [name, left, right]; a cost or a cash limit is marked.
function table([left, right], rows) {
  const fig = ({ text, bad }) => h(`b.hud-fig${bad ? '.hud-bad' : ''}`, { text });
  return h('div.hud-have.hud-moon', null,
    h('span'), h('span.hud-head', { text: left }), h('span.hud-head', { text: right }),
    ...rows.flatMap(([name, a, b]) => [h('span', { text: name }), fig(a), fig(b)]));
}

const cost = (v) => ({ text: fmtMoney(v), bad: v > 0 });
const plain = (v) => ({ text: fmtMoney(v) });
const lasts = (n) => ({ text: weeksText(n), bad: n !== null && n !== undefined });
const runs = (m) => ['Your cash lasts', lasts(m.weeksWith), lasts(m.weeksWithout)];

// kind: 'pitch' | 'checkin' | 'result'. The columns follow the card's two choices in order.
export function figures(m, kind) {
  if (kind === 'pitch') {
    return table(['Fund it', 'Not now'], [
      ['Cost a week', cost(m.weekly), plain(0)],
      ['First half year', cost(m.halfYear), plain(0)],
      ['All two years', cost(m.total), plain(0)],
      runs(m),
    ]);
  }
  if (kind === 'result') {
    return table(['Unveil now', '6 months more'], [
      ['Spent so far', plain(m.spent), plain(m.spent)],
      ['Still to pay', plain(0), cost(m.halfYear)],
      ['Your cash lasts', lasts(m.weeksWithout), lasts(m.weeksWith)],
    ]);
  }
  return table(['Keep going', 'Stop'], [
    ['Spent so far', plain(m.spent), plain(m.spent)],
    ['Next half year', cost(m.halfYear), plain(0)],
    runs(m),
  ]);
}

const KINDS = { moonshot_pitch: 'pitch', moonshot_checkin: 'checkin', moonshot_result: 'result' };

// What each answer does, in words the table has no column for. sure: it takes a second press.
function answers(kind, m) {
  if (kind === 'pitch') {
    return [
      { sub: 'You can stop it at each half-year check.', sure: true },
      { sub: 'Nothing happens.' },
    ];
  }
  if (kind === 'result') {
    return [
      { sub: 'A gamble: a new product and a lot of fame, or a glorious failure.', sure: true },
      { sub: '26 more weeks, then the unveiling.', sure: true },
    ];
  }
  return [
    m.waiting ? { sub: 'Asks again in 26 weeks.', sure: true } : { sub: 'Nothing changes.' },
    { sub: 'No product, and there is one moonshot a game. You keep a little fame and lose no brand.', sure: true },
  ];
}

export function moonshotCard(s, d, { choose }) {
  const m = d.moonshot;
  const kind = KINDS[d.eventId] ?? 'checkin';
  const notes = answers(kind, m);
  let armed = -1;
  const buttons = d.choices.map((c, i) => {
    const off = c.available === false;
    const again = h('span.hud-sub.hud-again', { text: 'Press again to agree.', hidden: true });
    const b = h(`button.hud-choice${off ? '.hud-off' : ''}`, { type: 'button', 'aria-pressed': 'false' },
      h('span.hud-key', { text: String(i + 1) }),
      h('span.hud-what', null, h('b', { text: c.label }),
        off && c.reason ? h('span.hud-sub', { text: c.reason }) : null,
        notes[i]?.sub ? h('span.hud-sub', { text: notes[i].sub }) : null, again));
    b.addEventListener('click', () => {
      // An answer that spends, gambles or ends the lab is marked by the first press and taken by the second.
      if (off || !notes[i]?.sure || armed === i) { choose(i); return; }
      armed = i;
      buttons.forEach((x, j) => {
        x.setAttribute('aria-pressed', String(j === i));
        x.querySelector('.hud-again').hidden = j !== i;
      });
    });
    return b;
  });
  const note = kind === 'pitch' ? null
    : m.waiting ? 'The lab costs nothing while you decide.'
      : m.nextWeek != null ? `Next ${m.next === 'unveiling' ? 'comes the unveiling' : 'check-in'}: ${dateText(s, m.nextWeek)}.` : null;
  return [
    h('div.hud-title', null, h('h2', { text: d.title })),
    kind === 'pitch' ? null : progress(m),
    h('p', { text: d.text }),
    note ? h('p.hud-sub', { text: note }) : null,
    figures(m, kind),
    h('div.hud-choices', null, ...buttons),
  ].filter(Boolean);
}

// In Reports while a lab runs: where it stands, and the way to its card.
export function moonshotSection(s, act) {
  const m = moonshotStatus(s);
  if (!m) return null;
  const unveil = m.next === 'unveiling';
  const when = m.waiting ? (unveil ? 'The unveiling is waiting for you.' : 'The check-in is waiting for you.')
    : m.nextWeek != null ? `Next ${unveil ? 'comes the unveiling' : 'check-in'}: ${dateText(s, m.nextWeek)}.` : '';
  return h('div.card.mooncard', null,
    h('b', { text: `Project ${m.name}` }),
    progress(m),
    h('div.hud-have.hud-moon.hud-moonnow', null,
      h('span', { text: 'Spent so far' }), h('b.hud-fig', { text: fmtMoney(m.spent) }),
      h('span', { text: 'Cost a week' }), h('b.hud-fig.hud-bad', { text: fmtMoney(m.weekly) }),
      h('span', { text: 'Your cash lasts' }), h(`b.hud-fig${m.weeksWith === null ? '' : '.hud-bad'}`, { text: weeksText(m.weeksWith) }),
      h('span', { text: 'Without the lab' }), h('b.hud-fig', { text: weeksText(m.weeksWithout) })),
    when ? h('div.small.muted', { text: when }) : null,
    h('button.btn.moon-open', { type: 'button', onclick: () => act({ type: 'openMoonshot' }) },
      m.waiting ? (unveil ? 'See the unveiling' : 'Open the check-in') : 'Look at it now'));
}
