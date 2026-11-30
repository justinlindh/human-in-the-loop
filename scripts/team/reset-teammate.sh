#!/usr/bin/env bash
# Compacts an idle teammate's context with /compact, from outside its session.
# Usage: scripts/team/reset-teammate.sh <name> compact [max-wait-seconds] [--log <file>] [--before-send <command>] [--confirm-wait <seconds>]
# Finds the teammate's tmux pane (scripts/tools/lane-pane.sh), waits until it is idle at the prompt
# (default wait 1800 s), prints its context size, sends /compact, and confirms it from the transcript's
# compact_boundary record. Idle means no spinner in the pane and no open turn in the transcript; then one
# look at the pane's screen at full size (a zoom) confirms it before anything is typed. --log appends a row
# (time, name, mode, context size, transcript) to that file. --before-send runs a command (bash -c) once the
# pane is idle, just before /compact is typed: a nonzero exit ends the run with that code and sends nothing.
# The idle wait is max-wait; the confirm wait is --confirm-wait (default 600 s, a compaction can take
# minutes), and ends at once when the pane sits idle for 30 s (RESET_IDLE_GRACE) without a boundary, printing
# its last lines, unless one full-size look then shows it working.
# clear is refused: a /clear'ed teammate keeps working, but its end-of-turn reports stop reaching
# team-lead, so the lead loses it silently. Respawn the teammate instead when a compact isn't enough.
# The transcript directory is Claude Code's, for the main checkout's path (found from any worktree): ~/.claude/projects/<the path
# with every character outside A-Z a-z 0-9 turned into a dash>. CLAUDE_PROJECTS_DIR names another one.
# A teammate's transcript is, of those touched in the last day whose first lines hold its spawn brief
# ("You are `<name>`"), the one with the newest last record; a boundary in any of them confirms the compact.
# Run it from the team lead's session, never for the session you are in.
# Exit: 0 done, 1 not found, still busy or not confirmed, 2 usage.
set -uo pipefail
usage="usage: scripts/team/reset-teammate.sh <name> compact [max-wait-seconds] [--log <file>] [--before-send <command>] [--confirm-wait <seconds>]"
pos=(); log=""; before_send=""; confirm_wait=600
while [ $# -gt 0 ]; do
  case "$1" in
    --log) log="${2:?$usage}"; shift 2 ;;
    --before-send) before_send="${2:?$usage}"; shift 2 ;;
    --confirm-wait) confirm_wait="${2:?$usage}"; shift 2 ;;
    -*) echo "$usage" >&2; exit 2 ;;
    *) pos+=("$1"); shift ;;
  esac
done
name="${pos[0]:-}"; mode="${pos[1]:-}"; maxwait="${pos[2]:-1800}"
[ -n "$name" ] && [ "${#pos[@]}" -le 3 ] || { echo "$usage" >&2; exit 2; }
case "$mode" in
  compact) ;;
  clear) echo "clear is refused: a /clear'ed teammate's end-of-turn reports stop reaching team-lead. Use compact, or respawn the teammate." >&2; exit 2 ;;
  *) echo "mode must be compact" >&2; exit 2 ;;
esac
case "$maxwait" in ''|*[!0-9]*) echo "max-wait must be a number of seconds" >&2; exit 2 ;; esac
case "$name" in *[!A-Za-z0-9_-]*) echo "name must be letters, digits, dash or underscore" >&2; exit 2 ;; esac

# The main checkout (the parent of the shared .git), so running this from any worktree finds the
# transcripts of sessions started at the repository's root.
here="$(cd "$(dirname "$0")/../.." && pwd)"
# A copy of this script outside any repository uses the git repository of the directory it is run from.
if common="$(git -C "$here" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" \
  || common="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"; then repo="$(dirname "$common")"; else repo="$here"; fi
proj="${CLAUDE_PROJECTS_DIR:-$HOME/.claude/projects/$(printf '%s' "$repo" | sed 's/[^A-Za-z0-9]/-/g')}"
[ -d "$proj" ] || { echo "no transcript directory at $proj" >&2; exit 1; }

# The pane, transcript and input-box rules live in helpers shared with hitl-autocompact.sh (a copy of this
# script outside the repository uses the helpers of the repository it is run from).
helper() {
  local d
  for d in "$here" "$(git rev-parse --show-toplevel 2>/dev/null)" "$repo"; do
    [ -f "$d/scripts/tools/$1" ] && { echo "$d/scripts/tools/$1"; return; }
  done
  echo "no scripts/tools/$1 in this checkout; merge origin/main" >&2; return 1
}
lane_pane="$(helper lane-pane.sh)" && picker="$(helper lane-transcript.sh)" && pane_input="$(helper pane-input.sh)" || exit 1
pane="$(bash "$lane_pane" "$name")" || exit 1

candidates() { bash "$picker" "$proj" "$name" --all; } # every recent transcript whose first lines hold the brief
transcript() { bash "$picker" "$proj" "$name"; }       # the one written most recently
tokens() { # context size of the newest assistant turn in a transcript
  # A record can carry the usage object more than once; count only the first.
  tac "$1" | grep -m1 '"cache_read_input_tokens"' | grep -o '"usage":{[^}]*}' | head -1 \
    | grep -o '"\(input_tokens\|cache_read_input_tokens\|cache_creation_input_tokens\)":[0-9]*' | awk -F: '{s+=$2} END {print s+0}'
}
busy_re='… \(|esc to interrupt'
busy() { tmux capture-pane -p -t "$pane" | tail -8 | grep -qE "$busy_re"; }
# A pane a few rows tall can show no spinner mid-turn, so idle is acted on only after this full-size look too.
# It zooms the pane, which hides the others and takes the keyboard for a moment, so it never runs on a loop.
busy_full() { bash "$pane_input" screen "$pane" | grep -av '^[[:space:]]*$' | tail -8 | grep -qE "$busy_re"; }
# Whether the transcript ends inside a turn (a tool call still out, or its result not answered yet): what tells
# that a short pane is working, with no zoom.
mid_turn() {
  [ "$(tail -n 200 "$(transcript)" | jq -rR 'fromjson? | select(.isSidechain != true and (.type == "user" or .type == "assistant" or .subtype == "turn_duration"))
    | (.type == "assistant" and .message.stop_reason? == "tool_use") or (.type == "user" and ([.message.content? | arrays[] | .type?] | index("tool_result") != null))' 2>/dev/null | tail -n 1)" = true ]
}
working() { busy || mid_turn; }
# The transcript as it is now: it changes when the lane does anything.
transcript_state() { local f; f="$(transcript)"; echo "$f:$(stat -c %s "$f")"; }

before="$(transcript)"
[ -n "$before" ] || { echo "no transcript in $proj starts with $name's brief" >&2; exit 1; }
case "$confirm_wait" in ''|*[!0-9]*) echo "confirm-wait must be a number of seconds" >&2; exit 2 ;; esac
# Only the transcript's own boundary records count, not a message that mentions the word.
boundaries() { # counted over every candidate, so the compact is seen whichever file the lane writes it to
  local f n=0; for f in $(candidates); do n=$((n + $(grep -c '"subtype":"compact_boundary"' "$f"))); done; echo "$n"
}
pre="$(tokens "$before")"; n0="$(boundaries)"
end=$((SECONDS + maxwait))
still_busy() { [ $SECONDS -lt $end ] || { echo "$name still busy after ${maxwait}s" >&2; exit 1; }; sleep "${RESET_POLL:-5}"; }
looked="" # the transcript as it was at a full-size look that found the lane busy: no second look until it changes
while :; do
  while working || { sleep "${RESET_POLL:-4}"; working; }; do still_busy; done

  # The pane has to stay idle for RESET_SETTLE seconds (default 20) before anything is typed: a lane that
  # just ended its turn can look idle while its prompt does not take keys yet. Busy again restarts the count.
  calm=$SECONDS
  while [ $((SECONDS - calm)) -lt "${RESET_SETTLE:-20}" ]; do
    sleep "${RESET_POLL:-5}"
    working && calm=$SECONDS
    [ $SECONDS -ge $((end + ${RESET_SETTLE:-20})) ] && { echo "$name never stayed idle for ${RESET_SETTLE:-20}s" >&2; exit 1; }
  done

  now="$(transcript_state)"
  if [ "$now" != "$looked" ]; then
    busy_full || break
    looked="$now"
  fi
  still_busy
done

# The caller's last look, right before the command is typed: a nonzero exit stops here, sending nothing.
if [ -n "$before_send" ]; then
  bash -c "$before_send"; rc=$?
  [ $rc -eq 0 ] || exit "$rc"
fi

# The input box is below the rows a lane pane shows, and text an earlier run left in it would get the command
# appended and be sent as one message. pane-input.sh clears the box, types the command and checks the box holds
# exactly the command (zooming the pane for a moment to see it); Enter goes only then.
bash "$pane_input" put "$pane" "/$mode" || { echo "$name: /$mode not typed; nothing was sent" >&2; exit 1; }
tmux send-keys -t "$pane" Enter
sleep "${RESET_KEY_GAP:-1}"
typed="$(tmux capture-pane -p -t "$pane" | grep -v '^[[:space:]]*$' | tail -4)"
# Confirmed by the transcript's new boundary. A compaction can take minutes (the pane shows its spinner), so
# the wait is --confirm-wait (default 600 s), apart from max-wait; but a pane that sits idle for RESET_IDLE_GRACE
# seconds (default 30) with no boundary refused the command (nothing to compact, an error): that ends it now.
# A pane that only a full-size look shows compacting is looked at once: from then on only the boundary or
# --confirm-wait ends the run.
ok=0; idle=0; compacting=0; cend=$((SECONDS + confirm_wait))
while :; do
  [ "$(boundaries)" -gt "$n0" ] && { ok=1; break; }
  [ $SECONDS -ge $cend ] && { echo "$name: /$mode not confirmed after ${confirm_wait}s" >&2; break; }
  if busy; then idle=0; elif [ "$compacting" = 0 ]; then
    [ "$idle" = 0 ] && idle=$SECONDS
    if [ $((SECONDS - idle)) -ge "${RESET_IDLE_GRACE:-30}" ]; then
      if busy_full; then compacting=1; continue; fi
      echo "$name: /$mode not confirmed: the pane went idle without compacting. Its last lines:" >&2
      tmux capture-pane -p -t "$pane" | grep -v '^[[:space:]]*$' | tail -4 >&2
      printf 'The pane right after /%s was typed:\n%s\n' "$mode" "$typed" >&2; break
    fi
  fi
  sleep "${RESET_POLL:-5}"
done
[ "$ok" = 1 ] || exit 1
[ -z "$log" ] || printf '%s\t%s\t%s\tpre=%s\ttranscript=%s\n' "$(date -u +%FT%TZ)" "$name" "$mode" "$pre" "$(basename "$before")" >>"$log"
echo "$name: /$mode done (context before: $pre tokens)"
