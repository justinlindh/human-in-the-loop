#!/usr/bin/env bash
# Whether a pass verdict names the PR's media as watched (scripts/review-verdict.sh calls it before
# posting a pass). A PR is judged by its media when it changes what a player sees or hears
# (src/render/, src/ui/, src/audio/, public/models/) or its body has a Screenshots or Clips entry.
# Its media is every image, video and audio file linked from the media repository's pr-media or
# feature-media branch in its body or in
# comments from a login in scripts/ci-trusted (a video's GIF preview comes with the video: it may be
# named, never has to be; scripts and text are not media), and, for a PR in the site repository
# (--repo naming one other than the game's; the site commits its stills in the PR), every such file
# the PR adds or changes. Each must be named by a --watched
# flag, or by --superseded when a later
# file replaced it: its URL or its file name. A PR
# judged by its media with none posted cannot pass until the author posts some. --code-only
# "<why>" lets the pass through without media; review-verdict.sh prints the reason in the verdict.
# Usage: scripts/lib/watched-media.sh <pr> [--watched <url or file>]... [--superseded <url or file>]...
#          [--code-only <why>] [--repo <owner/name>]
# Exit 0 when the verdict may pass, 1 with the reason when it may not, 2 on usage or lookup errors.
#        scripts/lib/watched-media.sh --names <url or file>...   prints their file names, comma separated
set -uo pipefail
# A URL or a file name, reduced to the file name.
name() { sed -E 's/[?#].*//; s|.*/||' <<<"$1"; }
if [ "${1:-}" = --names ]; then shift; for w in "$@"; do name "$w"; done | sort -u | paste -sd, - | sed 's/,/, /g'; exit 0; fi
HERE="$(cd "$(dirname "$0")/.." && pwd)"
usage="usage: watched-media.sh <pr> [--watched <url or file>]... [--superseded <url or file>]... [--code-only <why>] [--repo <owner/name>]"
pr="${1:?$usage}"; shift
R=(); api="repos/{owner}/{repo}"; watched=(); why=""; repo=""
while [ $# -gt 0 ]; do
  case "$1" in
    --watched|--superseded) watched+=("${2:?$usage}"); shift 2 ;;
    --code-only) why="${2:?$usage}"; shift 2 ;;
    --repo) R=(-R "${2:?$usage}"); api="repos/$2"; repo="$2"; shift 2 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
[ -n "$why" ] && exit 0
GAME_REPO=justinlindh/human-in-the-loop
VISIBLE='^(src/render/|src/ui/|src/audio/|public/models/)'
MEDIA='\.(png|jpe?g|gif|webp|mp4|webm|mov|mkv|wav|mp3|ogg|flac|m4a)$'
trusted="$(grep -Ev '^[[:space:]]*(#|$)' "$HERE/ci-trusted" | jq -Rnc '[inputs]')"
view="$(gh pr view "${R[@]}" "$pr" --json body,comments)" || { echo "watched-media: can't read #$pr" >&2; exit 2; }
# The files list from the API, paged: gh pr view stops at 100. One line each: its status, a tab, its path.
files="$(gh api "$api/pulls/$pr/files" --paginate --jq '.[] | [.status, .filename] | @tsv')" || { echo "watched-media: can't list #$pr's files" >&2; exit 2; }
paths="$(cut -f2 <<<"$files")"
body="$(jq -r '.body' <<<"$view")"
text="$(jq -r --argjson t "$trusted" '.body, (.comments[] | select(.author.login as $a | $t | index($a)) | .body)' <<<"$view")"
PR_MEDIA='pr-media/(site-)?((pr|issue)-)?[0-9]+/[^])?"<> [:space:]]+'
FEATURE_MEDIA='human-in-the-loop-media/((blob|raw)/)?(refs/heads/)?feature-media/[^])?"<> [:space:]]+'
media="$(grep -oE "$PR_MEDIA|$FEATURE_MEDIA" <<<"$text" | sed 's|.*/||' | grep -iE "$MEDIA" | sort -u)"
# A PR in the site repository commits its media: what it adds or changes counts, what it removes does not.
if [ -n "$repo" ] && [ "$repo" != "$GAME_REPO" ]; then
  committed="$(awk -F'\t' '$1 != "removed" { print $2 }' <<<"$files" | grep -iE "$MEDIA" | sed 's|.*/||')"
  media="$(printf '%s\n%s\n' "$media" "$committed" | grep -v '^$' | sort -u)"
fi
preview_of() { case "$1" in *-preview.gif) grep -qE "^${1%-preview.gif}\.[A-Za-z0-9]+$" <<<"$media" ;; *) false ;; esac; }
# A video's preview is on the PR but isn't a file to watch: naming it is allowed, never required.
previews="$(while read -r m; do [ -n "$m" ] && preview_of "$m" && echo "$m"; done <<<"$media")"
media="$(while read -r m; do [ -n "$m" ] && ! preview_of "$m" && echo "$m"; done <<<"$media")"

visible="$(grep -E "$VISIBLE" <<<"$paths" | head -3 | tr '\n' ' ' | sed 's/ $//')"
# A Screenshots or Clips entry: a heading of that name, or a labelled line with something after the
# label once the template's comment is gone, other than "none", "not applicable", "audio only", "not a visual
# change" or "no visual change".
entry="$(sed 's/<!--.*-->//g' <<<"$body" \
  | grep -iE '^#+[[:space:]]*(screenshots|clips)\b|^[-*[:space:]]*\**(screenshots|clips)[^:]*:[*_]*[[:space:]]*[^*_[:space:]]' \
  | grep -viE ':[*_]*[[:space:]]*(none|n/?a|not applicable|audio only|not a visual change|no visual change)\b' | head -1)"
[ -n "$visible" ] || [ -n "$entry" ] || [ -n "$media" ] || exit 0
reason="${visible:+changes $visible}"; [ -n "$reason" ] || reason="has screenshots or clips"

if [ -z "$media" ]; then
  echo "watched-media: #$pr $reason and has no media on it: ask the author for a screenshot or clip (scripts/pr-media.sh), or pass with --code-only \"<why>\""
  exit 1
fi
named="$(for w in ${watched[@]+"${watched[@]}"}; do name "$w"; done | sort -u)"
known="$(printf '%s\n%s\n' "$media" "$previews" | grep -v '^$' | sort -u)"
unknown="$(comm -23 <(printf '%s\n' "$named" | grep -v '^$') <(printf '%s\n' "$known"))"
missing="$(comm -13 <(printf '%s\n' "$named" | grep -v '^$') <(printf '%s\n' "$media"))"
if [ -n "$unknown" ]; then
  echo "watched-media: #$pr has no media named:"; sed 's/^/  /' <<<"$unknown"
  echo "its media is:"; sed 's/^/  /' <<<"$media"
  exit 1
fi
if [ -n "$missing" ]; then
  echo "watched-media: #$pr $reason; watch these and name each with --watched <file> (or --superseded <file> when a later file replaced it), or pass with --code-only \"<why>\":"
  sed 's/^/  /' <<<"$missing"
  exit 1
fi
exit 0
