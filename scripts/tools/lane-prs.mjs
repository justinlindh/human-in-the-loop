#!/usr/bin/env node
// Keeps the PRs one lane wrote. Used by hitl-autocompact.sh.
// Usage: lane-prs.mjs <name> <team config.json> <repository>
// Stdin: one `<number> <verdict commit or -> <branch>` line per PR. Stdout: `<number> <commit>` for each PR
// whose author lane, as the PR watch service works it out from the branch and the repository's worktrees,
// is <name>. Exit 1 when the team config or the worktrees can't be read.
import { readFileSync } from 'node:fs';
import { authorLane, worktreeBranches } from './pr-watch-service.mjs';

const [name, config, repo] = process.argv.slice(2);
const members = JSON.parse(readFileSync(config, 'utf8')).members.map((m) => m.name);
const worktrees = worktreeBranches(repo);
if (!worktrees.size) throw new Error(`no worktrees in ${repo}`);
for (const line of readFileSync(0, 'utf8').split('\n')) {
  const [number, oid, branch] = line.split(' ');
  if (branch && authorLane(branch, members, worktrees) === name) console.log(`${number} ${oid === '-' ? '' : oid}`);
}
