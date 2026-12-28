---
tool: `scripts/main-guard.sh [--sha <c>]`
section: pr
covers: scripts/main-guard.sh scripts/main-guard.test.sh scripts/systemd/install.sh
---
The release's suite: `scripts/release.sh` calls it with `--sha <commit>` ([release](release.md)). No timer or service runs it, so nothing judges `main` between releases; run it by hand the same way to judge any commit (without `--sha`, `origin/main`'s tip).

It checks that commit with the full local suite (balance forced on), one strict scene sweep, and golden again with no check cache (`HITL_NO_CHECK_CACHE=1`), so a cache that wrongly skips a scene is caught. It posts nothing: it prints `PASS`, `FAIL (<steps>)` or `could not judge` and exits 0, 1 or 2 (also 0, with a message, while another guard runs). A sweep that exits non-zero on page errors, or with no new violation to explain it, is red; new violations seen only in seeded games or indexed moments are not. A red verdict prints each red step's own failure lines between `--- red steps ---` and `--- end red steps ---`, which a release quotes in its issue.

- **Logs**, in `~/.cache/hitl-ci/main-guard/`: `<sha>.log`, `<sha>.md`, the sweep's and golden's logs; on a red run the step logs (`<sha>-steps/`) and golden's failure images (`<sha>-golden/`), both kept two weeks. Those of a commit an open `release-red` issue names stay until the issue closes, and nothing is removed until the team has been back at work for a day (`scripts/tools/work-clock.mjs`).
- **Skipping what passed:** local CI gets the last green commit as `CI_FULL_BASE` and runs only the whole-game tests, the WebKit PWA test, the self-tests whose tool changed and the render checks that read a file differing from it (`MAIN_GUARD_NO_DELTA=1` runs everything).
- **Locks:** it runs at the lowest priority and waits while others queue for the software render lock. The sweep and golden take their render lock before their time limit starts; a queue longer than `RENDER_LOCK_WAIT` (exit 75), or a golden or local CI failure that is the machine's, gives no verdict.
- **Prewarm:** on a green verdict it runs `scripts/events/prewarm.js` (niced, in the checkout named by `HITL_SHARED_CHECKOUT`, else its own) so the event index and reused queries are warm. A failure is logged to `<sha>.prewarm.log` and never changes the verdict. It runs under the guard's lock, so a slow one (15 minute cap) delays the next run. A release skips it here and warms the cache itself after publishing ([release](release.md)).
- `--no-post` and `--no-bisect` are accepted and do nothing.
