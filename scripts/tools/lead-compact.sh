#!/usr/bin/env bash
# Compacts the team lead's session before the engine cuts it mid-work, only when nobody is using it:
# the context is over the size, the last turn ended over a minute ago and no spinner shows, the input
# line is empty (the owner types there), no message is unread, and the lead's handoff is fresh. It never
# clears the input line, and /compact is the only thing it ever types there.
# Usage: hitl-autocompact.sh team-lead [--check]   (which runs this)
#   --check   print every condition and whether the lead would be compacted; types nothing
# Exit 0 compacted (or, with --check, it would be); 3 held (reasons on stdout); 1 error; 2 usage.
# Env: HITL_LEAD_COMPACT_AT (tokens, 600000), HITL_LEAD_IDLE (s, 60), HITL_LEAD_HANDOFF_AGE (s, 1800),
# HITL_LEAD_CONFIRM (s to wait for the compaction, 600), HITL_SESSIONS_DIR (<config>/sessions).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=hitl-lane-paths.sh
. "$HERE/hitl-lane-paths.sh"

check=""
case "${1:-}" in
  '') ;;
  --check) check=1 ;;
  *) echo "usage: hitl-autocompact.sh team-lead [--check]" >&2; exit 2 ;;
esac
AT="${HITL_LEAD_COMPACT_AT:-600000}"; IDLE="${HITL_LEAD_IDLE:-60}"; AGE="${HITL_LEAD_HANDOFF_AGE:-1800}"
root="$(lane_repo_root)" || { echo "not inside the repository" >&2; exit 1; }
mem="$(lane_memory_dir)"; teams="$(lane_teams_dir)"
sessions="${HITL_SESSIONS_DIR:-$(lane_config_dir)/sessions}"
proj="${CLAUDE_PROJECTS_DIR:-$(dirname "$mem")}"

# The newest team led from this repository's checkout, its lead process, and that session's own record
# of its transcript and tmux pane.
team=""; pid=""
while read -r t; do
  pid="$(jq -r --arg root "$root" 'select(any(.members[]?; .name == "team-lead" and .cwd == $root)) | .leadProcess.pid // empty' "$t/config.json" 2>/dev/null)"
  [ -z "$pid" ] || [ ! -f "$sessions/$pid.json" ] || { team="${t%/}"; break; }
done < <(ls -td "$teams"/session-*/ 2>/dev/null)
[ -n "$team" ] || { echo "no team is led from $root" >&2; exit 1; }
IFS=$'\t' read -r sid pane < <(jq -r '[(.sessionId // ""), ((.tmux // "") | sub(".*\\."; ""))] | @tsv' "$sessions/$pid.json" 2>/dev/null)
transcript="$proj/${sid:-none}.jsonl"
[ -f "$transcript" ] && [ -n "${pane:-}" ] || { echo "no transcript or pane recorded for the lead process $pid" >&2; exit 1; }

# The main chain's user and assistant records at the end of the transcript.
records() { tail -n 400 "$transcript" | jq -cR 'fromjson? | select(.isSidechain != true and (.type == "user" or .type == "assistant"))' 2>/dev/null; }
context() { records | jq -s '[.[] | select(.message.usage) | .message.usage | (.input_tokens // 0) + (.cache_creation_input_tokens // 0) + (.cache_read_input_tokens // 0)] | last // 0'; }
# Seconds since the turn ended, or nothing while one is open: the last record must be an answer that
# called no tool.
idle_for() {
  local at
  at="$(records | tail -n 1 | jq -r 'select(.type == "assistant" and (.message.stop_reason? // "tool_use") != "tool_use") | .timestamp // empty')"
  [ -n "$at" ] && echo $(($(date +%s) - $(date -d "$at" +%s)))
}
# The number of unread messages, "?" when the inbox is there but can't be read. No inbox file means
# no message was ever sent.
unread() {
  local f="$team/inboxes/team-lead.json" n
  [ -e "$f" ] || { echo 0; return; }
  n="$(jq 'if type == "array" then [.[] | select(.read != true)] | length else error("not a list") end' "$f" 2>/dev/null)" && [ -n "$n" ] || n='?'
  echo "$n"
}
# The spinner sits just above the input box, and the lead's list of agents can put many rows under it:
# look from a few rows above the last prompt mark to the bottom.
spinner() {
  tmux capture-pane -p -t "$pane" 2>/dev/null | grep -v '^[[:space:]]*$' \
    | awk '{ l[NR] = $0 } /^❯/ { at = NR } END { for (i = (at > 6 ? at - 6 : 1); i <= NR; i++) print l[i] }' | grep -qE '… \(|esc to interrupt'
}
box() { bash "$HERE/pane-input.sh" read "$pane" 2>/dev/null; }

held=()
say() { [ -z "$check" ] || echo "$1"; }
cond() { # <holds: 0 yes> <line> <reason when it does not>
  if [ "$1" = 0 ]; then say "ok    $2"; else say "HOLD  $2"; held+=("$3"); fi
}
# A real run stops at the first thing that holds, before it has to look at the pane.
stop_if_held() { [ -n "$check" ] || [ "${#held[@]}" -eq 0 ] || { echo "held: ${held[0]}"; exit 3; }; }

say "lead process $pid, pane $pane, transcript $(basename "$transcript")"
ctx="$(context)"; ctx="${ctx:-0}"
cond $((ctx > AT ? 0 : 1)) "context $((ctx / 1000))k (over $((AT / 1000))k)" "the context is $((ctx / 1000))k, not over $((AT / 1000))k"
stop_if_held
idle="$(idle_for)"
if [ -n "$idle" ]; then turn="ended $idle s ago"; else turn="still open"; fi
cond $((${idle:--1} >= IDLE ? 0 : 1)) "turn $turn (over $IDLE s)" "a turn is open or ended under $IDLE s ago"
n="$(unread)"
case "$n" in
  0) cond 0 "0 unread messages" "" ;;
  '?') cond 1 "inbox can't be read" "the lead's inbox can't be read" ;;
  *) cond 1 "$n unread message(s)" "the lead has unread messages" ;;
esac
hand="$mem/handoffs/team-lead.md"
if [ -f "$hand" ]; then age=$(($(date +%s) - $(stat -c %Y "$hand"))); else age=""; fi
if [ -n "$age" ]; then changed="changed $((age / 60)) min ago"; else changed=missing; fi
cond $((${age:-$((AGE + 1))} <= AGE ? 0 : 1)) "handoff $changed (within $((AGE / 60)) min)" "handoffs/team-lead.md has not changed in the last $((AGE / 60)) min"
stop_if_held
if spinner; then cond 1 "pane $pane shows a spinner" "the pane shows the lead working"; else cond 0 "pane $pane shows no spinner" ""; fi
stop_if_held
if typed="$(box)"; then
  case "${typed//[[:space:]]/}" in
    '') cond 0 "input line empty" "" ;;
    /compact) cond 0 "input line holds an unsent /compact" "" ;;
    *) cond 1 "input line has text" "the input line has text" ;;
  esac
else
  cond 1 "no input line on screen" "no input line on the lead's screen"
fi
stop_if_held
if [ -n "$check" ]; then
  [ "${#held[@]}" -eq 0 ] && { echo "would compact team-lead"; exit 0; }
  printf 'held: %s\n' "${held[@]}"; exit 3
fi

# The last thing said in the session. The transcript also gains records that are nothing said (titles, request
# bookkeeping) while a session sits idle, so its size does not tell.
said() { records | tail -n 1 | jq -r '.uuid // .timestamp // empty'; }
why=""
# Types /compact into the empty input line, or finds it there unsent by an earlier run, and presses
# Enter only if the line holds exactly that and nothing has happened meanwhile. It is taken back only
# from a line that holds nothing else, so nothing anyone else typed is removed; lines are compared
# without whitespace, since a narrow pane wraps them.
send() {
  local text=/compact got at
  got="$(box)" || { why="the input line could not be read"; return 1; }
  got="${got//[[:space:]]/}"
  at="$(said)"
  if [ -z "$got" ]; then tmux send-keys -t "$pane" -l "$text"; sleep "${PANE_GAP:-1}"
  elif [ "$got" != "$text" ]; then why="the input line has other text"; return 1
  fi
  local i
  got=''
  for i in 1 2 3; do got="$(box)" && break; sleep "${PANE_GAP:-1}"; done
  got="${got//[[:space:]]/}"
  # The line is read last, with no settling time after it, so nothing typed meanwhile goes out with it.
  local last
  if [ "$got" != "$text" ]; then why="the input line did not read back as $text"
  elif [ "$(said)" != "$at" ]; then why="the session took a new turn"
  elif [ "$(unread)" != 0 ]; then why="a message arrived"
  elif spinner; then why="the pane shows the lead working"
  elif last="$(PANE_GAP=0 box)" && [ "${last//[[:space:]]/}" = "$text" ]; then
    tmux send-keys -t "$pane" Enter; return 0
  else why="the input line changed at the last look"
  fi
  # Read once more, with no settling time after it, so the keys follow the look as closely as they can.
  if [ "$got" = "$text" ] && got="$(PANE_GAP=0 box)" && [ "${got//[[:space:]]/}" = "$text" ]; then
    tmux send-keys -t "$pane" -N "${#text}" BSpace
  fi
  return 1
}
boundaries() { grep -c '"subtype":"compact_boundary"' "$transcript"; }
before="$(boundaries)"
send || { echo "held: the lead's session changed while /compact was typed; not sent ($why)"; exit 3; }
end=$((SECONDS + ${HITL_LEAD_CONFIRM:-600}))
until [ "$(boundaries)" -gt "$before" ]; do
  [ $SECONDS -lt $end ] || { echo "/compact sent to the lead, but no compaction was recorded" >&2; exit 1; }
  sleep "${RESET_POLL:-5}"
done
printf '%s\tteam-lead\tcompact\tpre=%s\ttranscript=%s\n' "$(date -u +%FT%TZ)" "$ctx" "$(basename "$transcript")" >>"$mem/reset-trial.log"
echo "compacted team-lead (context before: $ctx tokens)"
