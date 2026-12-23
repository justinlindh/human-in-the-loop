#!/usr/bin/env bash
# Cases for scripts/review-verdict.sh's --as with a stand-in gh and gh-as.sh. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0
fail() { echo "FAIL $*"; fails=$((fails + 1)); }
mkdir -p "$tmp/bin"
cat >"$tmp/bin/gh" <<'SH'
#!/usr/bin/env bash
echo "${GH_TOKEN:-none}" >>"$T/tokens"
case "$1 $2" in
  "pr view") echo abc1234def5678 ;;
  "pr review") echo posted >>"$T/posted" ;;
  "api repos/{owner}/{repo}/compare/main..."*) sha="${2#*main...}"; cat "$T/own-${sha:0:7}" ;;
  "api repos/{owner}/{repo}/compare/"*) cat "$T/files-${2##*/}" ;;
  "api repos/{owner}/{repo}/pulls/9/reviews?per_page=100") cat "$T/reviews" 2>/dev/null || echo '[]' ;;
  "api repos/{owner}/{repo}/pulls/9/reviews") echo https://example.test/review/1 ;;
  *) : ;;
esac
SH
chmod +x "$tmp/bin/gh"
cat >"$tmp/gh-as-key" <<'SH'
#!/usr/bin/env bash
[ "$1" = env ] && [ "$2" = reviewer ] && echo "export GH_TOKEN=bot-token"
exit 0
SH
cat >"$tmp/gh-as-nokey" <<'SH'
#!/usr/bin/env bash
echo "gh-as: no GitHub App key for $2; acting as the default identity" >&2
exit 0
SH
echo "Looks fine." >"$tmp/body"
run() { # <gh-as script or ->  [extra args]: sets rc, out and the tokens the gh calls saw
  local ghas="$1"; shift
  : >"$tmp/tokens"
  out="$(T="$tmp" GH_TOKEN= PATH="$tmp/bin:$PATH" HITL_GH_AS="$ghas" bash "$HERE/review-verdict.sh" 9 changes "$tmp/body" "$@" 2>&1)"; rc=$?
}
run "$tmp/gh-as-key" --as reviewer
[ $rc -eq 0 ] && [ "$(sort -u "$tmp/tokens")" = bot-token ] && [ "$(wc -l <"$tmp/tokens")" -ge 5 ] || fail "--as reviewer: every gh call carries the bot token (rc $rc, tokens: $(sort -u "$tmp/tokens" | tr '\n' ' '))"
run "$tmp/gh-as-key"
[ $rc -eq 0 ] && [ "$(sort -u "$tmp/tokens")" = bot-token ] && [ "$(wc -l <"$tmp/tokens")" -ge 5 ] || fail "without --as it posts as the reviewer app (rc $rc, tokens: $(sort -u "$tmp/tokens" | tr '\n' ' '))"
run "$tmp/gh-as-nokey"
[ $rc -eq 2 ] && [ ! -s "$tmp/tokens" ] && [[ "$out" == *"no GitHub App key for reviewer"*"nothing posted"* ]] || fail "with no key it refuses before any gh call (rc $rc, calls $(wc -l <"$tmp/tokens"): $out)"
run "$tmp/gh-as-nokey" --as lead
[ $rc -eq 2 ] && [ ! -s "$tmp/tokens" ] && [[ "$out" == *"no GitHub App key for lead"* ]] || fail "--as a lane with no key refuses (rc $rc: $out)"
run "$tmp/absent"
[ $rc -eq 2 ] && [ ! -s "$tmp/tokens" ] && [[ "$out" == *"no reviewer app token; nothing posted"* ]] || fail "with no gh-as.sh it refuses before any gh call (rc $rc: $out)"
# A pass over a standing request for changes on the same head.
rev() { # <login> <pass|changes requested> <head7>
  jq -nc --arg u "$1" --arg b "**Verdict: $2** (head $3)

One line in pr-status.sh." '{user: {login: $u}, body: $b, html_url: "https://example.test/review/2"}'
}
verdict() { # <pass|changes> [extra args]: with the reviews in $tmp/reviews
  local v="$1"; shift; : >"$tmp/posted"; : >"$tmp/tokens"
  out="$(T="$tmp" GH_TOKEN= PATH="$tmp/bin:$PATH" HITL_GH_AS="$tmp/gh-as-key" bash "$HERE/review-verdict.sh" 9 "$v" "$tmp/body" --code-only test "$@" 2>&1)"; rc=$?
}
# The media check has its own self-test: a stand-in here.
mkdir -p "$tmp/scripts/lib" "$tmp/scripts/tools"; cp "$HERE/review-verdict.sh" "$HERE/ci-trusted" "$tmp/scripts/"
cp "$HERE/tools/new-work.mjs" "$HERE/tools/review-queue.mjs" "$HERE/tools/pr-snapshot.mjs" "$tmp/scripts/tools/"
printf '#!/usr/bin/env bash\nexit 0\n' >"$tmp/scripts/lib/watched-media.sh"; chmod +x "$tmp/scripts/lib/watched-media.sh"
HERE="$tmp/scripts"
bot='loop-reviewer-x[bot]'
echo "[$(rev "$bot" 'changes requested' abc1234)]" >"$tmp/reviews"
verdict pass
[ $rc -eq 1 ] && [ ! -s "$tmp/posted" ] && [[ "$out" == *"has changes requested (on abc1234) by $bot"*"One line in pr-status.sh."*"--over-changes"* ]] || fail "a pass over requested changes is refused and shows them (rc $rc: $out)"
verdict pass --over-changes
[ $rc -eq 0 ] && [ -s "$tmp/posted" ] || fail "--over-changes posts the pass (rc $rc: $out)"
verdict changes
[ $rc -eq 0 ] || fail "a second request for changes posts (rc $rc: $out)"
echo "[$(rev "$bot" 'changes requested' abc1234),$(rev justinlindh pass abc1234)]" >"$tmp/reviews"
verdict pass
[ $rc -eq 0 ] || fail "only the newest verdict counts (rc $rc: $out)"
echo "[$(rev "$bot" 'changes requested' 0000000)]" >"$tmp/reviews"
echo aaa >"$tmp/own-0000000"; printf 'bbb\naaa\n' >"$tmp/own-abc1234"
verdict pass
[ $rc -eq 0 ] || fail "a commit since the request lets a pass post (rc $rc: $out)"
echo aaa >"$tmp/own-abc1234"
verdict pass
[ $rc -eq 1 ] && [[ "$out" == *"changes requested (on 0000000)"* ]] || fail "a head that only merged main is refused (rc $rc: $out)"
# The head is a merge commit: the PR's side, then main's.
printf 'aaa p\nmmm aaa,main1\n' >"$tmp/own-abc1234"
echo '[{"f":"x.js","p":"+theirs","s":"1"}]' >"$tmp/files-aaa...mmm"
echo '[{"f":"x.js","p":"+theirs","s":"1"}]' >"$tmp/files-aaa...main1"
verdict pass
[ $rc -eq 1 ] && [ ! -s "$tmp/posted" ] || fail "a plain merge of main is refused (rc $rc: $out)"
echo '[{"f":"x.js","p":"+theirs\n+a fix","s":"2"}]' >"$tmp/files-aaa...mmm"
verdict pass
[ $rc -eq 0 ] && [ -s "$tmp/posted" ] || fail "a merge that carries a fix lets a pass post (rc $rc: $out)"
rm "$tmp/own-0000000"
verdict pass
[ $rc -eq 2 ] && [ ! -s "$tmp/posted" ] || fail "heads that cannot be compared refuse the pass (rc $rc: $out)"
echo "[$(rev stranger 'changes requested' abc1234)]" >"$tmp/reviews"
verdict pass
[ $rc -eq 0 ] || fail "a review from outside the team does not block (rc $rc: $out)"
echo 'not json' >"$tmp/reviews"
verdict pass
[ $rc -eq 2 ] && [ ! -s "$tmp/posted" ] || fail "unreadable reviews refuse the pass (rc $rc: $out)"

# The verdict names the reviewer who gave it, and nobody else.
echo '[]' >"$tmp/reviews"
cat >"$tmp/bin/gh.keep" <<'SH'
[ "$1 $2" != "pr review" ] || cat "${@: -1}" >"$T/body-posted"
SH
sed -i "2r $tmp/bin/gh.keep" "$tmp/bin/gh"
HITL_REVIEWER=reviewer2 verdict changes
grep -q '^Reviewer: reviewer2$' "$tmp/body-posted" || fail "a reviewer's verdict names them (rc $rc: $out)"
HITL_REVIEWER=integrator verdict changes
! grep -q '^Reviewer:' "$tmp/body-posted" || fail "another lane's verdict names nobody"

[ $fails -eq 0 ] && echo "review-verdict: all cases pass" || echo "review-verdict: $fails failing"
[ $fails -eq 0 ]
