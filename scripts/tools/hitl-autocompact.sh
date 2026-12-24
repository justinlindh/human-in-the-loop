#!/usr/bin/env bash
# Compacts a teammate that just reported "handoff ready", but only at a safe boundary: its inbox is
# empty (nobody is mid-conversation with it) and none of its PRs waits on its fix (the latest verdict
# asks for changes, only merges of main have been pushed since, and its handoff doesn't name that PR
# outside its open threads). The gates run again right before /compact is typed, with a look at the lane's
# transcript for a message that arrived since and was already read. After the compact it types a prompt
# asking the lane to restate its paths, open work and open threads, so the lead can check nothing dropped.
# Usage: hitl-autocompact.sh [--memory <dir>] [--teams <dir>] <name> [--check]
# The name team-lead runs lead-compact.sh, which has conditions of its own.
# Exit 0 compacted (or, with --check, the gates pass); 3 held (reason on stdout); 1 error (no team lists
# the name, no pane); 2 bad arguments. --check also lists other lanes whose handoff names <name>, for the
# lead's open-threads check before it confirms.
# The team directory is --teams, else $HITL_TEAMS_DIR, else <config>/teams, and its session-* directories
# are searched newest first for one whose config.json lists the name. The memory directory (handoffs live
# in <memory>/handoffs) is --memory, else $HITL_MEMORY_DIR, else the Claude project's memory folder for
# this checkout. The compact is scripts/team/reset-teammate.sh, logged to <memory>/reset-trial.log.
# A PR is a lane's when the PR watch service would message that lane about it (branch prefix, then the
# worktree for lanes that share one; when no worktree says which of those wrote it, it holds none and a
# `note:` line says so). HITL_LANE_REPO names another repository to read worktrees from.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=hitl-lane-paths.sh
. "$HERE/hitl-lane-paths.sh"

usage() { sed -n '2,/^set -uo/p' "${BASH_SOURCE[0]}" | sed '$d' | sed 's/^# \{0,1\}//'; }
args=(); recheck=""
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --check) args+=("--check"); shift ;;
    --memory) [ $# -ge 2 ] || { echo "--memory needs a directory" >&2; exit 2; }; export HITL_MEMORY_DIR="$2"; shift 2 ;;
    --teams) [ $# -ge 2 ] || { echo "--teams needs a directory" >&2; exit 2; }; export HITL_TEAMS_DIR="$2"; shift 2 ;;
    --recheck) [ $# -ge 2 ] || { echo "--recheck needs a time" >&2; exit 2; }; recheck="$2"; shift 2 ;;
    --*) echo "unknown option $1" >&2; exit 2 ;;
    *) args+=("$1"); shift ;;
  esac
done
check=""; names=()
for a in "${args[@]}"; do if [ "$a" = --check ]; then check="--check"; else names+=("$a"); fi; done
[ "${#names[@]}" -eq 1 ] || { echo "usage: hitl-autocompact.sh [--memory <dir>] [--teams <dir>] <name> [--check]" >&2; exit 2; }
name="${names[0]}"
# The lead's session has its own conditions: no spawn brief to find it by, and the owner types into it.
if [ "$name" = team-lead ]; then exec bash "$HERE/lead-compact.sh" ${check:+--check}; fi
repo="$(lane_repo_root)" || { echo "not inside the repository" >&2; exit 1; }
teams="$(lane_teams_dir)"
team="$(ls -td "$teams"/session-*/ 2>/dev/null | while read -r t; do jq -e --arg n "$name" '.members[]? | select(.name == $n)' "$t/config.json" >/dev/null 2>&1 && { echo "$t"; break; }; done)"
[ -n "$team" ] || { echo "no team lists $name" >&2; exit 1; }

inbox="$team/inboxes/$name.json"

# True when nothing but merges of main was pushed to PR <n> since the verdict on commit <oid>, so the lane
# still has the fix to make: every commit of the PR is in that commit's history or is a merge. A commit the
# PR no longer lists was rewritten since, which is a push. No commit on the verdict counts as unanswered.
# Exit 2 when gh can't answer.
unanswered() {
  local commits
  [ -n "$2" ] || return 0
  commits="$(cd "$repo" && gh api "repos/{owner}/{repo}/pulls/$1/commits?per_page=100" --paginate --jq '.[] | {sha, parents: [.parents[].sha]}' 2>/dev/null)" && [ -n "$commits" ] || return 2
  jq -s -e --arg at "$2" '. as $all
    | (map({key: .sha, value: .parents}) | from_entries) as $p
    | ({seen: {}, todo: [$at]} | until(.todo == []; .todo[0] as $c | .todo |= .[1:]
        | if $p[$c] != null and .seen[$c] != true then .seen[$c] = true | .todo += $p[$c] else . end) | .seen) as $old
    | $p[$at] != null and all($all[]; $old[.sha] == true or (.parents | length) > 1)' <<<"$commits" >/dev/null
  case $? in 0) return 0 ;; 1) return 1 ;; *) return 2 ;; esac
}

# True when the handoff names PR <n> outside its open threads: the lane has it written down as work, so the
# fix survives the compact. An "Open threads" block says who is waiting on whom: under a heading it runs to
# the next heading of that level or higher; as a plain line, to the blank line or heading after its text.
named_open() {
  local file; file="$(lane_memory_dir)/handoffs/$name.md"
  [ -f "$file" ] || return 1
  awk '/^#/ { match($0, /^#+/); if (level && RLENGTH <= level) level = 0; para = 0 }
       level { next }
       para { if (body && /^[[:space:]]*$/) para = 0; else if (NF) body = 1; if (para) next }
       /^[-#*_ ]*[Oo]pen [Tt]hreads/ { if (/^#/) level = RLENGTH; else { para = 1; rest = $0; sub(/^[-*_ ]*[Oo]pen [Tt]hreads[*_: ]*/, "", rest); body = rest != "" }; next }
       { print }' "$file" | grep -E "(#|PR |pr view |pr checks |pull/)$1([^0-9]|\$)" >/dev/null
}

# The gates: an empty inbox (nobody is mid-conversation with the lane) and no PR waiting on the lane's fix:
# its latest verdict is changes requested, nothing has answered it, and the handoff doesn't name it as open
# work. A PR whose writer can't be told among the lanes sharing its prefix holds none of them. Verdicts are reviews whose body starts
# `**Verdict: pass**` or `**Verdict: changes requested**` (the reviews are COMMENTED, so reviewDecision stays
# empty); the latest one decides. Exits 3 with the reason when one holds, and when gh can't answer.
gates() {
  if [ -s "$inbox" ] && [ "$(jq 'length' "$inbox" 2>/dev/null || echo 0)" -gt 0 ]; then
    echo "held: $name has unread messages"; exit 3
  fi
  local asked n oid who rc
  asked="$(cd "$repo" && gh pr list --limit 100 --json number,headRefName,reviews --jq ".[] | .number as \$n | .headRefName as \$b | [.reviews[] | select(.body | test(\"^\\\\s*\\\\*\\\\*Verdict: (pass|changes requested)\\\\*\\\\*\"))] | last | select(. != null) | select(.body | test(\"^\\\\s*\\\\*\\\\*Verdict: changes requested\")) | \"\\(\$n) \\(.commit.oid // \"-\") \\(\$b)\"" 2>/dev/null)" || { echo "held: couldn't read $name's PRs from GitHub"; exit 3; }
  # Lanes can share a branch prefix, so the author is worked out, not read off the prefix.
  if [ -n "$asked" ]; then
    asked="$(node "$HERE/lane-prs.mjs" "$name" "$team/config.json" "${HITL_LANE_REPO:-$repo}" <<<"$asked")" || { echo "held: couldn't tell which PRs are $name's"; exit 3; }
  fi
  while read -r n oid who; do
    [ -n "$n" ] || continue
    [ "$oid" != - ] || oid=""
    unanswered "$n" "$oid"; rc=$?
    [ "$rc" -ne 2 ] || { echo "held: couldn't read $name's PRs from GitHub"; exit 3; }
    [ "$rc" -eq 0 ] || continue
    if [ -n "$who" ]; then
      echo "note: #$n waits on a fix and no worktree says which of ${who//,/, } wrote it: not held for it"
    elif named_open "$n"; then
      echo "note: #$n waits on a fix that $name's handoff names as open work: not held for it"
    else
      echo "held: $name has PR #$n with changes requested"; exit 3
    fi
  done <<<"$asked"
}

# A message that reached the lane after <since> and was read already (reading drains the inbox) is only in
# its transcript (the one lane-transcript.sh picks), a user record carrying a
# <teammate-message> stamped after <since>.
new_mail_since() {
  local proj t
  proj="${CLAUDE_PROJECTS_DIR:-$(dirname "$(lane_memory_dir)")}"
  t="$(bash "$HERE/lane-transcript.sh" "$proj" "$name")" || return 1
  jq -R -e --arg s "$1" 'fromjson? | select(.type == "user" and (.timestamp // "") > $s and ((.message.content // "") | tostring | contains("<teammate-message")))' "$t" >/dev/null 2>&1
}

# Milliseconds always three digits, since transcript times are compared as strings; not every `date` pads them.
now="$EPOCHREALTIME"; since="$(TZ=UTC0 printf '%(%FT%T)T' "${now%[.,]*}").${now: -6:3}Z"
gates
if [ -n "$recheck" ]; then
  if new_mail_since "$recheck"; then echo "held: $name has a new message since the check"; exit 3; fi
  exit 0
fi

if [ "$check" = --check ]; then
  hand="$(lane_memory_dir)/handoffs"
  others="$(grep -l -i -w "$name" "$hand"/*.md 2>/dev/null | grep -v "/$name.md$" | xargs -r -n1 basename | sed 's/\.md$//' | tr '\n' ' ')"
  echo "gates pass for $name; other handoffs naming it: ${others:-none}"
  exit 0
fi

mem="$(lane_memory_dir)"; mkdir -p "$mem"
# reset-teammate.sh waits for the pane to go idle, which can take a while; right before it types /compact it
# runs the gates again and looks for a message that came in since this check, so the lane is not compacted
# with an instruction its handoff doesn't have.
again="bash $(printf '%q' "$HERE/hitl-autocompact.sh") --memory $(printf '%q' "$mem") --teams $(printf '%q' "$teams") --recheck $since $name"
bash "$HERE/../team/reset-teammate.sh" "$name" compact 60 --log "$mem/reset-trial.log" --before-send "$again" || { rc=$?; echo "not compacted $name (exit $rc): no restate prompt typed" >&2; exit "$rc"; }

pane="$(bash "$HERE/lane-pane.sh" "$name")" || { echo "compacted $name, but found no pane for the restate prompt" >&2; exit 1; }
sleep "${HITL_RESET_RESTATE_WAIT:-3}"
restate="You've been compacted. Re-read memory/handoffs/$name.md, then in one message restate your paths, your open work and your open threads (who you're waiting on or owe a reply), and continue."
# The prompt is typed into a cleared input box and checked there before Enter, so it can never be sent glued to
# text left in the box (the box is below the rows a lane pane shows).
bash "$HERE/pane-input.sh" put "$pane" "$restate" || { echo "compacted $name, but the restate prompt could not be typed into its input" >&2; exit 1; }
tmux send-keys -t "$pane" Enter
echo "compacted $name and asked it to restate"
