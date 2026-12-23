#!/usr/bin/env bash
# Publishes feature-inventory media under stable names on the feature-media branch of the media
# repository (scripts/tools/media-repo.sh), so docs/features entries can link <id>.webp or <id>.mp4
# without binaries entering main.
# Usage: scripts/feature-media/publish.sh <file>...
#   .png         becomes <name>.webp (max 1280 px wide)
#   .mp4         is copied, and a <name>.gif preview (8 s, 480 px) is made next to it
#   .webp/.gif   are copied
# The file's basename (minus extension) is the stable name, so name each file after its inventory id.
# Prints the markdown url of each published file. Re-publishing a name replaces it. Exits 0 only when
# the branch holds every file.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "usage: scripts/feature-media/publish.sh <file>..." >&2; exit 1; }
die() { echo "publish: $*" >&2; exit 1; }
files=()
for f in "$@"; do
  [ -f "$f" ] || die "not a file: $f"
  case "${f,,}" in *.png|*.mp4|*.webp|*.gif) ;; *) die "unsupported file type: $f" ;; esac
  files+=("$(realpath -- "$f")")
done

MEDIA="$(cd "$(dirname "$0")/.." && pwd)/tools/media-repo.sh"

# The files as they will be published, made once so a retry only copies them.
mkdir -p "${TMPDIR:=$HOME/.cache/hitl-ci/tmp}"
made="$(mktemp -d "$TMPDIR/fm-publish.XXXXXX")"
trap 'rm -rf "$made"' EXIT
for f in "${files[@]}"; do
  base="$(basename "$f")"; name="${base%.*}"
  case "${base,,}" in
    *.png) magick "$f" -resize '1280x>' -quality 82 "$made/$name.webp" ;;
    *.mp4)
      cp "$f" "$made/$name.mp4"
      timeout 300 nice -n 10 ffmpeg -loglevel error -y -t 8 -i "$f" -vf 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse' "$made/$name.gif" ;;
    *) cp "$f" "$made/$base" ;;
  esac
done

bash "$MEDIA" publish feature-media "Feature media: ${files[*]##*/}" "$made" || die "nothing was published"
for m in "$made"/*; do m="${m##*/}"; echo "$m  $(bash "$MEDIA" url feature-media "$m")"; done
