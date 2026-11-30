---
tool: `scripts/playwright-browsers.sh` (local CI's `browsers` step)
section: pr
who: all
covers: scripts/playwright-browsers.sh scripts/playwright-browsers.test.sh
---
Installs the browser builds the current checkout's Playwright asks for, Chromium and WebKit, and checks that WebKit starts; when it doesn't, it runs `scripts/pwa-webkit-setup.sh` to unpack the host libraries a new WebKit build lacks. With everything present it takes a couple of seconds and downloads nothing. Run it from the checkout after a Playwright bump; local CI (`npm run ci`, and so the release suite) runs it right after installing the packages. Exit 0 when both engines are ready, 1 when not, 2 on a usage error.
