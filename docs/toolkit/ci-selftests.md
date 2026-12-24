---
tool: `scripts/ci-selftests.sh [--base <ref>] [--list] [--all]` (smoke's `selftests` step)
section: pr
who: all
covers: scripts/ci-selftests.sh scripts/ci-selftests.test.sh
---
Runs the self-tests a change could break, so a break shows on the PR and not at the release. [ci-covers](ci-covers.md) picks them: the `covers:` lines, a changed tool's test of the same name, and the tests that read a changed file without importing it (stylesheets, `public/`, the contract, the hooks). A change that reaches none runs nothing. The balance test and `*.full.test.js` files never run here, even when the branch changed them: they run at the release.

It also fails two stylesheets with one number, counting the base's files beside the branch's: two branches can each take a free number and only clash once both are in.

A test that needs a browser, ffmpeg or ImageMagick is skipped, with a line saying so, where that is missing, as on CI's runner: running `npm run smoke` before a push is what covers those. A new one needs a line in `lacks` in the script.

`--list` prints what would run. `--all` runs every shell and node self-test. A new test that reads a folder or a file it does not import needs a line in the table in `scripts/ci-covers.sh`. Golden pictures are not covered: they need a render, and run at the release.
