#!/usr/bin/env bash
# Puts evidence media on a pull request or an issue without local paths. Files are committed to the
# pr-media branch of the media repository (scripts/tools/media-repo.sh) under
# pr-<n>/ or issue-<n>/ (site-<n>/ or site-issue-<n>/ for the site repository), and the script prints
# markdown that renders on GitHub.
# Usage: scripts/pr-media.sh [--print-only] [--issue] [--repo <owner/name>] <number> <file>...
# It posts the markdown as a comment on the PR or issue, so the media is linked where reviewers and
# review-verdict.sh look, and prints it.
#   --print-only  only prints the markdown (for a caller that posts it itself)
#   --comment     accepted for older callers; commenting is the default
#   --issue     the number is an issue, not a PR
#   --repo      the repository the PR or issue is in: justinlindh/human-in-the-loop (the default) or
#               justinlindh/humanintheloopgame-site. It must exist there.
# PNG/JPEG over 1 MB are downscaled to 1600 px wide; files over 25 MB are refused. Videos also get
# a small GIF preview that shows inline.
set -euo pipefail

usage="usage: scripts/pr-media.sh [--print-only] [--issue] [--repo <owner/name>] <number> <file>..."
comment=1; repo=""; kind=pr
while [ $# -gt 0 ]; do
  case "$1" in
    --comment) comment=1; shift ;;
    --print-only) comment=0; shift ;;
    --issue) kind=issue; shift ;;
    --repo) repo="${2:?$usage}"; shift 2 ;;
    -*) echo "$usage" >&2; exit 1 ;;
    *) break ;;
  esac
done
pr="${1:?$usage}"; shift
[ "$#" -gt 0 ] || { echo "pr-media: no files given" >&2; exit 1; }
case "$pr" in *[!0-9]*) echo "pr-media: the $kind number must be a number: $pr" >&2; exit 1 ;; esac
# File arguments are resolved against the caller's directory.
files=()
for f in "$@"; do files+=("$(realpath -m -- "$f")"); done
set -- "${files[@]}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
MEDIA="$REPO/scripts/tools/media-repo.sh"
# The media always lives on the pr-media branch of the media repository; --repo picks the PR it belongs to.
case "${repo:-justinlindh/human-in-the-loop}" in
  justinlindh/human-in-the-loop) target=justinlindh/human-in-the-loop; dir="$kind-$pr" ;;
  justinlindh/humanintheloopgame-site) target=justinlindh/humanintheloopgame-site; dir="site-$pr"; [ $kind = issue ] && dir="site-issue-$pr" ;;
  *) echo "pr-media: --repo must be justinlindh/human-in-the-loop or justinlindh/humanintheloopgame-site" >&2; exit 1 ;;
esac
gh "$kind" view -R "$target" "$pr" --json number >/dev/null 2>&1 || { echo "pr-media: no $kind #$pr in $target" >&2; exit 1; }
MAX=$((25 * 1024 * 1024))
BIG=$((1024 * 1024))

# What will be committed, staged at its path on the branch.
stage="$(mktemp -d "${TMPDIR:-$HOME/.cache/hitl-ci/tmp}/pr-media.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
out="$stage/$dir"
mkdir -p "$out"
md=""
url() { bash "$MEDIA" url pr-media "$dir/$1"; }
for f in "$@"; do
  [ -f "$f" ] || { echo "pr-media: not a file: $f" >&2; exit 1; }
  name="$(basename "$f")"
  size=$(stat -c %s "$f")
  case "${name,,}" in
    *.png|*.jpg|*.jpeg)
      if [ "$size" -gt "$BIG" ]; then
        magick "$f" -resize '1600x>' "$out/$name"
      else
        cp "$f" "$out/$name"
      fi
      md+="![${name%.*}]($(url "$name"))"$'\n\n' ;;
    *.gif)
      [ "$size" -le "$MAX" ] || { echo "pr-media: $name is over 25 MB" >&2; exit 1; }
      cp "$f" "$out/$name"
      md+="![${name%.*}]($(url "$name"))"$'\n\n' ;;
    *.mp4|*.webm|*.mov)
      [ "$size" -le "$MAX" ] || { echo "pr-media: $name is over 25 MB; trim or re-encode it" >&2; exit 1; }
      cp "$f" "$out/$name"
      preview="${name%.*}-preview.gif"
      timeout 300 nice -n 10 ffmpeg -loglevel error -y -t 8 -i "$f" -vf 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse' "$out/$preview"
      md+="![${name%.*} preview]($(url "$preview"))"$'\n'"[${name} (full video)]($(url "$name"))"$'\n\n' ;;
    *.mp3|*.ogg|*.wav|*.m4a|*.flac)
      [ "$size" -le "$MAX" ] || { echo "pr-media: $name is over 25 MB" >&2; exit 1; }
      cp "$f" "$out/$name"
      md+="[${name} (audio)]($(url "$name"))"$'\n\n' ;;
    *)
      [ "$size" -le "$MAX" ] || { echo "pr-media: $name is over 25 MB" >&2; exit 1; }
      cp "$f" "$out/$name"
      md+="[${name}]($(url "$name"))"$'\n\n' ;;
  esac
done

bash "$MEDIA" publish pr-media "Media for $target $kind $pr" "$stage" || exit 1

printf '%s' "$md"
if [ "$comment" = 1 ]; then
  printf '%s' "$md" >"$stage/comment.md"
  gh "$kind" comment -R "$target" "$pr" --body-file "$stage/comment.md"
fi
