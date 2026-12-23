#!/usr/bin/env node
// Keeps the PRs one lane wrote. Used by hitl-autocompact.sh.
// Usage: lane-prs.mjs <name> <team config.json> <repository>
// Stdin: one `<number> <verdict commit or -> <branch>` line per PR. Stdout: `<number> <commit>` for each PR
// whose author lane, as the PR watch service works it out from the branch and the repository's worktrees,
// is <name>. A branch whose prefix several lanes use and that no worktree of theirs has or remembers is
// listed for each of them. Exit 1 when the team config or the worktrees can't be read.
import { readFileSync } from 'node:fs';
import { authorLane, worktreeBranches } from './pr-watch-service.mjs';

const [name, config, repo] = process.argv.slice(2);
const members = JSON.parse(readFileSync(config, 'utf8')).members.map((m) => m.name);
const worktrees = worktreeBranches(repo);
if (!worktrees.size) throw new Error(`no worktrees in ${repo}`);

// The lanes that push <prefix>/ branches: the prefix itself and its numbered twins, and for art
// lab-outdoors, whose worktrees are named gamedev-art-*.
function lanesOn(prefix) {
  return members.filter((m) => new RegExp(`^${prefix}\\d*$`).test(m) || (prefix === 'art' && m === 'lab-outdoors'));
}

function mine(branch) {
  const prefix = branch.split('/')[0];
  const lanes = lanesOn(prefix);
  const dir = /(?:^|\/)gamedev-([^/]+)$/.exec(worktrees.get(branch) ?? '')?.[1] ?? '';
  const told = lanes.some((m) => dir === m || dir.startsWith(`${m}-`));
  // Unknown writer: counting it for each holds a lane too many rather than compact the one that wrote it.
  if (lanes.length > 1 && !told) return lanes.includes(name);
  return authorLane(branch, members, worktrees) === name;
}

for (const line of readFileSync(0, 'utf8').split('\n')) {
  const [number, oid, branch] = line.split(' ');
  if (branch && mine(branch)) console.log(`${number} ${oid === '-' ? '' : oid}`);
}
