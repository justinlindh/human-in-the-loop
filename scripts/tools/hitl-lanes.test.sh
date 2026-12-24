#!/usr/bin/env bash
# Cases for hitl-autocompact.sh (and the compact step it runs) with tmux and gh stubbed. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "${HITL_TMP:=$HOME/.cache/hitl-ci/tmp}"; tmp="$(mktemp -d -p "$HITL_TMP")"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }

mem="$tmp/memory"; proj="$tmp"; teams="$tmp/teams"
mkdir -p "$mem/handoffs" "$teams/session-a/inboxes" "$teams/session-old"
echo '{"members":[{"name":"lane"},{"name":"integrator"},{"name":"tools2"},{"name":"team-lead"}]}' >"$teams/session-a/config.json"
echo '{"members":[{"name":"ghost"}]}' >"$teams/session-old/config.json"
echo '[]' >"$teams/session-a/inboxes/lane.json"
echo 'lane' >"$mem/handoffs/other.md"; echo 'lane' >"$mem/handoffs/lane.md"; echo 'nothing' >"$mem/handoffs/quiet.md"
printf '{"x":"You are `lane`"}\n{"usage":{"input_tokens":1,"cache_read_input_tokens":40,"cache_creation_input_tokens":2}}\n' >"$tmp/t1.jsonl"
touch -d '1 minute ago' "$tmp/t1.jsonl"

mkdir -p "$tmp/bin"
# gh pr list prints $tmp/prs.json, and the commits API prints $tmp/commits.json, through the --jq filter.
cat >"$tmp/bin/gh" <<F
#!/usr/bin/env bash
case "\$1 \$2" in
  "pr list") jq -r "\${@: -1}" "$tmp/prs.json" ;;
  "api repos/"*/commits*) jq -c "\${@: -1}" "$tmp/commits.json" ;;
  *) exit 1 ;;
esac
F
# commits <sha>:<parent>[,<parent>]...: the PR's commits, oldest first.
commits() { printf '%s\n' "$@" | jq -Rsc '[split("\n")[:-1][] | split(":") | {sha: .[0], parents: [.[1] | split(",")[] | {sha: .}]}]' >"$tmp/commits.json"; }
commits v:base
# tmux: one pane showing @lane; send-keys is logged and a /compact appends a compact_boundary record.
cat >"$tmp/bin/tmux" <<F
#!/usr/bin/env bash
case "\$1" in
  list-panes) echo "%1 live env claude --agent-name \${PANE_NAME:-lane} --team-name s" ;;
  # arrive: a teammate message reaches the lane (and is read at once, so its inbox stays empty) while the wait
  # for an idle pane goes on: it shows only in the transcript.
  capture-pane) [ -f "$tmp/arrive" ] && { printf '{"type":"user","timestamp":"%s","message":{"role":"user","content":"<teammate-message teammate_id=\\\\"team-lead\\\\">new ask"}}\n' "\$(n=\$EPOCHREALTIME; TZ=UTC0 printf '%(%FT%T)T' "\${n%[.,]*}"; printf '.%sZ' "\${n: -6:3}")" >>"$tmp/t1.jsonl"; rm -f "$tmp/arrive"; }
    if [ -f "$tmp/zoom" ]; then
      text="\$(cat "$tmp/inbox-text" 2>/dev/null)"
      # wrap: a narrow pane shows the text on two rows.
      # blind: the input line can't be read once something is in it.
      if [ -f "$tmp/blind" ] && [ -n "\$text" ]; then echo redrawing
      elif [ -f "$tmp/wrap" ] && [ -n "\$text" ]; then printf '%s\n' '────' "❯ \${text:0:4}" "  \${text:4}" '────'
      # suggest: the grey suggestion an empty box shows, with its attributes under -e and as plain text without.
      elif [ -f "$tmp/suggest" ] && [ -z "\$text" ]; then
        if [ "\${@: -1}" = -e ]; then printf '────\n❯ \033[2m%s\033[0m\n────\n' "\$(cat "$tmp/suggest")"; else printf '────\n❯ %s\n────\n' "\$(cat "$tmp/suggest")"; fi
      else printf '%s\n' '────' "❯ \$text" '────'; fi
      # late: the owner types just after the line has been looked at.
      [ -f "$tmp/late" ] && [ -n "\$text" ] && { rm -f "$tmp/late"; printf ' hi' >>"$tmp/inbox-text"; }
    else { [ -f "$tmp/busy" ] && echo "esc to interrupt"; echo "status @\${PANE_NAME:-lane}"; true; }; fi ;;
  display) [ -f "$tmp/zoom" ] && echo 1 || echo 0 ;;
  resize-pane) if [ -f "$tmp/zoom" ]; then rm -f "$tmp/zoom"; else : >"$tmp/zoom"; fi ;;
  # The input box is the file inbox-text (seen while zoomed); Enter sends it: exactly /compact compacts.
  send-keys) echo "\$*" >>"$tmp/keys"
    case "\$4" in
      -l) [ -f "$tmp/deaf" ] || printf '%s' "\$5" >>"$tmp/inbox-text"
        # noise: the transcript gains a record that is nothing said. turn: the session takes a new turn.
        [ -f "$tmp/noise" ] && echo '{"type":"last-prompt"}' >>"$tmp/t1.jsonl"
        [ -f "$tmp/turn" ] && echo '{"type":"user","uuid":"new","message":{"content":"hello"}}' >>"$tmp/t1.jsonl"
        # interrupt: a message reaches the lead while the text is being typed.
        [ -f "$tmp/interrupt" ] && echo '[{"from":"x","read":false}]' >"$tmp/leadteams/session-l/inboxes/team-lead.json"
        # owner: the owner starts typing right after it.
        [ -f "$tmp/owner" ] && printf hi >>"$tmp/inbox-text"; true ;;
      -N) t="\$(cat "$tmp/inbox-text")"; printf '%s' "\${t:0:\${#t}-\$5}" >"$tmp/inbox-text" ;;
      C-u) : >"$tmp/inbox-text" ;;
      Enter) [ "\$(cat "$tmp/inbox-text" 2>/dev/null)" = /compact ] && { [ -f "$tmp/noconfirm" ] || echo '{"type":"system","subtype":"compact_boundary"}' >>"$tmp/t1.jsonl"; }; : >"$tmp/inbox-text" ;;
    esac; true ;;
esac
F
chmod +x "$tmp/bin/gh" "$tmp/bin/tmux"
export PATH="$tmp/bin:$PATH" RESET_POLL=0 RESET_IDLE_GRACE=0 RESET_KEY_GAP=0 RESET_SETTLE=0 PANE_REDRAW=0 PANE_GAP=0 HITL_RESET_RESTATE_WAIT=0 CLAUDE_PROJECTS_DIR="$tmp"
# A repository whose worktrees say which of the lanes sharing a prefix wrote a branch.
export HITL_LANE_REPO="$tmp/gamedev" HITL_BRANCH_LANES="$tmp/branch-lanes"
g() { git -C "$HITL_LANE_REPO" -c user.name=t -c user.email=t@example.invalid -c core.hooksPath=/dev/null -c commit.gpgsign=false "$@"; }
git init -q "$HITL_LANE_REPO"; g commit -q --allow-empty -m base
g worktree add -q -b tools/topic "$tmp/gamedev-tools2"
g worktree add -q -b tools/mine "$tmp/gamedev-tools"
ac() { bash "$HERE/hitl-autocompact.sh" --memory "$mem" --teams "$teams" "$@" >"$tmp/out" 2>&1; rc=$?; }

# The gate: passes, held by inbox, held by changes requested, unknown name.
echo '[]' >"$tmp/prs.json"
ac lane --check; [ $rc -eq 0 ] && grep -qx 'gates pass for lane; other handoffs naming it: other ' "$tmp/out" || fail "gates pass: $rc $(cat "$tmp/out")"
echo '[{"from":"x"}]' >"$teams/session-a/inboxes/lane.json"
ac lane --check; [ $rc -eq 3 ] && grep -qx 'held: lane has unread messages' "$tmp/out" || fail "held by the inbox: $rc $(cat "$tmp/out")"
echo '[]' >"$teams/session-a/inboxes/lane.json"
# Verdicts are COMMENTED reviews whose body starts `**Verdict: pass**` or `**Verdict: changes requested**`
# (reviewDecision stays empty); the latest one decides, on whichever head it was given.
pr_row() { # <branch> <verdict or comment, oldest first>...: a pr list row
  local b="$1" bodies=() k; shift
  for k in "$@"; do case "$k" in
    changes) bodies+=("**Verdict: changes requested** (head aaa)\n\nfix it") ;;
    pass) bodies+=("**Verdict: pass** (head bbb)\n\nthe earlier **Verdict: changes requested** was fixed") ;;
    comment) bodies+=("looks odd, but this is not a verdict: Verdict: changes requested") ;;
  esac; done
  printf '%s\n' "${bodies[@]}" | jq -Rsc --arg b "$b" '{number: 7, headRefName: $b, reviewDecision: "", reviews: [split("\n")[:-1][] | {body: ., state: "COMMENTED", commit: {oid: "v"}}]}'
}
{ echo '['; pr_row lane/topic changes; echo ','; pr_row other/topic changes; echo ']'; } >"$tmp/prs.json"
ac lane --check; [ $rc -eq 3 ] && grep -qx 'held: lane has PR #7 with changes requested' "$tmp/out" || fail "held by changes requested: $rc $(cat "$tmp/out")"
# A handoff that names the PR as open work releases the hold; naming it only in the open threads doesn't.
handoff_is() { printf '%b\n' "$@" >"$mem/handoffs/lane.md"; ac lane --check; }
mkdir -p "$mem/handoffs"
for form in '## Next command\n\n`gh pr view 7 --json state`' 'Next: fix #7 once the job reports.' '**Next:** the review of PR 7' \
  '## 1. Open the other PR (#7 merges after it)\ndo it\n\n## 2. #7 change requested (reviewer2)\nfix it\n\n## Open threads\n- reviewer2: owe the new #7 head.' \
  '## Open threads\n- none\n\n## Later\n#7' 'Open threads: nobody.\n\nThen fix #7.'; do
  handoff_is "$form"; [ $rc -eq 0 ] && grep -q "^note: #7 waits on a fix that lane's handoff names as open work" "$tmp/out" || fail "the fix named as open work is let through ($form): $rc $(cat "$tmp/out")"
done
for form in '## Open threads\n- #7 has changes requested' '## Open threads\n\n- reviewer2: verdict\n\n### Waiting\n- #7' \
  '**Open threads:**\n\n- reviewer2: owes a verdict on #7' 'Open threads: reviewer2 on #7.' '## Next command\n\nfix #71 and #70'; do
  handoff_is "$form"; [ $rc -eq 3 ] || fail "a PR named only in the threads, or not at all, holds ($form): $rc $(cat "$tmp/out")"
done
rm "$mem/handoffs/lane.md"
ac --check lane; [ $rc -eq 3 ] || fail "--check may come first: $rc"
echo "[$(pr_row lane/topic changes comment)]" >"$tmp/prs.json"
ac lane --check; [ $rc -eq 3 ] || fail "a plain comment after the verdict does not release the lane: $rc $(cat "$tmp/out")"
echo "[$(pr_row lane/topic pass changes)]" >"$tmp/prs.json"
ac lane --check; [ $rc -eq 3 ] || fail "the latest verdict decides: a pass, then changes, holds: $rc $(cat "$tmp/out")"
# What was pushed since the verdict on commit v.
commits a:base v:a m:v,main
ac lane --check; [ $rc -eq 3 ] || fail "a head that only merges main keeps the hold: $rc $(cat "$tmp/out")"
commits a:base v:a fix:v
ac lane --check; [ $rc -eq 0 ] || fail "a fix pushed since the verdict releases: $rc $(cat "$tmp/out")"
commits a:base v:a fix:v m:fix,main
ac lane --check; [ $rc -eq 0 ] || fail "a fix, then a main merge, releases: $rc $(cat "$tmp/out")"
commits rewritten:base
ac lane --check; [ $rc -eq 0 ] || fail "a head rewritten since the verdict releases: $rc $(cat "$tmp/out")"
echo 'not json' >"$tmp/commits.json"
ac lane --check; [ $rc -eq 3 ] && grep -qx "held: couldn't read lane's PRs from GitHub" "$tmp/out" || fail "unreadable commits hold the lane: $rc $(cat "$tmp/out")"
commits v:base
{ echo '['; pr_row lane/topic changes pass; echo ','; pr_row lane/other comment; echo ','; pr_row lane/third; echo ']'; } >"$tmp/prs.json"
ac lane --check; [ $rc -eq 0 ] || fail "changes then a pass, a bare comment and no review do not hold the lane: $rc $(cat "$tmp/out")"
echo "[$(pr_row integ/topic changes)]" >"$tmp/prs.json"
ac integrator --check; [ $rc -eq 3 ] || fail "the integrator's PRs are integ/: $rc $(cat "$tmp/out")"
echo "[$(pr_row tools/topic changes)]" >"$tmp/prs.json"
ac tools2 --check; [ $rc -eq 3 ] || fail "tools2's PRs are on tools/ branches: $rc $(cat "$tmp/out")"
jq '.members += [{name: "tools"}]' "$teams/session-a/config.json" >"$tmp/config" && cp "$tmp/config" "$teams/session-a/config.json"
ac tools --check; [ $rc -eq 0 ] || fail "another lane's PR on a shared prefix does not hold this one: $rc $(cat "$tmp/out")"
echo "[$(pr_row tools/mine changes)]" >"$tmp/prs.json"
ac tools --check; [ $rc -eq 3 ] || fail "a lane's own PR on a shared prefix holds it: $rc $(cat "$tmp/out")"
ac tools2 --check; [ $rc -eq 0 ] || fail "and not the other: $rc $(cat "$tmp/out")"
# A branch no worktree has or remembers could be any of the prefix's lanes: it holds none, and each is told.
echo "[$(pr_row tools/gone changes)]" >"$tmp/prs.json"
for n in tools tools2; do ac $n --check; [ $rc -eq 0 ] && grep -qx 'note: #7 waits on a fix and no worktree says which of .*tools.* wrote it: not held for it' "$tmp/out" || fail "an unknown writer on a shared prefix is reported to $n: $rc $(cat "$tmp/out")"; done
ac lane --check; [ $rc -eq 0 ] && ! grep -q '^note:' "$tmp/out" || fail "and not to a lane on another prefix: $rc $(cat "$tmp/out")"
# The push record names the writer of such a branch.
echo 'tools/gone tools2' >"$HITL_BRANCH_LANES"
ac tools2 --check; [ $rc -eq 3 ] || fail "the pusher of a branch is held for it: $rc $(cat "$tmp/out")"
ac tools --check; [ $rc -eq 0 ] && ! grep -q '^note:' "$tmp/out" || fail "and nobody else: $rc $(cat "$tmp/out")"
rm "$HITL_BRANCH_LANES"
# A scratch checkout of a lane's branch does not hide that the lane's worktree had it.
g -C "$tmp/gamedev-tools" switch -q -c tools/left; g -C "$tmp/gamedev-tools" switch -q -c tools/after
g worktree add -q "$tmp/scratch" tools/left
echo "[$(pr_row tools/left changes)]" >"$tmp/prs.json"
ac tools --check; [ $rc -eq 3 ] || fail "a branch in a scratch checkout is still its lane's: $rc $(cat "$tmp/out")"
ac tools2 --check; [ $rc -eq 0 ] && ! grep -q '^note:' "$tmp/out" || fail "and nobody else's: $rc $(cat "$tmp/out")"
g worktree remove "$tmp/scratch"; g -C "$tmp/gamedev-tools" switch -q tools/mine
jq '.members += [{name: "art"}, {name: "lab-outdoors"}]' "$teams/session-a/config.json" >"$tmp/config" && cp "$tmp/config" "$teams/session-a/config.json"
echo "[$(pr_row art/gone changes)]" >"$tmp/prs.json"
for n in art lab-outdoors; do ac $n --check; [ $rc -eq 0 ] && grep -q '^note: #7 waits' "$tmp/out" || fail "an unknown writer of an art branch is reported to $n: $rc $(cat "$tmp/out")"; done
g worktree add -q -b art/outdoor "$tmp/gamedev-art-outdoor"
echo "[$(pr_row art/outdoor changes)]" >"$tmp/prs.json"
ac lab-outdoors --check; [ $rc -eq 3 ] || fail "an art branch in gamedev-art-* is lab-outdoors': $rc $(cat "$tmp/out")"
ac art --check; [ $rc -eq 0 ] || fail "and not art's: $rc $(cat "$tmp/out")"
HITL_LANE_REPO="$tmp/nowhere" ac tools --check; [ $rc -eq 3 ] && grep -qx "held: couldn't tell which PRs are tools's" "$tmp/out" || fail "unreadable worktrees hold the lane: $rc $(cat "$tmp/out")"
ac lane --check; [ $rc -eq 0 ] || fail "another lane's verdict does not hold this one: $rc $(cat "$tmp/out")"
# The gate fails closed: a gh that cannot answer holds the lane.
printf '#!/usr/bin/env bash\nexit 1\n' >"$tmp/bin/gh.fail"; chmod +x "$tmp/bin/gh.fail"; cp "$tmp/bin/gh" "$tmp/bin/gh.ok"; cp "$tmp/bin/gh.fail" "$tmp/bin/gh"
ac lane --check; [ $rc -eq 3 ] && grep -qx "held: couldn't read lane's PRs from GitHub" "$tmp/out" || fail "a failing gh holds the lane: $rc $(cat "$tmp/out")"
cp "$tmp/bin/gh.ok" "$tmp/bin/gh"
echo '[]' >"$tmp/prs.json"
ac nobody --check; [ $rc -eq 1 ] && grep -q 'no team lists nobody' "$tmp/out" || fail "an unknown name: $rc $(cat "$tmp/out")"
ac ghost --check; [ $rc -eq 0 ] || fail "a name in an older session directory is found: $rc $(cat "$tmp/out")"

# Usage and bad input.
bash "$HERE/hitl-autocompact.sh" --help | grep -q '^Usage: hitl-autocompact.sh' || fail "autocompact --help prints usage"
ac; [ $rc -eq 2 ] || fail "autocompact with no name exits 2: $rc"
ac lane --bogus; [ $rc -eq 2 ] || fail "an unknown option exits 2: $rc"
ac --memory; [ $rc -eq 2 ] || fail "an option without its value exits 2: $rc"

# The compact step is scripts/team/reset-teammate.sh: an unconfirmed compact or a missing pane stops the
# run with its exit code and leaves the lane without a restate prompt.
touch "$tmp/noconfirm"; : >"$tmp/keys"; echo '[]' >"$tmp/prs.json"
ac lane; [ $rc -eq 1 ] && grep -q 'not confirmed' "$tmp/out" && grep -q 'not compacted lane (exit 1): no restate prompt typed' "$tmp/out" && ! grep -q 'Re-read' "$tmp/keys" || fail "an unconfirmed compact stops before the restate prompt: $rc $(cat "$tmp/out")"
rm -f "$tmp/noconfirm"
PANE_NAME=other ac lane; [ $rc -eq 1 ] && grep -q 'no pane shows @lane' "$tmp/out" || fail "no pane exits 1: $rc $(cat "$tmp/out")"

# The whole run: gates pass, compact (logged under the memory directory), restate prompt typed into the pane.
: >"$tmp/keys"
ac lane
[ $rc -eq 0 ] && grep -q 'compacted lane and asked it to restate' "$tmp/out" && grep -q "Re-read memory/handoffs/lane.md" "$tmp/keys" \
  && grep -qP '^\S+\tlane\tcompact\tpre=\d+\ttranscript=t1.jsonl$' "$mem/reset-trial.log" || fail "an autocompact compacts, logs and asks for the restate: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
# Text left in the lane's input box is cleared before the command and again before the restate prompt, so
# neither is ever sent glued to it: the box holds exactly what was typed when Enter goes.
: >"$tmp/keys"; printf '%s' "an old unsent draft" >"$tmp/inbox-text"
ac lane
[ $rc -eq 0 ] && grep -q 'send-keys -t %1 C-u' "$tmp/keys" && grep -q "Re-read memory/handoffs/lane.md" "$tmp/keys" || fail "stale input is cleared before the compact: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
echo '[{"from":"x"}]' >"$teams/session-a/inboxes/lane.json"; : >"$tmp/keys"
ac lane; [ $rc -eq 3 ] && [ ! -s "$tmp/keys" ] || fail "a held lane is not touched: $rc $(cat "$tmp/keys")"
echo '[]' >"$teams/session-a/inboxes/lane.json"

# A message that arrives during the idle wait and is read at once is invisible to the inbox check but is in
# the transcript: the lane is held, /compact is not typed, and the restate prompt is not sent.
: >"$tmp/keys"; touch "$tmp/arrive"
ac lane; [ $rc -eq 3 ] && grep -qx 'held: lane has a new message since the check' "$tmp/out" && [ ! -s "$tmp/keys" ] \
  || fail "a message read during the wait holds the compact: $rc $(cat "$tmp/out") keys: $(cat "$tmp/keys")"
rm -f "$tmp/arrive"
# The recheck itself: a message stamped after the given time holds; one before it does not; the gates run again.
ac lane --recheck 2999-01-01T00:00:00.000Z; [ $rc -eq 0 ] || fail "--recheck passes when nothing is newer: $rc $(cat "$tmp/out")"
ac lane --recheck 2000-01-01T00:00:00.000Z; [ $rc -eq 3 ] && grep -q 'new message since the check' "$tmp/out" || fail "--recheck holds on a newer message: $rc $(cat "$tmp/out")"
# A stale session that also holds the lane's brief and has the newer mtime is not the one to scan.
printf '{"x":"You are `lane`"}\n{"type":"assistant","timestamp":"2020-01-01T00:00:00.000Z"}\n' >"$tmp/stale.jsonl"; touch "$tmp/stale.jsonl"
ac lane --recheck 2000-01-01T00:00:00.000Z; [ $rc -eq 3 ] && grep -q 'new message since the check' "$tmp/out" || fail "--recheck scans the transcript written last, not the newest mtime: $rc $(cat "$tmp/out")"
rm -f "$tmp/stale.jsonl"
echo '[{"from":"x"}]' >"$teams/session-a/inboxes/lane.json"
ac lane --recheck 2999-01-01T00:00:00.000Z; [ $rc -eq 3 ] && grep -q 'unread messages' "$tmp/out" || fail "--recheck runs the inbox gate again: $rc $(cat "$tmp/out")"
echo '[]' >"$teams/session-a/inboxes/lane.json"
echo "[$(pr_row lane/topic changes)]" >"$tmp/prs.json"
ac lane --recheck 2999-01-01T00:00:00.000Z; [ $rc -eq 3 ] && grep -q 'changes requested' "$tmp/out" || fail "--recheck runs the PR gate again: $rc $(cat "$tmp/out")"
echo '[]' >"$tmp/prs.json"

# The lead (lead-compact.sh): found by its process, compacted only when nobody is using the session.
root="$(dirname "$(git -C "$HERE" rev-parse --path-format=absolute --git-common-dir)")"
lteam="$tmp/leadteams/session-l"; mkdir -p "$lteam/inboxes" "$tmp/sessions"
jq -n --arg root "$root" '{members: [{name: "team-lead", cwd: $root}], leadProcess: {pid: 4242}}' >"$lteam/config.json"
echo '{"sessionId":"t1","tmux":"0:@0.%1"}' >"$tmp/sessions/4242.json"
rec() { # <type> <context tokens> <stop reason> <seconds ago>
  jq -nc --arg t "$1" --argjson c "$2" --arg s "$3" --arg at "$(date -u -d "@$(($(date +%s) - $4))" +%FT%T.000Z)" '{type: $t, timestamp: $at, message: {stop_reason: $s, usage: {input_tokens: 0, cache_read_input_tokens: $c}, content: []}}' >"$tmp/t1.jsonl"
}
ready() { rec assistant 700000 end_turn 120; echo h >"$mem/handoffs/team-lead.md"; echo '[{"from":"x","read":true}]' >"$lteam/inboxes/team-lead.json"; rm -f "$tmp/busy" "$tmp/zoom" "$tmp/inbox-text"; : >"$tmp/keys"; }
lead() { HITL_SESSIONS_DIR="$tmp/sessions" bash "$HERE/hitl-autocompact.sh" --memory "$mem" --teams "$tmp/leadteams" team-lead "$@" >"$tmp/out" 2>&1; rc=$?; }
ready; lead --check
[ $rc -eq 0 ] && grep -qx 'would compact team-lead' "$tmp/out" && ! grep -q HOLD "$tmp/out" && ! grep -q -- ' -l ' "$tmp/keys" || fail "the lead check passes and types nothing: $rc $(cat "$tmp/out")"
held_by() { # <what> <reason pattern>: a real run is held for that reason and types nothing
  lead; [ $rc -eq 3 ] && grep -q "^held: $2" "$tmp/out" && ! grep -qE -- ' -l |Enter' "$tmp/keys" || fail "the lead is held by $1: $rc $(cat "$tmp/out") keys: $(cat "$tmp/keys")"
}
ready; rec assistant 500000 end_turn 120; held_by "a small context" 'the context is 500k'
ready; rec assistant 700000 tool_use 120; held_by "a tool call still out" 'a turn is open'
ready; rec user 700000 '' 120; held_by "a prompt not yet answered" 'a turn is open'
ready; rec assistant 700000 end_turn 10; held_by "a turn that just ended" 'a turn is open or ended under 60'
ready; echo '[{"from":"x","read":false}]' >"$lteam/inboxes/team-lead.json"; held_by "an unread message" 'the lead has unread messages'
ready; touch -d '40 minutes ago' "$mem/handoffs/team-lead.md"; held_by "an old handoff" 'handoffs/team-lead.md has not changed'
ready; rm "$mem/handoffs/team-lead.md"; held_by "no handoff" 'handoffs/team-lead.md has not changed'
ready; touch "$tmp/busy"; held_by "a spinner" 'the pane shows the lead working'
ready; printf 'half a thought' >"$tmp/inbox-text"; held_by "text in the input line" 'the input line has text'
grep -q C-u "$tmp/keys" && fail "the lead's input line is never cleared"
[ "$(cat "$tmp/inbox-text")" = 'half a thought' ] || fail "the owner's text is left as it was: $(cat "$tmp/inbox-text")"
ready; lead
[ $rc -eq 0 ] && grep -q '^compacted team-lead (context before: 700000 tokens)' "$tmp/out" && [ "$(grep -c -- ' -l ' "$tmp/keys")" = 1 ] && grep -q -- ' -l /compact$' "$tmp/keys" && ! grep -q C-u "$tmp/keys" \
  && grep -qP '^\S+\tteam-lead\tcompact\tpre=700000' "$mem/reset-trial.log" || fail "the lead is compacted and nothing but /compact is typed: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
ready; touch "$tmp/wrap" "$tmp/interrupt"; lead
[ $rc -eq 3 ] && grep -q 'changed while /compact was typed' "$tmp/out" && ! grep -q Enter "$tmp/keys" && [ -z "$(cat "$tmp/inbox-text")" ] \
  || fail "a wrapped /compact that may not be sent is taken back: $rc $(cat "$tmp/out") left: $(cat "$tmp/inbox-text")"
rm -f "$tmp/wrap" "$tmp/interrupt"
ready; touch "$tmp/owner" "$tmp/interrupt"; lead
[ $rc -eq 3 ] && ! grep -qE -- 'Enter| -N ' "$tmp/keys" && [ "$(cat "$tmp/inbox-text")" = /compacthi ] \
  || fail "a line with the owner's letters in it is left alone: $rc $(cat "$tmp/out") left: $(cat "$tmp/inbox-text")"
rm -f "$tmp/owner" "$tmp/interrupt"
ready; touch "$tmp/late"; lead
[ $rc -eq 3 ] && ! grep -qE -- 'Enter| -N ' "$tmp/keys" && [ "$(cat "$tmp/inbox-text")" = '/compact hi' ] \
  || fail "words typed after the first look are not sent with /compact: $rc $(cat "$tmp/out") left: $(cat "$tmp/inbox-text")"
ready; touch "$tmp/blind"; lead
[ $rc -eq 3 ] && ! grep -qE -- 'Enter| -N ' "$tmp/keys" && [ "$(cat "$tmp/inbox-text")" = /compact ] || fail "a line it can't read is not touched again: $rc $(cat "$tmp/out")"
# The next run finds that /compact and sends it without typing another.
rm -f "$tmp/blind"; : >"$tmp/keys"; lead
[ $rc -eq 0 ] && ! grep -q -- ' -l ' "$tmp/keys" && grep -q Enter "$tmp/keys" && grep -q '^compacted team-lead' "$tmp/out" || fail "an unsent /compact is sent by a later run: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
ready; echo 'not json' >"$lteam/inboxes/team-lead.json"; held_by "an inbox it cannot read" "the lead's inbox can't be read"
ready; : >"$lteam/inboxes/team-lead.json"; held_by "an empty inbox file" "the lead's inbox can't be read"
ready; rm "$lteam/inboxes/team-lead.json"; lead --check; [ $rc -eq 0 ] || fail "no inbox file is no message: $rc $(cat "$tmp/out")"
ready; touch "$tmp/noconfirm"; HITL_LEAD_CONFIRM=1 lead; [ $rc -eq 1 ] && grep -q 'no compaction was recorded' "$tmp/out" || fail "an unrecorded compaction is an error: $rc $(cat "$tmp/out")"
rm -f "$tmp/noconfirm"
lead --bogus; [ $rc -eq 2 ] || fail "an unknown option for the lead exits 2: $rc"

# A grey suggestion in the empty box is not text in it, and is never sent.
sent_compact_only() { [ $rc -eq 0 ] && [ "$(grep -c -- ' -l ' "$tmp/keys")" = 1 ] && grep -q -- ' -l /compact$' "$tmp/keys" && grep -q '^compacted team-lead' "$tmp/out"; }
for s in 'cut the next release' /compact; do
  printf '%s' "$s" >"$tmp/suggest"; ready; lead
  sent_compact_only || fail "a suggestion reading '$s' leaves the box empty: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
done
echo 'cut the next release' >"$tmp/suggest"; ready; printf 'cut the next release' >"$tmp/inbox-text"
held_by "typed text that reads like the suggestion" 'the input line has text'
# Keys that never land leave only the suggestion on screen: no Enter, even when it reads like the command.
printf /compact >"$tmp/suggest"; ready; touch "$tmp/deaf"; lead
[ $rc -eq 3 ] && grep -q 'did not read back as /compact' "$tmp/out" && ! grep -qE -- 'Enter| -N ' "$tmp/keys" || fail "a suggestion is never submitted: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
: >"$tmp/keys"; bash "$HERE/pane-input.sh" put %1 /compact >"$tmp/out" 2>&1; rc=$?
[ $rc -eq 1 ] && ! grep -qE 'Enter|C-u' "$tmp/keys" || fail "put fails on a suggestion alone, sending nothing: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
: >"$tmp/keys"; bash "$HERE/pane-input.sh" clear %1 >"$tmp/out" 2>&1; rc=$?
[ $rc -eq 0 ] && [ ! -s "$tmp/keys" ] || fail "clear touches no suggestion: $rc $(cat "$tmp/out") $(cat "$tmp/keys")"
rm -f "$tmp/deaf" "$tmp/suggest"
ready; touch "$tmp/noise"; lead; sent_compact_only || fail "records that are nothing said don't stop the compact: $rc $(cat "$tmp/out")"
rm -f "$tmp/noise"
ready; touch "$tmp/turn"; lead
[ $rc -eq 3 ] && grep -q 'not sent (the session took a new turn)' "$tmp/out" && ! grep -q Enter "$tmp/keys" || fail "a new turn stops it: $rc $(cat "$tmp/out")"
rm -f "$tmp/turn"

# What read takes from a screen with its attributes, as tmux writes them.
mkdir -p "$tmp/readbin"
cat >"$tmp/readbin/tmux" <<F
#!/usr/bin/env bash
case "\$1" in capture-pane) printf '%b\n' "\$(cat "$tmp/marked")" ;; display) echo 1 ;; esac
F
chmod +x "$tmp/readbin/tmux"
reads() { # <what> <expected> <screen line>...: \e is the escape character
  local what="$1" want="$2" got; shift 2
  printf '%s\n' "$@" >"$tmp/marked"
  got="$(PATH="$tmp/readbin:$PATH" bash "$HERE/pane-input.sh" read %1)"; rc=$?
  [ $rc -eq 0 ] && [ "$got" = "$want" ] || fail "read with $what gives '$want': $rc '$got'"
}
edge='\e[38;5;244m────────\e[39m'
reads "an empty box" '' "$edge" '❯ \e[39m' "$edge" '  repo  main'
reads "a suggestion" '' "$edge" '❯ \e[2mcut the next release\e[0m' "$edge" '  repo  main'
reads "a suggestion under the cursor" '' "$edge" '❯ \e[7mc\e[0;2mut the next release\e[0m' "$edge"
reads "a suggestion on two lines under a dim rule" '' "$edge" '❯ \e[2mcut the next' '  release' '────────\e[0m' '  repo  main'
reads "typed text" 'cut the next release' "$edge" '\e[38;5;248m❯ \e[39mcut the next release\e[7m \e[0m' "$edge"
reads "typed text with a dim completion" 'cut the' "$edge" '❯ cut the\e[7m \e[0;2mnext release\e[0m' "$edge"
reads "the cursor on a typed letter before dim text" '/comp' "$edge" '❯ /com\e[7mp\e[0;2mact\e[0m' "$edge"
reads "a colour whose numbers include 2" 'hello' "$edge" '❯ \e[38;5;2mhel\e[38;2;2;2;2mlo\e[39m' "$edge"
reads "typed text above a suggestion in an older box" '' '❯ an earlier prompt' "$edge" '❯ \e[2mcut the next release\e[0m' "$edge"

# Paths come from the environment, with no machine path in the scripts.
cfg="$tmp/cfg"; mkdir -p "$cfg"
root="$(dirname "$(git -C "$HERE" rev-parse --path-format=absolute --git-common-dir)")"
want="$cfg/projects/$(printf '%s' "$root" | tr '/.' '--')/memory"
got="$(CLAUDE_CONFIG_DIR="$cfg" bash -c '. "$1/hitl-lane-paths.sh"; lane_memory_dir; lane_teams_dir' _ "$HERE")"
[ "$got" = "$want"$'\n'"$cfg/teams" ] || fail "default directories follow CLAUDE_CONFIG_DIR: $got"
got="$(HITL_MEMORY_DIR=/m HITL_TEAMS_DIR=/t bash -c '. "$1/hitl-lane-paths.sh"; lane_memory_dir; lane_teams_dir' _ "$HERE")"
[ "$got" = $'/m\n/t' ] || fail "HITL_MEMORY_DIR and HITL_TEAMS_DIR win: $got"
grep -nE '/home/|\.claude/(projects|teams)' "$HERE"/hitl-autocompact.sh "$HERE"/hitl-lane-paths.sh | grep -v '^\S*:[0-9]*:#' && fail "a machine path is in a script"

# lane-pane.sh: the panes are the lines of $tmp/panes ("<id> <live|dead> <start command>"), each pane's screen
# the file $tmp/screen<id>.
mkdir -p "$tmp/panebin"
cat >"$tmp/panebin/tmux" <<F
#!/usr/bin/env bash
case "\$1" in
  list-panes) cat "$tmp/panes" ;;
  capture-pane) cat "$tmp/screen\$4" 2>/dev/null; true ;;
esac
F
chmod +x "$tmp/panebin/tmux"
lp() { PATH="$tmp/panebin:$PATH" bash "$HERE/lane-pane.sh" "$@" >"$tmp/out" 2>"$tmp/err"; rc=$?; }
rule='────────'
# A label row with the prompt, a rule and a status line under it, as a lane pane shows it.
label() { printf '%s\n' "✻ Worked for 3s" "" "$rule @$1 ─" "❯ " "$rule$rule" "  repo  main | ctx 23%"; }
agent() { echo "$1 ${3:-live} \"cd /repo && env X=1 claude --agent-id $2@s --agent-name $2 --team-name s\""; }

{ echo '%0 live '; agent %1 tools2; agent %2 tools; } >"$tmp/panes"; rm -f "$tmp"/screen%*
lp tools; [ $rc -eq 0 ] && [ "$(cat "$tmp/out")" = %2 ] || fail "a pane showing nothing is found by its start command, not a longer name: $rc $(cat "$tmp/out" "$tmp/err")"
printf '%s\n' '%0 live ' '%3 live fish' >"$tmp/panes"; label art >"$tmp/screen%3"
lp art; [ $rc -eq 0 ] && [ "$(cat "$tmp/out")" = %3 ] || fail "a label row above the status lines is found: $rc $(cat "$tmp/out" "$tmp/err")"
printf '%s\n' '● message @art about it' 'status @art' "  $rule @art ─" >"$tmp/screen%3"
lp art; [ $rc -eq 1 ] && grep -q 'no pane shows @art' "$tmp/err" && [ ! -s "$tmp/out" ] || fail "text that only mentions the name is not its label row: $rc $(cat "$tmp/out" "$tmp/err")"
{ agent %1 ui; } >"$tmp/panes"; label art >"$tmp/screen%1"
lp art; [ $rc -eq 1 ] || fail "a pane started as another agent is not matched by its screen: $rc $(cat "$tmp/out")"
{ agent %1 art dead; agent %2 art; } >"$tmp/panes"
lp art; [ $rc -eq 0 ] && [ "$(cat "$tmp/out")" = %2 ] || fail "a dead pane is skipped: $rc $(cat "$tmp/out" "$tmp/err")"
{ agent %1 art; agent %2 art; } >"$tmp/panes"
lp art; [ $rc -eq 1 ] && grep -q 'more than one pane for @art: %1 %2' "$tmp/err" && [ ! -s "$tmp/out" ] || fail "two panes for a name are refused: $rc $(cat "$tmp/out" "$tmp/err")"
for bad in "" "a b" "-x" '.*'; do lp "$bad"; [ $rc -eq 2 ] || fail "a bad name '$bad' exits 2: $rc"; done
lp; [ $rc -eq 2 ] && grep -q 'Usage: lane-pane.sh' "$tmp/err" || fail "no argument exits 2 with usage: $rc"

[ $fails -eq 0 ] && echo "hitl-lanes: all cases pass"
exit $fails
