---
tool: `scripts/tools/branch-lane.sh record`
section: pr
who: the pre-push hook runs it; the PR watch service and the compact gate read its record
covers: scripts/tools/branch-lane.sh
---
Records which teammate pushed a branch, so lanes that share a prefix (ui and ui2, tools and tools2, art and lab-outdoors) are told apart even when the branch only lived in a scratch worktree. `scripts/hooks/pre-push` runs it with git's ref lines on stdin; nobody runs it by hand. The name is `HITL_AGENT_NAME`, else the `--agent-name` of the nearest ancestor process that has one. The record is `HITL_BRANCH_LANES` (default `~/.cache/hitl-ci/branch-lanes`), one `<branch> <name>` line per branch, the last pusher's. A push records nothing when nobody is named, when the branch's prefix is not the name's own (the integrator pushing to a `ui/` branch leaves ui's line), or when it deletes the branch, and it never stops or slows a push. A branch with no line is worked out from worktrees and its prefix, as `pr-watch-service.md` says.
