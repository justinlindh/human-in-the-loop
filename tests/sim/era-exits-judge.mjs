// The limits of the era exit test (era-exits.full.test.js), and the judge of its games when several
// machines share them. Plain node, so a runner can judge without installing anything.
//   node tests/sim/era-exits-judge.mjs <file>...
// reads the lines the parts printed. Exit 0 every start and bot within its limits, 1 one is not, 2 the
// games are not all there exactly once, so nothing was judged.
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Exit rates fall off a cliff within a few hundredths of each start's exitMrrMult, so this pins every
// era start's exit rate (IPO or acquisition) near Classic's for the bots that aim to exit. The band is
// 15 points either side of Classic's rate for the same bot: more than four standard deviations of the
// difference between two 400-seed rates, and well inside the swing a step off the cliff causes.
// WIDER_BELOW and WIDER_ABOVE give a start and bot more room on that one side of Classic. Their real gap is
// close to the band, so with the band alone 400 seeds would pass or fail by chance: `sensible` on Dotcom and
// `balanced` on Plateau both exit less often than on Classic (#2572). A real gap wider than the band needs a
// lower exitMrrMult instead of more room here.
export const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
export const BOTS = ['balanced', 'sensible'];
export const STARTS = ['classic', 'preinternet', 'dotcom', 'web2', 'chatgbt', 'agents', 'consolidation', 'plateau'];
// The bands are in points and compared as whole games, so a gap of exactly the band passes.
const BAND = 15;
const WIDER_BELOW = { 'dotcom:sensible': 20, 'plateau:balanced': 20 };
const WIDER_ABOVE = {};
const gamesIn = (points) => (points * SEEDS.length) / 100;

export const CELLS = STARTS.flatMap((start) => BOTS.map((bot) => `${start}:${bot}`));
export const CHECKS = STARTS.slice(1).flatMap((start) => BOTS.map((bot) => [start, bot]));

// Part i of n (1 to n) plays every n-th seed of every start and bot.
export function partOf(value) {
  const [i, n] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(value) ?? []).slice(1).map(Number);
  if (!(i <= n && n <= SEEDS.length)) throw new Error(`ERA_EXITS_PART=${value} names no part: give i/n with i from 1 to n`);
  return { i, n, seeds: SEEDS.filter((_, k) => k % n === i - 1) };
}

export const partLine = ({ i, n }, cell, exits, games) => `era-exits: part ${i}/${n} ${cell} ${exits} exits in ${games} games`;

// The parts' lines added up: { exits } by cell, or { missing } saying what keeps them from being judged.
export function total(text) {
  const seen = new Map();
  const counts = new Set();
  const missing = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('era-exits: part ')) continue;
    const m = /^era-exits: part (\d+)\/(\d+) ([a-z0-9]+:[a-zA-Z]+) (\d+) exits in (\d+) games$/.exec(line.trimEnd());
    if (!m || !CELLS.includes(m[3])) { missing.push(`unreadable line: ${line}`); continue; }
    const [, i, n, cell, exits, games] = m;
    counts.add(Number(n));
    const key = `${i} ${cell}`;
    if (seen.has(key)) missing.push(`part ${i}/${n} reported ${cell} twice`);
    seen.set(key, { exits: Number(exits), games: Number(games) });
  }
  if (counts.size !== 1) return { missing: [...missing, counts.size ? `parts of different splits: ${[...counts].join(', ')}` : 'no part reported anything'] };
  const [n] = counts;
  const exits = Object.fromEntries(CELLS.map((c) => [c, 0]));
  for (let i = 1; i <= n; i++) {
    const want = partOf(`${i}/${n}`).seeds.length;
    const short = [];
    for (const cell of CELLS) {
      const got = seen.get(`${i} ${cell}`);
      if (!got) { short.push(cell); continue; }
      if (got.games !== want || got.exits > got.games) missing.push(`part ${i}/${n} ${cell}: ${got.exits} exits in ${got.games} games, where it plays ${want}`);
      exits[cell] += got.exits;
    }
    if (short.length === CELLS.length) missing.push(`part ${i}/${n} is missing`);
    else if (short.length) missing.push(`part ${i}/${n} is cut off: no ${short.join(', ')}`);
  }
  return missing.length ? { missing } : { exits };
}

// One start and bot against Classic: its label, and whether it is within its limits.
export function check(exits, start, bot) {
  const classic = exits[`classic:${bot}`];
  const here = exits[`${start}:${bot}`];
  const label = `${start} ${bot}: ${here} of ${SEEDS.length} games against Classic's ${classic}`;
  return { label, below: classic - here, above: here - classic, mayBeBelow: gamesIn(WIDER_BELOW[`${start}:${bot}`] ?? BAND), mayBeAbove: gamesIn(WIDER_ABOVE[`${start}:${bot}`] ?? BAND) };
}

function main(files) {
  const { exits, missing } = total(files.map((f) => readFileSync(f, 'utf8')).join('\n'));
  if (missing) {
    console.log(`era-exits: NOT JUDGED, the games are not all there:\n${missing.map((m) => `  ${m}`).join('\n')}`);
    return 2;
  }
  let code = 0;
  for (const [start, bot] of CHECKS) {
    const c = check(exits, start, bot);
    if (c.below <= c.mayBeBelow && c.above <= c.mayBeAbove) { console.log(`era-exits: ok ${c.label}`); continue; }
    // The shape a test failure prints, for whatever reads these logs.
    console.log(` FAIL  tests/sim/era-exits.full.test.js > ${start} ${bot}\nError: ${c.label}: outside its band`);
    code = 1;
  }
  return code;
}

// Node resolves links in import.meta.url but not in argv, and a judge that skipped main would exit 0.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
