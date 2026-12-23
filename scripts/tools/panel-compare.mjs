#!/usr/bin/env node
// What the interface says and sends, compared between two commits: docs/toolkit/panel-compare.md.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createWorktree } from './worktree.mjs';

const USAGE = 'usage: node scripts/tools/panel-compare.mjs [--head <ref>] [--base <ref>] [--only panels|retire]';
const PARTS = { panels: ['all'], retire: ['mock', 'balanced-11', 'balanced-5', 'balanced-3'] };
const SHOWN = 40;

function options(argv) {
  const o = { head: 'HEAD', base: null, only: null, repo: process.cwd(), probes: join(dirname(fileURLToPath(import.meta.url)), 'panel-compare') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { console.log(USAGE); process.exit(0); }
    const key = a.replace(/^--/, '');
    const value = argv[++i];
    if (!a.startsWith('--') || !(key in o) || value === undefined) die(`bad argument "${a}"\n${USAGE}`);
    o[key] = value;
  }
  if (o.only && !PARTS[o.only]) die(`--only takes panels or retire\n${USAGE}`);
  return o;
}

function die(message) {
  console.error(`panel-compare: ${message}`);
  process.exit(2);
}

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (repo, ref) => {
  try { return git(repo, 'rev-parse', '--verify', `${ref}^{commit}`); } catch { return die(`no such commit: ${ref}`); }
};

// Every case of one dump as [key, object]: a .json file holds them all, a .jsonl one per line.
async function read(file) {
  if (file.endsWith('.json')) return new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8'))));
  const cases = new Map();
  for await (const line of createInterface({ input: createReadStream(file) })) if (line) cases.set(...JSON.parse(line));
  return cases;
}

const around = (x, y) => {
  const [p, q] = [x, y].map((v) => (v === undefined ? 'missing' : JSON.stringify(v)));
  let i = 0;
  while (i < p.length && p[i] === q[i]) i++;
  return [p, q].map((s) => s.slice(Math.max(0, i - 80), i + 160));
};

// Adds one pair of dumps to the report: differences grouped by kind of case and part.
function compare(a, b, tally) {
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    if (key.startsWith('_')) continue;
    const x = a.get(key), y = b.get(key);
    tally.cases++;
    const kind = key.startsWith('retire ') || key.startsWith('score ') || key.startsWith('auto ') ? `${key.split(' ')[0]}.` : '';
    // A call that throws on both sides reads as the same, so it is counted and named by itself.
    for (const [side, v] of [['base', x], ['head', y]]) {
      const threw = Object.entries(v ?? {}).filter(([, value]) => JSON.stringify(value ?? null).includes('"THREW '));
      if (threw.length) tally.threw[side]++;
      for (const [part] of threw) tally.threwAt.add(`${side}: ${kind}${part}`);
    }
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    tally.differ++;
    for (const part of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
      if (JSON.stringify(x?.[part]) === JSON.stringify(y?.[part])) continue;
      const id = `${kind}${part}`;
      const seen = tally.kinds.get(id) ?? { n: 0, key, cut: around(x?.[part], y?.[part]) };
      seen.n++;
      tally.kinds.set(id, seen);
    }
  }
  for (const [side, m] of [['base', a], ['head', b]]) for (const path of m.get('_missing') ?? []) tally.missing.add(`${side}: ${path}`);
  for (const note of b.get('_notes') ?? []) tally.notes.add(note);
}

async function main() {
  const o = options(process.argv.slice(2));
  const repo = git(o.repo, 'rev-parse', '--show-toplevel');
  const head = commit(repo, o.head);
  const base = o.base ? commit(repo, o.base) : git(repo, 'merge-base', 'origin/main', head);
  const tmp = join(homedir(), '.cache', 'hitl-ci', 'tmp');
  mkdirSync(tmp, { recursive: true });
  const work = mkdtempSync(join(tmp, 'panel-compare-'));

  const tally = { cases: 0, differ: 0, kinds: new Map(), missing: new Set(), notes: new Set(), threw: { base: 0, head: 0 }, threwAt: new Set() };
  const trees = {};
  const probeFile = (name) => `src/ui/zz-panel-compare-${name}.dom.test.js`;
  const overlay = Object.fromEntries(Object.keys(PARTS).map((name) => [probeFile(name), join(o.probes, `${name}.probe.js`)]));
  // The trees, and whatever runs in them, go on every way out (scripts/tools/worktree.mjs).
  const checkout = dirname(resolve(repo, git(repo, 'rev-parse', '--git-common-dir')));
  const modules = existsSync(join(checkout, 'node_modules')) ? checkout : repo;
  try {
    for (const [side, rev] of [['base', base], ['head', head]]) {
      trees[side] = await createWorktree({ repo, rev, label: 'panel-compare', modules, overlay });
    }
    const probe = async (side, name, part, out) => {
      const { child, done } = trees[side].spawn('nice', ['-n', '10', 'npx', '--no-install', 'vitest', 'run', probeFile(name)], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PROBE_OUT: out, PART: part, NODE_OPTIONS: '--max-old-space-size=8192' },
      });
      let log = '';
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log = (log + d).slice(-4000); });
      const limit = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, 1800e3);
      const code = await done;
      clearTimeout(limit);
      return { code, log };
    };
    for (const [name, parts] of Object.entries(PARTS)) {
      if (o.only && o.only !== name) continue;
      for (const part of parts) {
        const ext = name === 'panels' ? 'json' : 'jsonl';
        const out = Object.fromEntries(Object.keys(trees).map((s) => [s, join(work, `${name}-${part}-${s}.${ext}`)]));
        const results = await Promise.all(Object.keys(trees).map(async (s) => [s, await probe(s, name, part, out[s])]));
        for (const [side, r] of results) if (r.code !== 0 || !existsSync(out[side])) throw new Error(`the ${name} ${part} run failed on the ${side} commit:\n${r.log}`);
        compare(await read(out.base), await read(out.head), tally);
        console.error(`panel-compare: ${name} ${part} done`);
      }
    }
  } finally {
    for (const tree of Object.values(trees)) tree.disposeSync();
  }

  console.log(`base ${base.slice(0, 9)}  head ${head.slice(0, 9)}`);
  const logic = git(repo, 'diff', '--name-only', base, head, '--', 'src/sim', 'src/data', 'src/dev/mockSim.js').split('\n').filter(Boolean);
  if (logic.length) console.log(`note: the game itself differs too (${logic.length} file(s) under src/sim, src/data or the mock), so some differences may be the game's, not the interface's`);
  for (const m of tally.missing) console.log(`could not load, so not compared properly: ${m}`);
  const groups = [...tally.kinds];
  for (const [id, g] of groups.slice(0, SHOWN)) console.log(`${id} x${g.n}, first in "${g.key}"\n   - ${g.cut[0]}\n   + ${g.cut[1]}`);
  if (groups.length > SHOWN) console.log(`and ${groups.length - SHOWN} more kinds of difference`);
  const threw = [...tally.threwAt].sort();
  for (const at of threw.slice(0, SHOWN)) console.log(`a call threw, so this was not compared: ${at}`);
  if (threw.length > SHOWN) console.log(`and ${threw.length - SHOWN} more parts that threw`);
  for (const note of tally.notes) console.log(note);
  console.log(`${tally.cases} cases, ${tally.differ} differ; cases with a call that threw: base ${tally.threw.base}, head ${tally.threw.head}`);
  console.log(`dumps in ${work}`);
  if (!tally.cases) die('nothing was compared');
  return tally.differ || tally.missing.size || threw.length ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  // A git command stopped by the same signal as this process is an interruption, not a failed run.
  main().then((code) => { process.exitCode = code; }, (e) => (e.signal ? process.exit(130) : die(e.message)));
}
