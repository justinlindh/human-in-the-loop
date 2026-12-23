#!/usr/bin/env bash
# The README's gameplay images from a capture run of the readme group.
# Usage: scripts/reels/readme.sh <capture out dir>
set -euo pipefail
src=${1:?usage: scripts/reels/readme.sh <capture out dir>}
out=$(dirname "$0")/../../docs/readme

# still <png> <name> <quality> [filter]
still() {
  [ -f "$src/$1" ] || { echo "readme: $src/$1 is missing" >&2; exit 1; }
  timeout 90 ffmpeg -v error -y -i "$src/$1" ${4:+-vf "$4"} -c:v libwebp -quality "$3" -compression_level 6 "$out/$2.webp"
}
still readme-garage-3.0s.png garage 86 crop=1536:864:150:108
still readme-lockdown-6.0s.png lockdown 86 crop=1536:864:150:108
still readme-hq-4.0s.png hq 84
still readme-waffle-18.0s.png waffle 86 crop=1280:720:320:180
timeout 300 nice -n 10 ffmpeg -v error -y -i "$src/readme-loop.mp4" \
  -vf "fps=8,crop=1600:900:160:90,scale=800:450:flags=lanczos" \
  -c:v libwebp_anim -quality 35 -compression_level 6 -loop 0 "$out/office-loop.webp"
stat -c '%s %n' "$out"/{garage,lockdown,hq,waffle,office-loop}.webp
