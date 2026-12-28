import { B } from './balance.js';
import { chance, pick, sideRng } from './rng.js';
import { registerSystem } from './registry.js';
import { emitChat, reactionsFor } from './chat.js';
import { eraAtLeast, eraAllowsText } from './eras.js';
import { MOTTO_JOKES } from '../data/motto.js';
import { MODELS } from '../data/models.js';

// Now and then someone in Yak quotes the motto the player picked at founding (#3331). It is only talk: the dice, the
// reactions and the message ids are its own, so a company with a motto plays exactly like one without.

// The motto in quotation marks, as a line can hold it. Inside a sentence it loses the single full stop it may end with.
function quoted(motto, last) {
  const text = motto.replace(/"/g, "'");
  return `"${last ? text : text.replace(/([^.])\.$/, '$1')}"`;
}

// The company's motto on one line, or '' when it has none.
export const mottoOf = (state) => String(state.founding?.tagline ?? '').replace(/\s+/g, ' ').trim();

// A joke's line with its values in place. The motto is put in as it is, whatever characters it has.
export const mottoLine = (text, values, motto) => text.replace(/\{(\w+)\}/g, (all, key, at) =>
  (key === 'motto' ? quoted(motto, at + all.length === text.length) : String(values[key])));

// What this week offers a joke, by moment: the values its lines need, or null.
const launched = (ctx, fits) => {
  const p = ctx.state.products.find((x) => !x.killed && x.version === 1 && fits(x.score)
    && ctx.events.some((e) => e.type === 'launch' && e.productId === x.id));
  return p ? { product: p.name, score: p.score } : null;
};
const MOMENTS = {
  hire: ({ state }) => (state.staff.some((p) => isNew(state, p)) ? {} : null),
  goodLaunch: (ctx) => launched(ctx, (score) => score >= B.motto.goodScore),
  poorLaunch: (ctx) => launched(ctx, (score) => score < B.motto.poorScore),
  outage: ({ state }) => {
    const p = state.outage && state.outage.weeks <= 1 && state.products.find((x) => x.id === state.outage.productId);
    return p ? { product: p.name } : null;
  },
  copied: (ctx) => {
    const news = ctx.events.find((e) => e.type === 'toast' && /Sounds familiar/.test(e.text));
    return news ? { rival: news.text.split(' announces ')[0] } : null;
  },
  // Extending the HQ sets the flag too, but nobody packs a box for it.
  move: ({ state }) => (!state.office.expansion && state.week - state.flags.officeMovedWeek <= 1 ? {} : null),
  lowCash: ({ state }) => (state.cash < 0 || state.lowCashWeeks > 0 ? {} : null),
  model: ({ state }) => {
    const { level, model } = state.automation.engineering;
    return level > 0 && eraAtLeast(state, 'chatgbt') && MODELS[model] ? { model: MODELS[model].name } : null;
  },
  years: ({ state }) => (state.week >= B.motto.oldWeeks ? {} : null),
};
const isNew = (state, p) => !p.founder && state.week - p.hiredWeek <= 1;

// Who says each part, or null when someone is missing.
function cast(state, rng, joke) {
  const fits = { newHire: (p) => isNew(state, p), founder: (p) => p.founder };
  const out = {};
  // The part with a condition is filled first, so the other can't take the only person it fits.
  for (const part of joke.b ? ['b', 'a'] : ['a', 'b']) {
    const pool = state.staff.filter((p) => p.mood !== 'away' && !Object.values(out).includes(p) && (fits[joke[part]]?.(p) ?? true));
    if (!pool.length) return null;
    out[part] = pick(rng, pool);
  }
  return out;
}

export function mottoSystem(ctx) {
  const { state } = ctx;
  const motto = mottoOf(state);
  const { told = [], next = B.motto.fromWeek } = state.flags.motto ?? {};
  if (!motto || state.week < next || told.length === MOTTO_JOKES.length) return;
  const rng = sideRng(state.seed, 'motto', state.week);
  if (!chance(rng, B.motto.chance)) return;
  const ready = [];
  for (const joke of MOTTO_JOKES) {
    if (told.includes(joke.id)) continue;
    const values = MOMENTS[joke.on](ctx);
    if (values && joke.turns.every(([, text]) => eraAllowsText(state, text))) ready.push({ joke, values });
  }
  if (!ready.length) return;
  const { joke, values } = pick(rng, ready);
  const who = cast(state, rng, joke);
  if (!who) return;
  // Ordinary posts in #general: a joke never lights the unread badge, which anything in #wins or #incidents does.
  const channel = 'general';
  joke.turns.forEach(([part, text], i) => emitChat(ctx, {
    id: `motto-${joke.id}-${i}`, channel, person: who[part], text: mottoLine(text, values, motto), replyTo: i ? `motto-${joke.id}-0` : null, rare: !i,
    reactions: reactionsFor(state, rng, channel, null, undefined, { reply: !!i }),
  }));
  state.flags.motto = { told: [...told, joke.id], next: state.week + B.motto.gapWeeks };
}
registerSystem('motto', mottoSystem, 88.6);
