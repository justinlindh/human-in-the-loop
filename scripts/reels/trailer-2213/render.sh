#!/usr/bin/env bash
# Run from the film tree. Args: <out dir> <shot id>...
out=$1; shift
mkdir -p "$out"
failed=0
for id in "$@"; do
  timeout 900 nice -n 10 node scripts/capture.js --manifest scripts/reels/trailer-2213/shots.js --only "$id" --size 1280x720 --fps 30 --no-webm --audio --out "$out" > "$out/$id.log" 2>&1
  code=$?
  echo "$id $code"
  [ "$code" -eq 0 ] || failed=1
done
exit "$failed"
