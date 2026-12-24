#!/usr/bin/env node
// Plays the release's GitHub test parts (balance, exits, full) on main's newest commit while nobody
// else wants GitHub's runners, so a slow test that breaks is known before a release meets it.
// One GitHub run at a time; it is cancelled as soon as another run takes a place in the line
// (scripts/remote-queue.mjs). A part already judged on the same sim inputs is not played again. A
// balance pass is kept where scripts/ci-local.sh looks for it, so a release skips that step. A red
// result is sent to team-lead once for each set of failing tests.
//
// Usage: node scripts/tools/idle-tests.mjs [--sha <rev>] [--dry-run]
//   --sha      a pushed commit instead of origin/main (fetched)
//   --dry-run  say what would run; starts nothing, records nothing, tells nobody
// Exit 0 nothing to do, gave way, or every part played was judged; 1 a part could not be judged;
// 2 a bad argument or no commit; 128+signal when interrupted.
// Env: HITL_IDLE_DIR (state), HITL_IDLE_POLL (seconds between looks at the line), HITL_REMOTE_QUEUE,
// HITL_REMOTE_BALANCE (the command in place of `node scripts/remote-balance.mjs`, for tests),
// HITL_TEAMS_DIR.
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { deliver, findTeam } from './pr-watch-service.mjs';
import { makeTemp } from './tmp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PARTS = ['balance', 'exits', 'full'];
const INPUTS = ['src/sim', 'src/data', 'src/save', 'src/contract', 'tests/sim', 'package-lock.json', 'vite.config.js'];
// What one part's tests depend on beyond those.
const MORE_INPUTS = { full: ['src/pacing.js', 'scripts/pace.js'] };
const cache = join(homedir(), '.cache', 'hitl-ci');
const stateDir = () => process.env.HITL_IDLE_DIR || join(cache, 'idle-tests');
const queueDir = () => process.env.HITL_REMOTE_QUEUE || join(cache, 'remote-balance-queue');
const say = (line) => console.log(`idle-tests: ${line}`);

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout: 300000, ...opts });
const git = (...args) => {
  const r = run('git', args);
  return r.status === 0 ? r.stdout.trim() : null;
};

// When a process started, which tells it from a later one given the same pid; null when it has gone.
function started(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch { return null; }
}

// Whether anyone but `mine` is waiting for GitHub's runners or holds a release's place.
export function others(mine, dir = queueDir()) {
  let names;
  try { names = readdirSync(dir); } catch { return false; }
  return names.some((name) => {
    const [, pid, start] = /^\d+-(\d+)-(\d+)$/.exec(name) ?? [];
    return pid !== undefined && Number(pid) !== mine && started(pid) === start;
  });
}

// Whether any workflow run is queued or playing on GitHub; an answer that does not come counts as one.
function githubBusy() {
  const r = run('gh', ['run', 'list', '--limit', '50', '--json', 'status', '--jq', '[.[] | select(.status != "completed")] | length']);
  return r.status !== 0 || r.stdout.trim() !== '0';
}

const readJson =(file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${file}.tmp`, file);
}

// A part's inputs at a commit: two commits with the same key would give it the same result.
function inputsKey(sha, part) {
  const ids = [...INPUTS, ...(MORE_INPUTS[part] ?? [])].map((p) => git('rev-parse', `${sha}:${p}`) ?? '-');
  return createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 32);
}

// ci-local.sh's own key for a balance pass, read in a checkout of the commit.
function balanceHash(sha) {
  const dir = makeTemp('idle-tree-');
  const tree = join(dir, 'tree');
  try {
    if (git('worktree', 'add', '-q', '--detach', tree, sha) === null) return null;
    const r = run('bash', ['-c', 'set -o pipefail; eval "$(sed -n \'/^balance_hash() {/,/^}/p\' scripts/ci-local.sh)"; balance_hash'], { cwd: tree });
    return r.status === 0 ? r.stdout.trim() || null : null;
  } finally {
    git('worktree', 'remove', '--force', tree);
    rmSync(dir, { recursive: true, force: true });
  }
}

// What the shards reported: red when a test failed, pass when every shard passed this commit, else not judged.
export function judge(out, sha, shards, first) {
  const lines = out.split('\n');
  let red = false, lost = false;
  for (let i = first; i < first + shards; i++) {
    const exit = lines.includes(`release-remote: shard ${i} at ${sha}`)
      ? lines.map((l) => new RegExp(`^release-remote: shard ${i} exit (\\d+)$`).exec(l)?.[1]).find((c) => c !== undefined)
      : undefined;
    if (exit === undefined || Number(exit) >= 124) lost = true;
    else if (exit !== '0') red = true;
  }
  return red ? 'red' : lost ? null : 'pass';
}

// The failing tests of a red run, and the lines that carry their numbers.
export function failures(out) {
  const plain = out.replace(/\x1b\[[0-9;]*m/g, '').split('\n');
  const tests = [...new Set(plain.map((l) => /^\s*FAIL\s+(tests\/\S.*?)\s*$/.exec(l)?.[1]).filter(Boolean))].sort();
  const numbers = plain.filter((l) => /Error:|^\s*(Expected|Received)\b|Test timed out/.test(l)).map((l) => l.trim()).slice(0, 12);
  return { tests, numbers };
}

// The part's first shard number, as release-remote.sh numbers them.
function shardCommand(part) {
  const r = run('bash', ['scripts/release-remote.sh', 'command', part]);
  const [count, ...script] = r.stdout.split('\n');
  const first = /^shard=\$\(\(\{shard\}\+(\d+)\)\)$/.exec(script[0] ?? '')?.[1];
  if (r.status !== 0 || first === undefined) throw new Error(`release-remote.sh has no command for ${part}: ${r.stderr}`);
  return { shards: Number(count), first: Number(first), script: script.join('\n').trimEnd() };
}

let child = null;

// Plays one part; resolves to its output, or to null when it gave way to another run.
function play(sha, { shards, script }) {
  const [cmd, ...args] = (process.env.HITL_REMOTE_BALANCE || `node ${join(ROOT, 'scripts/remote-balance.mjs')}`).split(' ');
  const poll = Number(process.env.HITL_IDLE_POLL || 20) * 1000;
  return new Promise((done) => {
    let out = '', gaveWay = false;
    child = spawn(cmd, [...args, 'exec', '--ref', sha, '--shards', String(shards), '--', 'bash', '-c', script], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    // The runner's own lines go to the log as they come: the run's address, progress, a cancel.
    let shown = 0;
    const keep = (chunk) => {
      out += chunk;
      const end = out.lastIndexOf('\n') + 1;
      for (const line of out.slice(shown, end).split('\n')) if (line.startsWith('remote-balance: ')) say(line);
      shown = end;
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const look = setInterval(() => {
      if (gaveWay || !others(child.pid)) return;
      gaveWay = true;
      say('another run wants GitHub; cancelling this one');
      child.kill('SIGINT');
    }, poll);
    child.on('close', () => {
      clearInterval(look);
      child = null;
      done(gaveWay ? null : out);
    });
  });
}

// Keeps a passed part's output where `release-remote.sh start` looks, once its own `collect` passes it.
// Returns `collect`'s exit code and what it said.
function keepPass(part, sha, out) {
  const passed = join(stateDir(), 'passed'), tmp = makeTemp('idle-pass-');
  try {
    writeFileSync(join(tmp, `${part}.out`), out);
    writeFileSync(join(tmp, `${part}.rc`), '0\n');
    const r = run('bash', ['scripts/release-remote.sh', 'collect', tmp, sha, part], { env: { ...process.env, HITL_RELEASE_NOTES: '0' } });
    const said = { status: r.status, said: r.stdout };
    if (r.status !== 0) return said;
    mkdirSync(passed, { recursive: true });
    for (const name of readdirSync(passed)) if (Date.now() - statSync(join(passed, name)).mtimeMs > 7 * 86400000) rmSync(join(passed, name), { force: true });
    writeFileSync(join(passed, `.${sha}.${part}`), out);
    renameSync(join(passed, `.${sha}.${part}`), join(passed, `${sha}.${part}.out`));
    return said;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function tellLead(part, sha, out, state) {
  const { tests, numbers } = failures(out);
  const cause = `${part}: ${tests.join(' | ') || 'a shard failed without naming a test'}`;
  if (state.causes[cause]) { say(`${part} is red as already told (${state.causes[cause].sha.slice(0, 8)})`); return true; }
  const url = /https:\/\/github\.com\/\S+\/actions\/runs\/\d+/.exec(out)?.[0] ?? 'no run address';
  const text = [`The slow tests are red on main at ${sha.slice(0, 8)} (${part}, played on GitHub while it was idle): a release would meet this.`,
    ...(tests.length ? tests : ['a shard failed without naming a test']), ...numbers, url].join('\n');
  const team = findTeam();
  if (!team || !await deliver(team.dir, 'team-lead', text, `slow tests red on main: ${part}`)) {
    say(`could not tell team-lead, so it is tried again next time:\n${text}`);
    return false;
  }
  state.causes[cause] = { part, sha };
  say(`told team-lead: ${cause}`);
  return true;
}

// One run of this at a time: the lock names its process.
function lock() {
  const file = join(stateDir(), 'lock');
  mkdirSync(stateDir(), { recursive: true });
  const [pid, start] = (() => { try { return readFileSync(file, 'utf8').split(' '); } catch { return []; } })();
  if (pid && started(pid) === start) return null;
  writeFileSync(file, `${process.pid} ${started(process.pid)}`);
  return () => rmSync(file, { force: true });
}

export async function main(argv) {
  let v;
  try { v = parseArgs({ args: argv, options: { sha: { type: 'string' }, 'dry-run': { type: 'boolean' } } }).values; }
  catch (e) { console.error(`idle-tests: ${e.message}\nusage: node scripts/tools/idle-tests.mjs [--sha <rev>] [--dry-run]`); return 2; }
  const dry = !!v['dry-run'];
  if (!v.sha && git('fetch', '-q', 'origin', 'main') === null) { console.error('idle-tests: could not fetch origin/main'); return 2; }
  const sha = git('rev-parse', '--verify', '-q', `${v.sha ?? 'origin/main'}^{commit}`);
  if (!sha) { console.error(`idle-tests: no commit ${v.sha ?? 'origin/main'} here`); return 2; }
  const release = dry ? () => {} : lock();
  if (!release) { say('another one is running'); return 0; }
  process.once('exit', release);

  const file = join(stateDir(), 'state.json');
  const state = { done: {}, causes: {}, ...readJson(file, {}) };
  let hash;
  let unjudged = 0;
  for (const part of PARTS) {
    const key = inputsKey(sha, part);
    if (state.done[part]?.key === key) continue;
    if (part === 'balance') {
      hash = balanceHash(sha);
      // A pass of a release or an earlier run counts.
      if (hash && existsSync(join(cache, 'balance', `${hash}.pass`))) {
        if (!dry) { state.done[part] = { key, sha, result: 'pass' }; writeJson(file, state); }
        continue;
      }
    }
    if (others(process.pid) || githubBusy()) { say('GitHub is wanted by another run; not starting'); break; }
    const command = shardCommand(part);
    if (dry) { say(`would play ${part} on ${sha.slice(0, 8)} in ${command.shards} shard(s)`); continue; }
    say(`playing ${part} on ${sha.slice(0, 8)} in ${command.shards} shard(s)`);
    let out = await play(sha, command);
    if (out === null) break;
    let result = judge(out, sha, command.shards, command.first);
    // `collect` has the last word: a part may be judged on what its shards reported together.
    if (result === 'pass') {
      const kept = keepPass(part, sha, out);
      if (kept.status !== 0) { result = kept.status === 1 ? 'red' : null; out += `\n${kept.said}`; }
    }
    if (!result) {
      say(`${part} was not judged:\n${out.split('\n').slice(-15).join('\n')}`);
      unjudged = 1;
      break;
    }
    say(`${part} ${result === 'pass' ? 'passed' : 'is red'} on ${sha.slice(0, 8)}`);
    if (result === 'red' && !await tellLead(part, sha, out, state)) { unjudged = 1; continue; }
    if (result === 'pass') {
      for (const [cause, told] of Object.entries(state.causes)) if (told.part === part) delete state.causes[cause];
      if (part === 'balance' && hash) {
        mkdirSync(join(cache, 'balance'), { recursive: true });
        writeFileSync(join(cache, 'balance', `${hash}.pass`), `${sha.slice(0, 9)}\n`);
      }
    }
    state.done[part] = { key, sha, result };
    writeJson(file, state);
  }
  return unjudged;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(sig, () => {
      if (!child) process.exit(code);
      // The run cancels itself on GitHub when interrupted.
      child.once('close', () => process.exit(code));
      child.kill('SIGINT');
    });
  }
  process.exit(await main(process.argv.slice(2)));
}
