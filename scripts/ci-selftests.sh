#!/usr/bin/env bash
# Runs the self-tests a change could break (ci-covers.sh picks them), and checks what only shows once
# the branch and its base are put together. Run from the checkout under test.
# Usage: scripts/ci-selftests.sh [--base <ref>] [--list] [--all]   (--base default origin/main)
#   --list   print what would run, and run nothing
#   --all    every shell and node self-test, whatever changed
# Exit 0 all passed (or nothing to run), 1 one failed, 2 bad arguments.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
usage='usage: scripts/ci-selftests.sh [--base <ref>] [--list] [--all]'
base=origin/main; list=0; all=0
while [ $# -gt 0 ]; do
  case "$1" in
    --base) [ -n "${2:-}" ] || { echo "$usage" >&2; exit 2; }; base="$2"; shift 2 ;;
    --list) list=1; shift ;;
    --all) all=1; shift ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
cd "$(git rev-parse --show-toplevel)" || exit 2
mb="$(git merge-base "$base" HEAD 2>/dev/null || echo HEAD)"
changed="$({ git diff --name-only --no-renames "$mb"; git ls-files --others --exclude-standard; } | sort -u)"
[ -n "$changed" ] || [ $all = 1 ] || exit 0
# A test's own checkout settings, not the caller's.
unset HITL_SHARED_CHECKOUT
rc=0

# Stylesheets load by their number. Two branches can each take a free one, so the branch's files are
# counted together with the base's, which may have moved since the branch last took it in.
if grep -q '^src/ui/styles/' <<<"$changed"; then
  gone="$(git diff --name-only --no-renames --diff-filter=D "$mb" -- src/ui/styles)"
  clash="$({ ls src/ui/styles/*.css 2>/dev/null; git ls-tree --name-only "$base" src/ui/styles/ 2>/dev/null | grep -vxF -e "$gone"; } \
    | grep '\.css$' | sort -u | awk -F/ '{ n = substr($NF, 1, 2); f[n] = f[n] " " $NF; c[n]++ } END { for (n in c) if (c[n] > 1) printf "%s", f[n] }')"
  if [ -n "$clash" ]; then
    echo "FAIL: stylesheets share a number with each other or with one on $base:$clash"
    rc=1
  fi
fi

if [ $all = 1 ]; then tests="$(git ls-files 'scripts/*.test.sh' 'scripts/*.test.mjs' scripts/hooks/claude/test.sh)"
else tests="$(printf '%s\n' "$changed" | bash "$HERE/ci-covers.sh" "$PWD")"; fi

# What a test needs that not every machine has; CI's smoke job has none of these. Prints the first
# one missing here, or nothing.
lacks() {
  local needs='' n
  case "$1" in
    scripts/lib/gl.test.mjs|scripts/pace-browser.test.mjs|scripts/tools/drive.test.sh) needs=browser ;;
    scripts/capture.test.sh) needs='browser ffmpeg' ;;
    scripts/tools/changelog-auto.test.sh) needs=ffmpeg ;;
    scripts/baseline-media.test.sh) needs=magick ;;
  esac
  for n in $needs; do
    case "$n" in
      browser) compgen -G "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}/chromium*" >/dev/null && continue ;;
      *) command -v "$n" >/dev/null && continue ;;
    esac
    echo "$n"; return
  done
}

vitest=()
for t in $tests; do
  [ -f "$t" ] || continue
  case "$t" in
    *.full.test.js|tests/sim/balance.test.js) continue ;;
    *.test.js) vitest+=("$t"); continue ;;
  esac
  if [ $list = 1 ]; then echo "$t"; continue; fi
  missing="$(lacks "$t")"
  if [ -n "$missing" ]; then echo "skip $t (no $missing here; the release runs it)"; continue; fi
  run=bash; case "$t" in *.mjs) run=node ;; esac
  t0=$SECONDS
  out="$(timeout 600 nice -n 10 "$run" "$t" 2>&1)"; code=$?
  if [ $code -eq 0 ]; then echo "pass $t $((SECONDS - t0))s"
  else
    echo "FAIL: $t (exit $code, $((SECONDS - t0))s)"
    grep -E 'FAIL|Error|not ok' <<<"$out" | head -n 20
    tail -n 5 <<<"$out"
    rc=1
  fi
done
if [ ${#vitest[@]} -gt 0 ]; then
  if [ $list = 1 ]; then printf '%s\n' "${vitest[@]}"
  else timeout 900 nice -n 10 npx vitest run "${vitest[@]}" || { echo "FAIL: vitest self-tests"; rc=1; }; fi
fi
exit $rc
