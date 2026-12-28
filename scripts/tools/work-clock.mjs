#!/usr/bin/env node
// How old a scratch file is, counted in hours the team worked, so a stopped team loses nothing.
//
//   node scripts/tools/work-clock.mjs cutoff <hours> [--repo <checkout>]
//
// Prints the epoch second before which a file must have last changed to be <hours> working hours old,
// or 0 when nothing is: nobody has worked for a day, or fewer than <hours> have been worked since the
// last time nobody did, or the record or the sessions cannot be read. A working hour is one in which a
// model answered in an agent session of this checkout or one beside it; prompts a limit refused do not
// count, nor does a job that runs while no model answers. The hours seen are kept in
// $HITL_WORK_HOURS (default ~/.cache/hitl-ci/work-hours). Sessions are read from
// $HITL_WORK_TRANSCRIPTS (default ~/.claude/projects). <hours> is a number above 0; anything else
// prints 0 and exits 2, so a caller with a blank variable deletes nothing.
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOUR = 3600e3;
const PAUSE_HOURS = 24;   // this long with no work is a stop, and the count starts again after it
const TAIL = 8 << 20;     // only the end of a session is read: what was added since the last look
const KEPT = 2000;

function mainCheckout(repo) {
  try { return dirname(resolve(repo, execFileSync('git', ['-C', repo, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())); } catch { return repo; }
}

function tail(path, bytes) {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(Math.min(bytes, TAIL));
    return buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, bytes - buf.length));
  } finally { closeSync(fd); }
}

function workedIn(dir, since, hours) {
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const path = join(dir, e.name);
    if (e.isDirectory()) { workedIn(path, since, hours); continue; }
    if (!e.name.endsWith('.jsonl')) continue;
    let text;
    try {
      const st = statSync(path);
      if (st.mtimeMs < since) continue;
      text = tail(path, st.size);
    } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line.includes('"assistant"')) continue;
      let d;
      try { d = JSON.parse(line); } catch { continue; }
      if (d.type !== 'assistant' || d.isApiErrorMessage || d.message?.model === '<synthetic>') continue;
      const at = Date.parse(d.timestamp);
      if (at) hours.add(Math.floor(at / HOUR));
    }
  }
}

// The hours recorded so far: none before the first look, null when the record cannot be read. A record
// that is not one is set aside, so the next look starts it again from the sessions.
function recorded(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? { scanned: 0, hours: [] } : null; }
  try {
    const state = JSON.parse(text);
    if (Number.isFinite(state.scanned) && state.hours.every(Number.isInteger)) return state;
  } catch { /* set aside below */ }
  try { renameSync(file, `${file}.bad`); } catch { /* stays, and reads as unreadable again */ }
  return null;
}

// The working hours seen so far, oldest first, recording any new ones; null when the record or the
// sessions cannot be read.
export function workedHours({ repo, env = process.env, now = Date.now(), cache = join(homedir(), '.cache', 'hitl-ci') }) {
  const file = env.HITL_WORK_HOURS || join(cache, 'work-hours');
  const root = env.HITL_WORK_TRANSCRIPTS || join(homedir(), '.claude', 'projects');
  const state = recorded(file);
  if (!state) return null;
  let projects;
  try { projects = readdirSync(root); } catch { return null; }
  const hours = new Set(state.hours);
  const slug = mainCheckout(repo).replace(/[^a-zA-Z0-9]/g, '-');
  for (const p of projects) if (p === slug || p.startsWith(`${slug}-`)) workedIn(join(root, p), state.scanned - HOUR, hours);
  const seen = [...hours].sort((a, b) => a - b).slice(-KEPT);
  // A record that cannot be written (a full disk) still answers this time.
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.${process.pid}`, JSON.stringify({ scanned: now, hours: seen }));
    renameSync(`${file}.${process.pid}`, file);
  } catch { /* looked again next time */ }
  return seen;
}

// The time in ms before which a change is `age` working hours old; 0 when none is, or when the history
// cannot be read. An age of 0 asks for everything, worked or not.
export function cutoff(seen, age, now = Date.now()) {
  if (!seen) return 0;
  if (age === 0) return now;
  if (!seen.length ||Math.floor(now / HOUR) - seen.at(-1) >= PAUSE_HOURS) return 0;
  let from = seen.length - 1;
  while (from > 0 && seen[from] - seen[from - 1] < PAUSE_HOURS) from--;
  if (seen.length - from < age) return 0;
  return Math.min(seen[seen.length - Math.max(1, Math.ceil(age))] * HOUR, now - age * HOUR);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [cmd, age, flag, repo] = process.argv.slice(2);
  // Number(' ') is 0, so only digits pass, and a refusal still prints the 0 that deletes nothing.
  if (cmd !== 'cutoff' || !/^\d+(\.\d+)?$/.test(age ?? '') || !(Number(age) > 0) || (flag !== undefined && (flag !== '--repo' || !repo))) {
    console.log(0);
    console.error('usage: node scripts/tools/work-clock.mjs cutoff <hours> [--repo <checkout>]');
    process.exit(2);
  }
  console.log(Math.floor(cutoff(workedHours({ repo: repo ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..') }), Number(age)) / 1000));
}
