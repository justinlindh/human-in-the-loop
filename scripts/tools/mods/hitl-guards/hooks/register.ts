import type { Register, EngineInterface } from 'claude-code'
import { branchSwitch, busyCores, busyLimit, createdPr, handWrittenWait, heldPr, isRenderJob, isTimingJob, TIMING_HOLD, TIMING_PREFIX,noticeNote, ownersOf, paneScope, parseNotice,repoRelative, shellWrites, stripTrailers, type ShellWrite } from './rules.ts'

// Shared guards for the Human in the Loop lanes (issue #1313). Each guard fails open: an error in one
// passes the call on untouched.

// An absolute directory for a command's `cd` target, from the session's working directory.
async function dirFor($: EngineInterface, dir: string | null): Promise<string> {
  const base = await $.session.cwd()
  if (!dir) return base
  if (dir.startsWith('/')) return dir
  if (dir.startsWith('~')) return dir.replace(/^~/, (await $.env.get('HOME')) ?? '~')
  return `${base}/${dir}`
}

async function git($: EngineInterface, cwd: string, ...args: string[]) {
  return $.process.run(['git', ...args], { cwd, timeoutMs: 10000 })
}

// The mod loads for every session on the machine; its hooks act only in a checkout of this repo (a git top
// level with scripts/hooks/claude/lanes.txt) and pass everything else straight on.
const homeOf = new Map<string, boolean>()
async function inRepo($: EngineInterface): Promise<boolean> {
  try {
    const cwd = await $.session.cwd()
    const known = homeOf.get(cwd)
    if (known !== undefined) return known
    const top = (await git($, cwd, 'rev-parse', '--show-toplevel')).stdout.trim()
    let home = false
    if (top) {
      try { await $.fs.read(`${top}/scripts/hooks/claude/lanes.txt`); home = true } catch { /* another repo */ }
    }
    homeOf.set(cwd, home)
    return home
  } catch {
    return false
  }
}

// Tracked files a command would rewrite from the shell, each with its owner lane by lanes.txt.
async function trackedWrites($: EngineInterface, writes: ShellWrite[]) {
  const out: { path: string; how: string; rel: string; owners: string[] }[] = []
  for (const w of writes) {
    const cwd = await dirFor($, w.dir)
    // Where the write lands: the worktree holding the target file, not the one the session sits in.
    const abs = w.path.startsWith('/') ? w.path : `${cwd}/${w.path}`
    const at = abs.includes('/') ? abs.slice(0, abs.lastIndexOf('/')) || '/' : cwd
    let top = (await git($, at, 'rev-parse', '--show-toplevel')).stdout.trim()
    if (!top) top = (await git($, cwd, 'rev-parse', '--show-toplevel')).stdout.trim()
    // A reviewer's disposable checkout (a detached worktree named review-*) takes shell edits, for a sweep.
    if (/^review-/.test(top.slice(top.lastIndexOf('/') + 1)) && (await git($, top, 'symbolic-ref', '-q', 'HEAD')).exitCode !== 0) continue
    const inTop = top && abs.startsWith(`${top}/`) ? abs.slice(top.length + 1) : w.path
    const r = await git($, top || cwd, 'ls-files', '--full-name', '--error-unmatch', '--', inTop)
    if (r.exitCode !== 0) continue
    const rel = r.stdout.trim().split('\n')[0]
    let lanes = ''
    try { lanes = await $.fs.read(`${top}/scripts/hooks/claude/lanes.txt`) } catch { /* no lanes file: no owner named */ }
    out.push({ ...w, rel, owners: ownersOf(rel, lanes) })
  }
  return out
}

// What keeps watching a worktree: a wait-for.sh whose working directory is in it, or a job.sh job of
// its own still running.
async function watchersOf($: EngineInterface, cwd: string): Promise<string[]> {
  const top = (await git($, cwd, 'rev-parse', '--show-toplevel')).stdout.trim()
  const gitDir = (await git($, cwd, 'rev-parse', '--absolute-git-dir')).stdout.trim()
  if (!top) return []
  const found: string[] = []
  const ps = await $.process.run(['ps', '-eo', 'pid=,args='], { timeoutMs: 10000 })
  for (const line of ps.stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (!m || !/\bwait-for\.sh\b/.test(m[2]) || /^(grep|ps)\b/.test(m[2])) continue
    try {
      const at = (await $.fs.stat(`/proc/${m[1]}/cwd`, { resolve: true })).realPath
      if (at === top || at?.startsWith(`${top}/`)) found.push(`${m[2].replace(/^.*?(scripts\/wait-for\.sh)/, '$1').slice(0, 80)} (pid ${m[1]})`)
    } catch { /* gone, or not ours to read */ }
  }
  if (gitDir) {
    let jobs: { name: string }[] = []
    try { jobs = await $.fs.list(`${gitDir}/hitl-jobs`) } catch { /* no jobs */ }
    for (const j of jobs) {
      const dir = `${gitDir}/hitl-jobs/${j.name}`
      try {
        try { await $.fs.stat(`${dir}/exit`); continue } catch { /* no exit file: maybe running */ }
        const pid = (await $.fs.read(`${dir}/pid`)).trim()
        if (/^\d+$/.test(pid) && (await $.process.run(['kill', '-0', pid], { timeoutMs: 5000 })).exitCode === 0) found.push(`job.sh job ${j.name} (pid ${pid})`)
      } catch { /* half-written job dir */ }
    }
  }
  return found
}

const HOLD_POLL_MS = 15_000
const SAMPLE_MS = 2_000
const HOLD_MAX_MS = 10 * 60_000
// Against the desktop's default of 100.
const PANE_CPU_WEIGHT = 20

async function readBusy($: EngineInterface, signal: AbortSignal | undefined): Promise<{ busy: number; cores: number } | null> {
  try {
    const before = await $.fs.read('/proc/stat')
    await $.clock.sleep(SAMPLE_MS, { signal })
    return busyCores(before, await $.fs.read('/proc/stat'))
  } catch { return null }
}

// The PR-open hook that turns on auto-merge can miss: read the PR back and turn it on when it is off.
// A draft, or a PR held for the owner or for Codex, is left alone.
async function ensureAutoMerge($: EngineInterface, pr: string): Promise<string | undefined> {
  const cwd = await dirFor($, null)
  const view = await $.process.run(['gh', 'pr', 'view', pr, '--json', 'isDraft,autoMergeRequest,labels'], { cwd, timeoutMs: 30000 })
  if (view.exitCode !== 0) return undefined
  const info = JSON.parse(view.stdout)
  if (heldPr(info) || info.autoMergeRequest) return undefined
  const r = await $.process.run(['gh', 'pr', 'merge', pr, '--auto', '--merge'], { cwd, timeoutMs: 30000 })
  return r.exitCode === 0
    ? `hitl-guards: auto-merge was off on ${pr}; turned it on.`
    : `hitl-guards: auto-merge is off on ${pr} and turning it on failed: ${r.stderr.trim()}`
}

export const register: Register = on => {
  // A bench measures time, so it waits for cores to spare and is refused if none come in ten minutes.
  // A hand-written loop on the load average is refused: those have no cap.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!(await inRepo($))) return next(e)
    if (handWrittenWait(e.command)) return { deny: 'hitl-guards: do not hand-write a wait on /proc/loadavg (it has no cap, and load stays high with cores idle). Use scripts/tools/wait-quiet.sh -- <command> (--timing only for frame-time measurements).' }
    // Only a run that measures time waits. Other renders give the same result on a busy machine, and
    // the render lock's GPU slots bound how many run at once.
    if (!isRenderJob(e.command) || !isTimingJob(e.command)) return next(e)
    // A background call must not hold the turn: the wait runs in the shell, ahead of the command.
    if (e.run_in_background) return next({ ...e, command: TIMING_PREFIX + e.command })
    let waited = 0
    try {
      let m = await readBusy($, next.signal)
      while (m && m.busy >= busyLimit(m.cores) && waited < HOLD_MAX_MS) {
        $.ui.status(`hitl-guards: holding a timing run, ${m.busy} of ${m.cores} cores busy (under ${busyLimit(m.cores)} to start)`)
        await $.clock.sleep(HOLD_POLL_MS - SAMPLE_MS, { signal: next.signal })
        waited += HOLD_POLL_MS
        m = await readBusy($, next.signal)
      }
      if (m && m.busy >= busyLimit(m.cores)) return { deny: `hitl-guards: ${m.busy} of ${m.cores} cores still busy after ${waited / 60000} min, so this timing run did not start. Use scripts/tools/wait-quiet.sh --timing -- <command> in the background.` }
    } catch { /* fail open */ } finally {
      // Also when the call is cut short mid-wait: a status line stays until it is cleared.
      $.ui.status(undefined)
    }
    const ran = await next({ ...e, command: TIMING_HOLD + e.command })
    return waited && ran.deny === undefined ? { ...ran, context: [...(ran.context ?? []), `hitl-guards: held ${waited / 1000} s for cores to free up, then ran it.`] } : ran
  })

  // A reload starts the module over: clear any status line the one before it left.
  // A teammate's pane also takes a low CPU weight, so its jobs give way to the desktop: nice only ranks
  // processes within one scope. --runtime keeps it off disk, and it goes with the pane.
  on('session.start', async ($, e, next) => {
    try { $.ui.status(undefined) } catch { /* fail open */ }
    try {
      // A child reads its own cgroup, which is the session's: the engine refuses a read of /proc/self.
      const scope = (await inRepo($)) ? paneScope((await $.process.run(['cat', '/proc/self/cgroup'], { timeoutMs: 10000 })).stdout) : null
      if (scope) await $.process.run(['systemctl', '--user', 'set-property', '--runtime', scope, `CPUWeight=${PANE_CPU_WEIGHT}`], { timeoutMs: 10000 })
    } catch { /* fail open */ }
    return next(e)
  })

  // Session trailers in a commit message or PR text: the commit-msg hook refuses them after the gate.
  // Local paths in PR text become repo-relative. After a non-draft `gh pr create`, auto-merge is checked.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!(await inRepo($))) return next(e)
    let command = e.command
    try { command = stripTrailers(command) } catch { /* fail open */ }
    try {
      if (/\bgh\s+pr\b/.test(command)) {
        const cwd = await dirFor($, null)
        const top = (await git($, cwd, 'rev-parse', '--show-toplevel')).stdout.trim()
        const wt = (await git($, cwd, 'worktree', 'list', '--porcelain')).stdout.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9).trim())
        command = repoRelative(command, [top || null, ...wt])
      }
    } catch { /* fail open */ }
    const ran = await next(command === e.command ? e : { ...e, command })
    try {
      const pr = ran.deny === undefined && !ran.isError ? createdPr(command, ran.text ?? '') : undefined
      const note = pr === undefined ? undefined : await ensureAutoMerge($, pr)
      if (note) return { ...ran, context: [...(ran.context ?? []), note] }
    } catch { /* fail open */ }
    return ran
  })

  // Rewrites of tracked files from the shell: lane-guard only sees Edit and Write, so answer up front
  // with the tool to use and the lane that owns the file.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!(await inRepo($))) return next(e)
    try {
      const writes = shellWrites(e.command)
      if (writes.length) {
        const tracked = await trackedWrites($, writes)
        if (tracked.length) {
          const lines = tracked.map((t) => `${t.rel} (written by ${t.how}): ${t.owners.length ? `its owner lane is ${t.owners.join(' and ')}` : 'no lane lists it'}`)
          return { deny: `hitl-guards: change tracked files with the Edit or Write tool, which lane-guard checks, not from the shell.\n${lines.join('\n')}\nRead the file, then Edit it. For a file outside your lane, ask its owner first. Scratch output goes outside the repo.` }
        }
      }
    } catch { /* fail open */ }
    return next(e)
  })

  // A branch switch under a watcher: wait-for.sh merges main into whatever branch the worktree has
  // checked out, and a job.sh job reads the files the switch replaces.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!(await inRepo($))) return next(e)
    try {
      const sw = branchSwitch(e.command)
      if (sw) {
        const cwd = await dirFor($, sw.dir)
        const isRef = !sw.maybeRef || (await git($, cwd, 'rev-parse', '--verify', '--quiet', `${sw.maybeRef}^{commit}`)).exitCode === 0
        const watching = isRef ? await watchersOf($, cwd) : []
        if (watching.length) return { deny: `hitl-guards: this worktree has work armed on its current branch:\n${watching.join('\n')}\nSwitching branches under it hands it the wrong files. Work on the other branch in its own worktree (git worktree add <dir> <branch>), or wait for it to end (job.sh stop <name> ends a job).` }
      }
    } catch { /* fail open */ }
    return next(e)
  })

  // A background command's notification carries only its status; add its exit code and last lines,
  // and flag a check that exited 0 without printing a result row.
  on('session.append', async ($, e, next) => {
    if (!(await inRepo($))) return next(e)
    try {
      if (e.origin.kind !== 'task-notification') return next(e)
      const blocks = typeof e.message.content === 'string' ? [{ type: 'text' as const, text: e.message.content }] : e.message.content ?? []
      const text = blocks.map((b: { type: string; text?: string }) => (b.type === 'text' ? b.text ?? '' : '')).join('\n')
      const n = parseNotice(text)
      if (!n || !n.command) return next(e)
      const tail = (await $.process.run(['tail', '-n', '12', n.outputFile], { timeoutMs: 5000 })).stdout
      return next({ ...e, message: { ...e.message, content: [...blocks, { type: 'text' as const, text: noticeNote(n, tail) }] } })
    } catch {
      return next(e)
    }
  })
}
