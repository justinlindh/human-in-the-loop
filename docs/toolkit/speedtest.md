---
tool: `?speedtest` on the game's address
section: perf
who: team-lead, reviewer
covers: src/dev/speedtest.js
---
A speed test of a minute or two for a real laptop or phone: it plays the garage, floor and HQ at Low and then High, and shows a plain-text result (graphics chip, screen size, pixel ratio, frames a second, typical and slow frame time) with a copy button. Nothing is sent anywhere. Frames can't beat the screen's refresh, so a result at the refresh rate means the device kept up, not how much it had to spare; for that use `bench.js`. Results from real devices go in the table in `docs/toolkit/budget.md`.
