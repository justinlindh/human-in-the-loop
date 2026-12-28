#!/usr/bin/env bash
# Cases for scripts/ci-game-deps.mjs (which dependency changes reach the game). Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0
cd "$tmp" && git init -q -b main . && git config user.email t@t && git config user.name t

# lock <vite> <rollup> <semantic-release> <shared>: a lockfile where vite installs rollup and picomatch,
# and semantic-release installs picomatch and its own nested rollup.
lock() {
  cat >package-lock.json <<EOF
{"packages":{
 "":{"dependencies":{},"devDependencies":{"vite":"^1","semantic-release":"^1"}},
 "node_modules/vite":{"version":"$1","dependencies":{"rollup":"^1","picomatch":"^1"}},
 "node_modules/rollup":{"version":"$2"},
 "node_modules/semantic-release":{"version":"$3","dependencies":{"picomatch":"^1","rollup":"^9"}},
 "node_modules/semantic-release/node_modules/rollup":{"version":"9.$3"},
 "node_modules/picomatch":{"version":"$4"}
}}
EOF
}
echo '{"devDependencies":{"vite":"^1","semantic-release":"^1"}}' >package.json
lock 1.0.0 1.0.0 1.0.0 1.0.0
git add -A && git commit -qm base

# expect <name> <exit> <output regex>
expect() {
  local out rc=0
  out="$(node "$HERE/ci-game-deps.mjs" --root "$tmp" --base main 2>&1)" || rc=$?
  if [ $rc -ne "$2" ] || ! grep -qE -- "$3" <<<"$out"; then echo "FAIL $1: exit $rc, $out"; fails=$((fails + 1)); fi
}
expect "nothing changed" 1 '^$'
lock 1.0.0 1.0.0 2.0.0 1.0.0; expect "a release tool and what only it installs" 1 '^$'
lock 1.0.1 1.0.0 1.0.0 1.0.0; expect "a direct game dependency" 0 '^vite$'
lock 1.0.0 1.0.1 1.0.0 1.0.0; expect "a package under one" 0 '^rollup$'
lock 1.0.0 1.0.0 2.0.0 1.0.1; expect "a package the game and a release tool share" 0 '^picomatch$'
echo 'not json' >package-lock.json; expect "a lockfile it cannot read" 2 '^ci-game-deps: '

if [ $fails -eq 0 ]; then echo "ci-game-deps: all cases pass"; else exit 1; fi
