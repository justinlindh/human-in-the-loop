#!/usr/bin/env bash
# Cases for scripts/team/reset-teammate.sh with a stand-in tmux and scratch transcripts. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
mkdir -p "$tmp/bin"
# The stand-in tmux: one pane whose last lines come from $PANE_TEXT and whose input box is the file $SENT.in
# (seen only while the pane is zoomed, as the real input line is below the rows the pane shows). The zoomed
# screen also shows a spinner with FULL_BUSY, while the file FULL_BUSY_FILE exists, or with FULL_BUSY_AFTER once
# Enter was sent. Each zoom is a line in $SENT.zooms, saying whether Enter had been sent. send-keys
# appends to the box (-l text), C-u empties it (not with STUBBORN), and Enter sends the box: the box holding
# exactly /compact appends a compact_boundary line to $TRANSCRIPT (unless STICK); anything else is a message.
cat >"$tmp/bin/tmux" <<'TMUX'
#!/usr/bin/env bash
box="$SENT.in"; zoom="$SENT.zoom"
case "$1" in
  list-panes) echo "%1 live fish" ;;
  display) [ -f "$zoom" ] && echo 1 || echo 0 ;;
  resize-pane) if [ -f "$zoom" ]; then rm -f "$zoom"; else : >"$zoom"
      if grep -q 'send-keys -t %1 Enter' "$SENT" 2>/dev/null; then echo after-enter; else echo before; fi >>"$SENT.zooms"; fi ;;
  # BUSY_AFTER: what the pane shows once Enter was sent (a compaction still running).
  capture-pane)
    if [ -f "$zoom" ]; then printf '%s\n' 'the last reply said to run /compact later'
      printf '%b\n' "${PANE_TEXT:-}" | tail -1 # the label row is on the full screen too
      if [ -n "${FULL_BUSY:-}" ] || [ -e "${FULL_BUSY_FILE:-/nonexistent}" ] || { [ -n "${FULL_BUSY_AFTER:-}" ] && grep -q 'send-keys -t %1 Enter' "$SENT" 2>/dev/null; }; then echo '✢ Working… (3s)'; fi
      printf '%s\n' '────────' "❯ $(cat "$box" 2>/dev/null)" '────────'
    elif [ -n "${BUSY_AFTER:-}" ] && grep -q 'send-keys -t %1 Enter' "$SENT" 2>/dev/null; then printf '%b\n' "$BUSY_AFTER"
    else printf '%b\n' "${PANE_TEXT:-}"; fi; true ;;
  # MENTION: the transcript only gains a message that talks about the record, not the record.
  send-keys) echo "$*" >>"$SENT"
    case "$4" in
      -l) [ "$(grep -c -x -- 'send-keys -t %1 -l .*' "$SENT")" -gt "${DROP:-0}" ] && printf '%s' "$5" >>"$box" ;;
      C-u) [ -z "${STUBBORN:-}" ] && : >"$box" ;;
      Enter) if [ "$(cat "$box" 2>/dev/null)" = /compact ]; then
          [ -n "${MENTION:-}" ] && echo '{"type":"user","message":"the compact_boundary record is written when it ends"}' >>"$TRANSCRIPT"
          [ -z "${STICK:-}" ] && echo '{"type":"system","subtype":"compact_boundary"}' >>"$TRANSCRIPT"
        fi; : >"$box" ;;
    esac; true ;;
esac
TMUX
chmod +x "$tmp/bin/tmux"
proj="$tmp/proj"; mkdir -p "$proj"
usage='"usage":{"input_tokens":3,"cache_read_input_tokens":90000,"cache_creation_input_tokens":7}'
mk() { # <file> <brief-name>: a teammate transcript
  printf '{"type":"user","message":"You are `%s`, on the team."}\n{"type":"assistant","message":{%s}}\n' "$2" "$usage" >"$proj/$1.jsonl"
}
mk sim1 sim
# A lead-style transcript mentions the brief only after many other lines, and is newer.
{ for i in $(seq 1 30); do echo '{"type":"user","message":"filler"}'; done; echo '{"type":"user","message":"You are `sim`, on the team."}'; } >"$proj/lead.jsonl"
export SENT="$tmp/sent" TRANSCRIPT="$proj/sim1.jsonl" CLAUDE_PROJECTS_DIR="$proj" RESET_POLL=0 RESET_IDLE_GRACE=0 RESET_KEY_GAP=0 RESET_SETTLE=0 PANE_REDRAW=0 PANE_GAP=0 PATH="$tmp/bin:$PATH" PANE_TEXT='ready\n── @sim ─'
run() { out="$(bash "$HERE/reset-teammate.sh" "$@" 2>&1)"; rc=$?; }

: >"$SENT"; run sim compact 5 --log "$tmp/log"
[ $rc -eq 0 ] && grep -q 'context before: 90010 tokens' <<<"$out" && grep -qx -- 'send-keys -t %1 -l /compact' "$SENT" && [ "$(tail -1 "$SENT")" = 'send-keys -t %1 Enter' ] || fail "a compact is sent, confirmed and sized: rc $rc: $out"
grep -q "sim	compact	pre=90010	transcript=sim1.jsonl" "$tmp/log" || fail "--log appends a row: $(cat "$tmp/log" 2>/dev/null)"

# Two transcripts hold the brief: the stale one has the newer mtime, the live one the newer last record.
# The live one is the one sized and logged, and a boundary written to either file confirms the compact.
mkt() { # <file> <brief-name> <last-record-time>
  printf '{"type":"user","message":"You are `%s`, on the team."}\n{"type":"assistant","timestamp":"%s","message":{%s}}\n' "$2" "$3" "$usage" >"$proj/$1.jsonl"
}
mkt live2 two 2026-10-07T09:00:00.000Z; mkt stale2 two 2026-10-04T09:00:00.000Z
touch -d '1 hour ago' "$proj/live2.jsonl"; touch "$proj/stale2.jsonl"
: >"$SENT"; TRANSCRIPT="$proj/live2.jsonl" PANE_TEXT='ready\n── @two ─' run two compact 5 --log "$tmp/log2"
[ $rc -eq 0 ] && grep -q 'transcript=live2.jsonl' "$tmp/log2" || fail "the transcript written last is picked, not the newest mtime: rc $rc: $out $(cat "$tmp/log2" 2>/dev/null)"
: >"$SENT"; TRANSCRIPT="$proj/stale2.jsonl" PANE_TEXT='ready\n── @two ─' run two compact 5
[ $rc -eq 0 ] || fail "a boundary in another candidate file confirms the compact: rc $rc: $out"
rm -f "$proj"/live2.jsonl "$proj"/stale2.jsonl

# A prompt that drops the first typed command: the box shows it empty, so it is typed again, and Enter goes once.
: >"$SENT"; : >"$SENT.in"; DROP=1 run sim compact 5
[ $rc -eq 0 ] && [ "$(grep -c -x 'send-keys -t %1 -l /compact' "$SENT")" = 2 ] && [ "$(grep -c 'send-keys -t %1 Enter' "$SENT")" = 1 ] || fail "a dropped command is retyped, Enter once: rc $rc: $out $(cat "$SENT")"
# One that never shows: the earlier reply on screen mentions /compact, which must not count; no Enter is sent.
: >"$SENT"; : >"$SENT.in"; DROP=9 run sim compact 5
[ $rc -eq 1 ] && grep -q '/compact not typed' <<<"$out" && grep -q 'never showed alone' <<<"$out" && ! grep -q 'Enter' "$SENT" || fail "a command that never shows is not sent: rc $rc: $out $(cat "$SENT")"
# Text an earlier run left in the input box is cleared first: the command is sent alone and compacts.
: >"$SENT"; printf '%s' "You've been compacted. Re-read the handoff and continue." >"$SENT.in"
run sim compact 5
[ $rc -eq 0 ] && grep -q 'send-keys -t %1 C-u' "$SENT" && [ "$(tail -1 "$SENT")" = 'send-keys -t %1 Enter' ] || fail "stale input is cleared before the command: rc $rc: $out $(cat "$SENT")"
# A box that will not empty stops the run with nothing sent.
: >"$SENT"; printf '%s' "left over" >"$SENT.in"; STUBBORN=1 run sim compact 5
[ $rc -eq 1 ] && grep -q 'would not empty' <<<"$out" && ! grep -q 'Enter' "$SENT" || fail "a box that will not empty is not typed into: rc $rc: $out $(cat "$SENT")"
: >"$SENT.in"; rm -f "$SENT.zoom"

: >"$SENT"; run sim clear 5
[ $rc -eq 2 ] && grep -q 'reports stop reaching team-lead' <<<"$out" && [ ! -s "$SENT" ] || fail "a clear is refused and nothing is sent: rc $rc: $out"

STICK=1 run sim compact 1
[ $rc -eq 1 ] && grep -q 'not confirmed: the pane went idle without compacting' <<<"$out" && grep -q '@sim' <<<"$out" && grep -q 'The pane right after /compact was typed' <<<"$out" || fail "a compact the pane refused ends at once with the pane text: rc $rc: $out"
# A compaction still running keeps the wait up to --confirm-wait, whatever max-wait is; one that ends without a
# boundary is not confirmed, and a message that only mentions the record is not the record.
: >"$SENT"; STICK=1 BUSY_AFTER='compacting… (8m 23s)\n── @sim ─' run sim compact 60 --confirm-wait 1
[ $rc -eq 1 ] && grep -q 'not confirmed after 1s' <<<"$out" || fail "--confirm-wait bounds the wait for a compaction that never ends: rc $rc: $out"
STICK=1 MENTION=1 run sim compact 1
[ $rc -eq 1 ] && grep -q 'not confirmed' <<<"$out" || fail "a message mentioning compact_boundary is not a boundary: rc $rc: $out"
run sim compact 5 --confirm-wait soon
[ $rc -eq 2 ] || fail "a bad --confirm-wait is a usage error: rc $rc: $out"
# --before-send runs once the pane is idle, just before /compact is typed: nonzero stops it, sending nothing.
: >"$SENT"; run sim compact 5 --before-send 'exit 3'
[ $rc -eq 3 ] && [ ! -s "$SENT" ] || fail "a failing --before-send ends the run with its code and sends nothing: rc $rc: $(cat "$SENT")"
: >"$SENT"; run sim compact 5 --before-send 'echo checked >"$SENT.check"'
[ $rc -eq 0 ] && [ -f "$SENT.check" ] && grep -q /compact "$SENT" || fail "a passing --before-send lets /compact go: rc $rc: $out"
: >"$SENT"; PANE_TEXT='working… (3s)\n── @sim ─' run sim compact 1 --before-send 'touch "$SENT.ran"'
[ ! -e "$SENT.ran" ] || fail "--before-send does not run while the pane is busy"; rm -f "$SENT.ran" "$SENT.check"

: >"$SENT"; PANE_TEXT='working… (3s)\n── @sim ─' run sim compact 1
[ $rc -eq 1 ] && grep -q 'still busy' <<<"$out" && [ ! -s "$SENT" ] || fail "a busy pane is not sent to: rc $rc: $out"

zooms() { grep -c -x -- "$1" "$SENT.zooms"; }
# A short pane that shows no spinner while busy, over many polls: one full-size look finds it, no second look
# follows while the transcript stays as it is, nothing is typed, and the window is put back.
: >"$SENT"; : >"$SENT.zooms"; rm -f "$SENT.zoom" "$SENT.ran"; FULL_BUSY=1 run sim compact 2 --before-send 'touch "$SENT.ran"'
[ $rc -eq 1 ] && grep -q 'still busy' <<<"$out" && [ ! -s "$SENT" ] && [ ! -e "$SENT.ran" ] && [ ! -e "$SENT.zoom" ] || fail "busy only at full size is not sent to: rc $rc: $out $(cat "$SENT")"
[ "$(zooms before)" = 1 ] || fail "a lane busy over many polls is zoomed once: $(zooms before)"
# Once its transcript changes it is looked at again.
cp "$proj/sim1.jsonl" "$tmp/sim1.keep"; : >"$SENT"; : >"$SENT.zooms"; : >"$tmp/fullbusy"
{ sleep 1; rm -f "$tmp/fullbusy"; echo '{"type":"system","subtype":"turn_duration"}' >>"$proj/sim1.jsonl"; } &
FULL_BUSY_FILE="$tmp/fullbusy" run sim compact 20; wait
[ $rc -eq 0 ] || fail "a lane whose turn ends after a busy look is compacted: rc $rc: $out"
# An open turn in the transcript (a tool call out, or its result unanswered) is busy with no zoom at all.
for last in '{"type":"assistant","message":{"stop_reason":"tool_use","content":[{"type":"tool_use"}]}}' \
  '{"type":"user","message":{"content":[{"type":"tool_result"}]}}'; do
  cp "$tmp/sim1.keep" "$proj/sim1.jsonl"; printf '%s\n' "$last" '{"type":"attachment"}' >>"$proj/sim1.jsonl"
  : >"$SENT"; : >"$SENT.zooms"; run sim compact 2
  [ $rc -eq 1 ] && grep -q 'still busy' <<<"$out" && [ ! -s "$SENT" ] && [ ! -s "$SENT.zooms" ] || fail "an open turn waits without zooming: rc $rc: $out zooms $(cat "$SENT.zooms") last $last"
done
# The turn ending (or a subagent's own open turn, which is not the lane's) lets it go ahead.
for last in '{"type":"assistant","message":{"stop_reason":"end_turn","content":[{"type":"text"}]}}' '{"type":"system","subtype":"turn_duration"}' \
  '{"type":"assistant","isSidechain":true,"message":{"stop_reason":"tool_use","content":[]}}'; do
  cp "$tmp/sim1.keep" "$proj/sim1.jsonl"; printf '%s\n' "$last" >>"$proj/sim1.jsonl"
  : >"$SENT"; run sim compact 5
  [ $rc -eq 0 ] || fail "a closed turn is compacted: rc $rc: $out last $last"
done
cp "$tmp/sim1.keep" "$proj/sim1.jsonl"
# After Enter, a pane that looks idle but is busy at full size is still compacting, not refusing: one look, then
# only the boundary or --confirm-wait ends the wait.
: >"$SENT"; : >"$SENT.zooms"; STICK=1 FULL_BUSY_AFTER=1 run sim compact 5 --confirm-wait 2
[ $rc -eq 1 ] && grep -q 'not confirmed after 2s' <<<"$out" && ! grep -q 'went idle' <<<"$out" || fail "a compaction seen only at full size is waited for: rc $rc: $out"
# The idle look and the typing zoom before Enter; only this look comes after it.
[ "$(zooms after-enter)" = 1 ] || fail "a long compaction on a short pane is zoomed once: $(zooms after-enter)"
# A window already zoomed is left zoomed.
: >"$SENT"; : >"$SENT.zoom"; run sim compact 5
[ $rc -eq 0 ] && [ -e "$SENT.zoom" ] || fail "an already zoomed window is left as found: rc $rc: $out"
rm -f "$SENT.zoom"
# A run interrupted while it has the pane zoomed puts the window back, whichever call is zooming.
for sig in INT TERM HUP; do
  for call in screen read 'put x'; do
    rm -f "$SENT.zoom"; : >"$SENT.in"
    read -r sub arg <<<"$call"
    PANE_REDRAW=1 setsid env --default-signal=INT bash "$REPO/scripts/tools/pane-input.sh" "$sub" %1 ${arg:+"$arg"} >/dev/null 2>&1 & pid=$!
    for _ in $(seq 1 100); do [ -e "$SENT.zoom" ] && break; sleep 0.05; done
    [ -e "$SENT.zoom" ] || fail "pane-input $sub zooms the pane"
    kill -"$sig" -- "-$pid" 2>/dev/null; { wait "$pid"; rc=$?; } 2>/dev/null
    [ $rc -ne 0 ] && [ ! -e "$SENT.zoom" ] || fail "pane-input $sub stopped by $sig puts the window back: rc $rc"
  done
  rm -f "$SENT.zoom"; : >"$SENT"
  PANE_REDRAW=1 setsid env --default-signal=INT bash "$HERE/reset-teammate.sh" sim compact 5 >/dev/null 2>&1 & pid=$!
  for _ in $(seq 1 100); do [ -e "$SENT.zoom" ] && break; sleep 0.05; done
  kill -"$sig" -- "-$pid" 2>/dev/null; { wait "$pid"; rc=$?; } 2>/dev/null; sleep 0.2
  [ $rc -ne 0 ] && [ ! -e "$SENT.zoom" ] && ! grep -q Enter "$SENT" || fail "reset-teammate stopped by $sig mid-look restores the window and sends nothing: rc $rc"
done
rm -f "$SENT.zoom"; : >"$SENT.in"

PANE_TEXT='ready\n── @other ─' run sim compact 1
[ $rc -eq 1 ] && grep -q 'no pane shows @sim' <<<"$out" || fail "no pane for the name: rc $rc: $out"

# Real transcripts' first lines run past a pipe's buffer: the brief is still found every time.
{ echo '{"type":"user","message":"You are `big`, on the team."}'; head -c 300000 /dev/zero | tr '\0' x; echo; printf '{"type":"assistant","message":{%s}}\n' "$usage"; } >"$proj/big1.jsonl"
missed=0
for _ in $(seq 1 20); do
  : >"$SENT"; TRANSCRIPT="$proj/big1.jsonl" PANE_TEXT='ready\n── @big ─' run big compact 5
  [ $rc -eq 0 ] || missed=$((missed + 1))
done
[ $missed -eq 0 ] || fail "a brief before a large line is found every time: missed $missed of 20: $out"

run nobody compact 1
[ $rc -eq 1 ] || fail "a teammate with no brief in a transcript is refused: rc $rc: $out"

run sim reset 1
[ $rc -eq 2 ] && grep -q 'mode must be' <<<"$out" || fail "a bad mode is a usage error: rc $rc: $out"
run
[ $rc -eq 2 ] || fail "no arguments is a usage error: rc $rc"

# Without CLAUDE_PROJECTS_DIR the directory comes from the main checkout's path.
home="$tmp/home"; enc="$(printf '%s' "$(dirname "$(git -C "$REPO" rev-parse --path-format=absolute --git-common-dir)")" | sed 's/[^A-Za-z0-9]/-/g')"; mkdir -p "$home/.claude/projects/$enc"
cp "$proj/sim1.jsonl" "$home/.claude/projects/$enc/"
: >"$SENT"; out="$(env -u CLAUDE_PROJECTS_DIR HOME="$home" TRANSCRIPT="$home/.claude/projects/$enc/sim1.jsonl" bash "$HERE/reset-teammate.sh" sim compact 5 2>&1)"; rc=$?
[ $rc -eq 0 ] && grep -q 'context before' <<<"$out" || fail "the transcript directory comes from the main checkout's path: rc $rc: $out"

# A copy outside any repository takes the repository of the directory it is run from.
mkdir -p "$tmp/loose"; cp "$HERE/reset-teammate.sh" "$tmp/loose/copy.sh"
: >"$SENT"; out="$(cd "$REPO" && env -u CLAUDE_PROJECTS_DIR HOME="$home" TRANSCRIPT="$home/.claude/projects/$enc/sim1.jsonl" bash "$tmp/loose/copy.sh" sim compact 5 2>&1)"; rc=$?
[ $rc -eq 0 ] && grep -q 'context before' <<<"$out" || fail "a copied script uses the repository it is run from: rc $rc: $out"

[ $fails -eq 0 ] && echo "reset-teammate: all cases pass"
exit $fails
