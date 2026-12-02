#!/usr/bin/env bash
# Cases for scripts/shared-sync.sh against scratch repositories. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d "${TMPDIR:-$HOME/.cache/hitl-ci/tmp}/shared-sync.XXXXXX")"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
origin="$tmp/origin.git"; git init -q --bare -b main "$origin"
seed="$tmp/seed"; git clone -q "$origin" "$seed" 2>/dev/null
echo 1 >"$seed/a"; echo '{}' >"$seed/package-lock.json"; git -C "$seed" add -A; git -C "$seed" commit -qm one; git -C "$seed" push -q origin HEAD:main
push() { echo "$1" >"$seed/a"; [ -z "${2:-}" ] || echo "$2" >"$seed/package-lock.json"; git -C "$seed" commit -qam "$1"; git -C "$seed" push -q origin HEAD:main; }
fresh() { rm -rf "$tmp/co"; git clone -q "$origin" "$tmp/co" 2>/dev/null; }
head_of() { git -C "$tmp/co" rev-parse HEAD; }
ci_marker="$tmp/ci-ran"
cat >"$tmp/npm" <<EOF
#!/usr/bin/env bash
echo "\$@" >>"$ci_marker"
EOF
chmod +x "$tmp/npm"
run() { SHARED_SYNC_DIR="$tmp/co" SHARED_SYNC_NPM="$tmp/npm" bash "$HERE/shared-sync.sh" 2>&1; }

fresh; push two
run >/dev/null
[ "$(head_of)" = "$(git -C "$seed" rev-parse HEAD)" ] || fail "a clean checkout behind origin fast-forwards"
[ ! -e "$ci_marker" ] || fail "no reinstall when the lockfile is unchanged"

push three '{"a":1}'
run >/dev/null
[ "$(head_of)" = "$(git -C "$seed" rev-parse HEAD)" ] || fail "a lockfile change still fast-forwards"
grep -q '^ci' "$ci_marker" 2>/dev/null || fail "a lockfile change reinstalls packages"

fresh; push four
echo dirty >>"$tmp/co/a"; before="$(head_of)"
run >/dev/null
[ "$(head_of)" = "$before" ] || fail "a checkout with tracked changes is left alone"
git -C "$tmp/co" checkout -q -- a

echo scratch >"$tmp/co/untracked"
run >/dev/null
[ "$(head_of)" = "$(git -C "$seed" rev-parse HEAD)" ] || fail "an untracked file doesn't block the update"

fresh; git -C "$tmp/co" checkout -q -b topic; push five; before="$(head_of)"
run >/dev/null
[ "$(head_of)" = "$before" ] || fail "a checkout on another branch is left alone"

fresh; echo local >"$tmp/co/b"; git -C "$tmp/co" add b; git -C "$tmp/co" commit -qm local; push six; before="$(head_of)"
out="$(run)"
[ "$(head_of)" = "$before" ] || fail "a checkout with its own commits is left alone"
case "$out" in *diverged*) ;; *) fail "a diverged checkout says so" ;; esac

fresh; push seven; touch "$(git -C "$tmp/co" rev-parse --path-format=absolute --git-path MERGE_HEAD)"; before="$(head_of)"
run >/dev/null
[ "$(head_of)" = "$before" ] || fail "a checkout mid-merge is left alone"

fresh; push eight; before="$(head_of)"
(cd "$tmp/co" && exec bash -c 'sleep 30; :' scripts/ci-pr.sh) & busy=$!
sleep 0.3
out="$(run)"
[ "$(head_of)" = "$before" ] || fail "a checkout with CI running in it is left alone"
case "$out" in *"in use"*) ;; *) fail "a busy checkout says so" ;; esac
kill "$busy" 2>/dev/null; wait "$busy" 2>/dev/null
run >/dev/null
[ "$(head_of)" = "$(git -C "$seed" rev-parse HEAD)" ] || fail "the update goes through once CI is done"

out="$(SHARED_SYNC_DIR="$tmp/missing" bash "$HERE/shared-sync.sh" 2>&1)"; rc=$?
[ $rc -eq 0 ] && case "$out" in *"no checkout"*) ;; *) fail "a missing checkout is reported" ;; esac || fail "a missing checkout exits 0"

[ $fails -eq 0 ] && echo "shared-sync: all cases pass" || echo "shared-sync: $fails failing"
[ $fails -eq 0 ]
