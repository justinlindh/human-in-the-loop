---
tool: `scripts/lib/gl.js`
section: ci
who: all
covers: scripts/lib/gl.js scripts/tools/netns.mjs
---
Picks GPU or software GL for every headless browser (`--software` or `--gpu`, else `HITL_GL=software|gpu`, else the GPU), holds the matching render lock, and logs a lost WebGL context to the timing log. Every launcher prints its mode as `<tool>: GL <mode> (<renderer>)`, and a run that asked for the GPU and got software GL fails instead of burning CPU.

Every page of a browser from `launchChromium` has `PAGE_LOAD_TIMEOUT` (90 s) to load, where Playwright's own 30 s runs out on a busy machine. A tool that shortens its pages' action limit with `page.setDefaultTimeout` also shortens the load, so it follows that with `page.setDefaultNavigationTimeout(PAGE_LOAD_TIMEOUT)`; one that launches Chromium itself calls `allowSlowLoads(browser)`. When a `page.goto` on such a page times out, it prints the requests still open with their ages and the ones that failed, and loads once more; a second timeout prints the same and fails. A tool that builds something in a blocking call, such as the events index (`ensureIndex` in `scripts/events/load.js`), does it before starting its dev server, which cannot answer meanwhile.

`holdRenderLock(mode)` re-runs the command under `scripts/with-render-lock.sh` and exits with its status. The re-run carries a parent-death signal (`setpriv --pdeathsig TERM`), so killing the top process alone, even with `kill -9`, stops the render and frees the lock. On a machine without `setpriv` the re-run outlives a killed parent; signal the whole process group there.

Once it holds the lock, the tool moves into a network namespace that has only loopback (`scripts/tools/netns.mjs`), so an address change on the machine's interfaces cannot make Chrome drop its requests to the tool's dev server (`net::ERR_NETWORK_CHANGED`, seen as "Failed to fetch dynamically imported module"). The tool keeps its user id, files and GPU, and nothing outside can reach its server. It prints `net: loopback only`, or `net: the machine's network (<why>)`: a run with `--url` or `--update` needs the outside network, and some machines cannot make namespaces. `HITL_NETNS=0` turns it off (a tool that hangs or fails only inside), and under `CI` it stays off.
