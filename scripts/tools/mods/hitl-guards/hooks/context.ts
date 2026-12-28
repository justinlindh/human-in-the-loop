import type { Register, EngineInterface, Timer } from 'claude-code'
import { inRepo } from './repo.ts'

// A session's context: the handoff reminder during turns no typed prompt started, and the compaction of a
// teammate that has sat idle. Both fail open.

// Where scripts/hooks/claude/context-nudge.sh starts to speak for a teammate; below it the script is not run.
const NUDGE_AT = 180_000
const IDLE_MIN = 45
const RETRY_MIN = 5
const IDLE_MIN_TOKENS = 100_000
const KEEP = 'Keep every running background job (task id, output file, what to do with its result), the open work, and the open threads: who you are waiting on or owe a reply, and about what.'

function orElse(value: string | undefined, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

// The scripts/ directory of the checkout this mod was loaded from, so what runs is the mod's own version.
async function scriptsDir($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  return `${env.CLAUDE_PLUGIN_ROOT}/../../..`
}

async function tokens($: EngineInterface): Promise<number> {
  return (await $.session.usage()).context.tokens ?? 0
}

async function reminder($: EngineInterface): Promise<string | undefined> {
  if ((await tokens($)) < orElse(await $.env.get('HITL_NUDGE_AT'), NUDGE_AT)) return undefined
  const input = JSON.stringify({ session_id: await $.session.id(), transcript_path: (await $.session.info()).transcriptPath })
  const r = await $.process.run(['bash', `${await scriptsDir($)}/hooks/claude/context-nudge.sh`], { stdin: input, timeoutMs: 5000 })
  return r.stdout.trim() || undefined
}

// The teammate this session runs as, from the --agent-name the session's process was started with (a
// child's parent is that process); undefined for the lead and for a session of no team.
async function teammate($: EngineInterface): Promise<string | undefined> {
  const r = await $.process.run(['sh', '-c', 'tr "\\0" "\\n" </proc/$PPID/cmdline | grep -x -A1 -e --agent-name | sed -n 2p'], { timeoutMs: 10000 })
  const name = r.stdout.trim()
  return /^[A-Za-z0-9_-]+$/.test(name) && name !== 'team-lead' ? name : undefined
}

// Why an idle teammate is not compacted now, or 'done' with the context it had. `since` is when it went
// idle: a message that arrived after it, read or not, holds the compaction.
async function compactIdle($: EngineInterface, since: string): Promise<'done' | 'never' | 'later'> {
  const name = await teammate($)
  if (!name) return 'never'
  const had = await tokens($)
  if (had <= orElse(await $.env.get('HITL_IDLE_COMPACT_AT'), IDLE_MIN_TOKENS)) return 'never'
  const home = await $.env.get('HOME')
  try { await $.fs.stat(`${home}/.config/hitl/compact-paused`); return 'later' } catch { /* not paused */ }
  if ((await $.prompt.read()).text.trim()) return 'later'
  const gates = await $.process.run(['bash', `${await scriptsDir($)}/tools/hitl-autocompact.sh`, '--recheck', since, name], { cwd: await $.session.cwd(), timeoutMs: 60000 })
  if (gates.exitCode !== 0) return 'later'
  const { skip } = await $.session.compact({ instructions: KEEP })
  if (skip) return 'later'
  const at = new Date(await $.clock.now()).toISOString()
  await $.process.run(['sh', '-c', 'mkdir -p "$HOME/.cache/hitl-ci" && printf "%s\\t%s\\tidle-compact\\tpre=%s\\n" "$1" "$2" "$3" >>"$HOME/.cache/hitl-ci/idle-compact.log"', 'sh', at, name, String(had)], { timeoutMs: 5000 })
  return 'done'
}

let timer: Timer | undefined
// Counts turns, so a check under way when a turn starts arms nothing afterwards.
let turn = 0

function disarm() {
  turn += 1
  timer?.cancel()
  timer = undefined
}

function arm($: EngineInterface, ms: number, since: string) {
  const armed = turn
  timer?.cancel()
  timer = $.clock.after(ms, () => {
    void retryUntilCompacted($, since, armed)
  })
}

async function retryUntilCompacted($: EngineInterface, since: string, armed: number) {
  let result: 'done' | 'never' | 'later' = 'later'
  try { result = await compactIdle($, since) } catch { /* fail open: look again */ }
  if (result === 'later' && armed === turn) arm($, orElse(await $.env.get('HITL_RETRY_COMPACT_MIN'), RETRY_MIN) * 60_000, since)
}

// A reload drops the timer: arm it again for what is left of the idle time, by the transcript's age.
export async function armAfterReload($: EngineInterface) {
  disarm()
  try {
    const last = (await $.fs.stat((await $.session.info()).transcriptPath)).mtimeMs
    const idleMs = orElse(await $.env.get('HITL_IDLE_COMPACT_MIN'), IDLE_MIN) * 60_000
    const now = await $.clock.now()
    arm($, Math.max(60_000, idleMs - (now - last)), new Date(last).toISOString())
  } catch { /* no transcript yet: the first turn arms it */ }
}

export function registerContext(on: Parameters<Register>[0]) {
  // UserPromptSubmit settings hooks do not fire on a turn a teammate message starts, so the same reminder
  // script also runs after a tool call. Its state file keeps it from repeating.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (e.agentId || ran.deny !== undefined) return ran
    try {
      if (!(await inRepo($))) return ran
      const note = await reminder($)
      return note ? { ...ran, context: [...(ran.context ?? []), note] } : ran
    } catch {
      return ran
    }
  })

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) disarm()
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const out = await next(e)
    if (e.agentId) return out
    try {
      if (await inRepo($)) arm($, orElse(await $.env.get('HITL_IDLE_COMPACT_MIN'), IDLE_MIN) * 60_000, new Date(await $.clock.now()).toISOString())
    } catch { /* fail open */ }
    return out
  })
}
