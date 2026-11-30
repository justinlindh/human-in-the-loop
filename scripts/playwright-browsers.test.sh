#!/usr/bin/env bash
# Cases for scripts/playwright-browsers.sh with stand-ins for npx, node and the WebKit library setup.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
mkdir -p "$tmp/scripts" "$tmp/bin"
cp "$HERE/playwright-browsers.sh" "$tmp/scripts/"
printf '#!/usr/bin/env bash\necho "npx $*" >>"$CALLS"\nexit "${NPX_RC:-0}"\n' >"$tmp/bin/npx"
# node stands in for the WebKit launch: it starts once the file $STARTS exists.
printf '#!/usr/bin/env bash\necho launch >>"$CALLS"\n[ -f "$STARTS" ]\n' >"$tmp/bin/node"
printf '#!/usr/bin/env bash\necho setup >>"$CALLS"\n[ -n "${SETUP_FIXES:-}" ] && : >"$STARTS"\nexit "${SETUP_RC:-0}"\n' >"$tmp/scripts/pwa-webkit-setup.sh"
chmod +x "$tmp/bin/npx" "$tmp/bin/node"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" STARTS="$tmp/starts"
run() { rm -f "$CALLS"; bash "$tmp/scripts/playwright-browsers.sh" "$@" >"$tmp/out" 2>&1; rc=$?; calls="$(paste -sd';' "$CALLS" 2>/dev/null)"; }
install='npx --no-install playwright install chromium webkit'

: >"$STARTS"
run; [ $rc -eq 0 ] && [ "$calls" = "$install;launch" ] || fail "a working install needs no setup: $rc $calls"
rm -f "$STARTS"
SETUP_FIXES=1 run; [ $rc -eq 0 ] && [ "$calls" = "$install;launch;setup;launch" ] || fail "a WebKit that does not start gets its libraries: $rc $calls $(cat "$tmp/out")"
rm -f "$STARTS"
run; [ $rc -eq 1 ] && grep -q 'still does not start' "$tmp/out" || fail "a WebKit still broken after setup fails: $rc $(cat "$tmp/out")"
SETUP_RC=1 run; [ $rc -eq 1 ] && grep -q 'pwa-webkit-setup.sh failed' "$tmp/out" || fail "a failed setup fails: $rc $(cat "$tmp/out")"
NPX_RC=1 run; [ $rc -eq 1 ] && [ "$calls" = "$install" ] && grep -q 'browser install failed' "$tmp/out" || fail "a failed install fails and launches nothing: $rc $calls"
run extra; [ $rc -eq 2 ] && [ -z "$calls" ] || fail "an argument is a usage error: $rc $calls"

[ $fails -eq 0 ] && echo "playwright-browsers: all cases pass"
exit $fails
