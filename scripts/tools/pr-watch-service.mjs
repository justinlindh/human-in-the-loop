#!/usr/bin/env node
// One watcher for every open pull request, in place of each lane's own wait-for.sh and review-queue
// --wait. It reads the shared PR snapshot (pr-snapshot.mjs) and writes a message into a lane's team
// inbox only when that lane must act, in the format SendMessage writes, so an idle lane wakes on it:
//
//   failed     a required check failed on the head          -> the author lane (a Dependabot PR: its reviewer)
//   changes    a changes-requested verdict on the head      -> the author lane
//   conflict   the PR conflicts with main                   -> the author lane (a Dependabot PR: its reviewer)
//   merged     the PR merged (once)                         -> the author lane: at once when somebody
//              must act (its Affects section gives a teammate something to do, an open PR mentions its
//              number, or the lane has an open draft), else held and put on top of that lane's next message
//   closed     the PR closed without merging (once)         -> the author lane
//   ready      required checks green, no verdict on the head -> the reviewer with the fewest open
//              reviews (in turn on a tie); a PR keeps its reviewer for later heads, and the other
//              reviewer is never told. A tools/ PR goes to integrator instead when every reviewer
//              already has two open reviews
//
// It watches this repository and the site repository (SITE) alike; a site PR's messages name the site
// repository, and its record keys start `site#`.
// Drafts and PRs labelled awaiting-user are left to the lead's own watcher. The author lane comes from
// the branch prefix (integ/ integrator, lead/ team-lead, <lane>/ that lane). Lanes that share a prefix
// (tools and tools2; ui, ui2 and ui-clean; art and lab-outdoors) are told apart by the worktree that
// has, or last had, the branch checked out. A site changelog/ branch is video's. Anything else goes to team-lead. A PR keeps the lane found for it; while that is
// team-lead it is worked out again each pass, so a lane that joins the team takes its PRs over.
// Each message is sent once per PR, head and event (state in ~/.cache/hitl-ci/pr-watch-state.json);
// one team-lead heard for a lane or reviewer not on the team is sent to them too once they join.
// The service never pushes, merges or reruns anything.
//
//   node scripts/tools/pr-watch-service.mjs [--once] [--dry-run] [--interval <s>] [--status-every <min>]
//   node scripts/tools/pr-watch-service.mjs --move <pr> <reviewer>
//   --move           hands a PR's review to another reviewer (site#<n> for the site's), instead of
//                    telling them by hand; the next pass applies it
//   --once           one pass, then exit 0
//   --dry-run        print who would be told what on this pass; writes no inbox and no state
//   --interval       seconds between passes (default 60)
//   --status-every   minutes between status lines in the log (default 10), so a dead service shows
// The first pass with no state file records the author events already true without sending them;
// ready PRs still go to their reviewers.
// Env: HITL_TEAMS_DIR (default ~/.claude/teams), HITL_PR_WATCH_STATE, HITL_PR_WATCH_LOG
// (default ~/.cache/hitl-ci/pr-watch.log), HITL_PR_SNAPSHOT (see pr-snapshot.mjs).
// Exit: 0 after --once; 2 bad options, or no team for --once or --dry-run (the service waits for
// one instead); 143/130 on SIGTERM/SIGINT.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ensureFresh, FIELDS, snapshotFile } from './pr-snapshot.mjs';
import { queue, requiredChecks, heldByVerdict, checkState, trustedLogins } from './review-queue.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
export const SITE = 'justinlindh/humanintheloopgame-site';
// Open reviews each reviewer holds before a tools/ PR goes to integrator.
const REVIEWER_LIMIT = 2;
// A PR's id in the record and in summaries: its number in this repository, `site#<n>` in the site's.
const prId = (repo, n) => (repo ? `site#${n}` : `${n}`);
const R = (repo) => (repo ? ['-R', repo] : []);
const cache = join(homedir(), '.cache', 'hitl-ci');
const teamsDir = () => process.env.HITL_TEAMS_DIR || join(homedir(), '.claude', 'teams');
const stateFile = () => process.env.HITL_PR_WATCH_STATE || join(cache, 'pr-watch-state.json');
const logFile = () => process.env.HITL_PR_WATCH_LOG || join(cache, 'pr-watch.log');

const log = (line) => {
  const l = `${new Date().toISOString()} ${line}`;
  try { mkdirSync(dirname(logFile()), { recursive: true }); appendFileSync(logFile(), `${l}\n`); } catch { /* stdout still has it */ }
  console.log(l);
};

// The site's PRs keep a snapshot of their own beside this repository's.
const siteSnapshotFile = () => snapshotFile().replace(/(\.json)?$/, '-site.json');
function ghList(repo) {
  const r = spawnSync('gh', ['pr', 'list', ...R(repo), '--state', 'open', '--limit', '100', '--json', FIELDS], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 60000 });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'gh pr list failed').trim().split('\n').pop());
  return JSON.parse(r.stdout);
}

// The newest team whose config lists team-lead (the directory name changes when the team is
// relaunched), with its reviewers: the members whose names start with "reviewer", in name order.
// Other projects' teams live in the same directory:
// Only this repository's teams count: one with a reviewer, or whose team-lead works in a checkout of this
// repository (a git top level with scripts/hooks/claude/lanes.txt). HITL_PR_WATCH_TEAM (a team directory's
// name or path) pins one team and skips the search.
export function findTeam(dir = teamsDir(), pin = process.env.HITL_PR_WATCH_TEAM) {
  const read = (at) => {
    let cfg;
    try { cfg = JSON.parse(readFileSync(join(at, 'config.json'), 'utf8')); } catch { return null; }
    const members = (cfg.members ?? []).map((m) => m.name);
    if (!members.includes('team-lead')) return null;
    const reviewers = members.filter((n) => n.startsWith('reviewer')).sort();
    const leadCwd = (cfg.members ?? []).find((m) => m.name === 'team-lead')?.cwd ?? null;
    return { dir: at, members, reviewers, createdAt: cfg.createdAt ?? 0, leadCwd };
  };
  if (pin) return read(resolve(dir, pin));
  let best = null;
  for (const name of (() => { try { return readdirSync(dir); } catch { return []; } })()) {
    const team = read(join(dir, name));
    if (!team || (best && team.createdAt <= best.createdAt)) continue;
    if (team.reviewers.length || isCheckout(team.leadCwd)) best = team;
  }
  return best;
}

function isCheckout(cwd) {
  if (!cwd) return false;
  const r = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', timeout: 10000 });
  const top = r.status === 0 ? r.stdout.trim() : '';
  return !!top && existsSync(join(top, 'scripts/hooks/claude/lanes.txt'));
}

// Branch -> the worktree that has it checked out, else the one that last switched to it (from its HEAD
// reflog), so a lane that has moved on to its next branch is still found. A lane's worktree
// (gamedev-*) outranks any other one, so a scratch checkout of its branch doesn't hide who wrote it.
export function worktreeBranches(repo = REPO) {
  const lane = (path) => /(?:^|\/)gamedev-[^/]+$/.test(path ?? '');
  const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout ?? '';
  const out = new Map(), paths = [];
  for (const l of git(repo, 'worktree', 'list', '--porcelain').split('\n')) {
    if (l.startsWith('worktree ')) paths.push(l.slice(9));
    else if (l.startsWith('branch refs/heads/')) out.set(l.slice(18), paths.at(-1));
  }
  const past = new Map();
  for (const path of paths) {
    for (const l of git(path, 'log', '-g', '--date=unix', '--format=%gd %gs', 'HEAD').split('\n')) {
      const m = /^HEAD@\{(\d+)\} checkout: moving from \S+ to (\S+)$/.exec(l);
      if (!m) continue;
      const had = past.get(m[2]), at = Number(m[1]);
      if (!had || (lane(path) === lane(had.path) ? at > had.at : lane(path))) past.set(m[2], { at, path });
    }
  }
  for (const [branch, { path }] of past) if (!out.has(branch) || (lane(path) && !lane(out.get(branch)))) out.set(branch, path);
  return out;
}

// Branch -> the teammate the pre-push hook saw push it (branch-lane.sh). Empty with no record.
export function pushedLanes(file = process.env.HITL_BRANCH_LANES || join(cache, 'branch-lanes')) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { /* none yet */ }
  return new Map(text.split('\n').map((l) => l.split(' ')).filter((p) => p.length === 2));
}

export function authorLane(branch, members, worktrees = new Map(), pushed = new Map()) {
  const prefix = branch.split('/')[0];
  if (prefix === 'dependabot') return null;
  if (prefix === 'integ') return 'integrator';
  if (prefix === 'lead') return 'team-lead';
  if (members.includes(pushed.get(branch))) return pushed.get(branch);
  // Lanes that share a prefix are told apart by the worktree: ../gamedev-<lane> or ../gamedev-<lane>-*,
  // the longest lane name that fits. lab-outdoors works on art/ branches in ../gamedev-art-*.
  const dir = /(?:^|\/)gamedev-([^/]+)$/.exec(worktrees.get(branch) ?? '')?.[1] ?? '';
  const own = members.filter((m) => m.startsWith(prefix) && (dir === m || dir.startsWith(`${m}-`))).sort((a, b) => b.length - a.length)[0];
  if (prefix === 'art' && dir.startsWith('art-') && members.includes('lab-outdoors')) return 'lab-outdoors';
  if (own) return own;
  if (prefix === 'tools') return 'tools';
  return members.includes(prefix) ? prefix : 'team-lead';
}

// A site PR's author lane: the changelog timer's changelog/<day> branches are video's (the changelog
// voice), anything else as in this repository.
export function siteLane(branch, members) {
  return branch.startsWith('changelog/') ? 'video' : authorLane(branch, members);
}

// Required checks (less review) failing on the head, once nothing on the head is still running:
// `name=state`, or [] while anything runs or none failed.
export function failingChecks(pr, required) {
  const rollup = pr.statusCheckRollup ?? [];
  if (rollup.some((c) => c.__typename === 'CheckRun' && c.status !== 'COMPLETED')) return [];
  const names = required ?? rollup.map((c) => c.context ?? c.name).filter((n) => n && n !== 'review' && n !== 'local-ci');
  return names.filter((n) => checkState(pr, n) === 'failure').map((n) => {
    const c = rollup.find((x) => (x.context ?? x.name) === n);
    return `${n}=${String(c.state ?? c.conclusion).toLowerCase()}`;
  });
}

// Lines of an Affects section that give nobody anything to do.
const NO_ACTION = /nothing (to do|is needed|needed|breaks|changes for)|no (action|reply)|in your lane|\basked for this\b/i;

// Whether a PR's Affects section gives a teammate other than its author something to do. A body with no
// such section says nothing either way, so it counts as action.
export function affectsSomeone(body, author, members) {
  const section = /^##[ \t]+Affects[ \t]*$([\s\S]*?)(?=^##[ \t]|(?![\s\S]))/m.exec((body ?? '').replace(/\r/g, ''))?.[1];
  if (section === undefined) return true;
  const names = members.filter((m) => m !== author).map((m) => m.replace(/-/g, '[- ]'));
  const named = new RegExp(`(^|[^\\w/.-])(${[...names, 'all lanes', 'every lane', 'every author', 'everyone', 'whoever', 'anyone'].join('|')})(?![\\w/-]|\\.\\w)`, 'i');
  return section.replace(/<!--[\s\S]*?-->/g, '').split('\n').some((raw) => {
    const line = raw.replace(/[*`]/g, '').replace(/^\s*-\s*/, '').trim();
    if (!line || NO_ACTION.test(line)) return false;
    // "a, b: what to do" names its readers before the colon; a line without that is read whole.
    const head = /^([^:]{1,80}):/.exec(line)?.[1];
    return named.test(head && named.test(head) ? head : head && new RegExp(`(^|\\W)(${author})(\\W|$)`, 'i').test(head) ? '' : line);
  });
}

// The events true for one open PR now, as [{ event, key, to, text }], given the lane resolver and
// the PR's assigned reviewer (assign() picks one when the PR has none).
export function prEvents(pr, { repo = null, required, trusted, lane, assign, verdict, held = (n, head) => heldByVerdict(repo, n, head) }) {
  if (pr.isDraft || (pr.labels ?? []).some((l) => l.name === 'awaiting-user')) return [];
  const n = pr.number, head = pr.headRefOid, h = head.slice(0, 8), br = pr.headRefName, id = prId(repo, n);
  const at = repo ? `Site PR ${repo}#${n} (${br}) at ${h}` : `PR #${n} (${br}) at ${h}`;
  const on = repo ? ` --repo ${repo}` : '';
  const out = [];
  // A ready key names its reviewer, so a PR handed to another reviewer (the first left the team) is told again, to them.
  const tell = (event, to, text) => to && out.push({ event, key: `${id}@${head}:${event}${event === 'ready' ? `>${to}` : ''}`, to, text });
  const author = lane(br);
  const review = checkState(pr, 'review');
  if (review === 'failure') {
    const v = verdict(n);
    tell('changes', author, `${at}: changes requested${v ? ` by ${v.login}: ${v.url}` : ''}. Address them and push; pr-watch follows the new head.`);
  }
  const failing = failingChecks(pr, required);
  if (author) {
    if (pr.mergeable === 'CONFLICTING') tell('conflict', author, repo
      ? `${at} conflicts with main. Merge origin/main into ${br} in your checkout of ${repo} (merge, never rebase) and push.`
      : `${at} conflicts with main. Merge origin/main into ${br} in your worktree (merge, never rebase), run npm run test:push, and push.`);
    if (failing.length) tell('failed', author, `${at}: required check failed: ${failing.join(', ')}. Read the failing job, fix it and push (merge origin/main in first if main may already fix it); pr-watch follows the new head.`);
  } else {
    // A PR with no author lane (Dependabot): its reviewer acts on it, and never runs its code to fix it.
    if (pr.mergeable === 'CONFLICTING') tell('conflict', assign(n), `${at} (a Dependabot PR assigned to you) conflicts with main. Comment "@dependabot rebase" on it; never push to its branch.`);
    if (failing.length) tell('failed', assign(n), `${at} (a Dependabot PR assigned to you): required check failed: ${failing.join(', ')}. Read the failing job (no install). If the bump breaks it, post changes with scripts/review-verdict.sh${on} or close it and tell team-lead; a flake gets a rerun.`);
  }
  const q = queue([pr], trusted, repo, required)[0];
  // The CI group (a required check pending or failing) is not ready; a failure went to the author above.
  // A bot or outside PR is never held by an earlier verdict, as in review-queue.
  if (q && q.group !== 'CI' && (q.group !== 'READY' || !held(n, head))) {
    const how = repo ? {
      READY: `Review it and post the verdict with scripts/review-verdict.sh ${n} pass|changes <body-file>${on}.`,
      DEPENDABOT: `Dependabot: read the diff (gh pr diff ${n}${on}) and the changelogs first, with no install, and post the verdict with scripts/review-verdict.sh${on}.`,
      OUTSIDE: 'A fork or an outside author: never fetch or run it; report it to team-lead.',
    }[q.group] : {
      READY: 'Review it and post the verdict with scripts/review-verdict.sh.',
      DEPENDABOT: `Dependabot: read the diff (gh pr diff ${n}) and the changelogs first, with no install; on a pass, take the --allow-bot path: scripts/ci-pr.sh ${n} --allow-bot --head ${head}, then gh pr merge ${n} --auto --merge.`,
      OUTSIDE: 'A fork or an outside author: never fetch or run it; report it to team-lead.',
    }[q.group];
    tell('ready', assign(n), `${at} is ready for review: ${pr.title}. It is assigned to you; no one else is told. ${how}`);
  }
  return out;
}

// The reviewer's last verdict review, as { sha, login, url, reviewer }; null when there is none, undefined
// when GitHub cannot say. `reviewer` is the teammate its `Reviewer:` line names, when it has one.
function lastVerdict(repo, n) {
  const r = spawnSync('gh', ['api', `repos/${repo ?? '{owner}/{repo}'}/pulls/${n}/reviews?per_page=100`, '--jq',
    '[.[] | select((.body // "") | test("^\\\\*\\\\*Verdict: (pass|changes requested)\\\\*\\\\*"))] | last // empty | "\\(.commit_id) \\(.user.login) \\(.html_url) \\(.body | split("\\n") | map(select(startswith("Reviewer: "))) | first // "" | ltrimstr("Reviewer: ") | rtrimstr("\\r")) \\(.submitted_at)"'], { encoding: 'utf8', cwd: REPO });
  if (r.status !== 0) return undefined;
  const [sha, login, url, reviewer, at] = r.stdout.trim().split(' ');
  return login ? { sha, login, url, reviewer, at } : null;
}

// The open PRs' bodies, drafts and branches, or null when gh cannot say.
function openBodies(repo) {
  const r = spawnSync('gh', ['pr', 'list', ...R(repo), '--state', 'open', '--limit', '100', '--json', 'number,body,isDraft,headRefName'], { encoding: 'utf8', cwd: REPO, maxBuffer: 1 << 27, timeout: 60000 });
  if (r.status !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

// A PR gone from the open list: { state, merge, body } from gh, or null when it cannot be read.
function closedState(repo, n) {
  const r = spawnSync('gh', ['pr', 'view', String(n), '--json', 'state,mergeCommit,body', ...R(repo)], { encoding: 'utf8', cwd: REPO });
  if (r.status !== 0) return null;
  try { const j = JSON.parse(r.stdout); return { state: j.state, merge: j.mergeCommit?.oid?.slice(0, 8) ?? null, body: j.body }; } catch { return null; }
}

// Takes <file>.lock the way the team mailbox does (a directory; one older than 10 s is stale).
async function withLock(file, fn) {
  const lock = `${file}.lock`;
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 10000) { rmSync(lock, { recursive: true, force: true }); continue; } } catch { continue; }
      if (i > 100) throw new Error(`${basename(file)} stays locked`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  try { return fn(); } finally { rmSync(lock, { recursive: true, force: true }); }
}

// Appends one entry to a lane's inbox and reads it back; a write a concurrent writer replaced is
// tried once more. Returns the msg_id, or null when it could not be written.
export async function deliver(teamDir, to, text, summary) {
  const file = join(teamDir, 'inboxes', `${to}.json`);
  mkdirSync(dirname(file), { recursive: true });
  const msg = { from: 'pr-watch', text, summary, timestamp: new Date().toISOString(), msgV: 1, msg_id: randomUUID(), type: 'message', read: false };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await withLock(file, () => {
        let cur = [];
        try { cur = JSON.parse(readFileSync(file, 'utf8')); } catch { /* a new or empty inbox */ }
        if (!Array.isArray(cur)) cur = [];
        if (!cur.some((m) => m.msg_id === msg.msg_id)) cur.push(msg);
        const tmp = `${file}.pr-watch-${process.pid}`;
        writeFileSync(tmp, JSON.stringify(cur, null, 2));
        renameSync(tmp, file);
      });
      // Gone already is fine (drained); present is fine. Only a write nobody read and nobody kept is retried.
      const back = (() => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return []; } })();
      if (back.some((m) => m.msg_id === msg.msg_id) || back.length === 0) return msg.msg_id;
    } catch (e) { log(`deliver to ${to} failed: ${e.message}`); }
  }
  return null;
}

const queued = (teamDir, to, id) => {
  try { return JSON.parse(readFileSync(join(teamDir, 'inboxes', `${to}.json`), 'utf8')).some((m) => m.msg_id === id && !m.read); } catch { return false; }
};

const loadState = () => { try { return JSON.parse(readFileSync(stateFile(), 'utf8')); } catch { return null; } };
function saveState(s) {
  mkdirSync(dirname(stateFile()), { recursive: true });
  const tmp = `${stateFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 1));
  renameSync(tmp, stateFile());
}

// --move appends here rather than writing the record, which a running service would overwrite.
const movesFile = () => `${stateFile()}.moves`;
function takeMoves(dryRun) {
  const read = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
  const taken = `${movesFile()}.taken`;
  if (!dryRun && !existsSync(taken) && existsSync(movesFile())) renameSync(movesFile(), taken);
  const text = dryRun ? read(taken) + read(movesFile()) : read(taken);
  return text.split('\n').map((l) => l.split(' ')).filter((p) => p.length === 3);
}

function move(id, to) {
  const team = findTeam();
  if (!team) return 'no team of this repository to move a review in';
  const pr = loadState()?.open?.[id];
  if (!pr) return `${id} is not an open PR the service watches (a number, or site#<n>)`;
  // assign() keeps integrator for tools/ branches only.
  const can = [...team.reviewers, ...(pr.branch.startsWith('tools/') && team.members.includes('integrator') ? ['integrator'] : [])];
  if (!can.includes(to)) return `${to || 'no one'} cannot take ${id}: give ${can.join(' or ') || 'a team with a reviewer'}`;
  mkdirSync(dirname(movesFile()), { recursive: true });
  appendFileSync(movesFile(), `${id} ${to} ${Date.now()}\n`);
  return null;
}

// One pass: reads the snapshot, works out each event, and sends the ones not sent before.
export async function pass({ team, dryRun = false, maxAgeMs = 60000, force = false }) {
  const fresh = loadState();
  const state = fresh ?? { sent: {}, open: {}, assigned: {}, next: 0, pending: [] };
  const seeding = !fresh && !dryRun;
  const trusted = trustedLogins(join(REPO, 'scripts', 'ci-trusted'));
  const wts = worktreeBranches();
  const pushed = pushedLanes();
  // Among the reviewers on the team now; a PR whose reviewer has left the team gets another. With no
  // reviewer on the team, team-lead hears it.
  const rs = team.reviewers ?? [];
  // Every snapshot is read before any PR is assigned, so a reviewer's load covers both repositories.
  const repos = [];
  for (const repo of [null, SITE]) {
    const snap = await ensureFresh(repo ? { file: siteSnapshotFile(), maxAgeMs, force, fetchPrs: () => ghList(repo) } : { maxAgeMs, force });
    if (!snap) { log(`${repo ?? 'this repository'} skipped: no PR snapshot and GitHub could not be read`); continue; }
    repos.push({ repo, snap, required: requiredChecks(repo), prs: snap.prs.filter((p) => (p.baseRefName ?? 'main') === 'main') });
  }
  // A review is open from the push that asks for it until its verdict; a draft and a PR waiting on the
  // owner are not, nor one sent back to its author by a verdict, a failed check or a conflict (a
  // Dependabot PR has no author, so its stays with the reviewer).
  const waiting = repos.flatMap(({ repo, prs, required }) => prs
    .filter((p) => !p.isDraft && !(p.labels ?? []).some((l) => l.name === 'awaiting-user') && ['none', 'pending'].includes(checkState(p, 'review')))
    .map((p) => ({ repo, id: prId(repo, p.number), n: p.number, head: p.headRefOid,
      sentBack: !p.headRefName.startsWith('dependabot/') && (p.mergeable === 'CONFLICTING' || failingChecks(p, required).length > 0) })));
  // Reviews moved by hand (--move). The new reviewer is told of the current head, even if once before.
  const moved = takeMoves(dryRun);
  // A reviewer who was sent the PR is told it is no longer theirs.
  state.movedAt ??= {};
  const released = [];
  for (const [id, to, at] of moved) {
    const from = state.assigned[id];
    if (from && from !== to && Object.keys(state.sent).some((k) => k.startsWith(`${id}@`) && k.endsWith(`:ready>${from}`))) {
      const it = id.startsWith('site#') ? `Site PR ${SITE}#${id.slice(5)}` : `PR #${id}`;
      released.push({ event: 'released', key: `${id}@${at}:released>${from}`, to: from, text: `${it} (${state.open[id]?.branch}): its review has moved to ${to}. Don't review it.` });
    }
    state.assigned[id] = to;
    state.movedAt[id] = Number(at);
    for (const k of Object.keys(state.sent)) if (k.startsWith(`${id}@`) && k.endsWith(`:ready>${to}`)) delete state.sent[k];
    log(`${dryRun ? 'would move' : 'moved'} ${id} to ${to}`);
  }
  // Whoever gave the last verdict has the next head, however the review reached them. Looked up once
  // for each new head. A verdict given before a --move doesn't count against it.
  state.looked ??= {};
  for (const p of rs.length ? waiting : []) {
    if (state.looked[p.id] === p.head) continue;
    const v = lastVerdict(p.repo, p.n);
    if (v === undefined) continue;
    state.looked[p.id] = p.head;
    if (rs.includes(v?.reviewer) && !(Date.parse(v.at) <= state.movedAt[p.id])) state.assigned[p.id] = v.reviewer;
  }
  const unjudged = waiting.filter((p) => !p.sentBack);
  const load = (r) => unjudged.filter((p) => state.assigned[p.id] === r && !heldByVerdict(p.repo, p.n, p.head)).length;
  // The reviewer with the fewest open reviews; a tie goes round in turn. A tools/ PR goes to
  // integrator instead when every reviewer is at the limit, and stays there.
  const assign = (id, branch) => {
    if (!rs.length) return 'team-lead';
    const spare = branch.startsWith('tools/') && team.members.includes('integrator') ? 'integrator' : null;
    const held = state.assigned[id];
    if (!rs.includes(held) && !(spare && held === spare)) {
      const loads = rs.map(load), least = Math.min(...loads);
      if (spare && least >= REVIEWER_LIMIT) state.assigned[id] = spare;
      else {
        let i = state.next % rs.length;
        while (loads[i] !== least) i = (i + 1) % rs.length;
        state.assigned[id] = rs[i];
        state.next = i + 1;
      }
    }
    return state.assigned[id];
  };
  // An event is owed until it is sent. One team-lead heard for a lane or reviewer that was not on the
  // team is owed to them once they join; what a first pass only recorded stays unsent.
  const owed = (key, to) => {
    const was = state.sent[key];
    return !was || (!was.seeded && was.to === 'team-lead' && to !== 'team-lead');
  };
  const events = [...released];
  for (const { repo, snap, prs, required } of repos) {
    // A PR's lane is fixed once found, so a later branch switch in a worktree can't move it. team-lead
    // may only be standing in for a lane not yet on the team, and the branch prefix's own lane for one
    // that shares it, so those two are worked out again each pass.
    const laneFor = (br, kept) => {
      // Who pushed it settles it, over a lane worked out earlier.
      if (kept && kept !== 'team-lead' && kept !== br.split('/')[0] && (repo || !team.members.includes(pushed.get(br)))) return kept;
      const now = repo ? siteLane(br, team.members) : authorLane(br, team.members, wts, pushed);
      return now === 'team-lead' && kept ? kept : now;
    };
    const lane = (br) => {
      const pr = prs.find((p) => p.headRefName === br);
      return laneFor(br, state.open[prId(repo, pr?.number)]?.lane);
    };
    // The verdict review is looked up only for a changes message still owed.
    const verdictFor = (pr) => (n) => (owed(`${prId(repo, n)}@${pr.headRefOid}:changes`, lane(pr.headRefName)) ? lastVerdict(repo, n) : null);
    for (const pr of prs) {
      events.push(...prEvents(pr, { repo, required, trusted, lane, assign: (n) => assign(prId(repo, n), pr.headRefName), verdict: verdictFor(pr) }));
      state.open[prId(repo, pr.number)] = { branch: pr.headRefName, lane: lane(pr.headRefName), head: pr.headRefOid, ...(repo ? { repo } : {}) };
    }
    // Gone from the open list: merged or closed, told once.
    const openNow = new Set(prs.map((p) => prId(repo, p.number)));
    for (const [id, info] of Object.entries(state.open)) {
      if ((info.repo ?? null) !== repo || openNow.has(id) || snap.isStale) continue;
      const n = id.replace(/^site#/, '');
      const c = closedState(repo, n);
      if (!c || c.state === 'OPEN') continue;
      delete state.open[id];
      delete state.assigned[id];
      delete state.looked[id];
      delete state.movedAt?.[id];
      if (!info.lane) continue;
      const to = laneFor(info.branch, info.lane);
      const it = repo ? `Site PR ${repo}#${n} (${info.branch})` : `PR #${n} (${info.branch})`;
      const merged = `${it} merged${c.merge ? ` at ${c.merge}` : ''}.`;
      // Held only when nothing says somebody must act: no teammate in Affects, no open PR naming this
      // one, no draft of the lane's that may be waiting for it.
      // Bodies are read here, not kept in the shared snapshot; unreadable counts as somebody waiting.
      const waiting = () => {
        const bodies = openBodies(repo);
        return !bodies || bodies.some((p) => new RegExp(`#${n}(?!\\d)`).test(p.body ?? '') || (p.isDraft && laneFor(p.headRefName, state.open[prId(repo, p.number)]?.lane) === to));
      };
      const quiet = c.state === 'MERGED' && !affectsSomeone(c.body, to, team.members) && !waiting() ? merged : undefined;
      if (c.state === 'MERGED') events.push({ event: 'merged', key: `${id}:merged`, to, quiet, text: `${merged} Message the teammates its Affects section names who must act now; nothing else to watch.` });
      else events.push({ event: 'closed', key: `${id}:closed`, to, text: `${it} was closed without merging.` });
    }
  }
  // Holds first, so a message to the same lane in this pass carries them.
  state.held ??= {};
  for (const e of events.filter((x) => x.quiet && owed(x.key, x.to))) {
    if (dryRun) { console.log(`would hold for ${e.to}: ${e.quiet}`); continue; }
    (state.held[e.to] ??= []).push({ key: e.key, line: e.quiet });
    state.sent[e.key] = { at: Date.now(), to: e.to };
    log(`merged ${e.key} -> ${e.to} held`);
  }
  for (const e of events) {
    if (e.quiet || !owed(e.key, e.to)) continue;
    if (dryRun) { console.log(`would tell ${e.to}: ${e.text}`); continue; }
    // A first pass records the author events already true; a ready PR still gets its reviewer, so a
    // lost record never leaves the queue silent.
    if (seeding && e.event !== 'ready') { state.sent[e.key] = { at: Date.now(), to: e.to, seeded: true }; continue; }
    const held = state.held[e.to] ?? [];
    const top = held.length ? `Merged since your last message, with nothing for anyone to do:\n${held.map((h) => `- ${h.line}`).join('\n')}\n\n` : '';
    const id = await deliver(team.dir, e.to, top + e.text, `pr-watch: ${e.key.split(/[@:]/)[0].replace(/^(\d)/, '#$1')} ${e.event}`);
    state.sent[e.key] = { at: Date.now(), to: e.to, id };
    if (id && held.length) {
      for (const h of held) log(`held ${h.key} -> ${e.to} went out with ${e.key} (${id})`);
      delete state.held[e.to];
    }
    log(`${e.event} ${e.key} -> ${e.to} ${id ? `sent ${id}` : 'NOT WRITTEN'}`);
    if (id) state.pending.push({ to: e.to, id, key: e.key, at: Date.now() });
  }
  if (seeding) log(`first pass: recorded ${events.filter((e) => e.event !== 'ready').length} author event(s) already true without sending them`);
  // A PR that has left the open list and been told about needs no record.
  const done = new Set(Object.keys(state.sent).filter((k) => /^(site#)?\d+:(merged|closed)$/.test(k)).map((k) => k.split(':')[0]).filter((n) => !state.open[n]));
  for (const k of Object.keys(state.sent)) if (done.has(k.split(/[@:]/)[0])) delete state.sent[k];
  // A message still queued 10 minutes on is logged once as undelivered (its lane isn't running);
  // it stays in the inbox and is never sent again.
  state.pending = state.pending.filter((p) => {
    if (!queued(team.dir, p.to, p.id)) return false;
    if (Date.now() - p.at < 600000) return true;
    log(`undelivered ${p.key} -> ${p.to} (${p.id} still queued after 10 min)`);
    return false;
  });
  if (!dryRun) {
    saveState(state);
    // Only once the record holds them, so a pass that dies keeps its moves for the next.
    rmSync(`${movesFile()}.taken`, { force: true });
  }
  return state;
}

// A digest of the watcher's own code: `entry` and every relative import under it. A file that can't be
// read counts as empty, so a checkout caught half-written reads as changed.
export function codeStamp(entry = fileURLToPath(import.meta.url)) {
  const seen = new Set(), todo = [entry], hash = createHash('sha256');
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { /* gone: the digest says so */ }
    hash.update(`${file}\0${text}\0`);
    for (const [, path] of text.matchAll(/^(?:import|export)\b[^'"\n]*?\bfrom\s+'(\.[^']+)'/gm)) todo.push(resolve(dirname(file), path));
  }
  return hash.digest('hex');
}

async function main(argv) {
  const usage = 'usage: node scripts/tools/pr-watch-service.mjs [--once] [--dry-run] [--interval <s>] [--status-every <min>] | --move <pr> <reviewer>';
  let v, rest;
  try { ({ values: v, positionals: rest } = parseArgs({ args: argv, allowPositionals: true, options: { once: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, interval: { type: 'string' }, 'status-every': { type: 'string' }, move: { type: 'string' } } })); }
  catch (e) { console.error(`pr-watch: ${e.message}\n${usage}`); return 2; }
  if (v.move !== undefined) {
    if (rest.length !== 1 || Object.keys(v).length !== 1) { console.error(`pr-watch: --move takes a PR and a reviewer, and nothing else\n${usage}`); return 2; }
    const id = v.move.replace(/^#/, ''), refused = move(id, rest[0]);
    if (refused) { console.error(`pr-watch: ${refused}`); return 2; }
    console.log(`pr-watch: ${id} moves to ${rest[0]} on the service's next pass, which tells them if the head is ready for review`);
    return 0;
  }
  if (rest.length) { console.error(`pr-watch: unexpected ${rest.join(' ')}\n${usage}`); return 2; }
  const interval = Number(v.interval ?? 60), statusEvery = Number(v['status-every'] ?? 10);
  if (!(interval >= 15) || !(statusEvery > 0)) { console.error('pr-watch: --interval wants 15 s or more and --status-every a positive number of minutes'); return 2; }
  const pin = process.env.HITL_PR_WATCH_TEAM;
  const noTeam = pin ? `the pinned team ${pin} (HITL_PR_WATCH_TEAM) is not in ${teamsDir()} or does not list team-lead` : `no team of this repository in ${teamsDir()} (one with a reviewer, or whose team-lead works in a checkout of it)`;
  const noReviewers = (team) => `WARNING: team ${basename(team.dir)} has no reviewers: every ready PR goes to team-lead${pin ? '' : ' (pin a team with HITL_PR_WATCH_TEAM)'}`;
  // A one-shot pass reads GitHub, not a snapshot up to an interval old.
  if (v['dry-run'] || v.once) {
    const team = findTeam();
    if (!team) { console.error(`pr-watch: ${noTeam}`); return 2; }
    if (!team.reviewers.length) console.error(`pr-watch: ${noReviewers(team)}`);
    await pass({ team, dryRun: !!v['dry-run'], maxAgeMs: interval * 1000, force: true });
    return 0;
  }
  log(`started: every ${interval} s`);
  // Under systemd (which sets INVOCATION_ID and restarts the unit), a change to the code it runs ends
  // the service between passes, so the next start has the new code.
  const loaded = codeStamp();
  // The team is looked up every pass: a relaunch moves it, and with none (between launches) the
  // service waits rather than exiting into a restart loop.
  let lastStatus = 0, passes = 0, teamDir = null;
  for (;;) {
    const team = findTeam();
    if (!team) { if (teamDir !== '') log(`waiting: ${noTeam}`); teamDir = ''; }
    else {
      if (team.dir !== teamDir) log(`team ${basename(team.dir)}${pin ? ' (pinned)' : ''}, lead in ${team.leadCwd ?? 'an unknown directory'}, reviewers: ${team.reviewers.join(', ') || 'none'}`);
      if (team.dir !== teamDir && !team.reviewers.length) log(noReviewers(team));
      teamDir = team.dir;
      try { await pass({ team, maxAgeMs: interval * 1000 }); passes++; } catch (e) { log(`pass failed: ${e.stack ?? e.message}`); }
    }
    if (Date.now() - lastStatus >= statusEvery * 60000) {
      const s = loadState();
      if (team && !team.reviewers.length) log(noReviewers(team));
      log(`status: alive, ${passes} pass(es), ${teamDir ? `team ${basename(teamDir)}` : 'no team'}, ${Object.keys(s?.open ?? {}).length} open PR(s) watched, ${s?.pending?.length ?? 0} message(s) waiting to be read`);
      lastStatus = Date.now();
    }
    await new Promise((r) => setTimeout(r, interval * 1000));
    if (process.env.INVOCATION_ID && codeStamp() !== loaded) { log('code changed: exiting for systemd to restart it'); return 0; }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [s, c] of [['SIGINT', 130], ['SIGTERM', 143]]) process.on(s, () => process.exit(c));
  // gh names this repository as {owner}/{repo} from the working directory.
  process.chdir(REPO);
  process.exit(await main(process.argv.slice(2)));
}
