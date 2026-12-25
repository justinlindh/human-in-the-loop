// Who a product is for, as the player sees it. The sim says what each audience asks and what its campaign
// costs; this only puts words and pictures to them.
import { h, fmtMoney, setText, setWidth, setHidden, toggleClass } from './dom.js';
import { B, ANGLE, CHANNELS } from './content.js';
import { STAT } from './stats.js';
import { eraAtLeast } from '../sim/eras.js';
import { icon } from './icons.js';

export const audienceOn = () => !!B.audience?.enabled;

export const AUDIENCE_WORDS = {
  everybody: { name: 'Everybody', verbs: ['don\u2019t care', 'shrugs', 'likes it', 'loves it'], none: 'Everybody shrugs it off', brings: 'much hype, little brand' },
  fans: { name: 'Fans', verbs: ['don\u2019t care', 'shrug', 'like it', 'love it'], brings: 'some hype, some brand' },
  companies: { name: 'Companies', verbs: ['don\u2019t care', 'shrug', 'like it', 'love it'], brings: 'little hype, much brand' },
};

const KIND_WORDS = { everyday: 'Everyday app', first: 'First of its kind', serious: 'Serious app' };
const statName = (id) => STAT[id]?.product ?? id;

export const askLabel = (ask, angle) => (ask.key === 'kind' ? KIND_WORDS[ask.want] ?? ask.want
  : ask.key === 'approach' ? ANGLE[angle]?.name ?? 'Approach' : `${statName(ask.stat)} ${ask.need}%`);

export const verdictLine = (id, met) => {
  const w = AUDIENCE_WORDS[id];
  return `${met === 0 && w.none ? w.none : `${w.name} ${w.verbs[met]}`}: ${met} of 3`;
};

export const audienceArt = (id, size) => icon(`audience.${id}`, { size });

// 'part' is a share that is known and still short, so it takes no mark.
const state = (met) => (met === 'part' ? 'part' : met === null || met === undefined ? 'open' : met ? 'yes' : 'no');
const SAID = { open: 'not known yet', part: 'not met yet', yes: 'met', no: 'not met' };

function setAsk(row, met) {
  const now = state(met);
  if (row.el.dataset.met === now) return;
  row.el.dataset.met = now;
  row.mark.replaceChildren(...(now === 'part' ? [] : [now === 'open' ? document.createTextNode('?') : icon(now === 'yes' ? 'check' : 'cross', { size: 12 })]));
  row.said.textContent = `, ${SAID[now]}`;
}

// One ask: a mark, its words, and the mark's meaning for a screen reader.
export function askRow(label, met) {
  const mark = h('span.askmark', { 'aria-hidden': 'true' });
  const said = h('span.sr-only');
  const el = h('span.ask', null, mark, h('span', { text: label }), said);
  const row = { el, mark, said };
  setAsk(row, met);
  return el;
}

// A missed strength also says what the product had, so the gap is readable.
const askSaid = (a, angle) => (a.key === 'strength' && a.met === false && a.have !== null && a.have !== undefined
  ? `${askLabel(a, angle)}, had ${a.have}%` : askLabel(a, angle));

export const askList = (asks, angle) => h('span.asks', null, ...asks.map((a) => askRow(askSaid(a, angle), a.met)));

const MAKERS = { polish: 'Designers add the most Polish', reliability: 'Engineers add the most Reliability', novelty: 'Designers and marketers add New ideas' };

// What the player can still do about the asks that were missed.
export function missLine(asks) {
  const short = asks.find((a) => a.key === 'strength' && a.met === false);
  const fixed = asks.some((a) => a.key !== 'strength' && a.met === false);
  return [
    short ? `An update with more ${statName(short.stat)} can still win that. ${MAKERS[short.stat] ?? ''}`.trim().replace(/([^.])$/, '$1.') : null,
    fixed ? 'Its kind and approach stay as they are.' : null,
  ].filter(Boolean).join(' ');
}

// What became of the campaign at the last release, from the product's saved fit.
export function campaignLine(fit) {
  if (!fit?.name) return '';
  if (fit.campaign === 'noCash') return `${fit.name} didn\u2019t run: it costs ${fmtMoney(fit.cost)} and the cash wasn\u2019t there. It still sells by its fit, and an update runs a campaign again.`;
  if (fit.campaign === 'update') return `${fit.name} runs again, smaller and free.`;
  return fit.cost > 0 ? `${fit.name} is running. Paid ${fmtMoney(fit.cost)}.` : `${fit.name} is running, free.`;
}

// The card for a released product: how its people took it, the three asks, and the campaign. Null while
// nobody has counted its fit.
export function fitCard(product) {
  const fit = audienceOn() ? product.audienceFit : null;
  if (!fit || !AUDIENCE_WORDS[product.audience]) return null;
  return h('div.fitcard', { dataset: { audience: product.audience } },
    h('div.fitline', null, audienceArt(product.audience, 48), h('div.fitwords', null,
      h('b.fitverdict', { text: verdictLine(product.audience, fit.met) }),
      askList(fit.asks, product.angle))),
    missLine(fit.asks) ? h('div.small.fitnext', { text: missLine(fit.asks) }) : null,
    fit.name ? h('div.small.fitcampaign', { text: campaignLine(fit) }) : null);
}

// On a project being built: who it is for, the two asks already settled, and the third filling up.
// Returns the element and `set(fit)`, which only moves what changed.
export function fitProgress(id, fit, angle) {
  const [kind, approach, strength] = fit.asks;
  const rows = [kind, approach].map((a) => askRow(askLabel(a, angle), a.met));
  const third = askRow(`${statName(strength.stat)} share`, strength.met);
  const fill = h('i');
  const mark = h('b');
  const figure = h('span.num');
  const short = h('div.small.bad-t.fitshort', { hidden: true });
  const makers = h('div.small.fitnext', { text: `${MAKERS[strength.stat]}.` });
  const el = h('div.fitcard.fitbuild', { dataset: { audience: id } },
    h('div.fitline', null, audienceArt(id, 28), h('b', { text: `For ${AUDIENCE_WORDS[id].name}` }), h('span.asks', null, ...rows)),
    h('div.fitthird', null, third, h('div.fittrack', null, fill, mark), figure),
    makers, short);
  const thirdRow = { el: third, mark: third.querySelector('.askmark'), said: third.querySelector('.sr-only') };
  // price: what a launch today would pay that the cash can't cover, or 0.
  function set(next, price = 0) {
    setText(short, price ? `Not enough cash for the ads: about ${fmtMoney(price)} today.` : '');
    setHidden(short, !price);
    const a = next.asks[2];
    // The mark stands mid-track, so there is room to see how far past the need the work has gone.
    const full = a.need * 2;
    mark.style.left = `${(a.need / full) * 100}%`;
    setWidth(fill, Math.min(1, (a.have ?? 0) / full));
    setText(figure, a.have === null ? `needs ${a.need}%` : `${a.have}%, needs ${a.need}%`);
    // Short of the need is still being built, not a miss.
    setAsk(thirdRow, a.met ? true : a.have === null ? null : 'part');
    setHidden(makers, !!a.met);
    toggleClass(el, 'met', !!a.met);
  }
  set(fit);
  return { el, set };
}

// The same in one line, for the build card over the office.
export function buildLine(id, fit) {
  const a = fit.asks[2];
  const name = statName(a.stat);
  const third = a.met ? `${name} met` : a.have === null ? `needs ${name} ${a.need}%` : `${name} ${a.have}%, needs ${a.need}%`;
  return `For ${AUDIENCE_WORDS[id].name}: ${third}`;
}

// The campaigns still bought by hand.
export const BIG_CAMPAIGNS = ['documentary', 'big_game_ad', 'stadium'];
export const bigCampaigns = (s) => CHANNELS.filter((c) => BIG_CAMPAIGNS.includes(c.id) && (!c.era || eraAtLeast(s, c.era)));
// Whether a product has anything to promote it with by hand.
export const canPromote = (s) => !audienceOn() || bigCampaigns(s).length > 0;
