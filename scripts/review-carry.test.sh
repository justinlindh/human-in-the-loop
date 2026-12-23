#!/usr/bin/env bash
# Cases for scripts/review-carry.sh against stand-in gh and git. Exit 0 when all pass.
# Each case gives the PR's heads oldest first with their review states and own-change patches; the
# newest head is the PR head. The check is whether a "review" success gets posted on it.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
cat >"$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
# Optional per case: $FIX/late (a verdict state the head gets after its first look),
# $FIX/after_post (a verdict "state|description" that appears once something was posted),
# $FIX/moved (the PR head moved to this sha).
args="$*"
head="$(tail -1 "$FIX/heads" | cut -d' ' -f1)"
case "$args" in
  "pr view"*baseRefName*) echo "$head main" ;;
  "pr view"*) cat "$FIX/moved" 2>/dev/null || echo "$head" ;;
  *"/pulls/"*"/commits"*) cut -d' ' -f1 "$FIX/heads" ;;
  *"/check-runs?check_name=smoke"*) cat "$FIX/smoke" 2>/dev/null || echo success ;;
  *"/commits/"*"/statuses"*)
    sha="${args#*commits/}"; sha="${sha%%/*}"
    case "$args" in
      *'carried from'*) [ -s "$FIX/posted" ] && [ -f "$FIX/after_post" ] && tr '|' '\037' <"$FIX/after_post" ;;
      *)
        n=$(cat "$FIX/looks-$sha" 2>/dev/null || echo 0); echo $((n + 1)) >"$FIX/looks-$sha"
        if [ "$sha" = "$head" ] && [ -f "$FIX/late" ] && [ "$n" -ge 1 ]; then cat "$FIX/late"
        else awk -v s="$sha" '$1 == s && $2 != "-" { print $2 }' "$FIX/heads"; fi ;;
    esac ;;
  *"/statuses/"*) echo "POST $args token=${GH_TOKEN:-none}" >>"$FIX/posted" ;;
  *) echo "unexpected gh $args" >&2; exit 9 ;;
esac
GH
cat >"$tmp/bin/git" <<'GIT'
#!/usr/bin/env bash
[ "$1" = -C ] && shift 2
case "$1" in
  fetch) exit 0 ;;
  merge-base) echo base ;;
  diff) # a 4th heads column is the patch without context lines (-U0); it defaults to the full patch
    z=0; [ "$2" = -U0 ] && { z=1; shift; }
    awk -v s="$3" -v z="$z" '$1 == s { print (z && $4 != "" ? $4 : $3) }' "$FIX/heads" ;;
  patch-id) printf '%s x\n' "$(cat | sha1sum | cut -c1-40)" ;;
  *) exec /usr/bin/git "$@" ;;
esac
GIT
chmod +x "$tmp/bin/gh" "$tmp/bin/git"
fails=0
check() { # <name> <want: carried|kept|restored> <heads: "sha state patch" lines separated by |> [file=content...]
  local fix; fix="$(mktemp -d "$tmp/case-XXXXXX")"; printf '%s' "$3" | tr '|' '\n' >"$fix/heads"; : >"$fix/posted"
  local kv; for kv in "${@:4}"; do printf '%s\n' "${kv#*=}" >"$fix/${kv%%=*}"; done
  cat >"$fix/union" <<U
#!/usr/bin/env bash
[ -f "$fix/union_ok" ] && { echo "merge-union-check: ok"; exit 0; }
echo "merge-union-check: rule 2: stand-in"; exit 1
U
  chmod +x "$fix/union"
  FIX="$fix" MERGE_UNION_CHECK="$fix/union" HITL_GH_AS="${GH_AS:-$tmp/gh-as}" PATH="$tmp/bin:$PATH" bash "$HERE/review-carry.sh" 7 >/dev/null 2>&1
  local got=kept last; last="$(tail -1 "$fix/posted")"
  case "$last" in *state=success*) got=carried ;; *state=*) got=restored ;; esac
  [ "$got" = "$2" ] || { echo "FAIL $1: want $2, got $got"; fails=$((fails + 1)); }
  # Every post carries the reviewer app's token, never the caller's identity.
  ! grep -v 'token=reviewer-app-token' "$fix/posted" | grep -q . || { echo "FAIL $1: a post without the reviewer app token: $(cat "$fix/posted")"; fails=$((fails + 1)); }
}
# gh-as.sh stand-ins: a reviewer key, and none.
printf '#!/usr/bin/env bash\n[ "$1 $2" = "env reviewer" ] && echo "export GH_TOKEN=reviewer-app-token"\n' >"$tmp/gh-as"
printf '#!/usr/bin/env bash\necho "gh-as: no key for $2" >&2\n' >"$tmp/gh-as-none"
check 'a pass carries to a head that only merges main' carried 'a success p1|b - p1'
check 'changed code does not carry' kept 'a success p1|b - p2'
check 'main changing context beside the PR hunks still carries' carried 'a success p1 z|b - p2 z'
check 'a changed hunk is not carried by the no-context compare' kept 'a success p1 z1|b - p2 z2'
check 'a failure on the head is never overwritten' kept 'a success p1|b failure p1'
check 'a pending review on the head is left alone' kept 'a success p1|b pending p1'
check 'a newer changes-requested verdict is not skipped for an older pass' kept 'a success p1|b failure p1|c - p1'
check 'a pass after a failure carries' carried 'a failure p1|b success p1|c - p1'
check 'no earlier verdict, nothing to carry' kept 'a - p1|b - p1'
check 'a verdict that lands before the post is not overwritten' kept 'a success p1|b - p1' late=failure
check 'a verdict that lands during the post is restored over the carry' restored 'a success p1|b - p1' 'after_post=failure|Changes requested'
check 'a head that moved while carrying is not carried' kept 'a success p1|b - p1' moved=c
check 'a hand merge that only kept both sides carries once smoke passed' carried 'a success p1|b - p2' union_ok=1
check 'a hand merge that kept both sides waits for smoke' kept 'a success p1|b - p2' union_ok=1 smoke=in_progress
check 'a hand merge that kept both sides is not carried over a failed smoke' kept 'a success p1|b - p2' union_ok=1 smoke=failure
check 'a hand merge that failed a union rule does not carry' kept 'a success p1|b - p2'
GH_AS="$tmp/gh-as-none" check 'without a reviewer app key nothing is posted' kept 'a success p1|b - p1'
[ $fails -eq 0 ] && echo "review-carry: all cases pass" || echo "review-carry: $fails failing"
[ $fails -eq 0 ]
