#!/usr/bin/env bash
# Cases for scripts/node-modules.sh and the hooks that run it, in a scratch repo with a real npm
# install of two local packages (no network). Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export npm_config_cache="$tmp/npm-cache" npm_config_offline=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false

r="$tmp/repo"; mkdir -p "$r/scripts/hooks" "$r/dep" "$r/other"
cp "$HERE/node-modules.sh" "$r/scripts/"; cp "$HERE/hooks/post-checkout" "$HERE/hooks/post-merge" "$r/scripts/hooks/"
chmod +x "$r/scripts/hooks/"*
printf '{ "name": "dep", "version": "1.0.0" }\n' >"$r/dep/package.json"
printf '{ "name": "other", "version": "1.0.0" }\n' >"$r/other/package.json"
(cd "$r/dep" && npm pack --pack-destination "$r" >/dev/null 2>&1); (cd "$r/other" && npm pack --pack-destination "$r" >/dev/null 2>&1)
printf '{ "name": "t", "version": "1.0.0", "dependencies": { "dep": "file:dep-1.0.0.tgz" } }\n' >"$r/package.json"
printf 'node_modules\n.vite/\n' >"$r/.gitignore"
g() { git -C "$r" -c user.name=t -c user.email=t@t "$@"; }
(cd "$r" && npm install >/dev/null 2>&1) || { echo "FAIL the scratch install"; exit 1; }
g init -q -b main && g add -A && g commit -qm base
g config core.hooksPath scripts/hooks
mkdir -p "$r/node_modules/.vite"; echo cache >"$r/node_modules/.vite/x"
inode() { stat -c %i "$1"; }
sums() { (cd "$r/node_modules" && find . -type f ! -path './.vite/*' -exec sha1sum {} + | sort); }
before="$(sums)"
nm() { out="$(cd "$1" && shift && bash "$r/scripts/node-modules.sh" "$@" 2>&1)"; rc=$?; }
own() { [ -d "$1/node_modules" ] && [ ! -L "$1/node_modules" ]; }

# A new worktree gets a hard-linked copy: same package files, its own hidden lockfile, no caches.
w="$tmp/wt"; out="$(g worktree add -b one "$w" 2>&1)"
own "$w" || fail "a new worktree gets a real directory: $out"
[ "$(inode "$w/node_modules/dep/package.json")" = "$(inode "$r/node_modules/dep/package.json")" ] || fail "package files are hard links"
[ "$(inode "$w/node_modules/.package-lock.json")" != "$(inode "$r/node_modules/.package-lock.json")" ] || fail "the hidden lockfile is not shared"
[ ! -e "$w/node_modules/.vite" ] || fail "caches are not copied"
[ -z "$(git -C "$w" status --porcelain)" ] || fail "the worktree stays clean: $(git -C "$w" status --porcelain)"

# npm ci and npm install in the worktree leave the main checkout's install alone.
(cd "$w" && npm ci >/dev/null 2>&1) || fail "npm ci in the worktree"
[ "$(sums)" = "$before" ] && (cd "$r" && npm ls >/dev/null 2>&1) || fail "npm ci in a worktree leaves the main install"
nm "$w"; [ $rc -eq 0 ] && [ -z "$out" ] || fail "a matching install is left alone: rc $rc: $out"
rm -rf "$w/node_modules"; nm "$w"; [ $rc -eq 0 ] && own "$w" || fail "a missing install is copied: rc $rc: $out"
(cd "$w" && npm install ./other-1.0.0.tgz >/dev/null 2>&1) || fail "npm install in the worktree"
[ "$(sums)" = "$before" ] && [ ! -e "$r/node_modules/other" ] || fail "npm install in a worktree leaves the main install"
git -C "$w" checkout -q package.json package-lock.json

# A linked worktree (the shape the hazard needs) is converted, and npm ci then leaves main alone.
rm -rf "$w/node_modules"; ln -s "$r/node_modules" "$w/node_modules"
nm "$w"; [ $rc -eq 0 ] && own "$w" || fail "a link is replaced by a copy: rc $rc: $out"
[ "$(sums)" = "$before" ] || fail "converting leaves the main install"
rm -rf "$w/node_modules"; ln -s "$r/node_modules" "$w/node_modules"
out="$(git -C "$w" checkout -q -b two 2>&1)"; own "$w" || fail "a branch checkout converts a link: $out"
rm -rf "$w/node_modules"; ln -s "$r/node_modules" "$w/node_modules"
echo changed >"$w/dep/note"; git -C "$w" checkout -q -- . 2>/dev/null
[ -L "$w/node_modules" ] || fail "a file checkout does nothing"
rm -f "$w/dep/note"

# --linked converts every linked worktree and nothing else.
w2="$tmp/wt2"; g worktree add -q -b three "$w2" >/dev/null 2>&1; rm -rf "$w2/node_modules"; ln -s "$r/node_modules" "$w2/node_modules"
nm "$r" --linked; [ $rc -eq 0 ] && own "$w" && own "$w2" && own "$r" || fail "--linked: rc $rc: $out"
nm "$r" --linked; [ $rc -eq 0 ] && grep -q 'no worktree has a linked node_modules' <<<"$out" || fail "--linked with none: rc $rc: $out"

# A worktree whose lockfile the main install doesn't match: no copy of the wrong packages; a link is
# still removed, keeping the packages it resolved.
(cd "$w" && npm install ./other-1.0.0.tgz >/dev/null 2>&1); rm -rf "$w/node_modules"
nm "$w"; [ $rc -eq 1 ] && [ ! -e "$w/node_modules" ] && grep -q 'run npm ci there' <<<"$out" || fail "a differing lockfile asks for npm ci: rc $rc: $out"
ln -s "$r/node_modules" "$w/node_modules"
nm "$w"; [ $rc -eq 1 ] && own "$w" && [ -e "$w/node_modules/dep" ] && grep -q 'run npm ci there' <<<"$out" || fail "a link with a differing lockfile becomes a copy: rc $rc: $out"
(cd "$w" && npm ci >/dev/null 2>&1) && [ "$(sums)" = "$before" ] || fail "npm ci after that leaves the main install"
rm -rf "$w/node_modules"; ln -s "$tmp/nowhere" "$w/node_modules"
nm "$w"; [ $rc -eq 1 ] && [ ! -L "$w/node_modules" ] && grep -q 'pointed nowhere' <<<"$out" || fail "a dangling link is removed: rc $rc: $out"

# After a merge that moves the lockfile, a stale copy follows the main install.
git -C "$w" checkout -q package.json package-lock.json
git -C "$w2" checkout -q three
(cd "$r" && npm install ./other-1.0.0.tgz >/dev/null 2>&1) && g commit -qam "add other"
[ ! -e "$w2/node_modules/other" ] || fail "setup: the second worktree is stale"
out="$(git -C "$w2" -c user.name=t -c user.email=t@t merge -q main 2>&1)"
[ -e "$w2/node_modules/other" ] || fail "a merge refreshes a stale install: $out"
[ ! -e "$w2/.vite/node-modules.old.$$" ] && [ -z "$(ls "$w2/.vite" 2>/dev/null)" ] || fail "no leftovers: $(ls "$w2/.vite")"

# The main checkout is never copied over, and says when it is stale.
printf '{ "name": "t", "version": "1.0.0", "lockfileVersion": 3, "packages": { "node_modules/gone": { "version": "9.0.0" } } }\n' >"$r/package-lock.json"
nm "$r"; [ $rc -eq 1 ] && own "$r" && [ -e "$r/node_modules/other" ] && grep -q 'run npm ci there' <<<"$out" || fail "a stale main checkout is told, not touched: rc $rc: $out"
g checkout -q package-lock.json

# An interrupted copy leaves the old state and nothing behind.
rm -rf "$w2/node_modules"; ln -s "$r/node_modules" "$w2/node_modules"
mkdir -p "$tmp/bin"; printf '#!/usr/bin/env bash\nmkdir -p "${@: -1}"; echo half >"${@: -1}/half"; kill -TERM $PPID; sleep 0.2\n' >"$tmp/bin/cp"; chmod +x "$tmp/bin/cp"
out="$(cd "$w2" && PATH="$tmp/bin:$PATH" bash "$r/scripts/node-modules.sh" 2>&1)"; rc=$?
[ $rc -eq 143 ] && [ -L "$w2/node_modules" ] && [ -z "$(ls "$w2/.vite" 2>/dev/null)" ] || fail "an interrupted copy changes nothing: rc $rc, $(ls "$w2/.vite" 2>/dev/null): $out"

nm "$r" --bogus; [ $rc -eq 2 ] && grep -q 'node-modules.sh' <<<"$out" || fail "a bad option is a usage error: rc $rc: $out"
nm "$r" "$tmp"; [ $rc -eq 2 ] || fail "a path that is no checkout: rc $rc: $out"
nm "$r" "$w2"; [ $rc -eq 0 ] && own "$w2" || fail "a named worktree: rc $rc: $out"

[ $fails -eq 0 ] && echo "node-modules: all cases pass"
exit $fails
