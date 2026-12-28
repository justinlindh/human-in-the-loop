// Measurements for issue #3192 with B.pace on, split over shards. Each shard prints JSON lines starting with @@.
//   node tests/sim/probes-pace.mjs runway <seeds> <shard> <shards>    how often a 1990 company and a dot-com founding reach Web 2.0
//   node tests/sim/probes-pace.mjs asks <seeds> <shard> <shards>      interruptions a minute at 1x, as interruptions.full.test.js counts them
//   node tests/sim/probes-pace.mjs limits <seeds> <shard> <shards>    what balance.test.js judges, for its five bots
//   node tests/sim/probes-pace.mjs sum < output                      adds up the shards
import { readFileSync } from 'node:fs';
import { B } from '../../src/sim/balance.js';

const [mode, seeds, shard, shards] = process.argv.slice(2);
B.pace.enabled = true;
const mine = Array.from({ length: Number(seeds) || 0 }, (_, i) => i + 1).filter((seed) => seed % Number(shards) === Number(shard));

if (mode === 'runway') {
  const { runBot } = await import('../../src/sim/bots.js');
  for (const bot of ['balanced', 'sensible']) {
    const rows = mine.map((seed) => {
      const reach = (startEra, weeks) => {
        let low = Infinity;
        const run = runBot(bot, seed, weeks, { founding: { startEra }, onWeek: (s) => { if (s.era.id === 'dotcom') low = Math.min(low, s.cash); } });
        return { ok: !!run.eras.web2 && !run.state.gameOver, low: Math.round(low), pension: run.state.flags.dotcom?.pension ?? null };
      };
      return { seed, long: reach('preinternet', B.preinternet.weeks + B.dotcom.weeks + 1), short: reach('dotcom', B.dotcom.weeks + 1) };
    });
    console.log(`@@${JSON.stringify({ mode, bot, rows })}`);
  }
} else if (mode === 'asks') {
  const { simulatePacing } = await import('../../scripts/pace.js');
  for (const startEra of ['classic', 'preinternet']) {
    const rows = mine.map((seed) => {
      const { interruptions, runningMinutes, byKind } = simulatePacing({ startEra, speed: 1, seed, bot: 'sensible', weeks: 3000 }).metrics.asks;
      return { seed, interruptions, minutes: runningMinutes, byKind };
    });
    console.log(`@@${JSON.stringify({ mode, startEra, rows })}`);
  }
} else if (mode === 'limits') {
  const { runBot } = await import('../../src/sim/bots.js');
  for (const bot of ['automateAll', 'allHumans', 'balanced', 'sensible', 'recklessHumans']) {
    const rows = mine.map((seed) => {
      const r = runBot(bot, seed);
      return {
        seed, exited: r.exited, won: r.won, weeks: r.weeks, score: r.score, resignations: r.resignations, lostAfterAgents: r.lostAfterAgents,
        stage: r.maxStage, launch: r.firstLaunch, cash: r.eras.chatgbt?.cash ?? null, staff: r.eras.chatgbt?.staff ?? null, floor: r.stageWeeks[1] ?? null, hq: r.stageWeeks[2] ?? null,
      };
    });
    console.log(`@@${JSON.stringify({ mode, bot, rows })}`);
  }
} else if (mode === 'sum') {
  const groups = {};
  for (const line of readFileSync(0, 'utf8').split('\n')) {
    const at = line.indexOf('@@{');
    if (at < 0) continue;
    const part = JSON.parse(line.slice(at + 2));
    (groups[`${part.mode} ${part.bot ?? part.startEra}`] ??= []).push(...part.rows);
  }
  const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
  for (const [name, rows] of Object.entries(groups)) {
    if (new Set(rows.map((r) => r.seed)).size !== rows.length) throw new Error(`${name}: a seed came twice`);
    if (name.startsWith('runway')) {
      const share = (key) => 100 * rows.filter((r) => r[key].ok).length / rows.length;
      const diff = rows.map((r) => r.short.ok - r.long.ok);
      const mean = diff.reduce((a, b) => a + b, 0) / rows.length;
      const error = 100 * Math.sqrt(diff.reduce((a, b) => a + (b - mean) ** 2, 0) / (rows.length - 1) / rows.length);
      console.log(`${name}: ${rows.length} seeds, 1990 ${share('long').toFixed(1)}%, dot-com ${share('short').toFixed(1)}%, ${(100 * mean).toFixed(1)} points less (standard error ${error.toFixed(2)}); median lowest cash in the dot-com chapter $${median(rows.map((r) => r.long.low))}, median pension $${median(rows.map((r) => r.long.pension ?? 0))}`);
      const size = 200;
      const sets = Array.from({ length: Math.floor(rows.length / size) }, (_, i) => rows.filter((r) => r.seed > i * size && r.seed <= (i + 1) * size));
      if (sets.length) console.log(`  by ${size} seeds: ${sets.map((set) => (100 * set.reduce((a, r) => a + (r.short.ok - r.long.ok), 0) / set.length).toFixed(1)).join(', ')}`);
    } else if (name.startsWith('limits')) {
      const line = (list) => {
        const pct = (pred) => `${(100 * list.filter(pred).length / list.length).toFixed(1)}%`;
        const mid = (key) => { const xs = list.map((r) => r[key]).filter((x) => x !== null); return xs.length ? Math.round(median(xs)) : 'none'; };
        const exits = list.filter((r) => r.exited).map((r) => r.weeks);
        return `exits ${pct((r) => r.exited)}, earliest exit week ${exits.length ? Math.min(...exits) : 'none'}, past week 104 or won ${pct((r) => r.weeks > 104 || r.won)}, lost after agents ${pct((r) => r.lostAfterAgents)}, reaches HQ ${pct((r) => r.stage === 2)}, `
          + `launched ${pct((r) => r.launch !== null)}, score ${mid('score')}, resignations ${mid('resignations')} (10 or more ${pct((r) => r.resignations >= 10)}), ChatGBT reached ${pct((r) => r.cash !== null)} cash $${mid('cash')} staff ${mid('staff')}, floor week ${mid('floor')}, HQ week ${mid('hq')}`;
      };
      rows.sort((a, b) => a.seed - b.seed);
      console.log(`${name}, seeds 1 to 40: ${line(rows.slice(0, 40))}`);
      console.log(`${name}, ${rows.length} seeds: ${line(rows)}`);
    } else {
      const total = (key) => rows.reduce((a, r) => a + r[key], 0);
      const kinds = {};
      for (const r of rows) for (const [kind, n] of Object.entries(r.byKind)) kinds[kind] = (kinds[kind] ?? 0) + n;
      const top = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([kind, n]) => `${kind} ${(n / rows.length).toFixed(1)}`).join(', ');
      console.log(`${name}: ${rows.length} seeds, ${(total('interruptions') / total('minutes')).toFixed(3)} a minute at 1x; most often a game: ${top}`);
    }
  }
}
