#!/usr/bin/env bash
# Installs the browser builds that the Playwright of the checkout in the current directory asks for, for
# every engine the scripts drive (Chromium and WebKit); a build already there is left alone. A WebKit that
# then does not start is given the host libraries it lacks (pwa-webkit-setup.sh, which downloads them).
# usage: scripts/playwright-browsers.sh
# Exit 0 when both are installed and WebKit starts, 1 when not, 2 on a usage error.
set -uo pipefail
[ $# -eq 0 ] || { echo "usage: scripts/playwright-browsers.sh" >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "playwright-browsers: $*" >&2; exit 1; }
timeout 600 npx --no-install playwright install chromium webkit || fail "the browser install failed"
starts() {
  PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 timeout 120 node -e "require('playwright').webkit.launch().then((b) => b.close()).catch((e) => { console.error(String(e).split('\n')[0]); process.exit(1); })"
}
starts && exit 0
echo "playwright-browsers: WebKit does not start; installing its host libraries"
timeout 600 bash "$HERE/pwa-webkit-setup.sh" || fail "pwa-webkit-setup.sh failed"
starts || fail "WebKit still does not start"
