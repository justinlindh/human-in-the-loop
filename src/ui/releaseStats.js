// What a launch or an update left the product with: its four stats in points, and for an update what each and
// the score were just before. It reads `product.release`, the record of the day, so it says the same later.
import './styles/73-release.css';
import { h } from './dom.js';
import { icon } from './icons.js';
import { STATS } from './stats.js';

const HELP = {
  features: 'What it can do.',
  polish: 'How nice it is to use. Everyday people ask for this.',
  reliability: 'How rarely it breaks. A new product with more of it starts healthier, and companies ask for this.',
  novelty: 'How fresh a new product feels. Fans ask for this.',
};
const EVERY = 'Every point counts the same for the reviews. With too little Features, Polish or Reliability, the score drops.';
// A change under this share of what was there is shown, and does not stand out.
const SMALL = 0.05;

const signed = (n) => (n > 0 ? `+${n}` : String(n));

// One entry a stat: its points, those before an update (null without), the change, whether it counts, and
// whether it is the biggest of the four. Points are rounded first, so the sum on the screen is right.
export function statChanges(release) {
  const rows = STATS.map((stat) => {
    const now = Math.round(release.stats?.[stat.id] ?? 0);
    const was = release.before?.stats ? Math.round(release.before.stats[stat.id] ?? 0) : null;
    const diff = was === null ? 0 : now - was;
    const way = !diff || Math.abs(diff) < was * SMALL ? null : diff > 0 ? 'up' : 'down';
    return { stat, now, was, diff, way, biggest: false };
  });
  const top = rows.reduce((a, b) => (Math.abs(b.diff) > Math.abs(a.diff) ? b : a));
  if (top.way) top.biggest = true;
  return rows;
}

// "6.9 → 7.4", or the score alone for a launch.
export const releaseScore = (release) => (release.before
  ? `${release.before.score.toFixed(1)} \u2192 ${release.score.toFixed(1)}` : release.score.toFixed(1));

// The biggest rise and the biggest drop, as the note says them: ["Polish +40", "Reliability -51"].
export function movers(release) {
  const rows = statChanges(release).filter((r) => r.way);
  const pick = (way) => rows.filter((r) => r.way === way).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0];
  return ['up', 'down'].map(pick).filter(Boolean).map((r) => ({ way: r.way, text: `${r.stat.product} ${signed(r.diff)}` }));
}

// The rows of a product's last release, under the score's change for an update. Null before it has one.
export function releaseBlock(product, s, { head = true } = {}) {
  const release = product.release;
  if (!release) return null;
  return h('div.relblock', null,
    head && release.before ? h('div.relscore', null, h('b', { text: `v${release.version}: ${releaseScore(release)}` }),
      product.scoreReason ? h('span.small', { text: product.scoreReason.text }) : null) : null,
    statRows(release, { plateau: s?.era?.id === 'plateau' }));
}

// The four rows. A press on one says what the stat is good for. `asked` is the stat the product's audience
// asks for and `art` its small picture, which stands on that row. `plateau` adds what polish does by then.
export function statRows(release, { asked = null, art = null, plateau = false } = {}) {
  const rows = statChanges(release);
  const longest = Math.max(1, ...rows.map((r) => Math.max(r.now, r.was ?? 0)));
  const help = h('div.relhelp.small', { hidden: true });
  let open = null;
  const press = (id) => {
    open = open === id ? null : id;
    help.hidden = !open;
    if (open) help.textContent = `${HELP[id]}${id === 'polish' && plateau ? ' It sells more now.' : ''} ${EVERY}`;
  };
  return h(`div.relstats${release.before ? '.changed' : ''}`, null,
    ...rows.map(({ stat, now, was, diff, way, biggest }) => h(`button.relrow${biggest ? '.biggest' : ''}`,
      { type: 'button', dataset: { stat: stat.id }, onclick: () => press(stat.id) },
      icon(stat.icon, { size: 16 }),
      h('span.relname', null, stat.product, stat.id === asked ? art : null),
      h('span.relbar', null, h('i', { style: { width: `${(now / longest) * 100}%`, background: stat.color } })),
      h('b.relpoints.num', { text: was === null ? String(now) : `${was} \u2192 ${now}` }),
      release.before ? h(`b.reldiff.num${way ? `.${way}` : ''}`, { text: way ? `${way === 'up' ? '\u25B2' : '\u25BC'} ${signed(diff)}` : '' }) : null)),
    help);
}
