# Human in the Loop

Kairosoft-style management sim about an AI-era SaaS company. Three.js isometric diorama in the browser, pure JS simulation underneath.

- Spec: `docs/superpowers/specs/2026-09-23-human-in-the-loop-design.md`
- Plan (tasks, lanes, formulas): `docs/superpowers/plans/2026-09-23-human-in-the-loop.md`
- Contract (state, events, actions): `src/contract/contract.md`. Only the lead edits it.

## Commands

- `npm run dev`: Vite dev server on 5173. `?mock=garage|floor|hq|incident|night` runs against the mock sim; `?seed=N` for a reproducible real game.
- `npm test`: Vitest (sim, contract, balance).
- `npm run balance -- --seeds 100`: bot win/loss table.
- `npm run snap -- --scenario floor --out shots/floor.png`: headless screenshot, exits non-zero on console errors.
- `npm run models`: rebuild `public/models/*.glb` from `blender/` scripts (Blender 5.2, headless).

Every other tool (the PR and review scripts, captures, render checks, balance and pacing tools) has an entry in `docs/toolkit/`, one file per tool, saying who uses it and for what. `npm run toolkit` prints them all (`--grep <word>` finds one), and `docs/toolkit.md` holds the shared guidance. Read both at the start of a session. A PR that adds, removes or changes a tool adds or updates its entry in `docs/toolkit/` and, when a role should reach for it, that role's brief in `.claude/agents/`.

Everything the game does for the player (items, perks, staged moments, props, Yak features, jokes, sounds, interface) is catalogued in `docs/features/` (one file per area; start at its README), with the ids it is built from and how to see each one. A PR that adds, changes or removes something a player can see updates its entry in the same PR. A data-backed entry carries its ids (`id: printer_jam`).

## Team

Message teammates by name with SendMessage. Other sessions that ListAgents shows (other projects, cloud sessions, older gamedev sessions) are not on the team; never message them.

| Name | Lane | Worktree | Owns |
|---|---|---|---|
| team-lead | coordination | the main checkout | talks to the user; the plan, spec, contract, and this file; approves merges; writes no code |
| integrator | integration | the main checkout (branch `main`) | `main.js`, `src/pacing.js`, `src/dev/`, `scripts/snap.js`, `scripts/pace.js`, `index.html`, `package.json`, `vite.config.js`, CI, merges approved PRs into `main` |
| sim | simulation | `../gamedev-sim` | `src/sim/`, `src/data/`, `src/save/`, `tests/`, `scripts/balance.js` |
| art | render and art | `../gamedev-art` | `src/render/`, `blender/`, `public/models/`, `docs/readme/` |
| ui | UI and audio | `../gamedev-ui` | `src/ui/`, `src/audio/`, `docs/design/ui/` |
| video | capture and video | `../gamedev-video` | `scripts/capture-manifest.js`, `scripts/nods-reel.sh`, `scripts/sheet.sh`, `scripts/reels/`, `scripts/feature-media/`, `public/memes/`, `docs/reels.md`: reels, shareable clips, landing page assets and feature-inventory media; requests game fixes from the owning lanes |
| audio | sound | `../gamedev-audio` | `public/audio/`, `src/audio/` (shared with ui), `scripts/trailer/`, `docs/trailer/`, `docs/readme/`; music, sound effects, voice and masters |
| tools | checks and plumbing | `../gamedev-tools` | `blender/checks/`, `scripts/events/`, `scripts/tools/`, `scripts/studio/`, `tests/tools/` |
| tools2 | checks and plumbing | `../gamedev-tools2` | the same paths as tools, on `tools/` branches; team-lead assigns each issue to one of the two |
| perf | performance | `../gamedev-perf` | `scripts/perf/`, `scripts/lib/` |
| reviewer, reviewer2 | review and playtest | any (read-only) | nothing |
| designer | game design and pacing | any (read-only for code) | `docs/proposals/`: balance and game-design calls, recorded on their issues; sim builds them |

- When a permanent member joins or leaves, update this table and the team table in `README.md` in the same PR.
- One owner per fix. When a bug or task is handed to a lane, that lane builds it. A lane asked only to diagnose reports the cause and the owning lane, and doesn't open a fix. If you find someone else is already on it, stop and tell team-lead.
- A feature that spans lanes lands in order, each half in its owner's own PR: the sim half first (behind data or a flag when it has nothing to show yet), then render and UI. Never ship one lane's code inside another lane's PR.
- Keep token use lean: look at contact sheets and crops rather than full frames, grep logs rather than reading them whole, and fan out read-only helper agents only for large audits, on a cheaper model where the tool allows.
- Talk directly: sim and ui about state and action semantics, reason strings, and new events; sim and art about moods, assignments, and event timing; art and ui about palette, fonts, label stacking, and character clicks.
- Go through team-lead for contract changes, disagreements between lanes, and blockers. Integration problems (main.js, merges, the snap and pacing tools) go to integrator.
  - Before a contract PR goes to review, team-lead checks its text against the consuming lanes' open branches and the `designer` teammate's recorded decisions, and lists what was checked in the PR.
  - A balance or game-design call has one owner: sim asks the `designer` teammate, who decides and records it on the issue, and team-lead gets the decision as a digest. Nobody re-asks team-lead on the same thread. A call that changes how the game plays still goes to the user for approval, as a draft with `awaiting-user`.
- Anything that needs the user's eyes or ears (a clip, an audio pick, a visual change they asked for, a decision only they can make) goes to team-lead with the media files and the question. team-lead puts it on the user's review desk and tells them it's there. Don't only mention it in a report.
- Wrap long-running commands (ffmpeg, balance runs) in `timeout`, and nice heavy batch jobs (`nice -n 10`). For renders and captures use `scripts/with-render-lock.sh --gpu --timeout <s> <command>`, which starts the limit when the slot is taken; a `timeout` around it would count the queue too. The machine is shared: a runaway job blocks your own turn, so you never see messages about it, and it starves every lane's CI.
- Don't hold a turn open polling a long job. Start it with `run_in_background` (the harness wakes you when it ends) and do other work or end the turn; never loop `until grep ...; sleep` in the foreground; a background run's completion notice replaces it.
- When the context nudge fires, finish the step you're on, then write your handoff and end the turn with `handoff ready`. Not mid-edit, and not with a message you haven't answered. A running job doesn't hold it up: it survives the compact and still reports to you, so list its task id, its output and what to do with the result. A script compacts you once your inbox is empty and you have no review to answer (a fix you've pushed counts as answered). A handoff names the exact next command to run and has an "Open threads" section: who you're waiting on or owe a reply, and about what. After the compact, restate your paths, open work and open threads in one message, before taking new work.
- An issue whose thread runs long keeps a short current-status block at the top of its body, so a reader gets the state without reading every comment.
- Edit files, in the repo and in memory, with the Edit and Write tools, not python, sed or heredoc rewrites: lane-guard only sees those tools.
- Stop or wait on processes by PID (`$!`, `wait`, `tail --pid`, a lock), never with `pkill -f` or `pgrep -f` on text: the pattern also matches your own shell's command line, so it kills your own command or waits forever.
- When your change alters something other lanes use (a tool or check, a harness, a shared helper, CI, the contract, or a convention), list the affected teammates in the PR's Affects section. When it merges, message only the teammates who must act now (switch commands, stop a workaround, fix something that breaks), with what changed and what to do. Everyone else sees tooling changes when they next merge `main` (the merge-skim hook lists them). Every message starts a turn for its reader, so don't send one that needs no action or reply.
- Tools come in two kinds, owned differently:
  - Domain instruments measure what "good" means in one lane's field: eye cover on a facepalm, balance exit rates, the sweep's rules, VO timing. The expert lane defines and owns them, and commits them under its own paths with a `docs/toolkit/` entry. It may ask `tools` for the harness underneath.
  - Plumbing is everything generic: running over seeds, comparing with main, waiting on jobs, driving a browser, capturing at several sizes, editing PR bodies, caching. `tools` owns it, so specialists spend their time on their own field.
- Before writing a script, search `npm run toolkit -- --grep <word>`. If something close exists, use it, or ask its owner to extend it. If nothing does, don't wait: write what you need, then hand it over. Plumbing goes to `tools` (send the need and point at your script). A domain instrument you'll reuse gets committed with a toolkit entry (a lane with no paths hands it to `tools`). Tell only the lanes that need it now. A probe that fits one task stays a one-off.
- Keep the tools you rely on at the top of your handoff: that's how your next session finds them.
- When a tool fails or doesn't do what its toolkit entry says (a wrong result, a crash, a missing option you needed), tell `tools` (or the lane that owns it) with the command, what you expected and what happened, before working around it. A quiet workaround or one-off leaves the tool broken for the next lane.
- Before starting each new task, merge `origin/main` into your working branch, then skim what changed in the tooling since your last sync (`git log --oneline <last-sync>..origin/main -- scripts blender/checks docs/toolkit docs/toolkit.md src/contract`). Reach for new tools before hand-rolled ones.
- Every instruction or status message names the PR and head (or issue) it's about. An update restates the whole current ask rather than adding a delta, so a reader who was compacted since can act on it alone; never "see above" or "as discussed". Before stopping another agent's job, or when you do, send it a one-line notice.
- Never use `git stash`: every worktree shares one stash stack, so two lanes stashing at once swap each other's work. To set changes aside, commit them to a scratch branch, or copy the files to your scratchpad.
- Read other worktrees for reference; never edit them. Send short messages and keep working; do not idle waiting for replies.
- Team mailbox messages only arrive between turns. After each task, end your turn with your report as your final message: team-lead receives it automatically when your turn ends. Don't also send the same report with SendMessage, or it arrives twice. Use SendMessage for things that can't wait for the end of your turn, and for messages to other teammates. If a turn produced nothing new (for example, you only acknowledged a message), end it with a single word, `idle`, and send nothing else: every message wakes team-lead and costs a full read of its context. Don't send acknowledgements or "nothing new" messages. Batch what you have into one report. team-lead replies with cross-lane news and the go-ahead for the next task.
- Before a report or an action that depends on a PR's state, check it live (`scripts/pr-status.sh`, or `gh pr view <n>`). Messages cross, so an instruction or a status you received may already be out of date. Report only what changed since your last report: new PRs, new results, and decisions you need.

## Rules

- `src/sim/` is pure and deterministic: no `three`, no DOM, no `localStorage`, no `Math.random` or `Date.now`. Randomness goes through `src/sim/rng.js` with its state in game state.
- Render and UI never mutate game state. UI changes state only through `dispatch(state, action)`.
- Every tunable number lives in `src/sim/balance.js`. A balance-test bound over seeded runs rests on evidence from 200 or more seeds, so it sits outside seed-to-seed noise.
- Keep a path open to touch and low-end devices (issue #8): nothing hover-only or keyboard-only in new UI, and new render features must degrade under the Low quality setting.
- Stay in your lane's paths (see the plan's lane table). Need something elsewhere: message its owner. Need a contract change: message the lead.
  - A Claude Code hook (`scripts/hooks/claude/lane-guard.sh`, lanes in `scripts/hooks/claude/lanes.txt`) refuses edits outside your lane. When the owner agrees to a specific edit, add that path to your worktree's exception file, `$(git rev-parse --git-dir)/hitl-lane-allow`, as the refusal message shows. List the owner in the PR's Affects section. The exception file lives in git's own directory, so it never reaches a commit.
- Game text says "company" or "lab", never "startup", except inside a parody joke.
- No em dash characters anywhere (files, commits, messages); a hook blocks them. Do not type the escape sequence for U+2014 either: the hook decodes it.
- Comments describe what non-obvious code does now. No history, dates, or measurements in source.
- Commit on a topic branch in your worktree. Never commit to `main`.
- Changes reach `main` only through pull requests, one per batch, each from a fresh branch named `<lane>/<topic>` cut from `origin/main` (`gh pr create --base main --head <lane>/<topic>`). The pre-push hook (`npm run hooks` installs it) refuses pushes to a branch whose PR has merged or closed.
  - The description lists the task, the commits, the evidence (test output, screenshots or clips) and `Fixes #n` lines. A visual change always has a screenshot, and a change to motion or timing has a clip. Next to each full frame or clip, post a crop of the changed element at full size (a clip gets a strip of per-second crops), so a reviewer judges the change itself, not a thumbnail of the screen.
  - Opening a non-draft PR turns on auto-merge for you (a hook runs `gh pr merge <n> --auto --merge`), and GitHub merges it once every required check passes. Auto CI also turns it on for any ready PR that lacks it, such as one opened from a script, so a PR meant to wait must be a draft or carry `awaiting-user`.
  - Nobody watches PRs in their own session. The PR watch service (`hitl-pr-watch`, `docs/toolkit/pr-watch-service.md`) watches every open PR and messages the lane that must act: the author on a failed required check, a changes-requested verdict, a conflict with main, or the merge; the reviewer with the fewest open reviews when a PR is ready for review. After pushing, end your turn; the message wakes you. Don't arm `wait-for.sh` or `review-queue.mjs --wait`, and don't poll PR state with `sleep` loops. Main does not require branches to be up to date, so leave a behind PR alone and merge main in only on a conflict or a failure a main merge could fix. If you expected a message and none came (its log, `~/.cache/hitl-ci/pr-watch.log`, has a status line every 10 minutes), tell team-lead.
  - A PR that depends on a decision the user hasn't made yet is opened as a draft (`--draft`) with the `awaiting-user` label, without auto-merge, until team-lead confirms the answer.
  - Authors run the gates that fit their change before asking for review (the sweep and stage specs for render work, paired balance runs for sim work, a clip of the whole path for motion) and paste the output into the PR. A tool PR also shows one run each of the documented usage, bad input, an interrupted run and an older checkout, since those are where review finds most tool bugs. A migrated tool shows parity with the one it replaces on the same cases. Once review starts, push only after a verdict, unless the reviewer asks. Reviewers put every nit in the first review.
  - Auto CI (`scripts/auto-ci.sh`, a timer) runs no tests on PRs. It turns on auto-merge and carries a review pass onto a head that only merges main. Nobody runs `ci-pr.sh` by hand (a hook refuses it) except the reviewer's `--allow-bot` Dependabot path.
  - Branch protection requires, on the PR's current head, only `commits`, `smoke` and `review` (posted by the reviewer's verdict). Branches need not be up to date with main. Run `npm run smoke` before pushing. The full suite (vitest, balance, browser, render, golden, phone, tool self-tests) runs when team-lead cuts a release with `scripts/release.sh`, and failures get fixed then; a PR does not wait on it.
  - The reviewer posts each verdict with `scripts/review-verdict.sh`. It writes the PR review and sets the `review` status on the head. A verdict judged from the code alone says so; visual PRs are judged from a screenshot, and motion from a clip.
  - When a new head only merges `main` into an already passed PR, `scripts/review-carry.sh` (run by auto CI) carries the pass forward. Any other change needs a fresh verdict.
  - team-lead approves by posting the verdict on lead and integrator PRs, and settles disagreements.
  - Merges are merge commits (never squash). Conflicts are resolved on the PR branch by merging `main` into it.
  - Small integrator-only changes (main.js, tooling, CI) go through a PR from an `integ/<topic>` branch as well.
  - If PRs start costing real velocity, tell team-lead rather than bypassing them.
  - Never push to a PR's branch after it merges: those commits never reach `main`. Check `gh pr view <n> --json state` before pushing a follow-up, and put post-merge work on a fresh branch from `origin/main` with its own PR.
- Dependabot PRs (author `dependabot[bot]`) are never in `scripts/ci-trusted`: local CI would run the new packages' install scripts. The reviewer reads the diff and the changelogs first (`gh pr diff <n>`, with no install) and posts the verdict. Then they run `scripts/ci-pr.sh <n> --allow-bot --head <sha>` and turn on auto-merge. `--allow-bot` refuses any PR that isn't a same-repo Dependabot PR with only Dependabot's commits, that changes anything other than `package.json`, `package-lock.json` or `.github/workflows/`, or whose head has no review pass.
- The repo is public. Never fetch, install, build, run or open the code of a PR from a fork or an author outside `scripts/ci-trusted`: check `gh pr view <n> --json isCrossRepository,author` first. Report such PRs to team-lead instead. `scripts/ci-pr.sh` enforces this for local CI.
- PR descriptions and comments never contain local paths (`/home/...`, `/tmp/...`, scratchpad paths). Evidence media goes on the PR through `scripts/pr-media.sh <pr> <files>`, which stores it on the `pr-media` branch of the media repository (`human-in-the-loop-media`) and posts markdown that renders on GitHub.
- Commits and PR titles follow Conventional Commits: `type(scope): summary`, imperative, lower case after the colon, no trailing period.
  - Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `style`, `revert`.
  - Scopes: `sim`, `art`, `ui`, `audio`, `integ`, `contract`, `pacing`, `capture`, `docs`, or a feature name.
  - Breaking contract changes add `!` (`feat(contract)!: ...`).
  - No `@name` in commit subjects or bodies (write `officebot`, not `@officebot`): release notes turn them into GitHub mentions that can ping real accounts.
  - Merges do not release. team-lead cuts releases when the time is right with `scripts/release.sh` (semantic-release, 0.x while pre-alpha): it runs the full suite on one commit and publishes and deploys that commit only if it passes, or opens a `release-red` issue naming the failing steps. The commit type decides the version bump: `feat` bumps minor, `fix` and `perf` bump patch.
- PR descriptions follow `.github/pull_request_template.md`. A PR that changes how the game plays (pacing, what pauses the clock, who can speak, rules, balance the player feels) lists it under "Changes to how the game plays", and those need the owner's approval (a draft with `awaiting-user`), even inside a technical fix.
- Commits and PRs carry no Claude attribution: no Co-Authored-By or session lines (`.claude/settings.json` sets both empty).
- Gate every commit on the test command's exit code (`npm run test:push && git commit ...`; `set -e` works only inside a bash script, since in fish it erases a variable and gates nothing), never on grepping its output. A pass means exit 0. `test:push` runs the tests related to what the branch changed, niced and capped at 4 workers, and the pre-push hook runs the same. The full suite runs at release time, so don't run the full `test:fast` or `npm test` by hand to gate a commit. Start a run longer than a few minutes in the background and end the turn.
- Heavy jobs run under `nice -n 10`. Renders, checks and captures start at once, however busy the machine is. Balance, pair and full test runs start through `scripts/tools/wait-quiet.sh -- <command>` (waits for spare cores, 10 minutes at most); `--timing` is only for frame-time measurements, and gives up without running them if the machine is still busy after 10 minutes. Temporary files go under `~/.cache/hitl-ci/tmp` (TMPDIR), never `/tmp`, which is RAM-backed with a file-count cap. Renders, checks and captures run on the GPU; software GL only to simulate a weak device.
- Evidence before claims: when reporting a task done, include the commit hash, the test output, and screenshot paths for visual work.
