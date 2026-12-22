#!/usr/bin/env bash
# open.sh <port> [board.figcraft]: opens a FigCraft window that fig.py can drive on that port.
# The window can read and write only inside this design folder.
# FIGCRAFT names the app if it is not on your PATH. Settings and the control token stay in your cache folder.
set -euo pipefail
port="${1:?usage: open.sh <port> [board.figcraft]}"; shift
[[ "$port" =~ ^[0-9]+$ ]] || { echo "open.sh: '$port' is not a port number" >&2; exit 2; }
app="${FIGCRAFT:-figcraft}"
command -v "$app" >/dev/null || { echo "open.sh: cannot find FigCraft. Put it on your PATH, or set FIGCRAFT to the app's file." >&2; exit 1; }
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
home="${XDG_CACHE_HOME:-$HOME/.cache}/hitl-ui-design/$port"; mkdir -p "$home"
args=()
for board in "$@"; do
  [[ -f "$board" ]] || { echo "open.sh: no board at '$board'" >&2; exit 1; }
  args+=("$(cd "$(dirname "$board")" && pwd)/$(basename "$board")")
done
cat > "$home/fonts.conf" <<EOF
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include><dir>$root/kit/fonts</dir></fontconfig>
EOF
export FIGCRAFT_CONFIG_DIR="$home" FONTCONFIG_FILE="$home/fonts.conf"
exec "$app" --control "$port" --automation-read-root "$root" --automation-write-root "$root" ${args[@]+"${args[@]}"}
