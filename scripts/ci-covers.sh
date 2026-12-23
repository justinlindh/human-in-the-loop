#!/usr/bin/env bash
# Which tooling self-tests a change needs. Reads changed file paths on stdin and prints the test files
# (*.test.sh, *.test.mjs, *.test.js) of every toolkit entry (docs/toolkit/*.md) whose `covers:` line names
# a changed file or a folder holding one, plus every changed test file itself, a changed tool's test of
# the same name, and the tests that read a changed file instead of importing it (the table below).
# Smoke (ci-selftests.sh) and local CI run only those on a PR; the main guard runs them all.
# Usage: scripts/ci-covers.sh [<repo root>] < changed-paths
set -uo pipefail
root="${1:-.}"
changed="$(cat)"
[ -n "$changed" ] || exit 0
{
grep -E '\.test\.(sh|mjs|js)$' <<<"$changed" || true
# The runner itself: the tests that load its functions or run it end to end.
if grep -qE '^scripts/(ci-local|ci-pr|lib/ci-capacity)\.sh$|^scripts/lib/ci-capacity\.sh$' <<<"$changed"; then
  printf '%s\n' scripts/ci-pr-selftest.test.sh scripts/ci-capacity.test.sh scripts/ci-keep-logs.test.sh scripts/ci-delta.test.sh scripts/ci-merge-only.test.sh
fi
for f in "$root"/docs/toolkit/*.md; do
  [ -f "$f" ] || continue
  covers="$(awk 'NR == 1 && $0 != "---" { exit } NR > 1 && $0 == "---" { exit } /^covers:/ { sub(/^covers:[ ]*/, ""); print; exit }' "$f")"
  [ -n "$covers" ] || continue
  hit=0
  for t in $covers; do
    case "$t" in
      */) grep -qE "^${t//./\\.}" <<<"$changed" && hit=1 ;;
      *) grep -Fxq -- "$t" <<<"$changed" && hit=1 ;;
    esac
    [ $hit = 1 ] && break
  done
  [ $hit = 1 ] || continue
  for t in $covers; do case "$t" in *.test.sh|*.test.mjs|*.test.js) echo "$t" ;; esac; done
done
# Those of the named tests that exist.
have() { local t; for t in "$@"; do [ -f "$root/$t" ] && echo "$t"; done; return 0; }
# A tool's test of the same name, whether or not a covers: line lists it.
while IFS= read -r f; do
  case "$f" in *.test.*) continue ;; scripts/*.sh|scripts/*.js|scripts/*.mjs|blender/checks/*.js|blender/checks/*.mjs) ;; *) continue ;; esac
  name="${f##*/}"; name="${name%.*}"
  have "${f%.*}.test.sh" "${f%.*}.test.mjs" "tests/tools/$name.test.js"
done <<<"$changed"
# Files no test imports, and the tests that read them: <regex over changed paths> <tests...>
while read -r pattern tests; do
  grep -qE "$pattern" <<<"$changed" && have $tests
done <<'READS'
^src/ui/styles/|^docs/design/ui/kit/tokens\.css$ src/ui/style.test.js src/ui/layerOrder.test.js src/ui/yakPostsCss.test.js src/ui/panels/buildInventory.dom.test.js
^src/ui/.*\.js$ src/ui/notitle.test.js src/ui/next/next.test.js src/ui/ambientRoute.test.js
^public/icons/ tests/icons.test.js src/render/item-pictures.test.js src/render/ambient.test.js src/ui/tools/glyphsInSync.test.js
^public/audio/ src/audio/sfx-screen.test.js
^public/models/ src/render/hair-cover.test.js src/render/outdoors-bake.test.js src/render/outdoors-stages.test.js src/render/portraits.test.js tests/pose-landmarks.test.js tests/pose-projection.test.js tests/pose-visibility.test.js
^public/ src/render/surfaces.test.js
^src/contract/contract\.md$ src/audio/director.test.js
^docs/effects/|^src/data/|^src/sim/balance\.js$ tests/effects.test.js
^src/(sim|save|data)/ tests/sim/import-boundary.test.js
^tests/fixtures/era-career-saves\.json$ tests/sim/era-career-save.test.js
^tests/fixtures/period-chat-saves\.json$ tests/sim/period-chat-save.test.js
^scripts/hooks/claude/ scripts/hooks/claude/test.sh
READS
# The last pattern not matching is not a failure: local CI reads the exit code.
true
} | LC_ALL=C sort -u
