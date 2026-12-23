// Checks a bench.js JSON result against the performance budget; exits 1 on a breach.
// node scripts/perf/budget.js <result.json> [--budget scripts/perf/budget.json] [--counts-only]
//   [--names file]
// --counts-only checks the renderer counts alone (exact on any machine); CI gates PRs on that.
// A scene that passes its programs ceiling leaves its program names in --names (default
// ~/.cache/hitl-ci/program-names.json). A scene that breaks it lists the programs it drew with, and
// the ones gained and lost since that pass.
// The budget file:
//   counts: { "<scene>/<quality>": { calls, triangles, programs, textures, geometries } }
//     ceilings for the last build in the result; renderer counts are deterministic, so these hold
//     on any machine.
//   ratio: { scenes: ["floor/low"], metrics: ["render"], max: 1.4 }
//     with two builds in the result (bench.js --refs base,head), the head's timing in those scenes
//     may be at most max times the base's. Both builds ran interleaved in one invocation, so machine
//     load mostly cancels. The late-game scene plays live and is too noisy to gate on.
//   moments: { scenes, max, slackMs, minRuns }
//     with two builds, the longest freeze of each moment scene (office move, printer hit, party) on
//     its own line: the head fails when it is both max times the base's and slackMs longer.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { arg } from './stats.js';

const file = process.argv[2];
if (!file || file.startsWith('--')) { console.error('usage: node scripts/perf/budget.js <result.json> [--budget file] [--counts-only] [--names file]'); process.exit(2); }
const result = JSON.parse(readFileSync(resolve(file), 'utf8'));
const budget = JSON.parse(readFileSync(resolve(String(arg('budget', 'scripts/perf/budget.json'))), 'utf8'));
const head = result.builds.at(-1);
const base = result.builds.length > 1 ? result.builds[0] : null;
const fails = [];
let checked = 0;

const namesFile = resolve(String(arg('names', join(homedir(), '.cache/hitl-ci/program-names.json'))));
let passed = {};
try { passed = JSON.parse(readFileSync(namesFile, 'utf8')) ?? {}; } catch { /* no pass recorded yet */ }
const names = {};   // this result's passing scenes

// Entries of `a` that `b` has fewer of, one per copy.
function beyond(a, b) {
  const left = [...b];
  return a.filter((x) => {
    const i = left.indexOf(x);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}
function listPrograms(key, now) {
  const before = passed[key];
  console.log(`${key} programs drawn with (${now.length}):`);
  for (const n of now) console.log(`  ${n}`);
  if (!before?.programs) return console.log(`no passing run of ${key} recorded to compare with`);
  const gained = beyond(now, before.programs), lost = beyond(before.programs, now);
  console.log(`since the last pass (${before.label}, ${before.programs.length} programs): ${gained.length} gained, ${lost.length} lost`);
  for (const n of gained) console.log(`  + ${n}`);
  for (const n of lost) console.log(`  - ${n}`);
}

for (const [key, caps] of Object.entries(budget.counts ?? {})) {
  const r = head.scenes[key];
  if (!r) continue;
  console.log(`${key.padEnd(12)} ${Object.entries(caps).map(([m, cap]) => `${m} ${Math.round(r[m])}/${cap}`).join('  ')}`);
  for (const [metric, cap] of Object.entries(caps)) {
    checked++;
    if (r[metric] > cap) fails.push(`${key} ${metric} ${Math.round(r[metric])} > budget ${cap}`);
  }
  if (!r.programNames) continue;
  if (r.programs > caps.programs) listPrograms(key, r.programNames);
  else names[key] = { label: head.label, programs: r.programNames };
}
if (Object.keys(names).length) {
  try {
    mkdirSync(dirname(namesFile), { recursive: true });
    // Written beside and renamed, so checks running at once never leave half a file.
    writeFileSync(`${namesFile}.${process.pid}`, JSON.stringify({ ...passed, ...names }));
    renameSync(`${namesFile}.${process.pid}`, namesFile);
  } catch (e) { console.log(`program names not saved: ${e.message}`); }
}
if (base && budget.ratio && !arg('counts-only', false)) {
  for (const key of budget.ratio.scenes) {
    const r = head.scenes[key], b = base.scenes[key];
    if (!r || !b) continue;
    for (const metric of budget.ratio.metrics) {
      checked++;
      const ratio = r[metric] / b[metric];
      const line = `${key} ${metric} ${head.label} ${r[metric].toFixed(1)}ms vs ${base.label} ${b[metric].toFixed(1)}ms (x${ratio.toFixed(2)})`;
      if (ratio > budget.ratio.max) fails.push(`${line} > x${budget.ratio.max}`);
      else console.log(`ok   ${line}`);
    }
  }
}
if (base && budget.moments && !arg('counts-only', false)) {
  const { scenes, max, slackMs, minRuns } = budget.moments;
  for (const key of scenes) {
    const r = head.scenes[key], b = base.scenes[key];
    if (r?.stall === undefined || b?.stall === undefined) continue;
    checked++;
    const line = `${key} freeze ${head.label} ${r.stall.toFixed(0)}ms vs ${base.label} ${b.stall.toFixed(0)}ms`;
    // The least over several runs sheds the machine's load; fewer runs cannot tell the two apart.
    if (result.runs < minRuns) fails.push(`${line}: needs --runs ${minRuns} or more`);
    else if (r.stall > b.stall * max && r.stall > b.stall + slackMs) fails.push(`${line} > x${max} and +${slackMs}ms`);
    else console.log(`ok   ${line}`);
  }
}
// A result that holds none of the budgeted scenes (a run that stopped early) is a failure, not a pass.
if (!checked) fails.push(`no budgeted scene in ${file}`);
for (const f of fails) console.log(`FAIL ${f}`);
console.log(`budget: ${Math.max(0, checked - fails.length)}/${checked} within budget`);
process.exit(fails.length ? 1 : 0);
