#!/usr/bin/env bash
# Cases for scripts/golden-resolve.sh on a real merge conflict, with a stand-in render and a local media
# repository. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
g() { git -c user.name=t -c user.email=t@t "$@"; }
sum() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }
export HITL_MEDIA_REMOTE="file://$tmp/media.git" HITL_MEDIA_DIR="$tmp/store.git" HITL_GOLDEN_CACHE="$tmp/cache" HITL_TMP="$tmp/scratch"
git init -q --bare "$tmp/media.git"; git -C "$tmp/media.git" config uploadpack.allowFilter true
g init -q -b golden "$tmp/seed"
for p in base feat main; do printf '%s' "$p" >"$tmp/seed/$(sum "$p").png"; done
g -C "$tmp/seed" add -A && g -C "$tmp/seed" commit -qm pictures && g -C "$tmp/seed" push -q "$tmp/media.git" golden

RENDER='for s in $(tr , " " <<<"$1"); do printf "regenerated %s" "$s" >"blender/checks/golden/$s.png"; sha256sum <"blender/checks/golden/$s.png" | cut -d" " -f1 >"blender/checks/golden/$s.sha256"; done'
ref() { sum "$2" >"$1.sha256"; } # <path without extension> <picture>
new_repo() { # <dir>
  mkdir -p "$1/blender/checks/golden" "$1/src"; printf 'blender/checks/golden/*.png\nshots/\n' >"$1/.gitignore"
  g -C "$1" init -q -b main
}
setup() { # <name> [a code conflict too]: a repo where merging main into feat conflicts on golden a
  local r="$tmp/$1"; new_repo "$r"
  ref "$r/blender/checks/golden/a" base; ref "$r/blender/checks/golden/b" base; echo base >"$r/src/x.js"
  g -C "$r" add -A && g -C "$r" commit -qm base
  g -C "$r" checkout -q -b feat; ref "$r/blender/checks/golden/a" feat; [ -n "${2:-}" ] && echo feat >"$r/src/x.js"; g -C "$r" commit -qam feat
  g -C "$r" checkout -q main; ref "$r/blender/checks/golden/a" main; [ -n "${2:-}" ] && echo main >"$r/src/x.js"; g -C "$r" commit -qam main
  g -C "$r" checkout -q feat; g -C "$r" merge -q main >/dev/null 2>&1
  echo "$r"
}
resolve() { (cd "$1" && GOLDEN_CMD="$2" bash "$HERE/golden-resolve.sh" --no-sheets 2>&1); }
unmerged() { git -C "$1" diff --name-only --diff-filter=U; }

r="$(setup ok)"
out="$(resolve "$r" "$RENDER")"; rc=$?
[ $rc -eq 0 ] || fail "resolve: rc $rc: $out"
[ -z "$(unmerged "$r")" ] || fail "resolve: conflicts remain"
[ "$(git -C "$r" show :blender/checks/golden/a.sha256)" = "$(sum 'regenerated a')" ] || fail "resolve: a not regenerated and staged"
[ "$(cat "$r/shots/golden-resolve/a.this-branch.png")" = feat ] && [ "$(cat "$r/shots/golden-resolve/a.merged-in.png")" = main ] || fail "resolve: both sides' pictures not fetched"
[ "$(git -C "$r" show :blender/checks/golden/b.sha256)" = "$(sum base)" ] || fail "resolve: a reference without a conflict was touched"

r="$(setup code yes)"
out="$(resolve "$r" "$RENDER")"; rc=$?
[ $rc -eq 1 ] || fail "a code conflict should refuse with 1 (got $rc)"
unmerged "$r" | grep -q 'golden/a.sha256' || fail "refusing must leave the golden conflict alone"

r="$(setup broken)"
out="$(resolve "$r" 'exit 3')"; rc=$?
[ $rc -eq 1 ] || fail "a failed render should exit 1 (got $rc)"
unmerged "$r" | grep -q 'golden/a.sha256' || fail "a failed render must leave the conflict unresolved"

r="$(setup offline)"
out="$(cd "$r" && HITL_MEDIA_REMOTE="file://$tmp/none.git" HITL_GOLDEN_CACHE="$tmp/empty" HITL_MEDIA_DIR="$tmp/other.git" GOLDEN_CMD="$RENDER" bash "$HERE/golden-resolve.sh" --no-sheets 2>&1)"; rc=$?
[ $rc -eq 1 ] && grep -q 'could not get both sides of a' <<<"$out" && grep -q '^<<<<<<<' "$r/blender/checks/golden/a.sha256" ||
  fail "without the pictures it should refuse and change nothing (rc $rc: $out)"

r="$tmp/deleted"; new_repo "$r"; ref "$r/blender/checks/golden/a" base
g -C "$r" add -A && g -C "$r" commit -qm base
g -C "$r" checkout -q -b feat; ref "$r/blender/checks/golden/a" feat; g -C "$r" commit -qam feat
g -C "$r" checkout -q main; g -C "$r" rm -q blender/checks/golden/a.sha256; g -C "$r" commit -qm "remove the scene"
g -C "$r" checkout -q feat; g -C "$r" merge -q main >/dev/null 2>&1
out="$(resolve "$r" "$RENDER")"; rc=$?
[ $rc -eq 1 ] && grep -q "deleted on one side" <<<"$out" || fail "a scene deleted on one side should be refused for a hand resolve (rc $rc: $out)"

# A branch that committed the picture itself, merging a main that no longer tracks pictures.
r="$tmp/tracked"; mkdir -p "$r/blender/checks/golden"; g -C "$r" init -q -b main
printf base >"$r/blender/checks/golden/a.png"; g -C "$r" add -A && g -C "$r" commit -qm base
g -C "$r" checkout -q -b feat; printf feat >"$r/blender/checks/golden/a.png"; g -C "$r" commit -qam feat
g -C "$r" checkout -q main; g -C "$r" rm -q blender/checks/golden/a.png; mkdir -p "$r/blender/checks/golden"; ref "$r/blender/checks/golden/a" base
g -C "$r" add -A; g -C "$r" commit -qm "hashes instead of pictures"
g -C "$r" checkout -q feat; g -C "$r" merge -q main >/dev/null 2>&1
out="$(resolve "$r" "$RENDER")"; rc=$?
[ $rc -eq 1 ] && grep -q 'not tracked any more: git rm it' <<<"$out" || fail "a committed picture should be refused with what to do (rc $rc: $out)"

# A queue for a render lock does not count against the render's time limit. Stand-ins: a `timeout`
# that allows two seconds, and a `node` that takes the render lock as golden's harness does and then
# writes the scenes (the fetches go to the real node). The one GPU slot stays busy for longer than the limit.
mkdir -p "$tmp/bin" "$tmp/locks"
printf '#!/usr/bin/env bash\nshift\nexec %q 2 "$@"\n' "$(command -v timeout)" >"$tmp/bin/timeout"
cat >"$tmp/bin/node" <<EOF
#!/usr/bin/env bash
case " \$* " in *" blender/checks/golden.mjs "*) ;; *) exec "$(command -v node)" "\$@" ;; esac
for a in "\$@"; do case "\$a" in --only=*) scenes="\${a#--only=}" ;; esac; done
exec bash "$HERE/with-render-lock.sh" --gpu bash -c '$RENDER' _ "\$scenes"
EOF
chmod +x "$tmp/bin/timeout" "$tmp/bin/node"
r="$(setup queued)"
flock "$tmp/locks/gpu-render-1.lock" sleep 5 & holder=$!
sleep 0.3
(cd "$r" && PATH="$tmp/bin:$PATH" HITL_GL=gpu HITL_LOCK_DIR="$tmp/locks" HITL_GPU_SLOTS=1 HITL_GPU_FREE_MB=0 HITL_TIMINGS=off RENDER_LOCK_WAIT=30 \
  bash "$HERE/golden-resolve.sh" --no-sheets >"$tmp/queued.log" 2>&1); rc=$?
wait "$holder"
[ $rc -eq 0 ] && [ "$(git -C "$r" show :blender/checks/golden/a.sha256)" = "$(sum 'regenerated a')" ] || fail "a render queued past its time limit should still run (rc $rc: $(tail -n 3 "$tmp/queued.log"))"

g -C "$tmp/ok" commit -qm merged
(cd "$tmp/ok" && bash "$HERE/golden-resolve.sh" --no-sheets >/dev/null 2>&1); rc=$?
[ $rc -eq 2 ] || fail "no merge in progress should exit 2 (got $rc)"

[ $fails -eq 0 ] && echo "golden-resolve: all cases pass" || echo "golden-resolve: $fails failing"
[ $fails -eq 0 ]
