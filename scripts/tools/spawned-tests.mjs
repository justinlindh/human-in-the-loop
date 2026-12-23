// The test files that reach any of the given files, including through a script a test runs by its
// path rather than importing it (a shell script's path in a string, a spawned .mjs), which `vitest
// related` cannot see. The walk is full-select's (imports, plus string literals naming a repo .js,
// .mjs, .json or .sh file, recursively through the JS files reached); a shell script's own contents
// are not followed. A test that scans files (SCANNERS) is added when one of them changed.
//
//   node scripts/tools/spawned-tests.mjs [--reached] <path>...
//
// Prints the test files, one per line, sorted (nothing when none reaches them). With --reached it
// prints instead the given paths that some test reaches, in the order given. Exit 0, 2 with no path.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, reach } from './full-select.mjs';

export function testFiles(root = ROOT) {
  return execFileSync('git', ['ls-files', ':(glob)tests/**/*.test.js', ':(glob)src/**/*.test.js'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
}

// (Name no real repo file in a string here or in a comment: tests import this module, and the walk
// would count every one of them as reaching that file.)
// Tests that read a set of files from the tree and judge each one: nothing they import or name leads
// there, so a change to any of those files takes the test with it.
const SCANNERS = [{ test: 'tests/tools/tool-tmp.test.js', reads: /^(blender\/checks|scripts\/(tools|events|studio)|tests\/tools)\// }];
export const scannersOf = (changed) => SCANNERS.filter((s) => changed.some((f) => s.reads.test(f))).map((s) => s.test);

// One walk over every test: { tests: the tests reaching any path, reached: the paths some test reaches }.
export function spawnedWalk(changed, { root = ROOT, tests = testFiles(root) } = {}) {
  const hit = new Set();
  const found = [];
  for (const t of tests) {
    const r = reach(t, root);
    const mine = changed.filter((f) => r.files.has(f) || [...r.dirs].some((d) => f.startsWith(`${d}/`)));
    if (!mine.length) continue;
    found.push(t);
    for (const f of mine) hit.add(f);
  }
  const scanning = scannersOf(changed).filter((t) => tests.includes(t));
  return { tests: [...new Set([...found, ...scanning])].sort(), reached: changed.filter((f) => hit.has(f)) };
}

export function testsReaching(changed, opts) {
  return spawnedWalk(changed, opts).tests;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const reachedOnly = args[0] === '--reached';
  const files = reachedOnly ? args.slice(1) : args;
  if (!files.length) { console.error('usage: node scripts/tools/spawned-tests.mjs [--reached] <path>...'); process.exit(2); }
  const w = spawnedWalk(files);
  for (const line of reachedOnly ? w.reached : w.tests) console.log(line);
}
