// Who a product is for, as the player sees it. The sim says what each audience asks and what its campaign
// costs; this only puts words and pictures to them.
import { h, fmtMoney, setText, setWidth, toggleClass } from './dom.js';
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

const state = (met) => (met === null || met === undefined ? 'open' : met ? 'yes' : 'no');
const SAID = { open: 'not known yet', yes: 'met', no: 'not met' };

function setAsk(row, met) {
  const now = state(met);
  if (row.el.dataset.met === now) return;
  row.el.dataset.met = now;
  row.mark.replaceChildren(now === 'open' ? document.createTextNode('?') : icon(now === 'yes' ? 'check' : 'cross', { size: 12 }));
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

export const askList = (asks, angle) => h('span.asks', null, ...asks.map((a) => askRow(askLabel(a, angle), a.met)));

// What became of the campaign at the last release, from the product's saved fit.
export function campaignLine(fit) {
  if (!fit?.name) return '';
  if (fit.campaign === 'noCash') return `${fit.name} didn\u2019t run: it costs ${fmtMoney(fit.cost)} and the cash wasn\u2019t there.`;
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
    fit.name ? h('div.small.fitcampaign', { text: campaignLine(fit) }) : null);
}

// On a project being built: who it is for, the two asks already settled, and the third filling up.
// Returns the element and `set(fit)`, which only moves what changed.
export function fitProgress(id, fit, angle) {
  const [kind, approach, strength] = fit.asks;
  const rows = [kind, approach].map((a) => askRow(askLabel(a, angle), a.met));
  const third = askRow(statName(strength.stat), strength.met);
  const fill = h('i');
  const mark = h('b');
  const figure = h('span.num');
  const el = h('div.fitcard.fitbuild', { dataset: { audience: id } },
    h('div.fitline', null, audienceArt(id, 28), h('b', { text: `For ${AUDIENCE_WORDS[id].name}` }), h('span.asks', null, ...rows)),
    h('div.fitthird', null, third, h('div.fittrack', null, fill, mark), figure));
  const thirdRow = { el: third, mark: third.querySelector('.askmark'), said: third.querySelector('.sr-only') };
  function set(next) {
    const a = next.asks[2];
    // The mark stands mid-track, so there is room to see how far past the need the work has gone.
    const full = a.need * 2;
    mark.style.left = `${(a.need / full) * 100}%`;
    setWidth(fill, Math.min(1, (a.have ?? 0) / full));
    setText(figure, a.have === null ? `needs ${a.need}%` : `${a.have}% of ${a.need}%`);
    // Short of the need is still being built, not a miss.
    setAsk(thirdRow, a.met ? true : null);
    toggleClass(el, 'met', !!a.met);
  }
  set(fit);
  return { el, set };
}

// The campaigns still bought by hand.
export const BIG_CAMPAIGNS = ['documentary', 'big_game_ad', 'stadium'];
export const bigCampaigns = (s) => CHANNELS.filter((c) => BIG_CAMPAIGNS.includes(c.id) && (!c.era || eraAtLeast(s, c.era)));
// Whether a product has anything to promote it with by hand.
export const canPromote = (s) => !audienceOn() || bigCampaigns(s).length > 0;
