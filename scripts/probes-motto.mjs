// probes-motto.mjs <seeds>: how many motto jokes and other ordinary threads the Yak pacer shows, by way of posting them
// (balanced and follower, 1000 weeks, at 1x and 2x). YAK_FOLLOW=1 lets replies follow their shown post without the quiet gap.
import { spawn } from 'node:child_process';
const seeds = +process.argv[2], WAYS = { important: ['important', '0,0'], ordinary: ['ordinary', '0,0'], 'week later': ['ordinary', '1,0'], 'spaced 3': ['ordinary', '0,3'], 'later, spaced 3': ['ordinary', '1,3'], 'later, spaced 4': ['ordinary', '1,4'], 'quiet week, spaced 3': ['ordinary', '1,3', '1'], 'quiet week, spaced 4': ['ordinary', '1,4', '1'], 'quiet week': ['ordinary', '1,0', '1'] };
for (const k of Object.keys(WAYS)) if (process.env.YAK_FOLLOW && !['important', 'ordinary', 'week later', 'quiet week'].includes(k)) delete WAYS[k];
const jobs = [];
for (const speed of [1, 2]) for (const [way, [V, T, QUIET]] of Object.entries(WAYS)) for (const bot of ['balanced', 'follower']) for (let seed = 1; seed <= seeds; seed++) jobs.push({ speed, way, V, T, QUIET, bot, seed });
const out = {};
const run = (j) => new Promise((ok) => {
  const c = spawn('node', ['scripts/pace.js', '--seed', j.seed, '--bot', j.bot, '--weeks', '1000', '--speed', j.speed, '--json'], { env: { ...process.env, MOTTO_V: j.V, MOTTO_T: j.T, ...(j.QUIET ? { MOTTO_QUIET: '1' } : {}) }, stdio: ['ignore', 'ignore', 'pipe'] });
  let e = ''; c.stderr.on('data', (d) => { e += d; });
  c.on('close', () => {
    const rows = e.split('\n').filter((l) => l.startsWith('MOTTO ')).map((l) => JSON.parse(l.slice(6)));
    const shown = new Map(rows.filter((r) => r[0] === 'out').map((r) => [r[1], r[2]]));
    const o = out[`${j.speed}x ${j.way}`] ??= { jokes: 0, first: 0, whole: 0, waits: [], roots: 0, rootsShown: 0, whole2: 0 };
    const threads = new Map();
    for (const [, id, , , to, imp] of rows.filter((r) => r[0] === 'in')) { if (!to) threads.set(id, { id, imp, replies: [] }); else threads.get(to)?.replies.push(id); }
    for (const t of threads.values()) {
      const all = shown.has(t.id) && t.replies.every((r) => shown.has(r));
      if (t.id.startsWith('motto-')) { o.jokes++; if (shown.has(t.id)) o.first++; if (all) { o.whole++; o.waits.push(shown.get(t.replies.at(-1)) - shown.get(t.id)); } }
      else if (!t.imp && t.replies.length) { o.roots++; if (shown.has(t.id)) o.rootsShown++; if (all) o.whole2++; }
    }
    ok();
  });
});
await Promise.all(Array.from({ length: 10 }, async () => { while (jobs.length) await run(jobs.shift()); }));
for (const [k, o] of Object.entries(out)) { const w = o.waits.sort((a, b) => a - b); console.log(k.padEnd(26), `jokes ${o.jokes}, first line shown ${Math.round(100 * o.first / o.jokes)}%, whole joke ${Math.round(100 * o.whole / o.jokes)}%, last line after ${w[w.length >> 1]?.toFixed(0)} s | other ordinary threads ${o.roots}, first shown ${Math.round(100 * o.rootsShown / o.roots)}%, whole ${Math.round(100 * o.whole2 / o.roots)}%`); }
