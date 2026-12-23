---
tool: `npm run test:push`, `npm run test:fast`, `npm test`
section: sim
who: all
---
Vitest. Gate a commit on `npm run test:push`: the tests related to what the branch changed, niced, and what the pre-push hook runs ([pre-push](pre-push.md)). `test:fast` is the suite without the balance and whole-game tests, and `npm test` is everything. Both cost the shared machine a lot, and a release runs the full suite ([release](release.md)), so don't run either by hand to gate a commit.
