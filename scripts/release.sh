#!/usr/bin/env bash
# Cuts a release: runs the whole suite on a commit of main and publishes it only if everything passes.
# PRs merge on the quick `smoke` check (scripts/smoke.sh); this is where the rest runs, on this machine
# (it has the GPU): the full vitest suite, balance, the browser checks, render checks, golden, phone check,
# the scene sweep and the tool self-tests. That is the main guard's run (scripts/main-guard.sh), run on
# demand at one commit and posting nothing itself. The era exit test and balance are started on GitHub's
# runners for that commit (scripts/release-remote.sh) and collected by the run; they run here when GitHub
# fails or takes too long, and on --resume. HITL_RELEASE_GITHUB=0 keeps everything here.
#   all green  the commit gets the `release-gate` status and release.yml is dispatched for it and waited
#              for: it makes the commit the `release` branch, semantic-release tags the next version from
#              there and Pages deploys it; a failed workflow is a release-red issue like a red suite
#   published, not deployed  the version is out and the site is still the old one: a deploy-red issue
#              names the command that deploys again, and the exit is 3
#   anything red, or the run cannot judge  nothing is published; one issue labelled release-red opens (or
#              takes a comment) naming the commit and the failing steps
# Usage: scripts/release.sh [--sha <rev>] [--dry-run]
#        scripts/release.sh --resume --sha <rev> [--dry-run]
#   --sha      release this commit instead of origin/main's tip. A commit that does not exist or is
#              not on origin/main exits 2 and nothing runs
#   --resume   run only the steps that have not passed on this commit, and publish if every step then
#              has. A pass is reused when it is under 12 hours old and ran with the same node and
#              installed packages (scripts/tools/step-ledger.sh); anything unclear runs again. A step
#              that has failed twice on the commit stops the release, and so does one that has
#              failed on the machine twice without passing since.
#   --dry-run  run the suite, then print what would happen: no status, no issue, and release.yml is only
#              asked for its own dry run (it prints the next version and publishes nothing)
# Env: RELEASE_GUARD replaces the suite command (tests), RELEASE_REPO the repository for gh calls,
# HITL_RELEASE_STATE where each commit's step results are kept (default ~/.cache/hitl-ci/release).
set -uo pipefail
usage="usage: scripts/release.sh [--sha <rev>] [--dry-run] | --resume --sha <rev> [--dry-run]"
sha_arg=""; dry=0; resume=0
while [ $# -gt 0 ]; do
  case "$1" in
    --sha) [ -n "${2:-}" ] || { echo "$usage" >&2; exit 2; }; sha_arg="$2"; shift 2 ;;
    --resume) resume=1; shift ;;
    --dry-run) dry=1; shift ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
[ $resume = 0 ] || [ -n "$sha_arg" ] || { echo "release: --resume needs --sha, the commit to finish" >&2; echo "$usage" >&2; exit 2; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/tools/step-ledger.sh"
source "$here/tools/prewarm-step.sh"
NICE10="$here/nice10.sh"
cd "$(git rev-parse --show-toplevel)" || exit 2
git fetch -q origin main || { echo "release: cannot fetch origin/main" >&2; exit 2; }
sha="$(git rev-parse --verify -q "${sha_arg:-origin/main}^{commit}")" || { echo "release: no such commit: ${sha_arg:-origin/main}" >&2; exit 2; }
git merge-base --is-ancestor "$sha" origin/main || { echo "release: ${sha:0:8} is not on origin/main, so it is not released" >&2; exit 2; }
short="${sha:0:8}"
subject="$(git log -1 --format=%s "$sha")"
log="$(mktemp "${TMPDIR:-/tmp}/release.XXXXXX")"; trap 'rm -f "$log"' EXIT
state="${HITL_RELEASE_STATE:-$HOME/.cache/hitl-ci/release}"
ledger="$state/$sha.tsv"
mkdir -p "$state" 2>/dev/null && touch "$ledger" 2>/dev/null || { echo "release: cannot write $ledger; no step results are kept"; ledger=""; }
run_id="$(date -u +%m%d-%H%M%S)-$$"
if [ $resume = 1 ]; then
  twice="$(ledger_failed_twice "$ledger" | paste -sd, -)"
  if [ -n "$twice" ]; then
    echo "release: $short is NOT released: failed twice on this commit: $twice. Fix it, or revert, and release the new commit." >&2
    exit 1
  fi
  sick="$(ledger_machine_twice "$ledger" | paste -sd, -)"
  if [ -n "$sick" ]; then
    echo "release: $short is NOT released: failed on the machine (disk, memory, GPU or a lock) twice: $sick. Fix the machine, then run without --resume." >&2
    exit 1
  fi
  [ -z "$ledger" ] || [ ! -s "$ledger" ] || ledger_readable "$ledger" || echo "release: the record for $short has a broken line, so every step runs"
  echo "release: resuming $short ($subject): running what has not passed (run $run_id)"
else
  echo "release: running the whole suite on $short ($subject)"
fi
export HITL_STEP_LEDGER="$ledger" HITL_STEP_RUN="$run_id" HITL_STEP_RESUME="$resume"
# The whole-game tests in tests/sim and balance start on GitHub now, for this commit, while the rest runs here; local
# CI collects them, and runs them itself when GitHub does not deliver. A resumed run stays here.
remote=""
if [ $resume = 0 ] && [ "${HITL_RELEASE_GITHUB:-1}" != 0 ] && { [ -z "${RELEASE_GUARD:-}" ] || [ -n "${HITL_REMOTE_BALANCE:-}" ]; }; then
  remote="$(mktemp -d "${TMPDIR:-/tmp}/release-remote.XXXXXX")" || exit 2
  bash "$here/release-remote.sh" start "$remote" "$sha" &
  remote_pid=$!
  # Leaving early cancels a run still going.
  trap 'kill "$remote_pid" 2>/dev/null; wait "$remote_pid" 2>/dev/null; rm -rf "$log" "$remote"' EXIT
  export HITL_RELEASE_REMOTE="$remote"
  echo "release: the whole-game tests in tests/sim and test:balance started on GitHub for $short"
fi
t0=$SECONDS
if [ -n "${RELEASE_GUARD:-}" ]; then guard=(bash -c "$RELEASE_GUARD"); else guard=(bash scripts/main-guard.sh --sha "$sha" --no-post --no-bisect); fi
# The cache is warmed here, after the publish, so the guard must not warm it first.
MAIN_GUARD_NO_PREWARM=1 "${guard[@]}" >"$log" 2>&1
rc=$?
secs=$(( SECONDS - t0 ))
cat "$log"
unset HITL_STEP_LEDGER HITL_STEP_RUN HITL_STEP_RESUME HITL_RELEASE_REMOTE
# Steps meant for GitHub that played here, each with its reason.
[ -z "$remote" ] || [ ! -f "$remote/notes" ] || cat "$remote/notes"
# Which steps this run took from earlier ones, and which passed only after failing on this commit.
reused=""; second=""; machine=""
if [ -f "$ledger" ]; then
  reused="$(awk -F'\t' -v run="$run_id" '
    $5 == "pass" { from[$4] = $2 }
    $5 == "reused" && $2 == run { by[from[$4]] = by[from[$4]] " " $4 }
    END { for (r in by) printf "release: reused from run %s:%s\n", r, by[r] }' "$ledger" | sort)"
  machine="$(awk -F'\t' '$5 == "machine" || $5 == "recovered" { printf "%s (run %s%s)\n", $4, $2, $5 == "recovered" ? ", passed on the retry" : "" }' "$ledger" | paste -sd';' - | sed 's/;/; /g')"
  second="$(awk -F'\t' '
    $5 == "fail" || $5 == "machine" || $5 == "recovered" || $5 == "retried" { if (!($4 in bad)) bad[$4] = $2 }
    $5 == "pass" && ($4 in bad) { late[$4] = bad[$4] }
    END { for (s in late) printf "%s (failed in run %s)\n", s, late[s] }' "$ledger" | sort | paste -sd';' - | sed 's/;/; /g')"
fi
[ -z "$reused" ] || echo "$reused"
[ -z "$second" ] || echo "release: passed only on a second try: $second"
[ -z "$machine" ] || echo "release: failures of the machine on this commit: $machine"
# Only a report: it never changes how the release ends.
[ -z "$ledger" ] || timeout 60 node "$here/tools/release-times.mjs" --run "$run_id" --state "$state" --sha "$sha" --remote "${remote:-none}" 2>&1 || true
verdict=""
if grep -q "another guard is running" "$log"; then echo "release: the main guard is running; wait for it to finish" >&2; exit 2
elif [ $rc -eq 0 ] && grep -q " PASS in " "$log"; then verdict=pass
elif grep -q "could not judge" "$log"; then verdict=unjudged
else verdict=fail; fi
what="$(sed -n 's/^main-guard: [0-9a-f]* FAIL (\(.*\)) in [0-9]*s$/\1/p' "$log" | head -n 1)"
[ -n "$what" ] || what="$([ "$verdict" = unjudged ] && sed -n 's/^main-guard: could not judge [0-9a-f]* (\(.*\)); no verdict$/\1/p' "$log" | head -n 1 || true)"
[ -n "$what" ] || what="see the run's log"
sick="$(ledger_machine_twice "$ledger" | paste -sd, -)"
[ "$verdict" = pass ] || [ -z "$sick" ] || what="$what; failed on the machine twice, so --resume stops here: $sick"
# A resumed run publishes only when nothing on record is still failing: a step that failed before and was
# skipped this time has not passed.
if [ $resume = 1 ] && [ "$verdict" = pass ]; then
  left="$(ledger_outstanding "$ledger" | paste -sd, -)"
  [ -z "$left" ] || { verdict=fail; what="failed earlier on this commit and not passed since: $left (a run without --resume judges it afresh)"; }
fi

repo=(); slug='{owner}/{repo}'
[ -n "${RELEASE_REPO:-}" ] && { repo=(--repo "$RELEASE_REPO"); slug="$RELEASE_REPO"; }

# Dispatches release.yml for the commit and waits for its result: 0 published (or the dry run finished), 1 the
# workflow failed, 2 it could not be started or found. The workflow makes the tested commit the `release`
# branch and releases from that, so a main that has moved on does not matter.
run_url=""
dispatch() { # <dry_run: true|false>
  local since id
  since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  gh workflow run release.yml "${repo[@]}" -f sha="$sha" -f dry_run="$1" || { echo "release: could not dispatch release.yml" >&2; return 2; }
  echo "release: dispatched release.yml for $short (dry run: $1)"
  id=""
  for _ in $(seq 1 24); do
    id="$(gh run list --workflow release.yml "${repo[@]}" --event workflow_dispatch --json databaseId,createdAt --jq "[.[] | select(.createdAt >= \"$since\")] | sort_by(.createdAt) | .[0].databaseId // empty")"
    [ -n "$id" ] && break
    sleep "${RELEASE_POLL:-5}"
  done
  [ -n "$id" ] || { echo "release: could not find the release.yml run" >&2; return 2; }
  run_url="$(gh run view "$id" "${repo[@]}" --json url --jq .url 2>/dev/null || true)"
  echo "release: waiting for ${run_url:-run $id}"
  run_id_gh="$id"
  gh run watch "$id" "${repo[@]}" --exit-status >/dev/null 2>&1 && return 0
  # The `release` job ends well only once a version is out, so whatever failed after it is the deploy.
  [ "$1" = false ] && [ "$(gh run view "$id" "${repo[@]}" --json jobs --jq '[.jobs[] | select(.name == "release") | .conclusion][0] // ""' 2>/dev/null)" = success ] && return 3
  return 1
}

# One deploy-red issue: the version is published and the site did not get it.
report_undeployed() {
  local body open tag
  git fetch -q origin --tags 2>/dev/null
  tag="$(git tag --points-at "$sha" --list 'v*' | tail -n 1)"
  body="$(mktemp "${TMPDIR:-/tmp}/release-issue.XXXXXX")"
  {
    echo "${tag:-A new version} is published from \`$short\` ($subject), but the site did not deploy${run_url:+ ($run_url)}."
    echo
    echo "Deploy it again, without releasing anything: \`gh run rerun $run_id_gh --failed\`. Do not run \`scripts/release.sh\` for this commit again."
  } >"$body"
  gh label create deploy-red "${repo[@]}" --color D93F0B --description "a release is out and the site did not deploy" 2>/dev/null || true
  open="$(gh issue list "${repo[@]}" --label deploy-red --state open --json number --jq '.[0].number // empty')"
  if [ -n "$open" ]; then gh issue comment "$open" "${repo[@]}" --body-file "$body" >/dev/null && echo "release: commented on #$open"
  else gh issue create "${repo[@]}" --label deploy-red --title "${tag:-release at $short} is published but the site did not deploy" --body-file "$body" && echo "release: opened a deploy-red issue"; fi
  rm -f "$body"
}

# One release-red issue: opened, or commented on when one is open.
report_red() { # <short what> <headline>
  local body open excerpt
  body="$(mktemp "${TMPDIR:-/tmp}/release-issue.XXXXXX")"
  {
    echo "$2"
    echo
    echo "Failing: **$1**${run_url:+ ($run_url)}"
    echo
    # The red steps' own failure lines when the suite printed them, else the end of its output.
    if [ "$verdict" != pass ]; then
      excerpt="$(sed -n '/^--- red steps ---$/,/^--- end red steps ---$/p' "$log" | sed '1d;$d')"
      [ -n "$excerpt" ] || excerpt="$(tail -n 25 "$log")"
      printf '```\n%s\n```\n\n' "$excerpt"
    fi
    echo "Nothing was published. Fix forward or revert, then run \`scripts/release.sh\` again. If the failure was not the commit's, \`scripts/release.sh --resume --sha $sha\` runs only what has not passed."
  } >"$body"
  if [ $dry = 1 ]; then echo "--- release-red issue (dry run, not opened) ---"; cat "$body"; rm -f "$body"; return 0; fi
  gh label create release-red "${repo[@]}" --color B60205 --description "the release suite failed" 2>/dev/null || true
  open="$(gh issue list "${repo[@]}" --label release-red --state open --json number --jq '.[0].number // empty')"
  if [ -n "$open" ]; then gh issue comment "$open" "${repo[@]}" --body-file "$body" >/dev/null && echo "release: commented on #$open"
  else gh issue create "${repo[@]}" --label release-red --title "release blocked at $short: $1" --body-file "$body" && echo "release: opened a release-red issue"; fi
  rm -f "$body"
}

# Warms the tool cache once nothing is waiting on this run, with its start and end printed and, on
# success, recorded with the steps. Its failure changes nothing.
warm() {
  local t=$SECONDS rc=0
  LEDGER="$ledger" LEDGER_RUN="$run_id"
  echo "release: prewarm started $(date +%T)"
  ledger_start prewarm
  prewarm_step release "${HITL_SHARED_CHECKOUT:-$PWD}" "$state/$sha.prewarm.log" || rc=$?
  [ $rc -ne 0 ] || ledger_add prewarm pass
  echo "release: prewarm finished $(date +%T) after $((SECONDS - t))s (exit $rc, log $state/$sha.prewarm.log)"
}

if [ "$verdict" = pass ]; then
  echo "release: $short passed the whole suite in ${secs}s"
  if [ $dry = 1 ]; then
    echo "release: dry run: would set release-gate and dispatch release.yml for $short"
    dispatch true; rc=$?
    [ $rc -eq 0 ] && echo "release: the workflow's dry run finished (${run_url:-no url}); it names the next version" || echo "release: the workflow's dry run did not finish cleanly (exit $rc)" >&2
    warm
    exit $rc
  fi
  gh api "repos/$slug/statuses/$sha" -f state=success -f context=release-gate -f description="The whole suite passed in ${secs}s" >/dev/null \
    || { echo "release: could not set the release-gate status" >&2; exit 2; }
  dispatch false; rc=$?
  if [ $rc -ne 0 ] && [ $rc -ne 3 ]; then
    [ $rc -eq 1 ] || exit $rc
    echo "release: $short passed the suite but the release workflow failed" >&2
    report_red "the release workflow" "The whole suite passed on \`$short\` ($subject), but the release workflow failed, so nothing was published."
    exit 1
  fi
  echo "release: published from $short"
  # An earlier blocked release is cleared by this one, and an earlier failed deploy by a site that has it.
  cleared="release-red"; [ $rc -ne 0 ] || cleared="release-red deploy-red"
  for label in $cleared; do
    open="$(gh issue list "${repo[@]}" --label "$label" --state open --json number --jq '.[0].number // empty')"
    [ -z "$open" ] || gh issue close "$open" "${repo[@]}" --comment "Released from $short: the whole suite passes.${second:+ Passed only on a second try: $second.}" >/dev/null
  done
  if [ $rc -eq 3 ]; then
    echo "release: published, but the site did not deploy (${run_url:-run $run_id_gh}); deploy it with: gh run rerun $run_id_gh --failed" >&2
    report_undeployed
  fi
  warm
  exit $rc
fi

echo "release: $short is NOT released ($verdict: $what)"
report_red "$what" "The release was not cut: the whole suite $([ "$verdict" = unjudged ] && echo "could not be judged" || echo "failed") on \`$short\` ($subject) after ${secs}s."
exit 1
