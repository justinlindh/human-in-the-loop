#!/usr/bin/env bash
# Cuts the two #2213 rough cuts from their recorded shots, the narrator's lines and the music beds.
# Usage: cut.sh <a|b> <shot dir> <audio cuts dir> <out.mp4> [kit.sh]
set -euo pipefail
which=$1 R=$2 AU=$3 OUT=$4
KIT=${5:-$(dirname "${BASH_SOURCE[0]}")/../kit.sh}
# shellcheck disable=SC1090
source "$KIT"
case "$which" in a|b) ;; *) echo "cut.sh: the cut is a or b, not '$which'" >&2; exit 2 ;; esac
P=$(mktemp -d "${TMPDIR:-$HOME/.cache/hitl-ci/tmp}/cut-XXXXXX")
trap 'rm -rf "$P"' EXIT
n=0
parts=()

# beat <shot> <from> <seconds> [year]
beat() {
  n=$((n + 1))
  local out
  out="$P/$(printf %02d "$n").mp4"
  kit_trim "$R/$1.mp4" "$out" "$2" "$3"
  if [ -n "${4:-}" ]; then
    KIT_LABEL_SCALE=7 kit_label "$out" "${out%.mp4}y.mp4" "$4"
    out="${out%.mp4}y.mp4"
  fi
  parts+=("$out")
}
end_card() { kit_end "$P/end.mp4" humanintheloopgame.com "$1"; parts+=("$P/end.mp4"); }

if [ "$which" = a ]; then
  # Human Resources: beats start at 0 6 11.5 18.5 26.5 33 41 51 57 63 69 75. The office only grows:
  # garage to the incident's floor to the headquarters.
  beat 1-3-garage-opening 2 6
  beat hire-garage 2.5 5.5
  beat moment-user-test-clean 4 7
  beat 5-1-first-launch 8 8
  beat site-loop-move 1 6.5
  beat site-loop-incident-clean 7.8 8
  beat share-printer 22.5 10
  beat million-hq 7.5 6
  beat agents-arrive 5 6
  beat goodbye-hq 1.5 6
  beat hq-pull 1.5 6
  end_card 6
  lines=(1 7 12.5 19.5 34 52 58 70 76)
  voice="$AU/A_human_resources" bed="$AU/A_human_resources/music_resources_s42102.wav"
  quiet=41.2:50.8
  # The three lines that land on busy office sound, and the loud burst at 61.5.
  under=(1:3.24:8:2.5 7:7.96:16:3 19.5:20.53:15.5:0 61.5:62.1:4:0)
else
  # One Desk: a year on screen at each desk, always in the same framing.
  beat d1990 1.5 6.5 1990
  beat d1990b 2 5 1990
  beat d1999 1.5 6.5 1999
  # The first cut runs a second short over beats 1 to 3, so the user test starts on time.
  beat d1999 2 1 1999
  beat moment-user-test 4 8
  beat d2008 2 3 2008
  beat 5-1-first-launch 8 3
  beat site-loop-move 0 10
  beat share-printer 22.5 10
  beat million "${MILLION_FROM:-3}" 5
  beat hq-desk 1 6 2019
  beat goodbye 2.5 6
  beat hq-pull 1 6 2026
  end_card 6
  lines=(2 21 36 59.5 71.5 78)
  voice="$AU/B_one_desk" bed="$AU/B_one_desk/music_1_onedesk_s42000.wav"
  quiet=43:53
  under=()
fi

kit_cut "$P/picture.mp4" "${parts[@]}"

# The bed ramps down under each of the narrator's lines and drops out while the printer track runs.
# The game's own sounds sit under the voice, and lower still in the dips a cut names.
# ramp <from> <to> <in> <out>: an envelope rising over <in> s before <from> and falling over <out> s after <to>.
ramp() { echo "clip(min((t-($1)+$3)/$3,(($2)+$4-t)/$4),0,1)"; }
inputs=(-i "$P/picture.mp4" -i "$bed")
duck=0
voices=""
lc=""
i=2
for at in "${lines[@]}"; do
  wav="$voice/line_$(printf %02d $((i - 1))).wav"
  inputs+=(-i "$wav")
  ms=$(awk -v a="$at" 'BEGIN{printf "%d", a*1000}')
  duck="max($duck,$(ramp "$at" "$at+$(_kit_dur "$wav")" 0.25 0.8))"
  lc+="[$i:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[l$i];"
  voices+="[l$i]"
  i=$((i + 1))
done
# under: <from>:<to>:<dB off the game>:<dB more off the bed>
gdb=0
mdb=0
for u in "${under[@]}"; do
  IFS=: read -r from to g m <<<"$u"
  gdb="max($gdb,$g*$(ramp "$from" "$to" 0.3 0.5))"
  mdb="max($mdb,$m*$(ramp "$from" "$to" 0.3 0.5))"
done
# The game's sound dips for an instant at every cut, so one shot's room never steps into the next.
seam=0
at=0
for part in "${parts[@]:0:${#parts[@]}-1}"; do
  at=$(awk -v a="$at" -v d="$(_kit_dur "$part")" 'BEGIN{print a+d}')
  seam="max($seam,clip(1-abs(t-$at)/0.12,0,1))"
done
hush=$(ramp "${quiet%:*}" "${quiet#*:}" 0.5 0.5)
fc="[0:a]asetnsamples=256,volume='0.6*pow(10,-($gdb)/20)*(1-0.7*$seam)':eval=frame[g];"
fc+="[1:a]aresample=48000,aformat=channel_layouts=stereo,asetnsamples=256,volume='(1-0.6*$duck)*pow(10,-($mdb)/20)*(1-$hush)':eval=frame[m];"
fc+="${lc}${voices}amix=inputs=$((i - 2)):normalize=0:duration=longest,apad[v];"
fc+="[g][m][v]amix=inputs=3:normalize=0:duration=first,volume=2.87,alimiter=limit=0.7:level=false[a]"
_kit_ff "${inputs[@]}" -filter_complex "$fc" -map 0:v -map "[a]" -c:v copy $(_kit_aenc) -movflags +faststart "$OUT"
echo "$OUT $(_kit_dur "$OUT")"
