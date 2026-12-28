---
tool: `scripts/hooks/claude/context-nudge.sh`
section: hooks
who: all
covers: scripts/hooks/claude/context-nudge.sh
---
Runs on each typed or submitted prompt (UserPromptSubmit), and after tool calls through the `hitl-guards` mod, which reaches turns a teammate message starts. When a teammate's context passes 180k tokens, it asks for the handoff when the current step is done: write `memory/handoffs/<name>.md` with the next command, every running job's task id and what to do with its result, and an "Open threads" section, then end the turn with "handoff ready". Not mid-edit or with a message to answer; running jobs don't hold it up. It asks again every 50k, and from 350k it says to hand off at the end of this turn. The lead's own session is only asked for the handoff, past 400k and then every 150k. Each reminder names the size of the session's handoff file, and above 15 KB asks to replace it with two pages at most. A compaction (a smaller context, or the transcript's compaction record) makes it forget the last reminder. `HITL_NUDGE_AT`, `HITL_NUDGE_NOW`, `HITL_NUDGE_AT_LEAD` and `HITL_NUDGE_STEP` override the sizes. It reads only the end of the transcript, in a few milliseconds.
