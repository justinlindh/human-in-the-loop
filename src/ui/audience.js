// Who a product is for, as the player sees it. The sim says what each audience asks and what its campaign
// costs; this only puts words and pictures to them.
import { h, fmtMoney, setText, setWidth, setHidden, toggleClass } from './dom.js';
import { B, ANGLE, CHANNELS } from './content.js';
import { STAT } from './stats.js';
import { eraAtLeast } from '../sim/eras.js';
import { liveProducts } from '../sim/projects.js';
import { campaignBrandShare } from '../sim/index.js';
import { AUDIENCES, audienceFit, campaignWeek } from '../sim/audience.js';
import { AUDIENCE_DATA } from '../data/audiences.js';
import { productCauses } from '../sim/causes.js';
import { icon } from './icons.js';

export const audienceOn = () => !!B.audience?.enabled;

export const AUDIENCE_WORDS = {
  everybody: { name: 'Everybody', verbs: ['don\u2019t care', 'shrugs', 'likes it', 'loves it'], none: 'Everybody shrugs it off', brings: 'much hype, little brand' },
  fans: { name: 'Fans', verbs: ['don\u2019t care', 'shrug', 'like it', 'love it'], brings: 'some hype, some brand' },
  companies: { name: 'Companies', verbs: ['don\u2019t care', 'shrug', 'like it', 'love it'], brings: 'little hype, much brand' },
};

const KIND_WORDS = { everyday: 'Everyday app', first: 'Only one of its kind you sell', serious: 'App for work' };
const statName = (id) => STAT[id]?.product ?? id;

export const askLabel = (ask, angle) => (ask.key === 'kind' ? KIND_WORDS[ask.want] ?? ask.want
  : ask.key === 'approach' ? ANGLE[angle]?.name ?? 'Approach' : `${statName(ask.stat)} ${ask.need}%`);

export const verdictLine = (id, met) => {
  const w = AUDIENCE_WORDS[id];
  return `${met === 0 && w.none ? w.none : `${w.name} ${w.verbs[met]}`}: ${met} of 3`;
};

export const audienceArt = (id, size) => icon(`audience.${id}`, { size });

// The audiences whose ask a kind or an approach meets, by the sim's own rule.
const LIKED_ASK = { category: 0, angle: 1 };
export const likedBy = (s, key, value) => AUDIENCES.filter((id) => audienceFit(s, { [key]: value }, id).asks[LIKED_ASK[key]].met);

// Their small pictures on a kind or approach tile, with the picked audience's ringed.
export function markLiked(tile, ids, picked) {
  if (!ids.length) return;
  if (ids.length > 2) tile.classList.add('likedrow');
  tile.append(h('span.hud-liked', { 'aria-hidden': 'true' }, ...ids.map((id) => h(`span${id === picked ? '.mine' : ''}`, { dataset: { liked: id } }, audienceArt(id, 22)))));
  tile.setAttribute('aria-label', `${tile.getAttribute('aria-label')}, liked by ${ids.map((id) => AUDIENCE_WORDS[id].name).join(' and ')}`);
}

// What the pictures on the tiles stand for. Fans' rule is about the company and not the tile, so it is said here.
export const likedKey = (kinds) => h('div.hud-likedkey', null, ...AUDIENCES.map((id) => h('span', null, audienceArt(id, 20),
  `${AUDIENCE_WORDS[id].name}${kinds && id === 'fans' ? ': only one you sell' : ''}`)));

// A kind that is in nobody's list, so a cross against it is not a riddle; empty for one that is.
export const noListSaid = (category, name) => (Object.values(AUDIENCE_DATA).some((a) => a.categories?.includes(category))
  ? '' : `${name} is neither an everyday app nor one for work.`);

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

// A strength says its figure is the amount needed, beside what the product has once there is any work to count.
export const askSaid = (a, angle) => {
  if (a.key !== 'strength') return askLabel(a, angle);
  return a.have === null || a.have === undefined ? `${statName(a.stat)}, needs ${a.need}%` : strengthFigure(a);
};

export const askList = (asks, angle) => h('span.asks', null, ...asks.map((a) => askRow(askSaid(a, angle), a.met)));

const MAKERS = { polish: 'Designers add the most Polish', reliability: 'Engineers add the most Reliability', novelty: 'Designers and marketers add New ideas' };

const strengthFigure = (a) => `${statName(a.stat)} ${a.have}%, needs ${a.need}%`;
const isFirst = (a) => a.key === 'kind' && a.want === 'first';
// The other product on sale that stops this one being the first of its kind.
const rivalName = (s, product) => (s ? liveProducts(s).find((p) => p.category === product.category && p.id !== product.id)?.name : null) ?? null;

// Whether a missed ask can still change: one line for the one that can, however many were missed.
export function missLine(asks, rival = null, angle = null) {
  const missed = asks.filter((a) => a.met === false);
  const short = missed.find((a) => a.key === 'strength');
  if (short) return `More ${statName(short.stat).toLowerCase()} in the next update raises it.`;
  if (missed.some(isFirst)) return rival ? `Not the only one of its kind while you also sell ${rival}.` : 'The next update counts it as the only one of its kind you sell.';
  // Named, since the line stands under the whole list.
  return missed.length ? `${missed.map((a) => askLabel(a, angle)).join(' and ')} can\u2019t change.` : '';
}

// How an update went down, for the card that says it shipped: two lines and whether anything changed. `prev` is
// the product's fit from before the update, or null when nobody had counted it.
export function toldLines(s, product, prev) {
  const fit = audienceOn() ? product?.audienceFit : null;
  if (!fit || !AUDIENCE_WORDS[product.audience]) return null;
  const was = prev?.met ?? fit.met;
  const won = fit.asks.find((x, i) => x.met && prev && !prev.asks[i].met);
  const lost = fit.asks.find((x, i) => !x.met && prev?.asks[i].met);
  // One ask won and another lost leaves the count as it was, and is still news.
  const changed = was !== fit.met || !!(won && lost);
  const said = verdictLine(product.audience, fit.met);
  const verdict = was === fit.met ? said : `${said.replace(':', ' now:')}, was ${was}`;
  const rival = rivalName(s, product);
  const short = (a) => (a.key === 'strength' ? statName(a.stat) : isFirst(a) ? 'only one of its kind' : askLabel(a, product.angle));
  let why;
  if (won && lost) why = `Won ${short(won)}, lost ${short(lost)}`;
  else if (fit.met > was) {
    const a = won;
    why = a?.key === 'strength' ? `${statName(a.stat)} made it: ${a.have}%, needs ${a.need}%`
      : a && isFirst(a) ? 'Only one of its kind you sell now' : a ? `${askLabel(a, product.angle)} now` : '';
  } else if (fit.met < was) {
    const a = lost;
    why = a?.key === 'strength' ? `${statName(a.stat)} fell to ${a.have}%, needs ${a.need}%`
      : a && isFirst(a) && rival ? `You also sell ${rival} now` : a ? `Lost: ${askLabel(a, product.angle)}` : '';
  } else {
    const missed = fit.asks.filter((a) => a.met === false);
    const a = missed.find((x) => x.key === 'strength') ?? missed[0];
    why = a?.key === 'strength' ? `Still short: ${strengthFigure(a)}`
      : a && isFirst(a) ? `Still short: ${askLabel(a, product.angle)}`
      : a ? `${askLabel(a, product.angle)} can\u2019t change`
      : fit.name && fit.campaign === 'update' ? `${fit.name} runs again, free` : '';
  }
  return { lines: [verdict, why], changed };
}

// The causes on a product's page that are about its own state, so about what holds its campaign back.
const HEALTH_CAUSES = new Set(['outage', 'bugs', 'upkeep', 'migration']);

// Why the launch campaign of a product in poor health is not building the company's name, with the biggest
// problem as the product's page names it; empty while it does.
export function brandHeld(s, product) {
  const share = s ? campaignBrandShare(s, product) : null;
  if (share === null || share >= 1) return '';
  const name = product.audienceFit?.name ?? 'The launch campaign';
  const worst = productCauses(s, product.id).find((c) => HEALTH_CAUSES.has(c.key));
  const why = worst ? `Biggest problem: ${worst.label}.` : 'Too many problems.';
  return share <= 0 ? `${name} isn\u2019t building your name. ${why}`
    : `${name} builds your name at only ${Math.min(99, Math.max(1, Math.round(share * 100)))}%. ${why}`;
}

// Why a campaign brings less than it could: its share of the most a fit can give, from how many asks are met. One
// that is running and bringing nothing has no share to name: its hype is over and poor health holds its brand back.
function shareWords(met, running, nothing) {
  if (nothing) return ` ${met} of 3 asks met, but poor health stops it bringing anything.`;
  const share = B.audience.campaign[met] / B.audience.campaign.at(-1);
  if (!Number.isFinite(share)) return '';
  const brings = running ? 'brings' : 'brought';
  if (share >= 1) return ` All 3 asks met, so it ${brings} all it can.`;
  return ` ${met} of 3 asks met, so it ${brings} ${Math.round(share * 100)}% of what it could.`;
}

// What a running campaign has added so far; nothing until a week has counted.
function soFarWords(brought) {
  const said = [['hype', brought?.hype], ['brand', brought?.brand]].map(([name, n]) => [name, Math.round(n ?? 0)])
    .filter(([, n]) => n > 0).map(([name, n]) => `+${n} ${name}`);
  return said.length ? ` So far ${said.join(', ')}.` : '';
}

// Whether the campaign this product's last release started is still running.
export const campaignOn = (s, product) => !!s?.campaigns?.some((c) => c.audience && c.productId === product.id);

// What that campaign is bringing this week, or false once it is over. Its hype stops long before it does, and a
// product in poor health gets no brand from it.
export function campaignNow(s, product) {
  const c = s?.campaigns?.find((x) => x.audience && x.productId === product.id);
  if (!c) return false;
  const week = campaignWeek(c, product);
  return { hype: week.hype > 0, brand: week.brand > 0 };
}

// A name this high has so little room left that a campaign's brand rounds to nothing.
const BRAND_FULL = 90;

// What a finished campaign added. Without the room for more brand, that is said instead of "no brand".
function broughtWords(brought, brandNow) {
  if (brought?.brand === undefined) return '';
  const brand = Math.round(brought.brand);
  const hype = Math.round(brought.hype ?? 0);
  if (brand > 0) return ` It brought ${hype > 0 ? `+${hype} hype, ` : ''}+${brand} brand.`;
  if (brandNow >= BRAND_FULL) return hype > 0 ? ` It brought +${hype} hype. Your brand was already full.` : ' Your brand was already full.';
  return hype > 0 ? ` It brought +${hype} hype and no brand.` : ' It brought no brand.';
}

// What became of the campaign at the last release, from the product's saved fit and whether it still runs.
export function campaignLine(fit, running = true, brandNow = 0) {
  if (!fit?.name) return '';
  if (fit.campaign === 'noCash') return adsMissedLine(fit.name, fit.cost);
  if (fit.campaign === 'update') return running ? `${fit.name} runs again, smaller and free.` : `${fit.name} ran again after the update, smaller and free.`;
  const now = running === true ? { hype: true, brand: true } : running;
  const bringing = [now && now.hype && 'hype (sign-ups)', now && now.brand && 'brand (your name)'].filter(Boolean);
  const did = !running ? 'ran at launch' : bringing.length ? `is bringing ${bringing.join(' and ')}` : 'is still running';
  const figures = running ? soFarWords(fit.brought) : broughtWords(fit.brought, brandNow);
  return `${fit.name} ${did}${fit.cost > 0 ? `. Paid ${fmtMoney(fit.cost)}` : ', free'}.${shareWords(fit.met, running, !!running && !bringing.length)}${figures}`;
}

// The card for a released product: how its people took it, the three asks, and the campaign. Null while
// nobody has counted its fit.
export function fitCard(product, s) {
  const fit = audienceOn() ? product.audienceFit : null;
  if (!fit || !AUDIENCE_WORDS[product.audience]) return null;
  const next = missLine(fit.asks, rivalName(s, product), product.angle);
  const held = brandHeld(s, product);
  return h('div.fitcard', { dataset: { audience: product.audience } },
    h('div.fitline', null, audienceArt(product.audience, 48), h('div.fitwords', null,
      h('b.fitverdict', { text: verdictLine(product.audience, fit.met) }),
      askList(fit.asks, product.angle))),
    next ? h('div.small.fitnext', { text: next }) : null,
    fit.name ? h(`div.small.fitcampaign${fit.campaign === 'noCash' ? '.bad-t' : ''}`, { text: campaignLine(fit, campaignNow(s, product), s?.brand) }) : null,
    held ? h('div.small.bad-t.fitheld', { text: held }) : null);
}

// A new product's agreed campaign that the cash didn't cover at launch, and one that today's cash wouldn't.
export const adsMissedLine = (name, price) => `${name} (${fmtMoney(price)}) didn\u2019t run: not enough cash. Nothing charged.`;
export const adsPoorLine = (name, price) => `${name} at launch, ${fmtMoney(price)}: not enough cash today.`;

// On a project being built: who it is for, the two asks already settled, and the third filling up.
// Returns the element and `set(fit, ads)`, which only moves what changed. `ads` is what its launch will run:
// { name, price, cash } for a new product's agreed price, { free: name } for an update's campaign.
export function fitProgress(id, fit, angle) {
  const [kind, approach, strength] = fit.asks;
  const rows = [kind, approach].map((a) => askRow(askLabel(a, angle), a.met));
  const third = askRow(`${statName(strength.stat)} share`, strength.met);
  const fill = h('i');
  const mark = h('b');
  const figure = h('span.num');
  const adLine = h('div.small.fitads', { hidden: true });
  const makers = h('div.small.fitnext', { text: `${MAKERS[strength.stat]}.` });
  const el = h('div.fitcard.fitbuild', { dataset: { audience: id } },
    h('div.fitline', null, audienceArt(id, 28), h('b', { text: `For ${AUDIENCE_WORDS[id].name}` }), h('span.asks', null, ...rows)),
    h('div.fitthird', null, third, h('div.fittrack', null, fill, mark), figure),
    makers, adLine);
  const thirdRow = { el: third, mark: third.querySelector('.askmark'), said: third.querySelector('.sr-only') };
  function set(next, { name = null, price = null, cash = 0, free = null } = {}) {
    const poor = price !== null && cash < price;
    setText(adLine, free ? `${free} runs again when it ships, smaller and free.`
      : price === null ? '' : poor ? adsPoorLine(name, price) : `${name} at launch: ${fmtMoney(price)}`);
    toggleClass(adLine, 'bad-t', poor);
    setHidden(adLine, !free && price === null);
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
  const met = fit.asks.filter((x) => x.met).length;
  const name = statName(a.stat);
  const third = a.met ? `${name} met` : a.have === null ? `needs ${name} ${a.need}%` : `${name} ${a.have}%, needs ${a.need}%`;
  return `For ${AUDIENCE_WORDS[id].name}: ${met} of 3, ${third}`;
}

// The campaigns still bought by hand.
export const BIG_CAMPAIGNS = ['documentary', 'big_game_ad', 'stadium'];
export const bigCampaigns = (s) => CHANNELS.filter((c) => BIG_CAMPAIGNS.includes(c.id) && (!c.era || eraAtLeast(s, c.era)));
// Whether a product has anything to promote it with by hand.
export const canPromote = (s) => !audienceOn() || bigCampaigns(s).length > 0;
