// How big a scene someone coming back from training gets, and when everything in it happens.
// training.js stages it.

export const FULL_GAP_S = 300;     // an ordinary return plays in full only this long (of play) after the last staged scene
// line: how long the last line stays.
const LONG = { card: 1.0, hush: 1.75, first: 3.55, step: 0.95, last: 1.35, line: 1.1 };
const QUICK = { card: 0.5, hush: 0.8, first: 1.7, step: 0.55, last: 0.75, line: 0.9 };
const COUNT_S = 0.7;               // a number's slowest climb
const KNOCK_S = 0.52;              // each number has its own sound: any closer and one drops out on Low
const MAX_S = 10;

export const CARD_GAP_S = 30;      // and gets a small card only this long after the last card closed

// How much there is to tell besides the numbers, 0 for nothing.
export const news = (e) => (e.breakthrough ? 5 : e.legend ? 4 : e.promoted === 'senior' ? 3 : e.idea ? 2 : e.promoted ? 1 : 0);
const rise = (e) => e.stats.reduce((n, s) => n + s.to - s.from, 0);
const rank = (e) => news(e) * 1000 + rise(e);

// A breakthrough or a legend is worth waiting for, at any speed.
export const mustSee = (e) => !!e.breakthrough || !!e.legend;

// Who the cards are about when several come back in one week, the biggest news first. Every
// breakthrough and legend has its own; the rest share the first, two of them named there and the
// others counted. desk: whoever finished a workshop instead, which nobody leaves the office for: they
// all share one.
export function pickLeads(landed, { desk = false } = {}) {
  const back = landed.filter((e) => (e.program === 'workshop') === desk).sort((a, b) => rank(b) - rank(a));
  const n = desk ? 1 : Math.max(1, back.filter(mustSee).length), rest = back.slice(n);
  return back.slice(0, n).map((lead, i) => (i ? { lead, others: [], more: 0 } : { lead, others: rest.slice(0, 2), more: Math.max(0, rest.length - 2) }));
}

// 'full' (the camera moves in and the clock stops), 'medium' (a small reveal beside them while play
// goes on) or 'wait' (it will play in full, once whatever is in the way is gone).
//   sinceStaged  seconds of play since the last staged scene
//   camera       whether the camera is free to move in now
//   films        whether it ever moves in: the player can turn that off, and then there is nothing to wait for
//   firstSenior  this landing made the company's first senior
//   must         a big training: worth waiting for, as a breakthrough is
export function sceneSize(e, { sinceStaged = Infinity, speed = 1, camera = true, films = true, firstSenior = false, must = false }) {
  if (must || mustSee(e)) return camera ? 'full' : films ? 'wait' : 'medium';
  if (!camera || speed >= 4) return 'medium';
  return e.first || firstSenior || sinceStaged >= FULL_GAP_S ? 'full' : 'medium';
}

// When each beat of a full scene falls, in seconds from its start. Nothing at all happens from `hush`
// to the first number. long: the first time for something, or a big one; otherwise it is quicker.
export function sceneBeats({ rows, long = true, extra = false, others = false }) {
  const k = long ? LONG : QUICK, n = Math.max(1, rows);
  const step = Math.max(KNOCK_S, Math.min(k.step, n > 2 ? (k.step * 2) / (n - 2) : k.step));   // more rows go by faster
  const stats = Array.from({ length: n }, (_, i) => k.first + step * i + (i === n - 1 && n > 1 ? k.last - k.step : 0));
  const after = stats[n - 1] + COUNT_S + 0.25;
  const beats = { card: k.card, hush: k.hush, stats };
  if (extra) beats.extra = after;
  if (others) beats.others = after + (extra ? 1.2 : 0);
  beats.means = after + (extra ? 1.2 : 0) + (others ? 0.4 : 0);
  beats.close = beats.means + k.line;
  beats.end = beats.close + 0.7;
  // Too much to show: everything after the first number goes by faster. The pause stays.
  const f = Math.min(1, (MAX_S - k.first) / (beats.end - k.first)), squeeze = (t) => k.first + (t - k.first) * f;
  beats.stats = stats.map(squeeze);
  for (const key of ['extra', 'others', 'means', 'close', 'end']) if (key in beats) beats[key] = squeeze(beats[key]);
  return beats;
}

// A medium one: everything moves at once.
export const MEDIUM = { open: 0, stats: 0.7, extra: 1.3, others: 1.45, means: 1.6, close: 3 };

// Several back from a big training at once, `n` of them: a held breath, then everybody has a turn to
// hold up what they brought back, and the caps go up together at the end. extras: how many of them have
// a breakthrough or an idea to tell, which come after everybody's numbers. line: long enough that all the
// numbers can be read together, 3 seconds from the last one.
const GROUP = { card: 0.9, hush: 1.35, first: 2.3, step: 1.3, crowd: 1.15, extra: 1.3, line: 1.96 };
export function groupBeats(n, extras = 0) {
  const { card, hush, first, line } = GROUP, step = n > 3 ? GROUP.crowd : GROUP.step;
  const turns = Array.from({ length: n }, (_, i) => first + step * i), after = first + step * n - 0.1;
  const means = after + GROUP.extra * extras;
  return { card, hush, turns, extras: Array.from({ length: extras }, (_, i) => after + GROUP.extra * i), means, close: means + line, end: means + line + 0.7 };
}
// The same from above, with the clock running.
export const GROUP_MEDIUM = { open: 0, stats: 0.8, extra: 1.7, means: 2.3, close: 4 };

// The order a group stands in, left to right, which is the order of their turns: the biggest news last.
export const inOrder = (landed) => [...landed].sort((a, b) => rank(a) - rank(b));
