#!/usr/bin/env node
// Keeps the PRs one lane wrote. Used by hitl-autocompact.sh.
// Usage: lane-prs.mjs <name> <team config.json> <repository>
// Stdin: one `<number> <verdict commit or -> <branch>` line per PR. Stdout: `<number> <commit or ->` for each
// PR whose author lane, as the PR watch service works it out from the push record, the branch and the
// repository's worktrees, is <name>. A branch whose prefix several lanes use, <name> among them, that has no
// push record and that no worktree of theirs has or remembers gets a third field, those lanes joined by commas. Exit 1 when the team config or the
// worktrees can't be read.
import { readFileSync } from 'node:fs';
import { authorLane, pushedLanes, worktreeBranches } from './pr-watch-service.mjs';

const [name, config, repo] = process.argv.slice(2);
const members = JSON.parse(readFileSync(config, 'utf8')).members.map((m) => m.name);
const worktrees = worktreeBranches(repo);
if (!worktrees.size) throw new Error(`no worktrees in ${repo}`);
const pushed = pushedLanes();

// The lanes that push <prefix>/ branches: the prefix itself and its numbered twins, and for art
// lab-outdoors, whose worktrees are named gamedev-art-*.
function lanesOn(prefix) {
  return members.filter((m) => new RegExp(`^${prefix}\\d*$`).test(m) || (prefix === 'art' && m === 'lab-outdoors'));
}

for (const line of readFileSync(0, 'utf8').split('\n')) {
  const [number, oid, branch] = line.split(' ');
  if (!branch) continue;
  const lanes = lanesOn(branch.split('/')[0]);
  const dir = /(?:^|\/)gamedev-([^/]+)$/.exec(worktrees.get(branch) ?? '')?.[1] ?? '';
  const told = lanes.some((m) => dir === m || dir.startsWith(`${m}-`));
  if (lanes.length > 1 && !told && !members.includes(pushed.get(branch))) {
    if (lanes.includes(name)) console.log(`${number} ${oid} ${lanes.join(',')}`);
  } else if (authorLane(branch, members, worktrees, pushed) === name) console.log(`${number} ${oid}`);
}
