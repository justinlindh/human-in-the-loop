#!/usr/bin/env bash
# The media repository: the pr-media and feature-media branches live there, not in the game's repository,
# under the same branch names and paths. This is the only place that names it or writes to it.
#
#   scripts/tools/media-repo.sh slug                      owner/name of the media repository
#   scripts/tools/media-repo.sh url <branch> <path>       the link to a file, as PR text writes it
#   scripts/tools/media-repo.sh list <branch>             the file names at the top of the branch
#   scripts/tools/media-repo.sh get <branch> <dir> <path>...
#       writes each file of the branch to <dir>/<path>, downloading only those. Exit 1 if one is missing.
#   scripts/tools/media-repo.sh publish <branch> <message> <dir>
#       commits every file under <dir>, at its path relative to <dir>, adding or replacing, and pushes.
#       Exit 0 only when the branch holds them; a rejected push is redone on the new tip.
#
# It keeps a bare, shallow, blobless repository of its own and builds each commit with git's plumbing:
# there is no checkout, and no file already on a branch is downloaded. A lock lets one publish run at a
# time on this machine; the retry covers other pushers.
# Env: HITL_MEDIA_REMOTE (another remote, for tests), HITL_MEDIA_DIR (default ~/.cache/hitl-ci/media.git),
#      HITL_MEDIA_PUSH_TRIES (default 5), HITL_MEDIA_CREATE=1 (publish may start a branch that does not
#      exist; without it a missing branch is an error).
# Exit 0, 1 on failure, 2 on bad arguments.
set -uo pipefail
MEDIA_SLUG=justinlindh/human-in-the-loop-media
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
usage='usage: media-repo.sh slug | url <branch> <path> | list <branch> | get <branch> <dir> <path>... | publish <branch> <message> <dir>'
die() { echo "media-repo: $*" >&2; exit 1; }
bad() { echo "$usage" >&2; exit 2; }
DIR="${HITL_MEDIA_DIR:-$HOME/.cache/hitl-ci/media.git}"

# The remote speaks the protocol this checkout's origin does, so the same credentials serve.
remote() {
  if [ -n "${HITL_MEDIA_REMOTE:-}" ]; then echo "$HITL_MEDIA_REMOTE"; return; fi
  case "$(git -C "$HERE" remote get-url origin 2>/dev/null)" in
    git@* | ssh://*) echo "git@github.com:$MEDIA_SLUG.git" ;;
    *) echo "https://github.com/$MEDIA_SLUG.git" ;;
  esac
}
g() { git --git-dir="$DIR" "$@"; }
prepare() {
  mkdir -p "$(dirname "$DIR")"
  exec 9>"$DIR.lock"
  flock -w 900 9 || die "another publish holds $DIR.lock"
  [ -f "$DIR/HEAD" ] || git init -q --bare "$DIR" || die "cannot create $DIR"
  g config remote.origin.url "$(remote)"
  g config remote.origin.promisor true
  g config remote.origin.partialclonefilter blob:none
}
# 0 the branch is there, 1 it is not. Anything else stops the run: guessing would start a second history.
on_remote() { # <branch>
  local rc=0
  g ls-remote --exit-code --heads origin "$1" >/dev/null || rc=$?
  case $rc in 0) return 0 ;; 2) return 1 ;; *) die "cannot reach the media repository (git ls-remote exited $rc)" ;; esac
}
tip() { # <branch>: fetches it and prints its commit
  g fetch -q --depth 1 --filter=blob:none --no-tags origin "+refs/heads/$1:refs/remotes/origin/$1" >&2 || die "cannot fetch $1"
  g rev-parse --verify -q "refs/remotes/origin/$1" || die "cannot read $1 after fetching it"
}

case "${1:-}" in
  slug) [ $# -eq 1 ] || bad; echo "$MEDIA_SLUG" ;;
  url) [ $# -eq 3 ] || bad; echo "https://github.com/$MEDIA_SLUG/blob/$2/$3?raw=true" ;;
  list)
    [ $# -eq 2 ] || bad
    prepare
    on_remote "$2" || die "the media repository has no branch $2"
    t="$(tip "$2")" || exit 1
    g ls-tree --name-only "$t" ;;
  get)
    [ $# -ge 4 ] || bad
    branch="$2" to="$3"; shift 3
    prepare
    on_remote "$branch" || die "the media repository has no branch $branch"
    t="$(tip "$branch")" || exit 1
    for f in "$@"; do
      mkdir -p "$(dirname "$to/$f")" || die "cannot write under $to"
      g cat-file blob "$t:$f" >"$to/$f" || { rm -f "$to/$f"; die "cannot read $f from $branch"; }
    done ;;
  publish)
    [ $# -eq 4 ] && [ -n "$3" ] && [ -d "$4" ] || bad
    branch="$2" message="$3" from="$(cd "$4" && pwd)"
    files=()
    while IFS= read -r -d '' f; do files+=("${f#./}"); done < <(cd "$from" && find . -type f -print0 | sort -z)
    [ ${#files[@]} -gt 0 ] || die "nothing to publish in $4"
    prepare
    mkdir -p "${HITL_TMP:=$HOME/.cache/hitl-ci/tmp}"
    work="$(mktemp -d -p "$HITL_TMP")" || die "no scratch directory"
    trap 'rm -rf "$work"' EXIT
    entries="$work/entries"
    for f in "${files[@]}"; do
      blob="$(g hash-object -w --no-filters -- "$from/$f")" || die "cannot store $f"
      printf '100644 %s\t%s\n' "$blob" "$f"
    done >"$entries"
    export GIT_INDEX_FILE="$work/index"
    tries="${HITL_MEDIA_PUSH_TRIES:-5}"
    for ((try = 1; try <= tries; try++)); do
      parent=''
      rm -f "$GIT_INDEX_FILE"
      if on_remote "$branch"; then
        parent="$(tip "$branch")" || exit 1
        g read-tree "$parent" || die "cannot read $branch"
      else
        [ "${HITL_MEDIA_CREATE:-}" = 1 ] || die "the media repository has no branch $branch; nothing was published"
      fi
      g update-index --add --index-info <"$entries" || die "cannot add the files to $branch"
      # The files already on the branch were never fetched, so the tree is written without them at hand.
      tree="$(g write-tree --missing-ok)" || die "cannot write the tree"
      # The branch already holds exactly these.
      [ -n "$parent" ] && [ "$tree" = "$(g rev-parse "$parent^{tree}")" ] && exit 0
      commit="$(g commit-tree "$tree" ${parent:+-p "$parent"} -m "$message")" || die "cannot commit"
      g push -q origin "$commit:refs/heads/$branch" && exit 0
      echo "media-repo: push failed (attempt $try of $tries)" >&2
      [ "$try" -ge "$tries" ] || sleep $((try * 2))
    done
    die "push failed; nothing was published" ;;
  *) bad ;;
esac
