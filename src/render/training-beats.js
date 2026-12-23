// How big a scene someone coming back from training gets, and when everything in it happens.
// training.js stages it.

export const FULL_GAP_S = 300;     // an ordinary return plays in full only this long (of play) after the last staged scene
// line: how long the last line stays.
const LONG = { card: 1.0, hush: 1.75, first: 3.55, step: 0.95, last: 1.35, line: 1.1 };
const QUICK = { card: 0.5, hush: 0.8, first: 1.7, step: 0.55, last: 0.75, line: 0.9 };
const COUNT_S = 0.7;               // a number's slowest climb
const KNOCK_S = 0.52;              // each number has its own sound: any closer and one drops out on Low
const MAX_S = 10;

const rise = (e) => e.stats.reduce((n, s) => n + s.to - s.from, 0);
const rank = (e) => (e.breakthrough ? 4 : e.legend ? 3 : e.promoted === 'senior' ? 2 : 1) * 1000 + rise(e);

// Who the scene is about when several come back in one week, who is named beside them, and how many
// are left over. desk: the same for whoever finished a workshop, which nobody leaves the office for.
export function pickLead(landed, { desk = false } = {}) {
  const back = landed.filter((e) => (e.program === 'workshop') === desk).sort((a, b) => rank(b) - rank(a));
  return back.length ? { lead: back[0], others: back.slice(1, 3), more: Math.max(0, back.length - 3) } : null;
}

// A breakthrough or a legend is worth waiting for, at any speed.
export const mustSee = (e) => !!e.breakthrough || !!e.legend;

// 'full' (the camera moves in and the clock stops), 'medium' (a small reveal beside them while play
// goes on) or 'wait' (it will play in full, once whatever is in the way is gone).
//   sinceStaged  seconds of play since the last staged scene
//   camera       whether the camera is free to move in now
//   films        whether it ever moves in: the player can turn that off, and then there is nothing to wait for
//   firstSenior  this landing made the company's first senior
export function sceneSize(e, { sinceStaged = Infinity, speed = 1, camera = true, films = true, firstSenior = false }) {
  if (mustSee(e)) return camera ? 'full' : films ? 'wait' : 'medium';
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
