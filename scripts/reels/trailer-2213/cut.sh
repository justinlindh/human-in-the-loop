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
  # Human Resources: beats start at 0 6 11.5 18.5 26.5 33 41 44.5 48.5 52.5 64 70 77 83 91. The office
  # only grows: garage to the incident's floor to the headquarters.
  beat 1-3-garage-opening 2 6
  beat hire-garage 2.5 5.5
  beat moment-user-test-clean 4 7
  beat 5-1-first-launch 8 8
  beat site-loop-move 1 6.5
  beat site-loop-incident-clean 7.8 8
  # The printer fails three times, then the team takes it out back, with the game's own camera.
  beat printer-try1 3 3.5
  beat printer-try2 3 4
  beat printer-try3 3 4
  beat printer-smash 17 11.5
  beat million-hq 6.9 6
  beat agents-arrive 0.8 7
  beat goodbye-hq 1.5 6
  beat agents-alone 0.3 8
  end_card 6
  voice="$AU/A_human_resources" bed="$AU/A_human_resources/music_resources_s42102.wav"
  bed="${bed%.wav}_97.wav"
  v2="$AU/../vo2/picks"
  lines=("1:$voice/line_01.wav" "6:$voice/line_02.wav" "12.5:$voice/line_03.wav" "18.5:$voice/line_04.wav"
    "34:$voice/line_05.wav" "42:$v2/p1_1.wav" "65:$voice/line_06.wav" "71:$voice/line_07.wav"
    "84:$voice/line_08.wav" "86.3:$v2/v1_1.wav" "92:$voice/line_09.wav")
  # The failing printer's own sounds, the agents arriving and the one outage alarm, mixed with the game's.
  fx=("41:${FAIL_FX:-$AU/../../printer_2213/cut/A_paper_jam_115.wav}" "70:$voice/agents_at_70.wav" "33:$voice/outage_at_33.wav")
  quiet=52.7:63.5
  # The game's sound rises into the smash rather than stepping in.
  rise="if(between(t,52.5,52.85),(t-52.5)/0.35,1)"
  # The line that lands on busy office sound, the lead-in to the smash and its line, and the agents
  # arriving under their line.
  under=(1:3.24:8:2.5 41:52.5:0:6 42:45.2:8:0 71.1:72.4:8:0)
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

need() { [ -f "$1" ] || { echo "cut.sh: missing audio file: $1" >&2; exit 2; }; }
need "$bed"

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
  # A line is its start, then its file after a colon; without one it is the next line_NN.
  wav="$voice/line_$(printf %02d $((i - 1))).wav"
  [[ $at == *:* ]] && wav=${at#*:} at=${at%%:*}
  need "$wav"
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
# fx: <start>:<file>, a sound the cut adds to the game's own.
fxc=""
mix="[0:a]"
j=$i
for f in ${fx[@]+"${fx[@]}"}; do
  need "${f#*:}"
  inputs+=(-i "${f#*:}")
  ms=$(awk -v a="${f%%:*}" 'BEGIN{printf "%d", a*1000}')
  fxc+="[$j:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[f$j];"
  mix+="[f$j]"
  j=$((j + 1))
done
[ "$j" -gt "$i" ] && fxc+="${mix}amix=inputs=$((j - i + 1)):normalize=0:duration=first[room];"
room=$([ "$j" -gt "$i" ] && echo "[room]" || echo "[0:a]")
fc="${fxc}${room}asetnsamples=256,volume='0.6*pow(10,-($gdb)/20)*(1-0.7*$seam)*(${rise:-1})':eval=frame[g];"
fc+="[1:a]aresample=48000,aformat=channel_layouts=stereo,asetnsamples=256,volume='(1-0.6*$duck)*pow(10,-($mdb)/20)*(1-$hush)':eval=frame[m];"
fc+="${lc}${voices}amix=inputs=$((i - 2)):normalize=0:duration=longest,apad[v];"
fc+="[g][m][v]amix=inputs=3:normalize=0:duration=first,volume=2.87,alimiter=limit=0.7:level=false[a]"
_kit_ff "${inputs[@]}" -filter_complex "$fc" -map 0:v -map "[a]" -c:v copy $(_kit_aenc) -movflags +faststart "$OUT"
echo "$OUT $(_kit_dur "$OUT")"
