#!/usr/bin/env node
// Lists, and with --apply removes, this project's abandoned worktrees, merged local branches,
// scratch left by finished jobs and old cache entries.
//
//   node scripts/tools/cleanup.mjs [--apply] [--days 14] [--scratch-hours 24] [--cache-gb 3]
//        [--repo <checkout>] [--cache <dir>]
//
// Nothing goes unless it is provably safe: no process inside it or holding a file of it open, no
// loose edits, no commit that origin lacks, no open PR. A lane's own, service and lab checkouts are
// never candidates, and a lane's sibling checkout only once it is merged. A worktree's copied
// node_modules is replaced by hard links to the main checkout's identical install. If origin or the
// open PR list cannot be read, --apply removes nothing and exits 1.
// The report is printed and, under <cache>/cleanup/, kept.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutoff, workedHours } from './work-clock.mjs';

const USAGE = 'usage: node scripts/tools/cleanup.mjs [--apply] [--days 14] [--scratch-hours 24] [--cache-gb 3] [--repo <checkout>] [--cache <dir>]';
const DAY = 86400e3;
const SMALL = 1e6;

function options(argv) {
  const o = { apply: false, days: 14, scratchHours: 24, cacheGb: 3, repo: resolve(dirname(fileURLToPath(import.meta.url)), '../..'), cache: join(homedir(), '.cache', 'hitl-ci') };
  const numbers = { '--days': 'days', '--scratch-hours': 'scratchHours', '--cache-gb': 'cacheGb' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--apply') o.apply = true;
    else if (a === '--help' || a === '-h') { console.log(USAGE); process.exit(0); }
    // Number('') is 0, so a blank value (an unset variable) is refused rather than read as "no limit".
    else if (numbers[a] && v?.trim() && Number.isFinite(Number(v)) && Number(v) >= 0) { o[numbers[a]] = Number(v); i++; }
    else if ((a === '--repo' || a === '--cache') && v) { o[a.slice(2)] = resolve(v); i++; }
    else { console.error(`cleanup: bad argument "${a}"\n${USAGE}`); process.exit(2); }
  }
  return o;
}

// No optional locks: a `git status` that refreshed an index would make its checkout look touched.
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim();
const tryGit = (dir, ...args) => { try { return git(dir, ...args); } catch { return null; } };
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
const inside = (path, dir) => path === dir || path.startsWith(dir + sep);

// Every path a running process stands in, names on its command line or holds open.
function pathsInUse() {
  const cwds = [], lines = [];
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
    try { cwds.push(readlinkSync(`/proc/${pid}/cwd`)); } catch { /* gone, or another user's */ }
    try { lines.push(readFileSync(`/proc/${pid}/cmdline`, 'utf8')); } catch { /* gone */ }
    try { for (const fd of readdirSync(`/proc/${pid}/fd`)) { try { cwds.push(readlinkSync(`/proc/${pid}/fd/${fd}`)); } catch { /* closed */ } } } catch { /* gone */ }
  }
  return (dir) => cwds.some((p) => inside(p, dir))
    || lines.some((l) => { for (let i = l.indexOf(dir); i >= 0; i = l.indexOf(dir, i + 1)) { const next = l[i + dir.length]; if (next === undefined || next === '\0' || next === '/' || next === ' ' || next === '"' || next === "'") return true; } return false; });
}

// The newest change anywhere under a path (links are not followed); stops early once past `since`.
function newest(path, since = Infinity) {
  let st;
  try { st = lstatSync(path); } catch { return 0; }
  let at = st.mtimeMs;
  if (!st.isDirectory() || at > since) return at;
  let names = [];
  try { names = readdirSync(path); } catch { return Date.now(); }
  for (const name of names) {
    if (name === 'node_modules') continue;
    at = Math.max(at, newest(join(path, name), since));
    if (at > since) break;
  }
  return at;
}

function size(path) {
  let st;
  try { st = lstatSync(path); } catch { return 0; }
  if (!st.isDirectory()) return st.blocks * 512;
  let names = [];
  try { names = readdirSync(path); } catch { return 0; }
  return names.reduce((n, name) => n + size(join(path, name)), st.blocks * 512);
}
const mb = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;

// Whether a tree holds a folder this user cannot write or does not own. Nothing here makes one, so
// its contents are not known to be this repo's, and removing it would stop part way.
function foreign(path) {
  let st;
  try { st = lstatSync(path); } catch { return false; }
  if (!st.isDirectory()) return false;
  if (st.uid !== process.getuid() || !(st.mode & 0o200)) return true;
  let names = [];
  try { names = readdirSync(path); } catch { return true; }
  return names.some((n) => foreign(join(path, n)));
}

// Every directory with a .git of its own under `path`, the path itself included, however deep: a
// checkout can hold others in folders its own status ignores.
function checkouts(path) {
  let st;
  try { st = lstatSync(path); } catch { return []; }
  if (!st.isDirectory()) return [];
  let names = [];
  try { names = readdirSync(path); } catch { return []; }
  const here = names.includes('.git') ? [path] : [];
  return here.concat(names.filter((n) => n !== 'node_modules' && n !== '.git').flatMap((n) => checkouts(join(path, n))));
}

// How many ignored files and folders removing a checkout takes with it.
function ignored(dir) {
  return (tryGit(dir, 'status', '--porcelain', '--ignored') ?? '').split('\n').filter((l) => l.startsWith('!! ') && !/(^|\/)node_modules\/?$/.test(l)).length;
}

// Why a checkout holds work that would be lost, or null when everything in it is on origin. A clone
// (its .git is a directory) keeps its own branches and stash, so those count too, and it must be a
// clone of this project.
function unsafe(dir, origin) {
  let clone = false;
  try { clone = lstatSync(join(dir, '.git')).isDirectory(); } catch { /* git says below */ }
  if (clone && tryGit(dir, 'remote', 'get-url', 'origin') !== origin) return "a clone of something else";
  const status = tryGit(dir, 'status', '--porcelain', '--untracked-files=normal');
  if (status === null) return 'git cannot read it';
  if (status) return `${status.split('\n').length} loose edit(s)`;
  if (clone && tryGit(dir, 'stash', 'list')) return 'stashed work';
  const ahead = tryGit(dir, 'rev-list', '--count', 'HEAD', ...(clone ? ['--branches'] : []), '--not', '--remotes=origin');
  if (ahead === null) return 'git cannot read its history';
  if (ahead !== '0' && !onlyRegenerated(dir, clone)) return `${ahead} commit(s) not on GitHub`;
  return null;
}

// Whether every commit origin lacks is a merge that git makes again from its two parents, as a review
// or gate checkout makes to try a branch on main: nothing in it was written by hand.
function onlyRegenerated(dir, clone) {
  const rows = tryGit(dir, 'rev-list', '--parents', 'HEAD', ...(clone ? ['--branches'] : []), '--not', '--remotes=origin');
  return !!rows && rows.split('\n').every((row) => {
    const [sha, a, b, more] = row.split(' ');
    if (!b || more) return false;
    const merged = tryGit(dir, 'merge-tree', '--write-tree', a, b);
    return merged !== null && merged === tryGit(dir, 'rev-parse', `${sha}^{tree}`);
  });
}

// When a checkout last changed: its HEAD's commit, its index and HEAD files, or its own files.
function touched(dir, since) {
  const gitDir = tryGit(dir, 'rev-parse', '--absolute-git-dir');
  const commit = Number(tryGit(dir, 'log', '-1', '--format=%ct') ?? 0) * 1000;
  const marks = gitDir ? ['HEAD', 'logs/HEAD'].map((f) => { try { return lstatSync(join(gitDir, f)).mtimeMs; } catch { return 0; } }) : [];
  const at = Math.max(commit, ...marks);
  return at > since ? at : Math.max(at, newest(dir, since));
}

function worktrees(repo) {
  return git(repo, 'worktree', 'list', '--porcelain').split('\n\n').filter(Boolean).map((block) => {
    const w = {};
    for (const line of block.split('\n')) {
      const [k, ...v] = line.split(' ');
      w[k] = v.join(' ') || true;
    }
    return { path: w.worktree, branch: typeof w.branch === 'string' ? w.branch.replace('refs/heads/', '') : null, locked: !!w.locked, gone: !!w.prunable };
  });
}

// The members of every team whose lead works in the main checkout ($HITL_TEAMS_DIR, else
// ~/.claude/teams), or null when there is none.
function teamMembers(main) {
  const dir = process.env.HITL_TEAMS_DIR || join(homedir(), '.claude', 'teams');
  let teams = [];
  try { teams = readdirSync(dir); } catch { return null; }
  const found = teams.flatMap((t) => {
    try {
      const all = JSON.parse(readFileSync(join(dir, t, 'config.json'), 'utf8')).members;
      return all.some((m) => m.name === 'team-lead' && m.cwd && real(m.cwd) === main) ? [all.map((m) => m.name)] : [];
    } catch { return []; }
  });
  return found.length ? found.flat() : null;
}

// Checkouts that are never candidates: the main one, each lane's, the labs and mods, and those the
// timers and the pr-media and feature-media scripts run out of.
function keeper(main, repo, cache) {
  const parent = dirname(main), name = basename(main);
  let lanes = [];
  try { lanes = readFileSync(join(repo, 'scripts/hooks/claude/lanes.txt'), 'utf8').split('\n').map((l) => l.split(/\s+/)[0]).filter((l) => /^\w/.test(l)); } catch { /* none listed */ }
  // A lane's checkout is `<name>-<lane>` beside the main one; `<name>-<lane>-<more>` is a sibling of it.
  // The lanes are lanes.txt's and every member of a team led from the main checkout; lab-<x> works in
  // `<name>-art-<x>`. A numbered second of a lane (tools2) is a lane whether or not it is running.
  const members = teamMembers(main);
  const own = [...lanes, ...(members ?? []), 'reviewer', 'design', 'mods']
    .flatMap((l) => [l, l.replace(/^lab-/, 'art-')]).map((l) => `${name}-${l}`);
  const isOwn = (dir) => own.some((o) => dir === o || (dir.startsWith(o) && /^\d+$/.test(dir.slice(o.length))));
  const top = (path) => (path.startsWith(parent + sep) ? path.slice(parent.length + 1).split(sep)[0] : '');
  const service = [join(cache, 'auto'), join(cache, 'lead-tools'), join(cache, 'release-wt'), join(dirname(cache), 'hitl-pr-media'), join(dirname(cache), 'hitl-feature-media')];
  const never = [join(homedir(), 'craftwork'), join(homedir(), 'src', 'trellis2-lab')];
  const kept = (path) => {
    if (path === main) return 'the main checkout';
    if (isOwn(top(path))) return "a lane's checkout";
    if (basename(path).startsWith(`${name}-artlab`) || never.some((d) => inside(path, d))) return 'a lab checkout';
    if (service.some((d) => inside(path, d))) return "a service's checkout";
    // With no team to ask, any checkout beside the main one may be a lane's.
    if (!members && top(path).startsWith(`${name}-`)) return 'no team list says whose checkout it is';
    return null;
  };
  kept.sibling = (path) => own.some((o) => top(path).startsWith(`${o}-`));
  return kept;
}

// The main install's hidden lockfile and one of its package files, to compare a worktree's against.
function installOf(main) {
  try {
    const lock = readFileSync(join(main, 'node_modules/.package-lock.json'), 'utf8');
    const probe = Object.keys(JSON.parse(lock).packages).filter((k) => k.startsWith('node_modules/'))
      .map((k) => join(k, 'package.json')).find((f) => existsSync(join(main, f)));
    return probe ? { lock, probe, ino: lstatSync(join(main, probe)).ino } : null;
  } catch { return null; }
}

// Where a swap builds the new install and sets the old one aside: under .vite/, which is ignored, so
// a run that is killed leaves nothing that reads as a loose edit.
const swapDirs = (path) => ({ nm: join(path, 'node_modules'), tmp: join(path, '.vite', 'relink-new'), old: join(path, '.vite', 'relink-old') });

// Finishes what a killed swap left: the old install goes back if none is in place, the rest goes.
function recover(path) {
  const { nm, tmp, old } = swapDirs(path);
  if (!existsSync(nm) && existsSync(old)) renameSync(old, nm);
  rmSync(tmp, { recursive: true, force: true });
  rmSync(old, { recursive: true, force: true });
}

// Swaps <worktree>/node_modules for hard links to the main checkout's, as scripts/node-modules.sh
// builds them: no tool caches, and npm's hidden lockfile, which it rewrites in place, stays a copy.
function relink(main, path) {
  const { nm, tmp, old } = swapDirs(path);
  mkdirSync(dirname(tmp), { recursive: true });
  try {
    execFileSync('cp', ['-al', join(main, 'node_modules'), tmp], { stdio: 'pipe' });
    for (const cached of ['.vite', '.vite-temp', '.cache']) rmSync(join(tmp, cached), { recursive: true, force: true });
    execFileSync('cp', ['-p', '--remove-destination', join(main, 'node_modules/.package-lock.json'), join(tmp, '.package-lock.json')], { stdio: 'pipe' });
    renameSync(nm, old);
    renameSync(tmp, nm);
  } finally {
    recover(path);
  }
}

function openPrs(repo) {
  try {
    const out = execFileSync(process.env.GH || 'gh',['pr', 'list', '--state', 'open', '--limit', '500', '--json', 'headRefName'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
    return new Set(JSON.parse(out).map((p) => p.headRefName));
  } catch { return null; }
}

// The commits whose main guard logs are still wanted: every one an open release-red issue names, and
// the one the newest release run judged. Null when the issues cannot be listed.
function releaseCommits(repo, cache) {
  let issues;
  try {
    const out = execFileSync(process.env.GH || 'gh', ['issue', 'list', '--label', 'release-red', '--state', 'open', '--limit', '100', '--json', 'title,body,comments'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
    issues = JSON.parse(out);
  } catch { return null; }
  const text = issues.flatMap((i) => [i.title, i.body, ...(i.comments ?? []).map((c) => c.body)]).join('\n');
  // release.sh keeps one <sha>.tsv per commit it runs on, and appends to it.
  const state = process.env.HITL_RELEASE_STATE || join(cache, 'release');
  let runs = [];
  try { runs = readdirSync(state).filter((n) => n.endsWith('.tsv')); } catch { /* no release run yet */ }
  const last = runs.sort((a, b) => newest(join(state, b)) - newest(join(state, a)))[0];
  return [...(text.match(/\b[0-9a-f]{7,40}\b/g) ?? []), ...(last ? [last.slice(0, -4)] : [])];
}

// Whether a main-guard entry, named <short sha>-steps, <short sha>.<kind> or <word>-<short sha>, belongs
// to one of them.
function ofCommit(path, commits) {
  if (basename(dirname(path)) !== 'main-guard') return false;
  const sha = /^(?:[a-z]+-)?([0-9a-f]{7,40})(?=[.-]|$)/.exec(basename(path))?.[1];
  return !!sha && commits.some((c) => c.startsWith(sha) || sha.startsWith(c));
}

// Cache entries that are logs, reports or can be rebuilt. Clones and state files are left out.
function cacheEntries(cache) {
  const list = (dir, keep = () => true) => { try { return readdirSync(join(cache, dir)).filter(keep).map((n) => join(cache, dir, n)); } catch { return []; } };
  const events = list('events').sort((a, b) => newest(b) - newest(a)).slice(1);
  return [
    ...events,
    // The media repository's local store (media-repo.sh) is rebuilt on the next publish.
    ...[join(cache, 'media.git')].filter((p) => existsSync(p)),
    ...list('main-guard', (n) => n !== 'clone' && !n.endsWith('.lock')),
    ...list('feature-media-auto', (n) => /\.(log|issue\.md|reported)$/.test(n)),
    ...list('auto', (n) => /^pr-\d+\.log$/.test(n)),
    ...['gates', 'capture-scenes', 'clip', 'golden-scenes', 'golden-identity-scenes', 'browser-tmp', 'balance', 'pair', 'loop', 'failed'].flatMap((d) => list(d)),
  ];
}

export function cleanup(o) {
  const repo = real(o.repo), cache = real(o.cache), now = Date.now();
  const lines = [];
  const say = (s = '') => lines.push(s);
  // `stuck` folders would not go and are only reported; `failed` is the cleanup itself breaking.
  let removed = 0, failed = 0, stuck = 0;
  const fetched = tryGit(repo, 'fetch', '-q', '--prune', 'origin') !== null;
  const prs = openPrs(repo);
  const released = releaseCommits(repo, cache);
  const blind = !fetched ? 'origin cannot be fetched' : prs === null ? 'the open PRs cannot be listed (gh)'
    : released === null ? 'the open release-red issues cannot be listed (gh)' : null;
  const apply = o.apply && !blind;
  const inUse = pathsInUse();
  const all = worktrees(repo);
  const main = real(all[0].path);
  const kept = keeper(main, main, cache);
  const scratch = join(cache, 'tmp');
  // Scratch ages only in hours the team worked (work-clock.mjs).
  const scratchSince = cutoff(workedHours({ repo: main, cache, now }), o.scratchHours, now);
  const scratchAge = `${o.scratchHours} working hour(s)`;
  const origin = tryGit(repo, 'remote', 'get-url', 'origin');
  const verb = apply ? 'removed' : 'would remove';
  const drop = (label, what, act, folder = false) => {
    if (apply) {
      try { act(); } catch (e) { if (folder) stuck++; else failed++; say(`  FAILED to remove ${what}: ${e.message.split('\n')[0]}`); return false; }
    }
    removed++;
    say(`  ${verb} ${what}${label ? ` (${label})` : ''}`);
    return true;
  };

  say(`cleanup ${new Date(now).toISOString()}: ${apply ? 'removing' : 'report only, nothing is removed'}`);
  if (blind) say(`cannot prove anything safe: ${blind}`);

  say('\nWorktrees');
  const gone = new Set();
  // Deepest first, so a worktree inside another is judged, and gone if it may, before its holder.
  for (const w of [...all].sort((a, b) => b.path.length - a.path.length)) {
    const path = real(w.path);
    if (kept(path)) continue;
    if (w.gone || !existsSync(path)) { say(`  ${w.path}: directory already gone, its record is pruned`); continue; }
    const isScratch = inside(path, scratch);
    const since = isScratch ? scratchSince : now - o.days * DAY;
    let reason = w.locked ? 'locked' : inUse(path) ? 'in use' : unsafe(path, origin)
      ?? (kept.sibling(path) && tryGit(path, 'merge-base', '--is-ancestor', 'HEAD', 'origin/main') === null ? "a lane's sibling, not merged into main" : null)
      ?? (w.branch && prs?.has(w.branch) ? `open PR for ${w.branch}` : touched(path, since) > since ? `changed in the last ${isScratch ? scratchAge : `${o.days} day(s)`}` : null);
    if (!reason) {
      const held = checkouts(path).find((d) => d !== path && !gone.has(d));
      if (held) reason = `holds another checkout, ${held}`;
    }
    if (reason) { say(`  kept ${w.path}: ${reason}`); continue; }
    const extra = ignored(path);
    const label = [w.branch, extra ? `${extra} ignored path(s) go with it` : null].filter(Boolean).join(', ');
    if (drop(label, w.path, () => git(repo, 'worktree', 'remove', path), true)) gone.add(path);
  }
  if (apply) tryGit(repo, 'worktree', 'prune');

  say('\nCopied node_modules, replaced by hard links to the main install');
  const install = installOf(main);
  let saved = 0;
  for (const w of install ? all : []) {
    const path = real(w.path), nm = join(path, 'node_modules');
    if (path === main || gone.has(path)) continue;
    const left = swapDirs(path);
    if (apply && (existsSync(left.tmp) || existsSync(left.old)) && !inUse(nm)) {
      try { recover(path); say(`  cleared what an interrupted swap left in ${path}`); } catch (e) { failed++; say(`  FAILED to recover ${path}: ${e.message.split('\n')[0]}`); }
    }
    // Only a real directory of the same install that does not already share the main checkout's files.
    try {
      if (!lstatSync(nm).isDirectory() || readFileSync(join(nm, '.package-lock.json'), 'utf8') !== install.lock) continue;
      if (lstatSync(join(path, install.probe)).ino === install.ino) continue;
    } catch { continue; }
    const why = w.locked ? 'locked' : inUse(nm) ? 'in use' : tryGit(path, 'status', '--porcelain') === '' ? null : 'loose edits';
    if (why) { say(`  kept ${nm}: ${why}`); continue; }
    const bytes = size(nm);
    if (drop(mb(bytes), `the copy at ${nm}`, () => relink(main, path))) saved += bytes;
  }
  if (saved) say(`  ${mb(saved)} of copies`);

  say('\nMerged local branches');
  const checkedOut = new Set(all.filter((w) => !(apply && gone.has(real(w.path)))).map((w) => w.branch));
  const since = now - o.days * DAY;
  const common = resolve(repo, git(repo, 'rev-parse', '--git-common-dir'));
  const merged = git(repo, 'for-each-ref', '--merged', 'origin/main', '--format=%(refname:short)%09%(objectname)%09%(committerdate:unix)', 'refs/heads')
    .split('\n').filter(Boolean).map((l) => l.split('\t'));
  let held = 0;
  for (const [branch, sha, date] of merged) {
    let logAt = 0;
    try { logAt = lstatSync(join(common, 'logs/refs/heads', branch)).mtimeMs; } catch { /* no reflog */ }
    if (branch === 'main' || branch.startsWith('lab/') || checkedOut.has(branch) || prs?.has(branch) || Math.max(Number(date) * 1000, logAt) > since) { held++; continue; }
    // update-ref with the old value refuses a branch that moved since it was listed.
    drop(sha.slice(0, 8), branch, () => git(repo, 'update-ref', '-d', `refs/heads/${branch}`, sha));
  }
  const unmerged = git(repo, 'for-each-ref', '--no-merged', 'origin/main', '--format=%(refname:short)', 'refs/heads').split('\n').filter(Boolean);
  const local = unmerged.filter((b) => tryGit(repo, 'rev-list', '--count', `refs/heads/${b}`, '--not', '--remotes=origin') !== '0');
  say(`  kept ${held} merged (checked out, open PR, lab, main or newer than ${o.days} day(s)) and ${unmerged.length} unmerged, ${local.length} of them with commits not on GitHub`);
  for (const b of local) say(`    ${b}`);

  say('\nScratch left by finished jobs');
  let entries = [];
  try { entries = readdirSync(scratch); } catch { /* none */ }
  if (!scratchSince) say(`  nothing is ${scratchAge} old: the team has not worked that long since it last stopped, or its work history cannot be read`);
  const registered = all.map((w) => real(w.path));
  for (const name of entries.sort()) {
    const path = join(scratch, name);
    // Agent session directories are tmp-clean.sh's.
    if (name.startsWith('claude-') || newest(path, scratchSince) > scratchSince || inUse(path)) continue;
    // A registered worktree is judged above; an entry holding one that stays, stays.
    if (registered.some((w) => inside(w, path) && !(gone.has(w)))) continue;
    if (registered.includes(path)) continue;
    const work = checkouts(path).filter((d) => !gone.has(d)).map((d) => unsafe(d, origin)).find(Boolean);
    if (work) { say(`  kept ${path}: ${work}`); continue; }
    if (foreign(path)) { say(`  kept ${path}: not from this repo (it holds read-only folders)`); continue; }
    drop(mb(size(path)), path, () => rmSync(path, { recursive: true, force: true }), true);
  }

  say(`\nCaches over ${o.cacheGb} GB, oldest first`);
  const sized = cacheEntries(cache).map((path) => ({ path, bytes: size(path), at: newest(path) }));
  let total = sized.reduce((n, e) => n + e.bytes, 0);
  say(`  ${mb(total)} in logs, reports and rebuildable entries`);
  for (const e of sized.sort((a, b) => a.at - b.at)) {
    if (total <= o.cacheGb * 1e9) break;
    // A running job's entries are recent or open; a record under SMALL frees nothing worth its use.
    if (e.bytes < SMALL || e.at > now - DAY || inUse(e.path) || checkouts(e.path).length) continue;
    if (ofCommit(e.path, released ?? [])) { say(`  kept ${e.path}: logs of a blocked or the newest release`); continue; }
    if (foreign(e.path)) { say(`  kept ${e.path}: not from this repo (it holds read-only folders)`); continue; }
    total -= e.bytes;
    drop(mb(e.bytes), e.path, () => rmSync(e.path, { recursive: true, force: true }), true);
  }

  say(`\n${removed} ${verb}${failed + stuck ? `, ${failed + stuck} failed` : ''}`);
  const report = `${lines.join('\n')}\n`;
  const out = join(cache, 'cleanup');
  mkdirSync(out, { recursive: true });
  const file = join(out, `${new Date(now).toISOString().replace(/[:.]/g, '-')}${apply ? '' : '-report'}.txt`);
  writeFileSync(file, report);
  return { report, file, code: (o.apply && blind) || failed ? 1 : 0 };
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const { report, file, code } = cleanup(options(process.argv.slice(2)));
  process.stdout.write(report);
  console.log(`report kept in ${file}`);
  process.exitCode = code;
}
