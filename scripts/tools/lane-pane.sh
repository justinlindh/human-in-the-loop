#!/usr/bin/env bash
# Prints the tmux pane running a teammate's session.
# Usage: lane-pane.sh <name>
# A teammate's pane is the one whose start command holds `--agent-name <name>`, which works at any pane
# height. A pane started another way is found by the label row Claude Code draws above its input box (a rule
# ending `@<name> ─`), on any line of its screen; a pane started as some agent is never matched by what its
# screen shows. Dead panes are skipped.
# Exit 0 prints the pane id; 1 no pane, or more than one, for the name (reason on stderr); 2 bad arguments.
set -uo pipefail
name="${1:-}"
case "$#:$name" in
  1:|1:-*|1:*[!A-Za-z0-9_-]*) ;;
  1:*) valid=1 ;;
esac
[ "${valid:-}" = 1 ] || { sed -n '2,/^set -uo/p' "$0" | sed '$d;s/^# \{0,1\}//' >&2; exit 2; }

list="$(tmux list-panes -a -F '#{pane_id} #{?pane_dead,dead,live} #{pane_start_command}')" \
  || { echo "lane-pane: tmux can't list panes" >&2; exit 1; }

started=(); unnamed=()
while read -r pane state cmd; do
  [ -n "$pane" ] && [ "$state" != dead ] || continue
  if [[ "$cmd" =~ --agent-name[\ =]+[\'\"\\]*([A-Za-z0-9_-]+) ]]; then
    [ "${BASH_REMATCH[1]}" = "$name" ] && started+=("$pane")
  else
    unnamed+=("$pane")
  fi
done <<<"$list"

found=("${started[@]}")
if [ "${#found[@]}" -eq 0 ]; then
  for pane in "${unnamed[@]}"; do
    grep -qE "^(─)+ @$name (─)+[[:space:]]*$" <<<"$(tmux capture-pane -p -t "$pane")" && found+=("$pane")
  done
fi

case "${#found[@]}" in
  1) echo "${found[0]}" ;;
  0) echo "no pane shows @$name (none was started with --agent-name $name, and no screen has its label row)" >&2; exit 1 ;;
  *) echo "more than one pane for @$name: ${found[*]}; close the stale one" >&2; exit 1 ;;
esac
