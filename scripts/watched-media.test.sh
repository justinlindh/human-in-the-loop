#!/usr/bin/env bash
# Cases for scripts/lib/watched-media.sh and review-verdict.sh's --watched and --code-only, with gh
# stubbed. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
mkdir -p "$tmp/bin"
# gh pr view prints the PR the case wrote to $tmp/pr.json (or its head for --jq .headRefOid); gh pr
# review saves the posted body; gh api lists the PR's files as the API does (filename and status, a
# file's status being "modified" unless the case says otherwise) through the --jq filter it is given.
# The PR has no earlier reviews.
cat >"$tmp/bin/gh" <<EOF
#!/usr/bin/env bash
case "\$1 \$2" in
  "pr view") case "\$*" in *headRefOid*) echo abcdef0123456789 ;; *) cat "$tmp/pr.json" ;; esac ;;
  "api repos/"*"/pulls/9/files") f=.; while [ \$# -gt 0 ]; do [ "\$1" = --jq ] && f="\$2"; shift; done
    jq -c '.files | map({ filename: .path, status: (.status // "modified") })' "$tmp/pr.json" | jq -r "\$f" ;;
  "api repos/"*"/pulls/9/reviews?"*) echo '[]' ;;
  "pr review") while [ \$# -gt 0 ]; do [ "\$1" = --body-file ] && cp "\$2" "$tmp/posted"; shift; done ;;
esac
exit 0
EOF
chmod +x "$tmp/bin/gh"
pr() { # <files as a JSON array of paths, or of { path, status } objects> <body> [<comment author> <comment body>]
  jq -n --argjson f "$1" --arg b "$2" --arg a "${3:-}" --arg c "${4:-}" \
    '{ body: $b, files: ($f | map(if type == "string" then { path: . } else . end)), comments: (if $a == "" then [] else [{ author: { login: $a }, body: $c }] end) }' >"$tmp/pr.json"
}
check() { PATH="$tmp/bin:$PATH" bash "$HERE/lib/watched-media.sh" 9 "$@"; }
url() { echo "![x](https://github.com/o/r/blob/pr-media/pr-9/$1?raw=true)"; }
template='- **Screenshots or clips:** <!-- post them with `scripts/pr-media.sh <pr> <files>`, which comments them on the PR -->'

pr '["scripts/x.sh"]' "tooling only
$template"
out="$(check)"; [ $? -eq 0 ] || fail "no media, nothing visible, empty template line: should pass: $out"

pr '["src/render/a.js"]' 'a render change'
out="$(check)"; [ $? -eq 1 ] && grep -q 'has no media' <<<"$out" || fail "visible change without media: $out"
out="$(check --code-only 'lighting constant only')"; [ $? -eq 0 ] || fail "--code-only lets it through: $out"

pr '["scripts/x.sh"]' '- **Screenshots or clips:** None; tooling only.'
out="$(check)"; [ $? -eq 0 ] || fail "a Screenshots entry of none: $out"
pr '["scripts/x.sh"]' '- Screenshots or clips: not applicable to this change.'
out="$(check)"; [ $? -eq 0 ] || fail "a Screenshots entry of not applicable: $out"
pr '["scripts/x.sh"]' '- **Screenshots or clips:** audio only. The owner approved the take on the review desk.'
out="$(check)"; [ $? -eq 0 ] || fail "a Screenshots entry of audio only: $out"
pr '["scripts/x.sh"]' "- **Screenshots or clips:** audio only $(url take.wav)"
out="$(check)"; [ $? -eq 1 ] && grep -q take.wav <<<"$out" || fail "audio posted with pr-media still needs watching: $out"
pr '["scripts/x.sh"]' '- **Screenshots or clips:** not a visual change.'
out="$(check)"; [ $? -eq 0 ] || fail "a Screenshots entry of not a visual change: $out"
pr '["scripts/x.sh"]' '- **Screenshots or clips:** No visual change; the tool prints text.'
out="$(check)"; [ $? -eq 0 ] || fail "a Screenshots entry of no visual change: $out"
pr '["scripts/x.sh"]' "- **Screenshots or clips:** not a visual change, but here is the report $(url report.png)"
out="$(check)"; [ $? -eq 1 ] && grep -q report.png <<<"$out" || fail "media posted with pr-media still needs watching: $out"
pr '["scripts/x.sh"]' '- **Screenshots or clips:** see the comment below'
out="$(check)"; [ $? -eq 1 ] && grep -q 'has no media' <<<"$out" || fail "a Screenshots entry with no media posted: $out"

pr '["src/sim/a.js"]' "$(url clip.mp4)
$(url clip-preview.gif)
$(url still.png)
[notes](https://github.com/o/r/blob/pr-media/pr-9/notes.txt?raw=true)"
out="$(check)"; [ $? -eq 1 ] && grep -q 'clip.mp4' <<<"$out" && grep -q 'still.png' <<<"$out" || fail "media without --watched: $out"
grep -q 'preview.gif\|notes.txt' <<<"$out" && fail "a video's preview and a text file are not media to watch: $out"
out="$(check --watched clip.mp4)"; [ $? -eq 1 ] && grep -q 'still.png' <<<"$out" && ! grep -q 'clip.mp4' <<<"$out" || fail "partly watched: $out"
out="$(check --watched clip.mp4 --watched 'https://github.com/o/r/blob/pr-media/pr-9/still.png?raw=true')"
[ $? -eq 0 ] || fail "all watched, by name and by URL, should pass: $out"
out="$(check --watched clip.mp4 --watched still.png --watched stil.png)"
[ $? -eq 1 ] && grep -q 'no media named' <<<"$out" && grep -q 'stil.png' <<<"$out" || fail "a misspelt name is refused: $out"
# Links into the media repository, mixed with ones into the game's, count and can be named either way.
pr '["src/sim/a.js"]' "$(url still.png)
![x](https://github.com/o/r-media/blob/pr-media/pr-9/new.png?raw=true)"
out="$(check --watched still.png)"; [ $? -eq 1 ] && grep -q new.png <<<"$out" || fail "a media repository link is media: $out"
out="$(check --watched 'https://github.com/o/r-media/blob/pr-media/pr-9/still.png?raw=true' --watched new.png)"; [ $? -eq 0 ] || fail "either form names a file: $out"
pr '["src/sim/a.js"]' "$(url clip.mp4)
$(url clip-preview.gif)
$(url still.png)"
# A video's GIF preview may be named, and never has to be; it does not stand in for the video.
out="$(check --watched clip.mp4 --watched still.png --watched clip-preview.gif)"; [ $? -eq 0 ] || fail "a verdict may name the video's preview gif: $out"
out="$(check --watched clip.mp4 --watched still.png --watched 'https://github.com/o/r/blob/pr-media/pr-9/clip-preview.gif?raw=true')"; [ $? -eq 0 ] || fail "a preview gif named by URL: $out"
out="$(check --watched clip-preview.gif --watched still.png)"; [ $? -eq 1 ] && grep -q 'clip.mp4' <<<"$out" || fail "the preview does not stand in for its video: $out"
out="$(check --watched clip.mp4 --watched still.png --watched other-preview.gif)"; [ $? -eq 1 ] && grep -q 'no media named' <<<"$out" && grep -q 'other-preview.gif' <<<"$out" || fail "a preview of a video not on the PR is refused: $out"
pr '["src/sim/a.js"]' "$(url solo-preview.gif)"
out="$(check)"; [ $? -eq 1 ] && grep -q 'solo-preview.gif' <<<"$out" || fail "a preview gif with no video beside it is media to watch: $out"
out="$(check --watched solo-preview.gif)"; [ $? -eq 0 ] || fail "that gif watched: $out"

pr '["src/ui/a.js"]' 'body' justinlindh "$(url after.png)"
out="$(check --watched other.png)"; [ $? -eq 1 ] && grep -q after.png <<<"$out" || fail "media in a trusted comment counts: $out"
pr '["scripts/x.sh"]' 'body' stranger "$(url bait.png)"
out="$(check)"; [ $? -eq 0 ] || fail "media from an outside commenter does not bind the verdict: $out"

site() { echo "![x](https://github.com/o/r/blob/pr-media/site-9/$1?raw=true)"; }
pr '["index.html"]' "$(site gal-sheet.png)"
out="$(check)"; [ $? -eq 1 ] && grep -q gal-sheet.png <<<"$out" || fail "site-repo media counts: $out"
out="$(check --watched gal-sheet.png)"; [ $? -eq 0 ] || fail "site-repo media watched: $out"

# A PR in the site repository (--repo) commits its stills: what it adds or changes is its media, what it
# removes is not, and the game repo's own committed images are not counted.
SITE=justinlindh/humanintheloopgame-site
files='[{"path":"changelog/entries.json"},{"path":"changelog/media/d/a.webp","status":"added"},{"path":"changelog/media/d/b.png","status":"modified"},{"path":"changelog/media/d/old.webp","status":"removed"}]'
pr "$files" 'The changelog entry for the day.'
out="$(check --repo $SITE)"; [ $? -eq 1 ] && grep -q a.webp <<<"$out" && grep -q b.png <<<"$out" && ! grep -q old.webp <<<"$out" || fail "a site PR's committed media is its media, a removed file is not: $out"
out="$(check --repo $SITE --watched a.webp --watched b.png)"; [ $? -eq 0 ] || fail "a site PR's committed media watched: $out"
out="$(check --repo $SITE --watched a.webp)"; [ $? -eq 1 ] && grep -q b.png <<<"$out" && ! grep -q a.webp <<<"$out" || fail "one committed still left unwatched: $out"
out="$(check --repo $SITE --watched a.webp --watched b.png --watched old.webp)"; [ $? -eq 1 ] && grep -q 'no media named' <<<"$out" && grep -q old.webp <<<"$out" || fail "a removed file cannot be named as watched: $out"
out="$(check --repo $SITE --watched 'https://site/changelog/media/d/a.webp' --watched b.png)"; [ $? -eq 0 ] || fail "a committed still named by a path: $out"
out="$(check)"; [ $? -eq 0 ] || fail "without --repo a PR's committed images are not its media: $out"
out="$(check --repo justinlindh/human-in-the-loop)"; [ $? -eq 0 ] || fail "the game repo named by --repo still has no committed media: $out"
pr "$files" "$(site c.png)"
out="$(check --repo $SITE --watched a.webp --watched b.png)"; [ $? -eq 1 ] && grep -q c.png <<<"$out" || fail "committed and pr-media stills are both its media: $out"
out="$(check --repo $SITE --watched a.webp --watched b.png --watched c.png)"; [ $? -eq 0 ] || fail "committed and pr-media stills all watched: $out"
pr '["changelog/entries.json","changelog/media/d/new.webp"]' 'The changelog entry for the day.'
out="$(check --repo $SITE --code-only 'copy only')"; [ $? -eq 0 ] || fail "--code-only still lets a site PR through: $out"
pr '["src/ui/a.js"]' "$(url first.png) $(url first-v2.png)"
out="$(check --watched first-v2.png --superseded first.png)"; [ $? -eq 0 ] || fail "--superseded covers a replaced file: $out"
out="$(check --watched first-v2.png --superseded gone.png)"; [ $? -eq 1 ] && grep -q gone.png <<<"$out" || fail "--superseded names a file on the PR: $out"

# Media linked only from the feature-media branch is the PR's media too, in either URL form.
feature() { echo "![x](https://github.com/o/human-in-the-loop-media/blob/feature-media/$1?raw=true)"; }
pr '["src/sim/a.js"]' "$(feature thing.gif)
<https://raw.githubusercontent.com/o/human-in-the-loop-media/feature-media/thing.mp4>
Capture scripts live in scripts/feature-media/shot.png and \`feature-media/loose.png\`."
out="$(check)"; [ $? -eq 1 ] && grep -q 'thing.gif' <<<"$out" && grep -q 'thing.mp4' <<<"$out" || fail "feature-media links need watching: $out"
grep -q 'shot.png\|loose.png' <<<"$out" && fail "a path that is not a media repository link is not media: $out"
out="$(check --watched thing.gif --watched thing.mp4)"; [ $? -eq 0 ] || fail "feature-media watched: $out"
pr '["src/render/a.js"]' "$(feature thing.webp)"
out="$(check --watched thing.webp)"; [ $? -eq 0 ] || fail "a visible change whose only media is on feature-media passes once watched: $out"

# A visible path past the first 100 files still counts (the files list is paged).
pr "$(jq -nc '[range(150) | "scripts/f\(.).sh"] + ["src/render/late.js"]')" 'big'
out="$(check)"; [ $? -eq 1 ] && grep -q 'src/render/late.js' <<<"$out" || fail "a visible file past 100: $out"
[ "$(bash "$HERE/lib/watched-media.sh" --names b.png 'https://x/pr-media/pr-9/a.mp4?raw=true' b.png)" = "a.mp4, b.png" ] || fail "--names"

# review-verdict.sh: refuses before posting, and prints what was watched or why not into the verdict.
# A stand-in gh-as.sh, so the verdict has an app token without a real key or a call to GitHub.
printf '#!/usr/bin/env bash\necho "export GH_TOKEN=test-token"\n' >"$tmp/gh-as"
verdict() { rm -f "$tmp/posted"; printf 'Looks right.\n' >"$tmp/body"; PATH="$tmp/bin:$PATH" HITL_GH_AS="$tmp/gh-as" bash "$HERE/review-verdict.sh" 9 "$@" 2>&1; }
pr '["src/ui/a.js"]' "$(url after.png)"
out="$(verdict pass "$tmp/body")"; [ $? -eq 1 ] && [ ! -f "$tmp/posted" ] || fail "review-verdict posts a pass that watched nothing: $out"
out="$(verdict pass "$tmp/body" --watched after.png)"
[ $? -eq 0 ] && grep -qx 'Watched: after.png' "$tmp/posted" || fail "review-verdict lists the watched media: $out"
out="$(verdict pass "$tmp/body" --code-only 'a comment typo')"
[ $? -eq 0 ] && grep -qx 'Judged from the code only: a comment typo' "$tmp/posted" || fail "review-verdict prints --code-only: $out"
pr '["src/ui/a.js"]' "$(url after.png) $(url before.png)"
out="$(verdict pass "$tmp/body" --watched after.png --superseded before.png)"
[ $? -eq 0 ] && grep -qx 'Not watched, superseded: before.png' "$tmp/posted" || fail "review-verdict lists superseded media apart: $out"
out="$(verdict changes "$tmp/body")"; [ $? -eq 0 ] && [ -f "$tmp/posted" ] || fail "changes needs no media: $out"
pr '["src/ui/a.js"]' "$(url clip.mp4) $(url clip-preview.gif)"
out="$(verdict pass "$tmp/body" --watched clip.mp4 --watched clip-preview.gif)"
[ $? -eq 0 ] && grep -q '^Watched: .*clip-preview.gif' "$tmp/posted" && grep -q '^Watched: .*clip.mp4' "$tmp/posted" || fail "review-verdict posts a pass that names the video's preview gif too: $out"
pr '["changelog/entries.json","changelog/media/d/a.webp","changelog/media/d/b.webp"]' 'The changelog entry for the day.'
out="$(verdict pass "$tmp/body" --repo $SITE)"; [ $? -eq 1 ] && [ ! -f "$tmp/posted" ] && grep -q 'a.webp' <<<"$out" || fail "review-verdict refuses a site pass that watched none of its committed stills: $out"
out="$(verdict pass "$tmp/body" --repo $SITE --watched a.webp --watched b.webp)"
[ $? -eq 0 ] && grep -qx 'Watched: a.webp, b.webp' "$tmp/posted" || fail "review-verdict lists a site PR's committed stills as watched: $out"

[ $fails -eq 0 ] && echo "watched-media: all cases pass"
exit $fails
