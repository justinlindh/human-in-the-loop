#!/usr/bin/env bash
# Reads a Claude Code session's tmux pane, and reads, clears and fills its input box.
# Usage: pane-input.sh screen <pane>        print the pane's whole screen at full size (exit 1: no such pane)
#        pane-input.sh read <pane>          print the text in the input box (exit 3: no input line on screen);
#                                           a dim suggestion or placeholder is not text in the box
#        pane-input.sh clear <pane>         empty the input box, checking it on screen (exit 1: it would not empty)
#        pane-input.sh put <pane> <text>    clear it, type <text>, and check the box holds exactly <text>
#                                           (retyped up to 3 times; exit 1 and nothing left typed when it never does)
# Lane panes are a few rows tall and can show neither the input line nor a spinner: reading zooms the pane for a
# moment (tmux's own zoom; the layout and the focused pane are put back) so the session redraws at full size. Text left
# in the box by an earlier run is otherwise invisible and gets whatever is typed next appended to it.
# PANE_REDRAW is the seconds to wait for the redraw after a zoom (default 1.5); PANE_GAP the settle after keys (1).
set -uo pipefail
cmd="${1:-}"; pane="${2:-}"
[ -n "$cmd" ] && [ -n "$pane" ] || { sed -n '2,/^set -uo/p' "$0" | sed '$d;s/^# \{0,1\}//' >&2; exit 2; }
redraw="${PANE_REDRAW:-1.5}"; gap="${PANE_GAP:-1}"

zoomed() { [ "$(tmux display -p -t "$pane" '#{window_zoomed_flag}' 2>/dev/null)" = 1 ]; }
# Safe to run twice: it toggles only a window that is zoomed.
unzoom() { if zoomed; then tmux resize-pane -t "$pane" -Z 2>/dev/null; fi; }

ours=0; was_last=""; was_active=""
focused() { tmux list-panes -t "$pane" -F "#{?$1,#{pane_id},}" 2>/dev/null | tr -d '\n'; }
# Zooming also moves the focus to the pane, so the focused and last-focused panes are put back with the layout.
restore() {
  [ "$ours" = 1 ] || return 0; ours=0
  unzoom
  if [ -n "$was_last" ]; then tmux select-pane -t "$was_last" 2>/dev/null; fi
  if [ -n "$was_active" ]; then tmux select-pane -t "$was_active" 2>/dev/null; fi
}
# A run stopped while it has the pane zoomed puts it back, then dies by the same signal so its caller stops
# too. Traps and $ours belong to one shell, so they are set where the zoom happens (a subshell when the caller
# captures the output) as well as here, where the main shell waits for that subshell before ending.
stop() { restore; trap - "$1"; kill -"$1" "$BASHPID"; }
traps() { local s; for s in INT TERM HUP; do trap "stop $s" "$s"; done; }
traps

# Sets $screen to the pane's screen at full size. A window already zoomed is left that way.
full_screen() {
  [ -n "$(tmux display -p -t "$pane" '#{pane_id}' 2>/dev/null)" ] || return 1 # tmux exits 0 for a missing pane
  if ! zoomed; then
    was_last="$(focused pane_last)"; was_active="$(focused pane_active)"
    traps; ours=1
    tmux resize-pane -t "$pane" -Z 2>/dev/null; sleep "$redraw"
  fi
  screen="$(tmux capture-pane -p -t "$pane" | sed 's/\xc2\xa0/ /g')"
  # With the text attributes, which tell typed text from a grey suggestion.
  marked="$(tmux capture-pane -p -t "$pane" -e | sed 's/\xc2\xa0/ /g')"
  if [ "$ours" = 1 ]; then restore; sleep "$gap"; fi
}

read_box() {
  local screen marked
  full_screen
  # The box runs from the last line starting with the prompt mark to the next rule. Claude Code shows its
  # suggestions and placeholder dim, so dim text is not in the box. The cursor shows as one inverse cell, which
  # over a suggestion is its first letter.
  awk '
    function sgr(codes,   c, n, j) {
      n = split(codes, c, ";")
      if (!n) dim = inv = 0
      for (j = 1; j <= n; j++) {
        if (c[j] == 38 || c[j] == 48 || c[j] == 58) j += c[j + 1] == 2 ? 4 : c[j + 1] == 5 ? 2 : 0
        else if (c[j] + 0 == 0 && c[j] !~ /:/) dim = inv = 0
        else if (c[j] == 2) dim = 1
        else if (c[j] == 22) dim = 0
        else if (c[j] == 7) inv = 1
        else if (c[j] == 27) inv = 0
      }
    }
    # Sets full to the line without its escapes and typed to what of it is not a suggestion. Attributes carry
    # over from line to line, as tmux writes them.
    function strip(line,   part, seg, d, v, n, m, i, t, rest) {
      n = split(line, part, "\033"); m = 0; full = typed = ""
      for (i = 1; i <= n; i++) {
        t = part[i]
        if (i > 1) {
          if (match(t, /^\[[0-9;:]*m/)) { sgr(substr(t, 2, RLENGTH - 2)); t = substr(t, RLENGTH + 1) }
          else if (t ~ /^\]/) t = ""
          else if (t ~ /^\\/) t = substr(t, 2)
          else sub(/^\[[0-9;?]*[A-Za-z]/, "", t)
        }
        gsub(/[\016\017]/, "", t)
        if (t != "") { m++; seg[m] = t; d[m] = dim; v[m] = inv }
      }
      for (i = 1; i <= m; i++) {
        full = full seg[i]
        rest = typed; gsub(/❯| /, "", rest)
        if (!d[i] && !(v[i] && length(seg[i]) == 1 && i < m && d[i + 1] && rest == "")) typed = typed seg[i]
      }
    }
    { strip($0) }
    full ~ /^❯/ { found = 1; n = 0; delete buf; inbox = 1; sub(/^❯/, "", typed); sub(/^ */, "", typed); buf[n++] = typed; next }
    inbox && full ~ /^─/ { inbox = 0; next }
    inbox { sub(/^  /, "", typed); buf[n++] = typed }
    END { if (!found) exit 3
          out = ""; for (i = 0; i < n; i++) out = out (i ? "\n" : "") buf[i]
          gsub(/[ \n]+$/, "", out)
          print out }' <<<"$marked"
}
flat() { tr -d '[:space:]' <<<"$1"; }

clear_box() {
  local i t
  for i in $(seq 1 40); do
    t="$(read_box)" || { echo "pane-input: no input line on screen in $pane" >&2; return 1; }
    [ -z "$(flat "$t")" ] && return 0
    tmux send-keys -t "$pane" C-u; sleep "$(awk -v g="$gap" 'BEGIN { print g / 5 }')"
  done
  echo "pane-input: the input box in $pane would not empty; it holds: $t" >&2; return 1
}

case "$cmd" in
  screen) full_screen || { echo "pane-input: tmux has no pane $pane" >&2; exit 1; }; printf '%s\n' "$screen" ;;
  read) read_box ;;
  clear) clear_box ;;
  put)
    text="${3-}"; [ -n "$text" ] || { echo "pane-input: put needs the text" >&2; exit 2; }
    tried=""
    for attempt in 1 2 3; do
      clear_box || exit 1
      tmux send-keys -t "$pane" -l "$text"; sleep "$gap"
      got="$(read_box)"
      [ "$(flat "$got")" = "$(flat "$text")" ] && exit 0
      tried="$tried
attempt $attempt: the box held: ${got:-nothing}"
    done
    clear_box >/dev/null 2>&1
    echo "pane-input: the text never showed alone in the input box of $pane after 3 tries.$tried" >&2; exit 1 ;;
  *) echo "pane-input: unknown command $cmd" >&2; exit 2 ;;
esac
