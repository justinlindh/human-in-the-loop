#!/usr/bin/env bash
# Rebuild public/models/*.glb from the Blender scripts. Stops on the first failure.
# Item scripts (blender/items) write <item>_l1.glb to <item>_l3.glb from one --out path.
set -euo pipefail
cd "$(dirname "$0")/.."
# The run's wall and CPU time go to the team's timing log.
source scripts/lib/timing.sh
trap 'rc=$?; timing_log kind=run tool=build-models wall_s=$SECONDS cpu_s="$(timing_child_cpu)" exit=$rc' EXIT
BLENDER="${BLENDER:-blender}"
mkdir -p public/models
scripts=(blender/props/*.py blender/items/*.py)
[ -f blender/characters/chibi.py ] && scripts+=(blender/characters/chibi.py)
[ -f blender/characters/chibi_rig.py ] && scripts+=(blender/characters/chibi_rig.py)
[ -f blender/characters/pets.py ] && scripts+=(blender/characters/pets.py)
# Sculpted models (scripts using blender/lib/sculpt.py) take minutes each, so one is rebuilt only when
# its .glb is missing or its script or anything in blender/lib changed: this file keeps the hash each
# was last built from. FORCE=1 rebuilds them all.
stamps=blender/sculpted.sha256
touch "$stamps"
stamp_of() { cat "$1" blender/lib/*.py | sha256sum | cut -d' ' -f1; }
models=0 kept=0
# Coplanar overlapping faces (z-fighting) found by common.zfight_report, collected for review.
zlog="$(mktemp)"
build() { # script, model name
  local s="$1" name="$2" out="public/models/$2.glb" stamp='' log
  if grep -qE '^(from|import) sculpt' "$s"; then
    stamp="$(stamp_of "$s")  $name"
    if [ "${FORCE:-0}" != 1 ] && [ -f "$out" ] && grep -qxF "$stamp" "$stamps"; then echo "KEPT ${name}: unchanged"; kept=$((kept + 1)); return; fi
  fi
  log="$("$BLENDER" -b --factory-startup -P "$s" -- --out "$out" 2>&1)" || { echo "$log" | tail -n 30; echo "FAILED: $s"; exit 1; }
  if ! grep -q "^MODEL " <<<"$log"; then echo "$log" | tail -n 30; echo "FAILED (no export): $s"; exit 1; fi
  grep "^MODEL " <<<"$log"
  grep "^ZFIGHT " <<<"$log" >>"$zlog" || true
  models=$((models + $(grep -c "^MODEL " <<<"$log")))
  if [ -n "$stamp" ]; then { grep -vE "  ${name}\$" "$stamps" || true; echo "$stamp"; } | sort -k2 >"$stamps.new"; mv "$stamps.new" "$stamps"; fi
}
for s in "${scripts[@]}"; do
  name="$(basename "$s" .py)"
  build "$s" "$name"
  case "$name" in chibi|era_attire) build "$s" "${name}_low" ;; esac   # the lighter kits Low quality loads
done
echo "built ${models} models from ${#scripts[@]} scripts, kept ${kept} unchanged"
if [ -s "$zlog" ]; then echo "z-fighting report ($(wc -l <"$zlog") pairs):"; sed 's/^/  /' "$zlog"; else echo "z-fighting report: clean"; fi
rm -f "$zlog"

# Contact sheets: every model from five views (front, 3/4, side, back, top) with level variants
# as rows, rendered on the GPU into shots/sheets/ for review before committing. SHEETS=0 skips them.
if [ "${SHEETS:-1}" != 0 ]; then
  log="$("$BLENDER" -b --factory-startup -P blender/sheets/contact_sheets.py -- --models public/models --out shots/sheets 2>&1)" || { echo "$log" | tail -n 30; echo "FAILED: contact sheets"; exit 1; }
  echo "contact sheets: $(grep -c '^SHEET ' <<<"$log") in shots/sheets"
fi

# Object icons are renders of the models above, so they rebuild after them.
log="$("$BLENDER" -b --factory-startup -P blender/icons/render_icons.py -- --out public/icons/objects 2>&1)" || { echo "$log" | tail -n 30; echo "FAILED: icons"; exit 1; }
grep "^rendered " <<<"$log"
