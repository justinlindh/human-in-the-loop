#!/usr/bin/env bash
# Resolves conflicts in the golden references (blender/checks/golden/*.sha256) by regenerating them from
# the merged code, never by picking a side: two branches that each changed a scene can only be judged by
# rendering the merge. Run it in a checkout where `git merge` stopped on those conflicts.
#   1. It refuses while any other file still conflicts (resolve and add those first).
#   2. It fetches both sides' pictures, renders just those scenes with
#      `golden.mjs --update --only=<scenes>` (on the GPU, under a render lock taken before the render's
#      time limit starts), and stages the new hashes.
#   3. It writes a sheet per scene (this branch | merged in | regenerated) under shots/golden-resolve/:
#      post them with scripts/pr-media.sh for review as an image diff, then commit the merge.
# A conflict where one side deleted a scene (its hash exists on one side only) is resolved by hand:
# keep or remove the scene in golden.mjs, then git add or git rm the hash file. The script refuses it.
# So is a conflict on a golden/*.png, from a branch that committed the picture itself: git rm it, commit
# the merge, then `golden.mjs --update --only=<scene>` and commit the hash.
# Usage: scripts/golden-resolve.sh [--no-sheets]
#   GOLDEN_CMD replaces the render command (tests); it gets the scene list as $1.
set -uo pipefail
sheets=1; [ "${1:-}" = --no-sheets ] && sheets=0
here="$(cd "$(dirname "$0")" && pwd)"
top="$(git rev-parse --show-toplevel)" || exit 2
cd "$top"
git rev-parse -q --verify MERGE_HEAD >/dev/null || { echo "golden-resolve: no merge in progress here" >&2; exit 2; }
mapfile -t unmerged < <(git diff --name-only --diff-filter=U)
[ ${#unmerged[@]} -gt 0 ] || { echo "golden-resolve: nothing conflicts"; exit 0; }
golden=(); other=()
for f in "${unmerged[@]}"; do
  case "$f" in
    blender/checks/golden/*.sha256)
      # Both sides must have the hash; a deletion on one side is resolved by hand.
      if [ "$(git ls-files -u -- "$f" | awk '$3 == 2 || $3 == 3' | wc -l)" -eq 2 ]; then golden+=("$f")
      else other+=("$f (deleted on one side: keep or remove the scene by hand)"); fi ;;
    blender/checks/golden/*.actual.png|blender/checks/golden/*.diff.png) other+=("$f") ;;
    blender/checks/golden/*.png)
      other+=("$f (the picture is not tracked any more: git rm it, commit, then golden.mjs --update --only=$(basename "$f" .png))") ;;
    *) other+=("$f") ;;
  esac
done
if [ ${#other[@]} -gt 0 ]; then
  echo "golden-resolve: resolve these first (the render needs the merged code), git add them, and run again:" >&2
  printf '  %s\n' "${other[@]}" >&2
  exit 1
fi
[ ${#golden[@]} -gt 0 ] || { echo "golden-resolve: no golden references conflict"; exit 0; }
scenes="$(for f in "${golden[@]}"; do basename "$f" .sha256; done | paste -sd, -)"
echo "golden-resolve: regenerating $scenes from the merged code"
keep="$top/shots/golden-resolve"; mkdir -p "$keep"
refs="$here/../blender/checks/golden-refs.mjs"
for f in "${golden[@]}"; do
  s="$(basename "$f" .sha256)"
  { node "$refs" get "$(git show ":2:$f")" "$keep/$s.this-branch.png" &&
    node "$refs" get "$(git show ":3:$f")" "$keep/$s.merged-in.png"; } ||
    { echo "golden-resolve: could not get both sides of $s; nothing was changed" >&2; exit 1; }
done
git checkout -q --theirs -- "${golden[@]}"
if [ -n "${GOLDEN_CMD:-}" ]; then bash -c "$GOLDEN_CMD" _ "$scenes"
else HITL_NO_CHECK_CACHE=1 bash "$here/with-render-lock.sh" "--${HITL_GL:-gpu}" timeout 1200 nice -n 10 node blender/checks/golden.mjs --update "--only=$scenes"; fi
rc=$?
[ $rc -eq 0 ] || { echo "golden-resolve: the render failed (exit $rc); the hashes are left as the merged-in side, unstaged" >&2; exit 1; }
git add -- "${golden[@]}"
for f in "${golden[@]}"; do
  s="$(basename "$f" .sha256)"
  cp "${f%.sha256}.png" "$keep/$s.regenerated.png"
  [ $sheets = 1 ] && bash "$top/scripts/sheet.sh" grid "$keep/$s.sheet.png" --cols 3 \
    "$keep/$s.this-branch.png" "$keep/$s.merged-in.png" "$keep/$s.regenerated.png" >/dev/null
done
echo "golden-resolve: regenerated and staged ${#golden[@]} reference(s)."
[ $sheets = 1 ] && echo "golden-resolve: review sheets in shots/golden-resolve/*.sheet.png; post them with scripts/pr-media.sh <pr> shots/golden-resolve/*.sheet.png, then commit the merge."
exit 0
