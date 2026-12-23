#!/usr/bin/env bash
# First main's tip and any open main-red (its CI run failed) or release-red (a release was blocked)
# issue. Then one row per open
# pull request into main, from live GitHub data: number, merge state, what holds it
# (the awaiting-user label, or a draft), the review verdict and smoke check for the current head,
# any GitHub check not passing, the owner and current ask (scripts/pr-owner.sh; without a record,
# the lane in the branch name, marked ?), and the title. Then the open issues waiting on the user.
# Label PRs and issues that wait on a user decision `awaiting-user` (PRs also stay drafts), so nobody
# builds against an undecided item.
# Usage: scripts/pr-status.sh
set -uo pipefail

main_sha="$(gh api "repos/{owner}/{repo}/commits/main" --jq .sha)"
red="$(for label in main-red release-red; do gh issue list --state open --label "$label" --json number,title --jq '.[] | "#\(.number) \(.title)"'; done)"
echo "main ${main_sha:0:7}${red:+; open: $red}"
echo
printf '%-5s %-10s %-20s %-8s %-9s %-28s %-11s %-30s %s\n' PR MERGE HOLD REVIEW SMOKE 'CHECKS NOT PASSING' OWNER ASK TITLE
# Owner records count only from logins in scripts/ci-trusted (anyone can comment on a public repo).
trusted="$(grep -Ev '^[[:space:]]*(#|$)' "$(dirname "$0")/ci-trusted" | jq -Rnc '[inputs]')"
# One JSON object per open PR into main, from the shared snapshot (scripts/tools/pr-snapshot.mjs: one
# gh pr list per interval for every reader), else per-PR gh pr view.
prs_json() {
  node "$(dirname "$0")/tools/pr-snapshot.mjs" 2>/dev/null \
    | jq -c '.prs | map(select(.baseRefName == "main")) | sort_by(.number) | .[]' 2>/dev/null && return 0
  for pr in $(gh pr list --base main --state open --limit 100 --json number --jq '.[].number' | sort -n); do
    gh pr view "$pr" --json number,title,mergeStateStatus,isDraft,labels,statusCheckRollup,comments,headRefName,headRefOid
  done
}
prs_json | jq -r '
    def ctx(n): [(.statusCheckRollup // [])[] | select(.__typename == "StatusContext" and .context == n) | .state] | first // "none";
    # The owner record (scripts/pr-owner.sh): its owner and ask, the ask marked (old) once the head moved.
    ([.comments[] | select((.body | contains("<!-- hitl-owner")) and (.author.login as $a | '"$trusted"' | index($a)))] | last | .body // "") as $rec
    | def field(k): ($rec | capture("(?m)^" + k + ": (?<v>.*)$") | .v) // "";
    (field("owner") | if . == "" then null else . end) as $owner
    | field("ask") as $ask | field("head") as $at |
    [ (.number | tostring),
      .mergeStateStatus,
      ([(if any(.labels[]; .name == "awaiting-user") then "awaiting-user" else empty end),
        (if .isDraft then "draft" else empty end)] | join(",") | if . == "" then "-" else . end),
      (ctx("review") | ascii_downcase),
      ([(.statusCheckRollup // [])[] | select(.__typename == "CheckRun" and .name == "smoke")
          | (if (.conclusion // "") == "" then .status else .conclusion end) | ascii_downcase] | first // "none"),
      ([(.statusCheckRollup // [])[] | select(.__typename == "CheckRun")
          | (if (.conclusion // "") == "" then .status else .conclusion end) as $c
          | select($c != "SUCCESS" and $c != "SKIPPED" and $c != "NEUTRAL")
          | "\(.name)=\($c | ascii_downcase)"] | join(",") | if . == "" then "-" else . end),
      ($owner // ((.headRefName | split("/"))[0] + "?")),
      (if $ask == "" then "-" elif $at != "" and $at != .headRefOid then "(old) " + $ask else $ask end),
      .title ] | @tsv' \
  | awk -F'\t' '{ printf "%-5s %-10s %-20s %-8s %-9s %-28s %-11s %-30s %s\n", "#"$1, $2, $3, $4, $5, $6, $7, substr($8, 1, 30), $9 }'

holds="$(gh issue list --state open --label awaiting-user --limit 100 --json number,title --jq '.[] | "#\(.number)\t\(.title)"')"
echo
if [ -n "$holds" ]; then
  echo "Issues awaiting the user:"
  printf '%s\n' "$holds" | awk -F'\t' '{ printf "  %-6s %s\n", $1, $2 }'
else
  echo "Issues awaiting the user: none"
fi
