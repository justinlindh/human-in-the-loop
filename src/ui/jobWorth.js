// What a job does, how many it has and needs, and what one more person would bring. The numbers are sim's
// (jobWorth); this words and draws them.
import { jobWorth } from '../sim/index.js';
import { h } from './dom.js';

export const WORTH_JOBS = ['sales', 'marketing', 'support', 'maintenance', 'oversight', 'security'];

const DOES = {
  sales: 'Customers arrive sooner',
  marketing: 'Brings customers and hype',
  support: 'Keeps customers from leaving',
  maintenance: 'Keeps products working',
  oversight: 'Catches mistakes',
  security: 'Holds off attacks',
};
export const jobDoes = (type) => DOES[type] ?? '';

const cache = new WeakMap();
// Each job is worked out when asked for and kept until the week or the team changes, or the player does
// something: a campaign, an audit or a policy moves the answers with the clock stopped.
let actions = 0;
export const worthChanged = () => { actions++; };
const keyOf = (s) => [actions, s.week, s.products?.length, s.projects?.length, ...Object.values(s.automation ?? {}).map((a) => a.level),
  ...s.staff.map((p) => `${p.id}${p.assignment?.type}${p.assignment?.targetId ?? ''}${p.mood}`)].join();

// null for any other job, and where there is no work of that kind yet.
export function worthOf(s, type) {
  if (!DOES[type]) return null;
  const key = keyOf(s);
  let entry = cache.get(s);
  if (entry?.key !== key) {
    entry = { key, jobs: new Map() };
    cache.set(s, entry);
  }
  // A mock game (?mock=) keeps no pets list.
  if (!entry.jobs.has(type)) entry.jobs.set(type, jobWorth({ pets: [], ...s }, type));
  return entry.jobs.get(type);
}

const amount = (v) => (v >= 10 ? Math.round(v) : v);
const GAIN = {
  customers: (v) => `+${amount(v)} customers a week`,
  hype: (v) => `+${amount(v)} hype a week`,
  pct: (v) => `+${amount(v)}% covered`,
  points: (v) => `+${amount(v)} security`,
};

// The count, and what to make of it.
function words(w) {
  if (w.enough) return { count: w.have ? `${w.have} on it` : 'Covered', tail: w.type === 'security' ? 'Enough' : "More won't help" };
  const count = w.need ? `${w.have} of ${w.need}` : `${w.have} on it`;
  if (w.gain) return { count, tail: `1 more: ${GAIN[w.gain.unit](w.gain.value)}` };
  return { count, tail: w.need ? '' : 'Not enough' };
}

// Beside one particular person, `brief` leaves out the figure for whoever would be best.
export function worthText(w, { brief = false } = {}) {
  if (!w) return '';
  const { count, tail } = words(w);
  return tail && (w.enough || !brief) ? `${count} · ${tail}` : count;
}

// One mark for each person up to this many; a bar beyond it.
const PIPS = 8;

const pips = (n, on) => Array.from({ length: n }, (_, i) => h(`i.jw-pip${i < on ? '.on' : ''}`));

// A person for each one needed, filled for those on it. Where nobody can say how many are needed there is no
// target to draw: those on it and a plus, or nothing once the count says it better. Enough is a tick.
function marks(w) {
  if (w.enough) return h('span.jw-tick', { text: '✓' });
  if (w.need == null) return w.have < PIPS ? h('span.jw-pips', null, ...pips(w.have, w.have), h('i.jw-plus', { text: '+' })) : null;
  if (w.need > PIPS) {
    const fill = h('i');
    fill.style.width = `${Math.round((100 * w.have) / w.need)}%`;
    return h('span.jw-bar', null, fill);
  }
  return h('span.jw-pips', null, ...pips(w.need, w.have));
}

// The line: marks, the count, and what one more would bring. null when there is nothing to say.
export function worthLine(w, { brief = false } = {}) {
  if (!w) return null;
  const { count, tail } = words(w);
  return h(`span.jw${w.enough ? '.full' : ''}`, { dataset: { job: w.type } }, marks(w), h('span.jw-count', { text: count }),
    tail && (w.enough || !brief) ? h('span.jw-tail', { text: tail }) : null);
}
