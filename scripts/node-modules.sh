#!/usr/bin/env bash
# Gives a worktree its own node_modules: a hard-linked copy of the main checkout's install, so it costs
# almost no disk and `npm ci` in the worktree removes only that worktree's links.
#
#   scripts/node-modules.sh [<worktree>...]   default: the current checkout
#   scripts/node-modules.sh --linked          every worktree whose node_modules is a symlink
#
# A symlinked node_modules is replaced by a copy. A missing one, or one that no longer matches the
# worktree's lockfile, is copied from the main checkout when that install matches. The main checkout and
# an install that already matches are left alone. Exit 0 when every worktree's packages match its
# lockfile (or it has none), 1 when one needs `npm ci`, 2 on a usage error.
# The post-checkout and post-merge hooks run it.
set -uo pipefail
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR

say() { echo "node-modules: $*" >&2; }
usage() { sed -n '/^#   scripts/p' "$0" | sed 's/^# *//' >&2; exit 2; }

# Whether <install> holds what <lockfile> asks for: every required package is there and every installed
# one that the lockfile names has its version and checksum. Extra packages are ignored.
matches() { # <lockfile> <node_modules>
  [ -f "$1" ] && [ -f "$2/.package-lock.json" ] || return 1
  node -e '
    const fs = require("node:fs");
    const read = (f) => JSON.parse(fs.readFileSync(f, "utf8")).packages;
    const want = read(process.argv[1]), have = read(process.argv[2]);
    for (const [k, w] of Object.entries(want)) {
      if (!k) continue;
      const h = have[k];
      if (!h) { if (w.optional || w.devOptional) continue; process.exit(1); }
      if (h.version !== w.version || h.integrity !== w.integrity) process.exit(1);
    }
  ' "$1" "$2/.package-lock.json" 2>/dev/null
}

tmp=""; old=""
cleanup() { rm -rf ${tmp:+"$tmp"} ${old:+"$old"}; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# Replaces <worktree>/node_modules (a link, a directory or nothing) with a copy of <source>.
copy() { # <source node_modules> <worktree>
  local src dst="$2/node_modules" how=hard-linked
  src="$(readlink -f "$1")"
  mkdir -p "$2/.vite" && tmp="$2/.vite/node-modules.$$" && rm -rf "$tmp" || return 1
  if ! cp -al "$src" "$tmp" 2>/dev/null; then
    rm -rf "$tmp"; how="copied (another filesystem)"
    cp -a "$src" "$tmp" || return 1
  fi
  # Tool caches belong to the checkout that made them. npm rewrites its hidden lockfile in place, so
  # that one file is a real copy.
  rm -rf "$tmp/.vite" "$tmp/.vite-temp" "$tmp/.cache"
  [ -L "$tmp/node_modules" ] && rm -f "$tmp/node_modules"
  if [ -f "$src/.package-lock.json" ]; then
    cp -p --remove-destination "$src/.package-lock.json" "$tmp/.package-lock.json" || return 1
  fi
  # The old one moves aside whole, so an interrupted run never leaves a half-deleted install in place.
  if [ -L "$dst" ]; then rm -f "$dst"; elif [ -e "$dst" ]; then old="$2/.vite/node-modules.old.$$"; mv -T "$dst" "$old" || return 1; fi
  mv -T "$tmp" "$dst" || return 1
  tmp=""
  if [ -n "$old" ]; then rm -rf "$old"; old=""; fi
  say "$2: node_modules $how from $src"
}

one() { # <worktree>
  local wt common main lock nm own src
  wt="$(git -C "$1" rev-parse --show-toplevel 2>/dev/null)" || { say "$1 is not a git checkout"; return 2; }
  common="$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir)" || return 2
  main="$(dirname "$common")"; lock="$wt/package-lock.json"; nm="$wt/node_modules"; own="$main/node_modules"
  if [ "$wt" = "$main" ]; then
    # A checkout with nothing installed yet (a fresh clone) needs no telling.
    [ -f "$lock" ] && [ -d "$nm" ] && ! matches "$lock" "$nm" || return 0
  else
    if [ -L "$nm" ]; then
      # Whatever happens next, the link goes: npm ci would follow it. With no matching install to
      # copy, the worktree keeps the packages it resolves now.
      if matches "$lock" "$own"; then src="$own"; elif [ -d "$nm" ]; then src="$nm"; else src=""; fi
      if [ -n "$src" ]; then copy "$src" "$wt" || return 1; else rm -f "$nm"; say "$wt: removed a node_modules link that pointed nowhere"; fi
    fi
    [ -f "$lock" ] || return 0
    matches "$lock" "$nm" && return 0
    if matches "$lock" "$own"; then copy "$own" "$wt" || return 1; return 0; fi
  fi
  say "$wt: node_modules doesn't match package-lock.json; run npm ci there"
  return 1
}

targets=()
if [ "${1:-}" = --linked ]; then
  [ $# -eq 1 ] || usage
  while IFS= read -r line; do
    case "$line" in 'worktree '*) w="${line#worktree }"; [ -L "$w/node_modules" ] && targets+=("$w") ;; esac
  done < <(git worktree list --porcelain)
  [ ${#targets[@]} -gt 0 ] || { say "no worktree has a linked node_modules"; exit 0; }
else
  for a in "$@"; do case "$a" in -*) usage ;; esac; done
  targets=("${@:-.}")
fi
rc=0
for t in "${targets[@]}"; do
  one "$t"; r=$?
  [ "$r" -gt "$rc" ] && rc=$r
done
exit $rc
