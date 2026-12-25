// Picking the starting year: a strip of the eight years along a line, and one card saying what the picked
// year is like and what it does to the final score. Numbers come from the balance data.
import { h, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { canTakeOver } from '../sim/takeover.js';
import { ERA_STARTS } from '../data/era-modes.js';
import { ERAS } from '../data/eras.js';
import { B } from '../sim/balance.js';
import { startEndYear, draftSeed } from './storyEnd.js';

export const START_YEARS = { preinternet: 1990, dotcom: 1997, web2: 2003, classic: 2019, chatgbt: 2022, agents: 2025, consolidation: 2029, plateau: 2034 };

// What the company sells in that year, and what it does first.
const WORK = {
  preinternet: ['Boxes, on a shelf, in a shop', 'Build it, then press the disks'],
  dotcom: ['Websites, to everyone at once', 'Get big before the money goes'],
  web2: ['Subscriptions, in a browser', 'Make it work in the old browser'],
  classic: ['Web apps and a pricing page', 'Ship something people pay for'],
  chatgbt: ['Software with a copilot in it', 'Decide where the chatbot goes'],
  agents: ['Whatever the robots will build', 'Decide how much they may do'],
  consolidation: ['What nobody has bought yet', 'Stay standing on rented models'],
  plateau: ['What everyone else can build', 'Be the one people trust'],
};

// The years before 2019 are chapters played on top of the ordinary run.
const earlyWeeks = (id) => ({
  preinternet: B.preinternet.weeks + B.dotcom.weeks + B.web2.weeks,
  dotcom: B.dotcom.weeks + B.web2.weeks,
  web2: B.web2.weeks,
}[id] ?? 0);

// A company taken over keeps its age, so only the rest of its run is left to play.
function lasts(id, takeover, seed) {
  const to = `to ${startEndYear(id, takeover, seed)}`;
  if (takeover) return `About ${Math.round((B.runWeeks - ERAS.find((e) => e.id === id).week) / 52)} more years, ${to}`;
  const years = Math.round((B.runWeeks + earlyWeeks(id)) / 52);
  return earlyWeeks(id) ? `${years} years ${to}, early ones faster` : `${years} years, ${to}`;
}

// The year's share of the score, and under it what the chosen money takes off.
function finalScore(id, takeover, funding) {
  const share = takeover ? B.takeover.scoreShare[id] : B.eraStarts[id].scoreShare;
  const year = share >= 1 ? 'The full score' : `About ${Math.round(share * 100)}% of a 2019 game`;
  return funding.scoreMult < 1 ? [year, h('small', { text: `times ${funding.scoreMult} for outside money` })] : year;
}

// The card for the picked year. onChoose goes on to the company, where the start button is.
export function yearCard(draft, { onChoose, onMode }) {
  const id = draft.startEra;
  const takeover = draft.startMode === 'takeover';
  const kit = B.eraStarts[id];
  const [sells, job] = WORK[id];
  // A new company starts on the founders' savings: who else pays is asked once its work has started.
  const funding = (takeover && B.funding[draft.funding]) || B.funding.bootstrapped;
  const cash = funding.cash + kit.cash;
  const fact = (label, value, cls = '') => h(`div.yt-row${cls}`, null, h('span', { text: label }), h('b', null, ...[value].flat()));
  return {
    body: [
      h('div.yt-head', null, h('b.yt-year', { text: String(START_YEARS[id]) }), h('span', { text: ERA_STARTS[id].name })),
      h('div.yt-rows', null,
        fact('You sell', sells),
        fact('First job', job),
        fact('You start with', takeover ? 'A company already running' : `${fmtMoney(cash)} and ${kit.desks} desks`),
        fact('It lasts', lasts(id, takeover, draftSeed(draft))),
        fact('Final score', finalScore(id, takeover, funding), '.yt-score')),
      canTakeOver(id) ? h('button.btn.fc-takeover', { type: 'button', 'aria-pressed': String(takeover), onclick: onMode },
        takeover ? 'Found a new company instead' : 'Take over a company instead') : null,
    ].filter(Boolean),
    foot: [
      h('button.btn.main.fc-open.yt-choose', { type: 'button', onclick: onChoose }, `Choose ${START_YEARS[id]}`),
      h('p.fc-note.yt-next', { text: takeover ? 'You pick the founders who built it next.' : 'You get a name and two founders. Change them next.' }),
    ],
  };
}

// The strip: one stop on the line per year. onPick(id) picks one.
export function yearStrip(draft, onPick) {
  return h('div.yt-strip', { role: 'group', 'aria-label': 'Starting year' }, ...Object.values(ERA_STARTS).map((era) => {
    const on = era.id === draft.startEra;
    return h(`div.yt-stop${on ? '.on' : ''}`, null,
      h(`button.btn.yt-era${on ? '.on' : ''}`, { type: 'button', dataset: { era: era.id }, 'aria-pressed': String(on), onclick: () => onPick(era.id) },
        icon(`era.${era.id}`, { size: 48 }),
        h('b.yt-when', { text: String(START_YEARS[era.id]) }),
        h('span.yt-name', { text: era.name }),
        era.id === 'classic' ? h('span.yt-first', { text: 'Best first game' }) : null));
  }));
}

// Scrolls a sideways strip so the picked year stands in its middle and its neighbours peek in.
export function centerPicked(strip) {
  const stop = strip.querySelector('.yt-stop.on');
  if (stop) strip.scrollLeft = stop.offsetLeft - (strip.clientWidth - stop.offsetWidth) / 2;
}
