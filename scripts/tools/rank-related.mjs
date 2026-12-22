// The test files a change reaches, most relevant first, cut to a cap: smoke's capped related run.
//
//   node scripts/tools/rank-related.mjs --cap <n> [--extra <m>] [--base <ref>] --changed <path>... < test-files
//
// Reads candidate test files (one per line, repo-relative) on stdin and prints at most n + m of them.
// n places go to changed tests and then the changed lanes' tests, shared between the lanes; m go to
// the other folders that reach the change, nearest first, shared between the folders; a place nobody
// takes goes to the next ranked. The ranking is by:
//   1. changed test files, and the tests that scan a changed file (spawned-tests);
//   2. tests in a changed file's own lane (src/sim, src/data and src/save go with tests/sim; src/<x>
//      with src/<x> and tests/<x>; scripts and blender with tests/tools);
//   3. tests that name more of the changed modules and of the keys on their changed lines (against
//      --base, by default the merge base with origin/main);
//   4. the shorter import distance to a changed file (full-select's graph: static imports and the repo
//      files string literals name), a test the graph does not connect ranking last;
//   5. the shorter test, by whole seconds (test-order.mjs durations, unknown as 1 s);
//   6. a hash of the path, so tests equal in all of the above are picked from all over the alphabet.
// Exit 0, 2 on bad arguments.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { ROOT, direct } from './full-select.mjs';
import { scannersOf } from './spawned-tests.mjs';
import { DURATIONS } from './test-order.mjs';

// Import distance from test to the nearest file in changed, or Infinity (breadth first, so shortest).
export function distance(test, changed, root = ROOT) {
  const seen = new Set([test]);
  let level = [test];
  for (let d = 0; level.length; d++) {
    if (level.some((f) => changed.has(f))) return d;
    const next = [];
    for (const f of level) {
      if (!/\.(m?js|ts)$/.test(f) || /(^|\/)node_modules\//.test(f)) continue;
      for (const abs of direct(join(root, f), root).names) {
        const rel = relative(root, abs);
        if (!rel.startsWith('..') && !seen.has(rel)) { seen.add(rel); next.push(rel); }
      }
    }
    level = next;
  }
  return Infinity;
}

// The lane folder a source or test file belongs to, or null.
export function lane(path) {
  if (/^(scripts|blender)\//.test(path)) return 'tools';
  const m = /^(?:src|tests)\/([^/]+)\//.exec(path);
  if (!m) return null;
  return m[1] === 'data' || m[1] === 'save' ? 'sim' : m[1];
}

// What a test might name about the change: each changed module's name, and every key or assigned name
// on a changed line of its diff (`diff` is `git diff -U0` output).
export function words(changed, diff = '') {
  const out = new Set();
  for (const f of changed) if (!/\.test\.[cm]?js$/.test(f)) out.add(basename(f).replace(/\.([cm]?[jt]s|sh)$/, ''));
  for (const line of diff.split('\n')) {
    if (!/^[+-](?![+-])/.test(line)) continue;
    for (const m of line.slice(1).replace(/\/\/.*$/, '').matchAll(/([A-Za-z_$][\w$]*)\s*(?::|=(?![=>]))/g)) out.add(m[1]);
  }
  return [...out].filter((w) => w.length > 3 && w !== 'index');
}

const read = (path) => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };
const hash = (s) => createHash('sha1').update(s).digest('hex');

function score(tests, changed, { root = ROOT, durations = DURATIONS, diff = '' } = {}) {
  const set = new Set(changed);
  // A test that scans a changed file ranks with the changed tests.
  const scanning = new Set(scannersOf(changed));
  const lanes = new Set(changed.map(lane).filter(Boolean));
  const patterns = words(changed, diff).map((w) => new RegExp(`(?<![\\w$])${w.replace(/[^\w-]/g, '\\$&')}(?![\\w$])`));
  return tests.map((t) => {
    const text = read(join(root, t));
    return {
      t, own: set.has(t) || scanning.has(t) ? 0 : lanes.has(lane(t)) ? 1 : 2, named: patterns.filter((p) => p.test(text)).length,
      d: distance(t, set, root), s: Math.ceil(durations[t] ?? 1), h: hash(t),
    };
  })
    .sort((a, b) => a.own - b.own || b.named - a.named || a.d - b.d || a.s - b.s || (a.h < b.h ? -1 : a.h > b.h ? 1 : 0));
}

export const rank = (tests, changed, opts) => score(tests, changed, opts).map((x) => x.t);

// Up to n entries, one from each queue in turn, so no queue takes the places of another.
function deal(queues, n) {
  const out = [];
  for (let i = 0; out.length < n && queues.some((q) => i < q.length); i++) {
    for (const q of queues) if (i < q.length && out.length < n) out.push(q[i]);
  }
  return out;
}

const byFolder = (list) => [...Map.groupBy(list, (x) => lane(x.t) ?? dirname(x.t)).values()];

// The tests to run: cap places for the changed tests and then the changed lanes, shared between those
// lanes; extra places for the other folders that reach the change, nearest first, shared between those
// folders; any place nobody took goes to the next ranked.
export function pick(tests, changed, { cap, extra = 0, ...opts }) {
  const all = score(tests, changed, opts);
  const changedTests = all.filter((x) => x.own === 0).slice(0, cap);
  const inLane = deal(byFolder(all.filter((x) => x.own === 1)), cap - changedTests.length);
  const near = all.filter((x) => x.own === 2 && x.d < Infinity).sort((a, b) => a.d - b.d);
  const picked = new Set([...changedTests, ...inLane, ...deal(byFolder(near), extra)]);
  for (const x of all) { if (picked.size >= cap + extra) break; picked.add(x); }
  return [...picked].map((x) => x.t);
}

// The changed lines of the changed source files, or nothing when git cannot say.
function diffOf(changed, base) {
  const sources = changed.filter((f) => !/\.test\.[cm]?js$/.test(f));
  if (!sources.length) return '';
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
  try { return git('diff', '-U0', base ?? git('merge-base', 'origin/main', 'HEAD').trim(), '--', ...sources); } catch { return ''; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--cap'), j = argv.indexOf('--changed'), k = argv.indexOf('--base');
  const cap = Number(argv[i + 1]);
  const e = argv.indexOf('--extra');
  const extra = e >= 0 ? Number(argv[e + 1] || NaN) : 0;
  if (i < 0 || !Number.isInteger(cap) || cap < 1 || j < 0 || j < i || (k >= 0 && (k > j || !argv[k + 1] || argv[k + 1].startsWith('--')))
    || e > j || !Number.isInteger(extra) || extra < 0) {
    console.error('usage: rank-related.mjs --cap <n> [--extra <m>] [--base <ref>] --changed <path>... < test-files');
    process.exit(2);
  }
  const changed = argv.slice(j + 1);
  const tests = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const diff = diffOf(changed, k >= 0 ? argv[k + 1] : undefined);
  for (const t of pick(tests, changed, { cap, extra, diff })) console.log(t);
}
