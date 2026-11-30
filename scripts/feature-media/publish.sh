#!/usr/bin/env bash
# Publishes feature-inventory media under stable names on the orphan branch feature-media (never merged),
# so docs/features entries can link <id>.webp or <id>.mp4 without binaries entering main.
# Usage: scripts/feature-media/publish.sh <file>...
#   .png         becomes <name>.webp (max 1280 px wide)
#   .mp4         is copied, and a <name>.gif preview (8 s, 480 px) is made next to it
#   .webp/.gif   are copied
# The file's basename (minus extension) is the stable name, so name each file after its inventory id.
# Prints the markdown url of each published file. Re-publishing a name replaces it. Exits 0 only when
# origin's feature-media holds every file; a rejected push is retried on the new tip.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "usage: scripts/feature-media/publish.sh <file>..." >&2; exit 1; }
die() { echo "publish: $*" >&2; exit 1; }
files=()
for f in "$@"; do
  [ -f "$f" ] || die "not a file: $f"
  case "${f,,}" in *.png|*.mp4|*.webp|*.gif) ;; *) die "unsupported file type: $f" ;; esac
  files+=("$(realpath -- "$f")")
done

# Whether origin has the branch. Anything but a clear yes or no (the network, say) stops the run: guessing
# would commit on a stale tip, or start a second history.
on_origin() { # <dir>
  local rc=0
  git -C "$1" ls-remote --exit-code --heads origin feature-media >/dev/null || rc=$?
  case $rc in 0) return 0 ;; 2) return 1 ;; *) die "cannot reach origin (git ls-remote exited $rc); nothing was published" ;; esac
}

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
SLUG="$(cd "$REPO" && gh repo view --json nameWithOwner --jq .nameWithOwner)"
WT="${FEATURE_MEDIA_WORKTREE:-$HOME/.cache/hitl-feature-media}"
# One publisher at a time per worktree.
mkdir -p "$(dirname "$WT")"
exec 9>"$WT.lock"
flock -w 900 9 || die "another publish holds $WT.lock"
if [ ! -e "$WT/.git" ]; then
  git -C "$REPO" fetch -q origin
  if on_origin "$REPO"; then
    git -C "$REPO" worktree add -q --detach "$WT" origin/feature-media
  else
    git -C "$REPO" worktree add -q --orphan -b feature-media "$WT"
  fi
fi
cd "$WT"
# The next steps reset and clean this directory, so it must be a worktree of this repository that is on
# feature-media or detached at a commit of it (or at publishes that never reached it), and never the
# checkout the script runs from.
top="$(git rev-parse --show-toplevel 2>/dev/null || true)"
[ -n "$top" ] && [ "$top" = "$(realpath -- "$WT")" ] && [ "$top" != "$REPO" ] \
  || die "$WT is not a git worktree of its own; refusing to reset it"
[ "$(git rev-parse --path-format=absolute --git-common-dir | xargs realpath)" = "$(git -C "$REPO" rev-parse --path-format=absolute --git-common-dir | xargs realpath)" ] \
  || die "$WT belongs to another repository; refusing to reset it"

# True when every commit on HEAD beyond origin/feature-media is one this script makes: a "Feature media:"
# commit that adds or replaces media files at the top level.
only_unpushed_publishes() {
  git merge-base HEAD origin/feature-media >/dev/null 2>&1 || return 1
  local c
  for c in $(git rev-list origin/feature-media..HEAD); do
    [[ "$(git log -1 --format=%s "$c")" == "Feature media: "* ]] || return 1
    ! git diff-tree --no-commit-id --name-status -r "$c" | grep -qvP '^[AM]\t[^/]+\.(mp4|webp|gif)$' || return 1
  done
}

branch="$(git symbolic-ref -q --short HEAD || true)"
if [ -n "$branch" ]; then
  [ "$branch" = feature-media ] || die "$WT is on branch $branch, not feature-media; refusing to reset it"
else
  git fetch -q origin feature-media || die "cannot fetch feature-media; nothing was published"
  if ! git merge-base --is-ancestor HEAD origin/feature-media 2>/dev/null; then
    only_unpushed_publishes || die "$WT is detached at a commit that is not on feature-media; refusing to reset it"
    # Its caller was told it failed, so what it held still counts as unpublished.
    echo "publish: dropping commits an earlier run never pushed:" >&2
    git log --format='publish:   %h %s' origin/feature-media..HEAD >&2
  fi
fi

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

url() { echo "https://github.com/$SLUG/blob/feature-media/$1?raw=true"; }
tries="${FEATURE_MEDIA_PUSH_TRIES:-5}"
published=0
for ((try = 1; try <= tries; try++)); do
  if on_origin .; then
    git fetch -q origin feature-media
    git reset -q --hard origin/feature-media
  fi
  # An interrupted earlier run can leave half-written files; they must not be committed.
  git clean -fdq
  cp "$made"/* .
  git add -A .
  # No difference from the tip just fetched: origin already has these files.
  if git diff --cached --quiet; then published=1; break; fi
  git commit -q -m "Feature media: ${files[*]##*/}"
  if git push -q origin HEAD:feature-media; then published=1; break; fi
  echo "publish: push failed (attempt $try of $tries)" >&2
  [ "$try" -ge "$tries" ] || sleep $((try * 2))
done
if [ "$published" != 1 ]; then
  # Leave no unpushed commit behind for the next run to trip on.
  if git rev-parse -q --verify origin/feature-media >/dev/null; then git reset -q --hard origin/feature-media; fi
  die "push failed; nothing was published"
fi
for m in "$made"/*; do m="${m##*/}"; echo "$m  $(url "$m")"; done
