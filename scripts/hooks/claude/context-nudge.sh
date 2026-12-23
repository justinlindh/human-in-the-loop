#!/usr/bin/env bash
# Claude Code UserPromptSubmit hook: asks a teammate past 180k tokens of context to write its handoff
# when its current step is done, again every 50k, and from 350k to hand off at the end of the turn. The
# lead is asked past 400k, then every 150k. It reads only the end of the transcript, back to the last
# usage record or compaction. Silent below the threshold, and fails open on its own errors.
input="$(cat)" || exit 0
command -v jq >/dev/null 2>&1 || exit 0
IFS=$'\t' read -r sid tp < <(jq -r '[(.session_id // ""), (.transcript_path // "")] | @tsv' <<<"$input" 2>/dev/null) || exit 0
sid="$(tr -cd 'A-Za-z0-9_-' <<<"$sid")"
[ -n "$sid" ] && [ -r "$tp" ] || exit 0
# The newest assistant record's context and the teammate it ran as, or "compacted" when no turn has
# followed the last compaction.
IFS=$'\t' read -r ctx name < <(tac "$tp" 2>/dev/null | grep -m3 -e '"usage"' -e '"subtype":"compact_boundary"' | jq -r '
  if .type == "system" and .subtype == "compact_boundary" then "compacted"
  elif .type == "assistant" and .message.usage then
    [((.message.usage | (.input_tokens // 0) + (.cache_creation_input_tokens // 0) + (.cache_read_input_tokens // 0))), (.agentName // "")] | @tsv
  else empty end' 2>/dev/null | head -1)
[ -n "${ctx:-}" ] || exit 0
state="${XDG_RUNTIME_DIR:-/tmp}/hitl-context-nudge"; mkdir -p "$state" 2>/dev/null || exit 0
f="$state/$sid"
if [ "$ctx" = compacted ]; then rm -f "$f"; exit 0; fi
# A teammate is nudged early; the lead's own session later.
if [ -n "$name" ] && [ "$name" != team-lead ]; then
  mate=1; AT=${HITL_NUDGE_AT:-180000}; STEP=${HITL_NUDGE_STEP:-50000}; NOW=${HITL_NUDGE_NOW:-350000}
else
  mate=; AT=${HITL_NUDGE_AT_LEAD:-400000}; STEP=${HITL_NUDGE_STEP:-150000}; NOW=
fi
if [ "$ctx" -lt "$AT" ]; then rm -f "$f"; exit 0; fi
last="$(cat "$f" 2>/dev/null)"
# A context smaller than the remembered size has been compacted since.
[ -n "$last" ] && [ "$ctx" -lt "$last" ] && last=
if [ -n "$last" ] && [ "$ctx" -lt $((last + STEP)) ]; then
  # Passing the firm threshold is worth a message of its own.
  [ -n "$NOW" ] && [ "$last" -lt "$NOW" ] && [ "$ctx" -ge "$NOW" ] || exit 0
fi
echo "$ctx" >"$f"
k=$((ctx / 1000))
# The handoff is read after every compaction, so its size is named, and a big one is rewritten.
who="${mate:+$name}"; who="${who:-team-lead}"
h="$(dirname "$tp")/memory/handoffs/$who.md"
if [ ! -f "$h" ]; then
  # A session started in a worktree keeps its transcript apart; the memory folder is the main checkout's.
  main="$(git -C "${CLAUDE_PROJECT_DIR:-.}" worktree list --porcelain 2>/dev/null | sed -n '1s/^worktree //p')"
  [ -n "$main" ] && h="$HOME/.claude/projects/$(tr -c 'A-Za-z0-9\n' '-' <<<"$main")/memory/handoffs/$who.md"
fi
size=""
if [ -f "$h" ] && bytes="$(wc -c <"$h")"; then
  size=" Your handoff is $(((bytes + 1023) / 1024)) KB."
  [ "$bytes" -le 15360 ] || size="$size That is too big: replace it with two pages at most, do not add to it."
fi
if [ -n "$mate" ]; then
  if [ "$ctx" -ge "$NOW" ]; then when="Hand off at the end of this turn: finish the step you're on and"; else when="Finish the step you're on, then"; fi
  echo "Context is at ${k}k tokens. $when write your handoff to memory/handoffs/$name.md, with the next command to run, every running job's task id and what to do with its result, and an 'Open threads' section (who you're waiting on or owe a reply, and about what). Then end your turn with \"handoff ready\". Not in the middle of an edit, and not with a message still to answer. Running jobs don't hold this up: they report back after the compaction.$size"
else
  echo "Context is at ${k}k tokens. Write your handoff to memory/handoffs/team-lead.md in the project's memory folder so this session can be restarted.$size"
fi
exit 0
