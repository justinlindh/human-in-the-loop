// What the owner dashboard shows, gathered from this machine and GitHub without calling any model:
// open PRs and their checks (one gh call), local CI (the run slots, load, the quiet window), auto
// CI's log tail, each agent's latest tool call (session log tails), token use per
// teammate (scripts/usage-lib.mjs) and the worktrees. collect({ slow }) returns one plain object;
// the slow parts (usage, dirty worktrees) are reused from the last slow pass when `slow` is false.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir, loadavg, cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { logFiles, sessionName, usageSince } from '../usage-lib.mjs';
import { lastActivity } from './lib.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const CI = process.env.HITL_LOCK_DIR ?? join(homedir(), '.cache/hitl-ci');
const PROJECTS = process.env.CLAUDE_PROJECTS ?? join(homedir(), '.claude/projects');
const run = (cmd, args, opts = {}) => {
  // A command that exits non-zero (systemctl is-active on a stopped unit) still says something.
  try { return execFileSync(cmd, args, { cwd: REPO, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'], ...opts }); } catch (e) { return typeof e.stdout === 'string' ? e.stdout : ''; }
};
const read = (p) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function worktrees() {
  return run('git', ['worktree', 'list', '--porcelain']).split('\n\n').filter(Boolean).map((b) => ({
    path: /^worktree (.*)$/m.exec(b)?.[1],
    branch: /^branch refs\/heads\/(.*)$/m.exec(b)?.[1] ?? null,
  })).filter((w) => w.path);
}
// Claude Code names a project folder after its path with every non-alphanumeric character as '-'.
const folder = (p) => p.replace(/[^A-Za-z0-9]/g, '-');

function prs() {
  const out = run('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,headRefName,author,isDraft,statusCheckRollup,updatedAt,url']);
  let list = [];
  try { list = JSON.parse(out || '[]'); } catch { return null; }
  return list.map((p) => ({
    number: p.number, title: p.title, branch: p.headRefName, author: p.author?.login, draft: p.isDraft, updated: p.updatedAt, url: p.url,
    checks: Object.fromEntries((p.statusCheckRollup ?? []).map((c) => [c.context ?? c.name, (c.state ?? c.conclusion ?? c.status ?? '').toLowerCase()])),
  }));
}

function mainStatus() {
  // The newest CI run on main: its commit, and its conclusion, or its status while it runs.
  const out = run('gh', ['run', 'list', '--workflow', 'ci', '--branch', 'main', '--limit', '1', '--json', 'headSha,status,conclusion']);
  try { const [r] = JSON.parse(out); return { sha: r.headSha.slice(0, 7), state: r.conclusion || r.status }; } catch { return null; }
}

function localCi() {
  const slots = Number(run('bash', ['-c', 'source scripts/lib/ci-capacity.sh && ci_runs_going']).trim() || 0);
  const quietPid = Number(read(join(CI, 'quiet.request')).split(/\s+/)[0]);
  return {
    slots, slotMax: Number(process.env.HITL_CI_SLOTS ?? 3), load1: Number(loadavg()[0].toFixed(1)), cores: cpus().length,
    quiet: quietPid && alive(quietPid) ? { pid: quietPid } : null,
    recent: read(join(CI, 'auto/log')).split('\n').slice(-8),
  };
}

let slowCache = { usage: [], dirty: [] };
export async function collect({ slow = false } = {}) {
  const wts = worktrees();
  const folders = new Set(wts.map((w) => folder(w.path)));
  const wanted = (d) => folders.has(d);
  let files = [];
  try { files = logFiles(PROJECTS, wanted); } catch { /* no logs */ }
  const names = new Map();
  for (const f of files) if (f.parent && !names.has(f.parent) && f.mtime > Date.now() - 6 * 3600e3) names.set(f.parent, await sessionName(f.parent));
  const agents = lastActivity(files, (p) => names.get(p) ?? 'lead', { since: Date.now() - 24 * 3600e3 });
  if (slow) {
    let usage = [];
    try { usage = await usageSince(PROJECTS, wanted, new Date(Date.now() - 5 * 3600e3)); } catch { /* keep empty */ }
    const dirty = wts.filter((w) => run('git', ['-C', w.path, 'status', '--porcelain', '-uno']).trim()).map((w) => w.branch ?? w.path.split('/').pop());
    slowCache = { usage, dirty };
  }
  return {
    at: Date.now(),
    main: mainStatus(),
    prs: prs(),
    ci: localCi(),
    agents,
    usage: slowCache.usage,
    worktrees: { count: wts.length, dirty: slowCache.dirty },
  };
}
