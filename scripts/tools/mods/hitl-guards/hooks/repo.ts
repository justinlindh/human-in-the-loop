import type { EngineInterface } from 'claude-code'

// The mod loads for every session on the machine; its hooks act only in a checkout of this repo (a git top
// level with scripts/hooks/claude/lanes.txt) and pass everything else straight on.
const homeOf = new Map<string, boolean>()
// The scripts/ directory of the checkout this mod was loaded from, so what runs is the mod's own version.
export async function scriptsDir($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  return `${env.CLAUDE_PLUGIN_ROOT}/../../..`
}

export async function inRepo($: EngineInterface): Promise<boolean> {
  try {
    const cwd = await $.session.cwd()
    const known = homeOf.get(cwd)
    if (known !== undefined) return known
    const top = (await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd, timeoutMs: 10000 })).stdout.trim()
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
