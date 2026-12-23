---
tool: `node scripts/tools/panel-compare.mjs [--head <ref>] [--base <ref>] [--only panels|retire]`
section: pr
who: ui ui2
covers: scripts/tools/panel-compare.mjs scripts/tools/panel-compare/ tests/tools/panel-compare.test.js
---
Shows that an interface change moved only what it meant to. It runs the same probes on two commits and reports every difference in what the interface says and sends: the text, tooltips and disabled buttons of every panel over 32 game states (mock and bot-played), plus the helpers behind them, and 1,156 cases for retiring and automation, including what each button sends. It covers the new interface (`?ui=next`) too: `next` is what its screen says over the same states and what each button on it sends, and `card.<event>` is every event's question card, at the size the game would give it, with each choice previewed and pressed and what the press, Agree and Enter send, Enter both on the card and on the next choice along (Tab there with one picked); the report says how many cards were drawn as company questions. A full run takes one to two and a half minutes, by the machine's load.

`--head` is the commit under test (default `HEAD`; commit first, the working tree is not read). `--base` defaults to where the head left `origin/main`, so only the branch's own changes show.

The report groups differences by part (`panel.office`, `retire.modal`, `auto.presses`), each with a count, the first case and the two values from where they part. "Could not load" names an interface module a commit moved or removed: its cases are not compared, so point the probe in `scripts/tools/panel-compare/` at the new module. A note says when the game itself also differs, which changes the states shown.

"A call threw" names a part whose function failed, on either commit: that window was not looked at, even when both commits fail alike and nothing "differs". Usually a renamed or removed export, so fix the probe. The count beside it is the number of cases with such a call.

Exit 0 nothing differs and everything ran, 1 something differs, threw or could not load, 2 the comparison did not run, 130 or 143 interrupted. Full dumps stay under `~/.cache/hitl-ci/tmp/panel-compare-*`.

It sees no layout, size, colour or picture: use `scripts/phone-check.js` ([phone-check](phone-check.md)) and screenshots for those.
