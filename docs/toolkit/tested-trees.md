---
tool: `scripts/tested-trees.sh record|check`
section: ci
who: integrator, perf
covers: scripts/tested-trees.sh scripts/tested-trees.test.sh
---
The trees local CI has passed, so a later run of the same PR can skip what it already checked. `ci-pr.sh` runs `tested-trees.sh record <worktree> <pr> <head> <base>` after a PASS (not the tests tier, not the light gate): it stores the worktree's tree hash (the PR head merged into the base) under `~/.cache/hitl-ci/tested-trees/<tree>` (`HITL_TESTED_TREES` moves it) and drops records older than 14 days. `check <sha>` prints the record for that commit's tree and exits 0, or exits 1 when there is none. `last <pr>` prints the newest recorded tree of that PR that the repository still has (`ci-delta.sh` compares the next run with it). A pass that skipped checks by delta is recorded with `mode=delta`: `last` accepts it, `check` ignores it, since it is not a full pass. A tree hash covers every file, so an equal tree is the same code however it was reached.
