// odd3336.mjs <seeds> <shard> <shards>: one JSON line per game on the three questions of #3336.
import { runBot } from '../../src/sim/bots.js';
import { productCauses, probeCosts } from '../../src/sim/causes.js';
const [seeds, shard, shards] = process.argv.slice(2).map(Number);
const STARTS = ['preinternet', 'dotcom', 'web2', 'classic', 'chatgbt', 'agents', 'consolidation', 'plateau'];
const BOTS = ['balanced', 'sensible', 'follower', 'trusting', 'recklessHumans'];
const total = (x) => Object.values(x).reduce((a, b) => a + b, 0);
for (let seed = 1; seed <= seeds; seed++) {
  if (seed % shards !== shard) continue;
  for (const start of STARTS) for (const bot of BOTS) {
    let first = null, from = null;
    const ups = [], costs = [];
    runBot(bot, seed, null, { founding: { startEra: start }, stopWhen: (s) => s.week - from >= 208, onWeek: (s, events) => {
      from ??= s.week;
      for (const e of events) if (e.type === 'launch') {
        const p = s.products.find((x) => x.id === e.productId);
        if (!p) continue;
        if (p.version === 1 && !first) first = { score: p.score, r: p.reviews.map((r) => r.score), base: p.reviewBase, size: p.size, fixed: p.userTest?.fixed ?? null, wk: s.week, stage: s.officeStage, parts: p.scoreParts };
        if (p.version > 1 && p.release?.before) {
          const { before: b, stats: n } = p.release, k = Object.keys(n);
          ups.push([p.version, +(total(n) / total(b.stats)).toFixed(3), k.filter((x) => Math.round(n[x]) < Math.round(b.stats[x])).length, b.score, p.score]);
        }
      }
      if (s.week % 4) return;
      for (const p of s.products) {
        if (p.killed || p.boxed || !(p.mrr > 0)) continue;
        const top = productCauses(s, p.id).find((c) => c.cost?.kind === 'upTo');
        if (!top) continue;
        const { year, steady, target } = probeCosts(s, p);
        costs.push([s.week, s.week - p.launchedWeek, top.key, top.cost.amount, Math.round(p.mrr), Math.round(steady), Math.round((year.get(top.key) ?? 0) * 52 / 12), Math.round(p.customers), Math.round(target), p.score, p.category]);
      }
    } });
    console.log(JSON.stringify({ seed, start, bot, first, ups, costs }));
  }
}
