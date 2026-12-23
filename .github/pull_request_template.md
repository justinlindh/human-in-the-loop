## What

<!-- One or two sentences: what this PR changes and why. Link the task (e.g. S20, A21, U15) and any design doc. -->

## Changes

<!-- Bullets, grouped by area. Say what a player sees, not just what the code does. -->
-

## Evidence

<!-- Required. Nothing here may be a local path (/home, /tmp, scratchpad). -->
- **Tests:** <!-- exact command and result line, e.g. `npm run test:push`: "Tests 493 passed (493)" -->
- **Screenshots or clips:** <!-- post them with `scripts/pr-media.sh <pr> <files>`, which comments them on the PR; paste the markdown here too or reference the comment -->
- **Gates run:** <!-- the gates that fit this change and their output: sweep and stage specs (render), paired balance runs (sim), a clip of the whole path (motion) -->
- **Tool runs:** <!-- for a PR that adds or changes a tool: one run each of the documented usage, bad input, an interrupted run and an older checkout, and for a replacement tool its parity with the old one on the same cases. Write "not a tool change" otherwise. -->
- **Numbers:** <!-- balance tables, perf (draw calls, frame times), pacing, as relevant -->
- **Not checked, and the weakest point:** <!-- what you didn't run or look at, and where you'd look first for a mistake. "Nothing" is rarely true -->

## Changes to how the game plays

None <!-- or each change a player would notice in how the game plays (pacing, pausing, speech, rules, balance). Anything listed here needs the owner's approval. -->

**Main can be released with only this merged:** yes <!-- or the switch that is off until the other halves are in (for example `B.pacing.smallDecisions`). A half that a player would notice never merges without one. -->

## Affects

<!-- Teammates whose work this changes (a tool, check, harness, shared helper, CI, contract or convention they use), and what each should do. Message each of them when this merges. Write "None" if nothing outside your lane changes. Never write a closing keyword with an issue number here or anywhere outside Closes ("close #n", "fixes #n", "resolves #n"): GitHub closes the issue when this PR merges, even mid-sentence. Write "closes when the fix merges" instead. -->
-

## Checklist

- [ ] Commits and the PR title follow Conventional Commits (`type(scope): summary`)
- [ ] Every commit was gated on the test command's exit code
- [ ] No local paths and no Claude attribution or session lines anywhere in the PR or its commits
- [ ] Stays within the lane's paths (or the owning lane agreed)
- [ ] Contract changes, if any, went through team-lead
- [ ] Affected teammates are listed above and will be messaged on merge
- [ ] A player-visible change updates its entry in its area's file under `docs/features/`

## Closes

<!-- e.g. Fixes #14. Leave empty if none. -->

<!-- Opening a non-draft PR turns on auto-merge automatically, so GitHub merges it once every required check passes
     (smoke, commits, review). When you take a draft out of draft:  gh pr merge <number> --auto --merge
     Check where your PRs stand with scripts/pr-status.sh. -->
