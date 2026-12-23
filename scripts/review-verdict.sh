#!/usr/bin/env bash
# Posts a reviewer's verdict on a pull request: a PR review whose first line is
# "**Verdict: pass** (head <sha7>)" or "**Verdict: changes requested** (head <sha7>)", then the commit
# status "review" on that head (success for pass, failure for changes), linked to the review.
# Usage: scripts/review-verdict.sh <pr> pass|changes <body-file> [--head <sha>] [--watched <url or file>]...
#          [--superseded <url or file>]... [--code-only <why>] [--over-changes] [--repo <owner/name>] [--as <lane>]
#   A pass is refused (exit 1) while the newest verdict asks for changes and was given on this head, or
#   on an earlier one with no commit of the PR's own since (only merges of main); it prints that
#   verdict's first lines.
#   --over-changes  post the pass anyway: for the reviewer who asked, or someone who has read it
#   <body-file>  the review text; its first line is also the status description
#   --head       the head that was reviewed; refuses if the PR's head has moved since
#   --watched    a media file on the PR that the verdict was judged from, by URL or file name; repeat
#                for each. A pass on a PR that changes src/render, src/ui, src/audio or public/models,
#                or that has screenshots or clips, must name every media file on it
#                (scripts/lib/watched-media.sh), or it is refused (exit 1). The verdict lists them.
#   --superseded a media file on the PR that a later one replaced, named instead of watched; the
#                verdict lists it apart
#   --code-only  why the verdict was judged from the code alone; lifts that requirement and is
#                printed in the verdict
#   --repo       the repository the PR is in, one of the two this project uses (default: the one this
#                checkout points at)
#   --as         the lane whose GitHub App bot posts (scripts/tools/gh-as.sh env <lane>), default reviewer:
#                branch protection takes the `review` status only from the reviewer app, so whoever
#                posts (the reviewer or team-lead) posts as it. Only this script's gh calls carry the
#                token, never the checkout under review. With no key for the lane, or no gh-as.sh in this
#                tree, it refuses (exit 2) before posting anything: a status from another identity would
#                leave the PR blocked with every check green. HITL_GH_AS names another gh-as.sh (tests).
# Exit 0 when posted, 1 when the head moved (before posting, or during it), a pass doesn't name the
# PR's media or would override a request for changes, 2 on usage or lookup errors or with no app token.
set -uo pipefail

usage="usage: scripts/review-verdict.sh <pr> pass|changes <body-file> [--head <sha>] [--watched <url or file>]... [--superseded <url or file>]... [--code-only <why>] [--over-changes] [--repo <owner/name>] [--as <lane>]"
pr="${1:-}"; verdict="${2:-}"; body="${3:-}"
case "$pr" in ''|*[!0-9]*) echo "$usage" >&2; exit 2 ;; esac
case "$verdict" in pass|changes) ;; *) echo "$usage" >&2; exit 2 ;; esac
[ -f "$body" ] || { echo "review-verdict: no such body file: $body" >&2; exit 2; }
shift 3
want=""; repo=""; watched=(); superseded=(); why=""; as="reviewer"; over=0
while [ $# -gt 0 ]; do
  case "$1" in
    --head) want="${2:?$usage}"; shift 2 ;;
    --watched) watched+=("${2:?$usage}"); shift 2 ;;
    --superseded) superseded+=("${2:?$usage}"); shift 2 ;;
    --code-only) why="${2:?$usage}"; shift 2 ;;
    --over-changes) over=1; shift ;;
    --repo) repo="${2:?$usage}"; shift 2 ;;
    --as) as="${2:?$usage}"; shift 2 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
case "$repo" in
  ''|justinlindh/human-in-the-loop|justinlindh/humanintheloopgame-site) ;;
  *) echo "review-verdict: --repo must be justinlindh/human-in-the-loop or justinlindh/humanintheloopgame-site" >&2; exit 2 ;;
esac
# The bot's token goes only to this script's own gh calls (exported here, so its helpers inherit it).
gh_as="${HITL_GH_AS:-$(dirname "$0")/tools/gh-as.sh}"
[ -f "$gh_as" ] || { echo "review-verdict: no $gh_as, so no $as app token; nothing posted (a status from another identity can't satisfy branch protection)" >&2; exit 2; }
token_env="$(bash "$gh_as" env "$as")"
case "$token_env" in
  *GH_TOKEN=?*) eval "$token_env" ;;
  *) echo "review-verdict: no GitHub App key for $as (scripts/tools/gh-as.sh); nothing posted (a status from another identity can't satisfy branch protection)" >&2; exit 2 ;;
esac
R=(); api="repos/{owner}/{repo}"
[ -n "$repo" ] && { R=(-R "$repo"); api="repos/$repo"; }

head="$(gh pr view "${R[@]}" "$pr" --json headRefOid --jq .headRefOid)" || exit 2
if [ -n "$want" ]; then
  case "$head" in "$want"*) ;; *) echo "review-verdict: #$pr is now at ${head:0:7}, not the reviewed $want; review the new head" >&2; exit 1 ;; esac
fi
short="${head:0:7}"
W=(); for w in ${watched[@]+"${watched[@]}"}; do W+=(--watched "$w"); done
for w in ${superseded[@]+"${superseded[@]}"}; do W+=(--superseded "$w"); done
names() { "$(dirname "$0")/lib/watched-media.sh" --names "$@"; }
if [ "$verdict" = pass ]; then
  "$(dirname "$0")/lib/watched-media.sh" "$pr" ${W[@]+"${W[@]}"} ${why:+--code-only "$why"} ${repo:+--repo "$repo"}; rc=$?
  [ $rc -eq 0 ] || { [ $rc -eq 1 ] && echo "review-verdict: pass not posted" >&2; exit "$rc"; }
fi

if [ "$verdict" = pass ]; then line="**Verdict: pass** (head $short)"; state=success
else line="**Verdict: changes requested** (head $short)"; state=failure; fi
text="$(mktemp)"; trap 'rm -f "$text"' EXIT
# The reviewers share one GitHub identity, so the verdict names the teammate who gave it, and the PR
# watch service sends the next head to them. HITL_REVIEWER, else the name this session ran as.
reviewer="${HITL_REVIEWER:-}"
if [ -z "$reviewer" ] && [ -n "${CLAUDE_CODE_SESSION_ID:-}" ]; then
  log="$(compgen -G "$HOME/.claude/projects/*/$CLAUDE_CODE_SESSION_ID.jsonl" | head -n 1)"
  [ -z "$log" ] || reviewer="$(tail -n 50 "$log" | grep -o '"agentName":"[a-z0-9-]*"' | tail -n 1 | cut -d'"' -f4)"
fi
{
  echo "$line"; echo
  [[ ! "$reviewer" =~ ^reviewer[0-9]*$ ]] || { echo "Reviewer: $reviewer"; echo; }
  [ -z "$why" ] || { echo "Judged from the code only: $why"; echo; }
  [ ${#watched[@]} -eq 0 ] || { echo "Watched: $(names "${watched[@]}")"; echo; }
  [ ${#superseded[@]} -eq 0 ] || { echo "Not watched, superseded: $(names "${superseded[@]}")"; echo; }
  cat "$body"
} >"$text"

# The head can move while the review posts: check it right before posting, and again after.
now="$(gh pr view "${R[@]}" "$pr" --json headRefOid --jq .headRefOid)"
[ "$now" = "$head" ] || { echo "review-verdict: #$pr moved to ${now:0:7} while posting; not posted" >&2; exit 1; }
# Read last, so a verdict that landed while this one was written counts. Only the team's apps and
# logins post verdicts; anyone can review a public repo, so other reviews don't.
if [ "$verdict" = pass ] && [ "$over" = 0 ]; then
  logins="$(grep -Ev '^[[:space:]]*(#|$)' "$(dirname "$0")/ci-trusted" | jq -Rnc '[inputs]')"
  reviews="$(gh api "$api/pulls/$pr/reviews?per_page=100" --paginate)" || { echo "review-verdict: cannot read #$pr's reviews; pass not posted" >&2; exit 2; }
  # The head the standing request was given on, then what to show of it.
  standing="$(jq -rs --argjson ok "$logins" '
    [add[] | .user.login as $u | select(($u | test("^loop-.*\\[bot\\]$")) or ($ok | index($u) != null))
      | select((.body // "") | startswith("**Verdict:"))] | last
    | select(. != null and (.body | startswith("**Verdict: changes requested**")))
    | "\(.body | split("\n")[0] | capture("\\(head (?<h>[0-9a-f]{7,40})\\)").h)\nby \(.user.login): \(.html_url)\n\(.body | split("\n") | map(select(test("\\S"))) | .[0:6] | map(.[0:200]) | join("\n"))"' <<<"$reviews")" \
    || { echo "review-verdict: cannot read #$pr's reviews; pass not posted" >&2; exit 2; }
  at="${standing%%$'\n'*}"; standing="${standing#*$'\n'}"
  if [ -n "$standing" ] && [ "$at" != "$short" ]; then
    # The PR's own commits (not on main), merges aside: a head that adds none since the request was
    # given has changed nothing to answer it.
    own() { gh api "$api/compare/main...$1?per_page=100" --paginate --jq '.commits[] | select((.parents | length) < 2) | .sha'; }
    now_own="$(own "$head")" && then_own="$(own "$at")" || { echo "review-verdict: cannot compare #$pr's heads with main; pass not posted" >&2; exit 2; }
    [ -z "$(comm -23 <(sort <<<"$now_own") <(sort <<<"$then_own"))" ] || standing=""
  fi
  if [ -n "$standing" ]; then
    printf 'review-verdict: #%s at %s has changes requested (on %s) %s\n' "$pr" "$short" "$at" "$standing" >&2
    echo "review-verdict: pass not posted. Read it; --over-changes posts the pass anyway." >&2
    exit 1
  fi
fi
gh pr review "${R[@]}" "$pr" --comment --body-file "$text" >/dev/null || exit 2
url="$(gh api "$api/pulls/$pr/reviews" --jq '[.[] | select(.body | startswith("**Verdict:"))] | last | .html_url')"

summary="$(grep -m1 -v '^[[:space:]]*$' "$body" | sed 's/^[#*> -]*//' | cut -c1-120)"
desc="$([ "$verdict" = pass ] && echo "Pass" || echo "Changes requested"): ${summary:-see the review}"
gh api "$api/statuses/$head" -f state="$state" -f context=review -f description="${desc:0:140}" \
  ${url:+-f target_url="$url"} >/dev/null || { echo "review-verdict: review posted, but the status failed" >&2; exit 2; }
echo "#$pr: review $state on $short${url:+ ($url)}"

# A push that landed while posting leaves a head nobody reviewed: mark it so it cannot pass unseen.
after="$(gh pr view "${R[@]}" "$pr" --json headRefOid --jq .headRefOid)"
if [ "$after" != "$head" ]; then
  gh api "$api/statuses/$after" -f state=failure -f context=review \
    -f description="head moved during review (reviewed $short); review the new head" >/dev/null
  echo "review-verdict: #$pr moved to ${after:0:7} while the verdict was posted; that head is marked for review" >&2
  exit 1
fi
