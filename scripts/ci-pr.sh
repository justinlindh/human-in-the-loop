#!/usr/bin/env bash
# Local CI for a pull request, posted to the PR as the merge gate. Tests the PR merged into its base
# (GitHub's merge ref) when there is one, else the PR head, in a throwaway worktree.
# Besides the comment it sets the commit status "local-ci" on the PR head (pending while it runs,
# then success or failure, or error when local CI failed only on the machine: exit 3 from ci-local),
# which branch protection can require.
# Usage: scripts/ci-pr.sh <pr-number> [--no-comment] [--head <sha>] [--allow-bot]
#   --no-comment  no comment and no status (a local check)
#   --head        the head to test, such as the commit just pushed: waits until GitHub reports it
#   --allow-bot   run a Dependabot PR (see scripts/ci-bot-check.sh for what qualifies), and only once
#                 its head has a review pass: the reviewer runs it after reading the changelog and the
#                 lockfile diff, since local CI executes the new packages' install scripts
# To stop a run, signal its process group: kill -TERM -<pgid> (the pgid is printed at start). The
# run then stops its local CI, removes its worktree and sets local-ci to error.
# Everything it runs besides this script comes from freshly fetched origin/<base>, never from the
# checkout it was started in: the trust list, helper scripts and local CI itself come from a worktree
# of the base, and local CI runs on the tree under test (the PR merged into that base). A PR that
# changes local CI is also run through its own version. A clean checkout on the base
# branch that is behind updates itself first and starts again.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/tmpdir.sh"

usage="usage: scripts/ci-pr.sh <pr-number> [--no-comment] [--head <sha>] [--allow-bot]"
pr="${1:?$usage}"; shift
orig_args=("$@")
comment=1; want=""; allow_bot=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-comment) comment=0; shift ;;
    --head) want="${2:?$usage}"; shift 2 ;;
    --allow-bot) allow_bot=1; shift ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${CI_WORKTREE_ROOT:-$HOME/.cache/hitl-ci}"
# The run and every step of it go to the team's timing log, tagged with the PR.
source "$(dirname "$0")/lib/timing.sh" 2>/dev/null || timing_log() { :; }
export HITL_PR="$pr"

# A clean checkout on main that is behind origin/main fast-forwards and runs the new copy of this
# script. git replaces files rather than rewriting them, so runs already going keep their own copy.
if [ -z "${CI_PR_UPDATED:-}" ] && [ "$(git -C "$REPO" branch --show-current)" = main ] \
  && [ -z "$(git -C "$REPO" status --porcelain)" ] && git -C "$REPO" fetch -q origin main \
  && [ -n "$(git -C "$REPO" rev-list HEAD..origin/main)" ]; then
  if git -C "$REPO" merge -q --ff-only origin/main; then
    echo "ci-pr: updated this checkout to $(git -C "$REPO" rev-parse --short HEAD); starting again"
    CI_PR_UPDATED=1 exec bash "$REPO/scripts/ci-pr.sh" "$pr" "${orig_args[@]}"
  fi
fi

# Local CI runs the PR's code on this machine (npm install scripts, tests, a dev server, a browser),
# so it only runs PRs from a branch of this repository by an author listed in scripts/ci-trusted.
# Nothing is fetched, checked out or posted for any other PR.
TRUSTED="${CI_TRUSTED_FILE:-}"
TRUSTED_BOTS="${CI_TRUSTED_BOTS_FILE:-}"
# The list's lines, without comments or blanks.
trust_lines() { tr -d '\r' <"$1" 2>/dev/null | sed -e 's/#.*//' -e 's/[[:blank:]]//g' | grep -v '^$'; }
pr_trusted() { # <isCrossRepository> <head repo owner> <author> <repo owner>
  [ "$1" = false ] || { echo "ci-pr: #$pr comes from a fork ($2); not running it" >&2; return 1; }
  [ "$2" = "$4" ] || { echo "ci-pr: #$pr head repository belongs to $2, not $4; not running it" >&2; return 1; }
  if [[ "$3" == app/* ]]; then
    # An app author: gh shows app/<name>; the REST login (<name>[bot], type Bot) is what the list names.
    local rest_login rest_type
    IFS=$'\037' read -r rest_login rest_type < <(gh api "repos/{owner}/{repo}/pulls/$pr" --jq '[.user.login, .user.type] | join("\u001f")')
    [ "${rest_type:-}" = Bot ] && [ "${rest_login:-}" = "${3#app/}[bot]" ] && grep -qxF -- "$rest_login" <(trust_lines "$TRUSTED_BOTS") \
      || { echo "ci-pr: #$pr is by $3, which is not an app in scripts/ci-trusted-bots; not running it" >&2; return 1; }
    return 0
  fi
  grep -qxF -- "$3" <(trust_lines "$TRUSTED") \
    || { echo "ci-pr: #$pr is by $3, who is not in scripts/ci-trusted; not running it" >&2; return 1; }
}
# Fields are split on the unit separator, which read never merges: an empty field stays empty
# instead of shifting the next one (such as the branch name) into its place.
pr_fields="$(gh pr view "$pr" --json isCrossRepository,headRepositoryOwner,author,headRefName,baseRefName \
  --jq '[.isCrossRepository, (.headRepositoryOwner.login // ""), (.author.login // ""), .headRefName, .baseRefName] | map(tostring) | join("\u001f")')"
IFS=$'\037' read -r cross owner author branch pr_base <<<"$pr_fields"
pr_base="${pr_base:-main}"
# The trust list is the base branch's, freshly fetched: not this checkout's, which may be old.
trusted_tmp=""
if [ -z "$TRUSTED" ]; then
  trusted_tmp="$(mktemp)"; TRUSTED="$trusted_tmp"
  git -C "$REPO" fetch -q origin "$pr_base" 2>/dev/null
  git -C "$REPO" show "origin/$pr_base:scripts/ci-trusted" >"$trusted_tmp" 2>/dev/null
fi
bots_tmp=""
if [ -z "$TRUSTED_BOTS" ]; then
  bots_tmp="$(mktemp)"; TRUSTED_BOTS="$bots_tmp"
  git -C "$REPO" show "origin/$pr_base:scripts/ci-trusted-bots" >"$bots_tmp" 2>/dev/null
fi
repo_owner="$(gh repo view --json owner --jq .owner.login)"
[ -n "${cross:-}" ] && [ -n "$repo_owner" ] || { echo "ci-pr: cannot read PR #$pr" >&2; exit 2; }
if [ "$allow_bot" = 1 ]; then
  # gh reports app authors as app/<name>; the REST login (dependabot[bot]) cannot belong to a person.
  IFS=$'\037' read -r bot_login bot_type < <(gh api "repos/{owner}/{repo}/pulls/$pr" --jq '[.user.login, .user.type] | join("\u001f")')
  [ "${bot_login:-}" = 'dependabot[bot]' ] && [ "${bot_type:-}" = Bot ] \
    || { echo "ci-pr: --allow-bot is only for Dependabot PRs; #$pr is by ${bot_login:-unknown}" >&2; exit 2; }
else
  pr_trusted "$cross" "$owner" "$author" "$repo_owner" || { rm -f "$trusted_tmp" "$bots_tmp"; exit 2; }
fi
rm -f "$trusted_tmp" "$bots_tmp"
mkdir -p "$ROOT"
# One run per PR at a time, each in its own worktree: overlapping runs sharing a path deleted
# each other's trees mid-run.
exec 9>"$ROOT/pr-$pr.lock"
flock -n 9 || { echo "ci-pr: another run for #$pr is in progress; not starting a second one" >&2; exit 3; }
echo "ci-pr: #$pr run $$, process group $(ps -o pgid= -p $$ | tr -d ' '); stop it with kill -TERM -<that group>"
WT="$ROOT/pr-$pr-$$"
TOOLS="$ROOT/tools-$pr-$$"

read_pr() { read -r head base title < <(gh pr view "$pr" --json headRefOid,baseRefName,title --jq '[.headRefOid, .baseRefName, .title] | @tsv' | tr '\t' '\037' | awk -F'\037' '{ printf "%s %s %s\n", $1, $2, $3 }'); }
read_pr
[ -n "$head" ] || { echo "ci-pr: cannot read PR #$pr" >&2; exit 2; }
# Right after a push GitHub can still report the previous head for a while.
if [ -n "$want" ]; then
  for _ in $(seq 1 24); do case "$head" in "$want"*) break ;; esac; sleep 5; read_pr; done
  case "$head" in "$want"*) ;; *) echo "ci-pr: GitHub still reports head ${head:0:7} for #$pr, not $want; try again shortly" >&2; exit 2 ;; esac
fi

# Commit status "local-ci" on the PR head: status <state> <description> [target url].
status_final=0
status() {
  [ "$comment" = 1 ] || return 0
  gh api "repos/{owner}/{repo}/statuses/$head" -f state="$1" -f context=local-ci -f description="$2" \
    ${3:+-f target_url="$3"} >/dev/null 2>&1 || echo "ci-pr: could not set the local-ci status" >&2
}

git -C "$REPO" fetch -q origin "$base" "+refs/pull/$pr/head:refs/ci/pr-$pr/head"
# This script is the one piece taken from the checkout it runs in. If it differs from the base
# branch's copy (a checkout that cannot update itself), a posting run refuses; a local check warns.
if ! git -C "$REPO" diff --quiet HEAD "origin/$base" -- scripts/ci-pr.sh; then
  msg="ci-pr: this checkout's scripts/ci-pr.sh differs from origin/$base; update it with git pull --ff-only, or run from a checkout of origin/$base"
  if [ "$comment" = 1 ]; then echo "$msg; not running it" >&2; exit 2; fi
  echo "$msg (a local check, so running anyway)" >&2
fi
[ "$(git -C "$REPO" rev-parse "refs/ci/pr-$pr/head")" = "$head" ] \
  || { echo "ci-pr: refs/pull/$pr/head is not yet $head; try again shortly" >&2; exit 2; }
# The head must also be the tip of the PR's branch in this repository, not only a pull ref.
[ "$(git -C "$REPO" ls-remote origin "refs/heads/$branch" | cut -f1)" = "$head" ] \
  || { echo "ci-pr: ${head:0:7} is not the tip of $branch in this repository; not running it" >&2; exit 2; }
# The author's local branch (worktrees on this machine share refs) must not hold commits the PR
# lacks: that means work not pushed yet, and the run would test something else.
if local_tip="$(git -C "$REPO" rev-parse -q --verify "refs/heads/$branch")" && [ "$local_tip" != "$head" ] \
  && ! git -C "$REPO" merge-base --is-ancestor "$local_tip" "$head"; then
  unpushed="$(git -C "$REPO" rev-list --count "$head..$local_tip")"
  msg="ci-pr: local branch $branch is at ${local_tip:0:7}, with $unpushed commit(s) the PR head ${head:0:7} lacks; push them first"
  if [ "$comment" = 1 ]; then echo "$msg; not running it" >&2; exit 2; fi
  echo "$msg (a local check, so running anyway)" >&2
fi
# Helper scripts (commit check, Dependabot check, review carry) come from a worktree of the base.
git -C "$REPO" worktree add -q --detach "$TOOLS" "origin/$base" || { echo "ci-pr: cannot check out origin/$base" >&2; exit 2; }
trap 'git -C "$REPO" worktree remove --force "$TOOLS" 2>/dev/null' EXIT
if [ "$allow_bot" = 1 ]; then
  bot_mb="$(git -C "$REPO" merge-base "origin/$base" "$head")" || { echo "ci-pr: no merge base for #$pr" >&2; exit 2; }
  bot_tmp="$(mktemp -d)"
  git -C "$REPO" diff --name-only --no-renames "$bot_mb" "$head" >"$bot_tmp/paths"
  git -C "$REPO" log --no-merges --format='%ae' "$bot_mb..$head" >"$bot_tmp/authors"
  bash "$TOOLS/scripts/ci-bot-check.sh" "$bot_login" "$bot_type" "$cross" "$owner" "$repo_owner" "$bot_tmp/paths" "$bot_tmp/authors"
  bot_rc=$?; rm -rf "$bot_tmp"
  [ $bot_rc -eq 0 ] || exit 2
  review_state="$(gh api "repos/{owner}/{repo}/commits/$head/status" --jq '[.statuses[] | select(.context == "review")][0].state // ""')"
  [ "$review_state" = success ] \
    || { echo "ci-pr: #$pr head ${head:0:7} has no review pass (review: ${review_state:-none}); review it first" >&2; exit 2; }
fi
git -C "$REPO" worktree prune
ci_pid=""
cleanup() {
  # Local CI runs in its own process group; stop all of it (tests, browsers, dev servers) too.
  [ -n "$ci_pid" ] && kill -- "-$ci_pid" 2>/dev/null
  git -C "$REPO" worktree remove --force "$WT" 2>/dev/null
  git -C "$REPO" worktree remove --force "$TOOLS" 2>/dev/null
  # A run that stops before its verdict must not leave the status pending forever.
  [ "$status_final" = 1 ] || status error "Local CI stopped before finishing; run it again"
}
trap cleanup EXIT
# A stop signal ends the run through the EXIT trap instead of skipping it.
trap 'exit 143' TERM INT HUP
status pending "Local CI running"

# Changes that cannot affect the game (scripts/ci-skip-paths) get a light gate: the commit check and a
# syntax check of touched .js and .mjs. The list and the classifier come from the base branch, never
# from the PR, so a PR cannot make itself light.
mb="$(git -C "$REPO" merge-base "origin/$base" "refs/ci/pr-$pr/head")"
# --no-renames: a moved file lists its old path too, so moving game code into docs/ is not light.
changed="$(git -C "$REPO" diff --name-only --no-renames "$mb" "refs/ci/pr-$pr/head")"
skip_list="$(mktemp)"; tests_list="$(mktemp)"; classify="$(mktemp)"
git -C "$REPO" show "origin/$base:scripts/ci-skip-paths" >"$skip_list" 2>/dev/null || rm -f "$skip_list"
git -C "$REPO" show "origin/$base:scripts/ci-tests-only-paths" >"$tests_list" 2>/dev/null || rm -f "$tests_list"
if git -C "$REPO" show "origin/$base:scripts/ci-classify.sh" >"$classify" 2>/dev/null; then
  mode="$(printf '%s\n' "$changed" | bash "$classify" "$skip_list" "$tests_list")"
else
  mode=full
fi
rm -f "$skip_list" "$tests_list" "$classify"
echo "ci-pr: #$pr gets the $mode gate"
# The tests tier is the full run without the render, browser and balance checks (see ci-local.sh).
if [ "$mode" = tests ]; then export CI_TIER=tests; else unset CI_TIER; fi
# A dependency update runs more when it reaches the game (ci-local.sh).
if [ "$allow_bot" = 1 ]; then export CI_BOT=1; else unset CI_BOT; fi
if [ "$mode" = light ]; then
  t0=$(date +%s); light_ok=1; table="| step | result |"$'\n'"|---|---|"
  if "$TOOLS/scripts/check-commits.sh" "$mb" "refs/ci/pr-$pr/head" "$title" >/dev/null 2>&1; then table+=$'\n'"| commits | pass |"
  else table+=$'\n'"| commits | FAIL |"; light_ok=0; fi
  syntax=pass
  while IFS= read -r f; do
    case "$f" in *.js|*.mjs) ;; *) continue ;; esac
    tmp="$(mktemp --suffix=".${f##*.}")"
    git -C "$REPO" show "refs/ci/pr-$pr/head:$f" >"$tmp" 2>/dev/null && { node --check "$tmp" >/dev/null 2>&1 || syntax=FAIL; }
    rm -f "$tmp"
  done <<<"$changed"
  [ "$syntax" = pass ] || light_ok=0
  # A light change can't touch the data, so the PR's docs/features/ is checked against the base's.
  features=""; fout=""
  if grep -q '^docs/features/' <<<"$changed" && [ -f "$TOOLS/scripts/features-ids.mjs" ]; then
    fdir="$(mktemp -d)"
    if git -C "$REPO" archive "refs/ci/pr-$pr/head" docs/features 2>/dev/null | tar -x -C "$fdir" 2>/dev/null; then
      # The inventory is plain files: a symlink could point the checker anywhere on the machine.
      if [ -n "$(find "$fdir" -type l -print -quit)" ]; then features=FAIL; light_ok=0; fout="features-ids: docs/features/ holds a symlink; the inventory must be plain files"
      elif fout="$(node "$TOOLS/scripts/features-ids.mjs" --root "$TOOLS" --doc "$fdir/docs/features" 2>&1)"; then features=pass
      else features=FAIL; light_ok=0; fi
      fout="${fout//$fdir\//}"; fout="${fout//$TOOLS\//}"
      fout="$(sed -E 's#/(home|tmp)/[^[:space:]:)]*#<local path>#g' <<<"$fout")"
    fi
    rm -rf "$fdir"
  fi
  table+=$'\n'"| syntax (touched .js/.mjs) | $syntax |"
  [ -n "$features" ] && table+=$'\n'"| features-ids | $features |"
  table+=$'\n'"| tests, build, lifecycle, soak, render checks, balance | skipped: docs-only change |"
  secs=$(( $(date +%s) - t0 )); verdict=$([ $light_ok = 1 ] && echo PASS || echo FAIL)
  body="$(mktemp)"
  { echo "### Local CI: $verdict (light)"; echo; echo "Head \`${head:0:7}\`: every changed file is on scripts/ci-skip-paths, in ${secs}s."; echo; echo "$table"
    [ "$features" = FAIL ] && { echo; echo '```'; echo "$fout"; echo '```'; }
  } >"$body"
  cat "$body"
  url=""; [ "$comment" = 1 ] && url="$(gh pr comment "$pr" --body-file "$body")" && echo "ci-pr: posted to #$pr"
  if [ $light_ok = 1 ]; then status success "skipped: docs-only change (commits, syntax and features-ids checked)" "$url"
  else status failure "Local CI $verdict (light): commits, syntax or features-ids" "$url"; fi
  status_final=1; rm -f "$body"
  [ "$comment" = 1 ] && bash "$TOOLS/scripts/review-carry.sh" "$pr" || true
  [ $light_ok = 1 ]; exit $?
fi
# The tree under test: the head merged into origin/$base fetched just now, so it matches what the
# merge would land on (GitHub's merge ref can lag behind main).
git -C "$REPO" fetch -q origin "$base"
git -C "$REPO" worktree add -q --detach "$WT" "origin/$base"
if ! git -C "$WT" -c user.name=ci -c user.email=ci@localhost -c core.hooksPath=/dev/null merge -q --no-edit "refs/ci/pr-$pr/head" >/dev/null 2>&1; then
  files="$(git -C "$WT" diff --name-only --diff-filter=U | sed 's/^/- `/; s/$/`/')"
  body="$(mktemp)"
  printf '### Local CI: FAIL\n\nHead `%s` does not merge cleanly into `%s`. Conflicting files:\n\n%s\n' "${head:0:7}" "$base" "$files" >"$body"
  # Conflicts only in golden images are resolved by rendering the merge, not by picking a side.
  if [ -z "$(git -C "$WT" diff --name-only --diff-filter=U | grep -v '^blender/checks/golden/[^/]*\.sha256$')" ]; then
    printf '\nOnly golden references conflict. Merge `%s` into the branch and run `scripts/golden-resolve.sh`: it renders those scenes from the merged code, stages them and writes review sheets to post with `scripts/pr-media.sh`.\n' "$base" >>"$body"
  fi
  cat "$body"
  url=""; [ "$comment" = 1 ] && url="$(gh pr comment "$pr" --body-file "$body")" && echo "ci-pr: posted to #$pr"
  status failure "Head does not merge cleanly into $base" "$url"; status_final=1
  rm -f "$body"
  exit 1
fi
base_sha="$(git -C "$REPO" rev-parse --short "origin/$base")"
what="merged into $base at $base_sha"
sha="$(git -C "$WT" rev-parse --short HEAD)"
# Same lockfile as this checkout and a real, complete install there: use it (the checkout hook may
# have copied it in already); otherwise drop what the base's checkout got, and ci-local installs clean.
if cmp -s "$REPO/package-lock.json" "$WT/package-lock.json" && [ -d "$REPO/node_modules" ] && [ ! -L "$REPO/node_modules" ] \
  && (cd "$REPO" && npm ls --depth=0 >/dev/null 2>&1); then
  [ -e "$WT/node_modules" ] || ln -s "$REPO/node_modules" "$WT/node_modules"
else
  rm -rf "$WT/node_modules"
fi
# main's self-tests run from the base worktree and import packages (playwright): they resolve them
# from the tree under test's install, which ci-local makes before any test runs.
rm -rf "$TOOLS/node_modules"; ln -s "$WT/node_modules" "$TOOLS/node_modules"

# The gate is main's local CI (from the base worktree) run on the tree under test, so a PR can never
# loosen the checks it is judged by. A PR that changes local CI itself (ci-local.sh, the scripts it
# runs, its path lists) is also run through its own version, and both must pass.
run_ci() { # <ci-local.sh> <summary file> <kept-log suffix>
  # CI_OWN: the run through the PR's own ci-local.sh (suffix -own) leaves out the heavy checks main's run
  # already made on the same tree; it exists to prove the changed runner works.
  CI_OWN="${3:+1}" CI_DELTA_FILE="${4:-}" CI_KEEP_DIR="$ROOT/failed/pr$pr-${head:0:7}$3" CI_PR_SELFTESTS=1 CI_DIR="$WT" setsid bash "$1" --base "origin/$base" --title "$title" --summary "$2" 9>&- &
  ci_pid=$!
  wait "$ci_pid"; local r=$?
  ci_pid=""
  return $r
}
summary="$(mktemp)"; own_summary=""
# Failed steps' full logs (CI_KEEP_DIR) are kept for a few days, then pruned.
find "$ROOT/failed" -mindepth 1 -maxdepth 1 -mtime +"${CI_KEEP_DAYS:-4}" -exec rm -rf {} + 2>/dev/null || true
t0=$(date +%s)
# Checks whose inputs match the tree this PR last passed in full are skipped (scripts/ci-delta.sh); the run
# of the PR's own ci-local.sh below always runs everything.
delta_file="$(mktemp)"; rm -f "$delta_file"
if [ -f "$TOOLS/scripts/ci-delta.sh" ] && bash "$TOOLS/scripts/ci-delta.sh" "$pr" "$WT" "$delta_file" --repo "$REPO"; then :; else delta_file=""; fi
run_ci "$TOOLS/scripts/ci-local.sh" "$summary" "" "$delta_file"
rc=$?
ci_changes="$(printf '%s\n' "$changed" | grep -E '^scripts/([^/]+\.sh|lib/.+|ci-[a-z-]+-paths)$' || true)"
if [ -n "$ci_changes" ]; then
  echo "ci-pr: #$pr changes local CI itself; running its own version too"
  own_summary="$(mktemp)"
  run_ci "$WT/scripts/ci-local.sh" "$own_summary" -own
  own_rc=$?
  # A code failure in either run outranks a machine failure (3), which outranks a pass.
  if [ $rc -ne 0 ] && [ $rc -ne 3 ]; then :; elif [ $own_rc -ne 0 ] && [ $own_rc -ne 3 ]; then rc=$own_rc
  elif [ $own_rc -eq 3 ]; then rc=3; fi
fi
secs=$(( $(date +%s) - t0 ))
case $rc in 0) verdict=PASS; state=success ;; 3) verdict="ERROR (the machine, not the code)"; state=error ;; *) verdict=FAIL; state=failure ;; esac
# A full pass of a tree the main guard would otherwise run again (not the tests tier, which skips the render checks).
if [ $rc -eq 0 ] && [ "$comment" = 1 ] && [ "${CI_TIER:-}" != tests ]; then
  bash "$TOOLS/scripts/tested-trees.sh" record "$WT" "$pr" "$head" "$base" ${delta_file:+delta} 2>/dev/null || true
fi
# setup_s: everything before local CI (fetching, the worktree, waiting for this PR's lock, installing).
# merge_only: 1 when this head only merged the base into the PR's earlier tested head, 0 for new work, na unknown.
merge_only="$(bash "$TOOLS/scripts/ci-merge-only.sh" "$pr" "$head" "$base" --repo "$REPO" 2>/dev/null || echo na)"
timing_log kind=run tool=ci-pr wall_s=$SECONDS ci_s=$secs setup_s=$(( SECONDS - secs )) exit=$rc merge_only="${merge_only:-na}"

# A machine failure that repeats one from this PR's previous Local CI ERROR may be the code's doing.
repeat=""
if [ $rc -eq 3 ] && [ "$comment" = 1 ]; then
  machine_rows() { grep -oE '\| [^|]+ \| error: machine \([^|]*\)' | sed -E 's/^\| //; s/ +$//' | sort -u; }
  now_rows="$(cat "$summary" ${own_summary:+"$own_summary"} | machine_rows)"
  prev_rows="$(gh pr view "$pr" --json comments --jq '[.comments[] | select(.body | startswith("### Local CI: ERROR"))] | last | .body // ""' 2>/dev/null | machine_rows)"
  [ -n "$prev_rows" ] && repeat="$(comm -12 <(echo "$now_rows") <(echo "$prev_rows") | sed 's/ | error: machine / /' | paste -sd';' - | sed 's/;/; /g')"
fi
body="$(mktemp)"
{
  echo "### Local CI: $verdict"
  echo
  echo "Head \`${head:0:7}\`, tested as \`$sha\` ($what), in ${secs}s."
  echo
  if [ $rc -eq 3 ]; then
    echo "Steps failed twice on the machine (out of disk, memory or GPU), and nothing failed on the code. Run it again when the machine is quieter."
    [ -n "$repeat" ] && echo "The previous run failed the same way ($repeat). A machine failure that repeats may come from the code (a leak, a GPU crash): check with \`npm run ci\` in your worktree."
    echo
  fi
  [ -n "$own_summary" ] && { echo "**main's local CI** (the gate):"; echo; }
  cat "$summary"
  if [ -n "$own_summary" ]; then
    echo
    echo "**This PR's own local CI**, since it changes $(printf '%s\n' "$ci_changes" | sed 's/.*/`&`/' | paste -sd, - | sed 's/,/, /g'):"
    echo
    cat "$own_summary"
  fi
} >"$body"
cat "$body"
url=""; [ "$comment" = 1 ] && url="$(gh pr comment "$pr" --body-file "$body")" && echo "ci-pr: posted to #$pr"
if [ $rc -eq 3 ]; then status error "Local CI could not judge ${sha}: machine failure (out of disk, memory or GPU); re-run" "$url"
else status "$state" "Local CI $verdict in ${secs}s on ${sha} ($what)" "$url"; fi
status_final=1
rm -f "$summary" "$body" ${own_summary:+"$own_summary"}
# A head that only merged main keeps the review pass of the head before it.
[ "$comment" = 1 ] && bash "$TOOLS/scripts/review-carry.sh" "$pr" || true
exit $rc
