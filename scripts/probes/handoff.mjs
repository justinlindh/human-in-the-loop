// How companies fare up to Web 2.0 from a 1990 and a dot-com founding, with launch campaigns on, off, or on in one
// chapter only. Usage: handoff.mjs <seeds> <shard> <shards> [bot] [first seed]. Prints one JSON line per game.
import { runBot } from '../../src/sim/bots.js';
import { B } from '../../src/sim/balance.js';
import { totalMrr } from '../../src/sim/products.js';
import { CHANNELS } from '../../src/data/channels.js';
import { liveProducts } from '../../src/sim/projects.js';

const [seeds, shard, shards, bot = 'balanced', first = '1'] = process.argv.slice(2);
const price = { cost: B.audience.cost, incomeWeeks: B.audience.incomeWeeks };
// before and after: whether campaigns are on in the pre-internet chapter and from the dot-com one. free: they cost nothing.
const VARIANTS = {
  on: { before: true, after: true }, off: { before: false, after: false },
  onlyBefore: { before: true, after: false }, onlyAfter: { before: false, after: true },
  free: { before: true, after: true, free: true },
};
const apply = (v, s) => { B.audience.enabled = s && s.era.id !== 'preinternet' ? v.after : v.before; };
const snap = (s) => {
  const live = liveProducts(s);
  return { cash: Math.round(s.cash), mrr: Math.round(totalMrr(s)), staff: s.staff.length, brand: +s.brand.toFixed(1), live: live.length,
    launches: s.stats.launches, health: live.length ? Math.round(live.reduce((a, p) => a + p.health, 0) / live.length) : null, stage: s.officeStage };
};

for (let seed = +first; seed < +first + +seeds; seed++) {
  if (seed % +shards !== +shard) continue;
  for (const start of ['preinternet', 'dotcom']) {
    for (const [name, v] of Object.entries(VARIANTS)) {
      if (start === 'dotcom' && name.startsWith('only')) continue;
      Object.assign(B.audience, v.free ? { cost: 0, incomeWeeks: 0 } : price);
      const from = start === 'preinternet' ? B.preinternet.weeks : 0;
      const marks = {};
      let low = Infinity;
      const seen = new Set();
      const spent = {};
      const run = runBot(bot, seed, from + B.dotcom.weeks + 1, {
        founding: { startEra: start },
        setup: (s) => { B.audience.enabled = start === 'dotcom' ? v.after : v.before; if (!from) marks[0] = snap(s); },
        onWeek: (s) => {
          apply(v, s);
          const week = s.week - from;
          for (const c of s.campaigns) {
            if (seen.has(c.id)) continue;
            seen.add(c.id);
            if (week < 0) continue;
            const id = c.audience ? 'own' : c.channel;
            const p = s.products.find((x) => x.id === c.productId);
            spent[id] = (spent[id] ?? 0) + (c.audience ? (p?.audienceFit?.campaign === 'ran' ? p.audienceFit.cost : 0) : CHANNELS[c.channel].cost);
          }
          if (week >= 0) low = Math.min(low, s.cash);
          if ([0, 52, 104, 156, 208].includes(week)) marks[week] = snap(s);
        },
      });
      console.log(JSON.stringify({ seed, start, name, alive: !!run.eras.web2 && !run.state.gameOver, reason: run.reason, week: run.weeks - from,
        low: Number.isFinite(low) ? Math.round(low) : null, marks, spent, noCash: run.state.products.filter((p) => p.audienceFit?.campaign === 'noCash').length }));
    }
  }
}
