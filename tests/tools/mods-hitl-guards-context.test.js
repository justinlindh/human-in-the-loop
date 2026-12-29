import { describe, it, expect } from 'vitest';
import { armAfterReload, registerContext } from '../../scripts/tools/mods/hitl-guards/hooks/context.ts';

// The mod's context hooks against a fake engine: a teammate "sim" with `tokens` of context, timers held
// until `fire()`, and `calls` the commands run on the host.
function engine({ tokens = 200_000, name = 'sim', gates = 0, draft = '', paused = false, inRepo = true, skip = false } = {}) {
  const hooks = {};
  registerContext((event, hook) => { hooks[event] = hook; });
  // Whether a directory is this repo is remembered per directory, so each answer has its own.
  const cwd = inRepo ? '/w' : '/other';
  const calls = [], compacts = [], timers = [];
  let clock = Date.UTC(2026, 0, 1);
  const $ = {
    env: { get: async (n) => (n === 'HOME' ? '/home/u' : undefined) },
    session: {
      cwd: async () => cwd, id: async () => 'sid', info: async () => ({ transcriptPath: '/t/sid.jsonl' }),
      usage: async () => ({ context: { tokens } }),
      compact: async (a) => { compacts.push(a); return { skip }; },
    },
    fs: {
      read: async (p) => { if (p === '/w/scripts/hooks/claude/lanes.txt') return ''; throw new Error('no such file'); },
      stat: async (p) => { if (p.endsWith('compact-paused') && !paused) throw new Error('none'); return { mtimeMs: clock - 60_000 }; },
    },
    prompt: { read: async () => ({ text: draft, cursor: 0 }) },
    clock: {
      now: async () => clock,
      after: (ms, fn) => { const t = { ms, fn, live: true }; timers.push(t); return { cancel: () => { t.live = false; } }; },
    },
    process: {
      hookEnv: async () => ({ CLAUDE_PLUGIN_ROOT: '/repo/scripts/tools/mods/hitl-guards' }),
      run: async (argv, init) => {
        if (argv.join(' ') === 'git rev-parse --show-toplevel') return { exitCode: 0, stdout: `${cwd}\n` };
        calls.push({ argv, init });
        if (argv[2]?.includes('--agent-name')) return { exitCode: 0, stdout: name ? `${name}\n` : '' };
        if (argv[1]?.endsWith('context-nudge.sh')) return { exitCode: 0, stdout: 'write your handoff\n' };
        if (argv[1]?.endsWith('hitl-autocompact.sh')) return { exitCode: gates, stdout: '' };
        return { exitCode: 0, stdout: '' };
      },
    },
  };
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return {
    calls, compacts, timers,
    tool: (result = { text: 'ok' }, e = {}) => hooks['tool.call']($, e, async () => result),
    turnEnd: (e = {}) => hooks['turn.complete']($, e, async () => ({})),
    turnStart: (e = {}) => hooks['turn.start']($, e, async () => ({})),
    start: () => armAfterReload($),
    live: () => timers.filter((t) => t.live),
    fire: async () => { const t = timers.filter((x) => x.live).at(-1); t.live = false; t.fn(); await settle(); },
    ran: (part) => calls.filter((c) => c.argv.join(' ').includes(part)),
  };
}

describe('the handoff reminder after a tool call', () => {
  it('adds what the reminder script says, run from the mod checkout with this session', async () => {
    const m = engine();
    expect((await m.tool()).context).toEqual(['write your handoff']);
    const run = m.ran('context-nudge.sh')[0];
    expect(run.argv[1]).toBe('/repo/scripts/tools/mods/hitl-guards/../../../hooks/claude/context-nudge.sh');
    expect(JSON.parse(run.init.stdin)).toEqual({ session_id: 'sid', transcript_path: '/t/sid.jsonl' });
  });
  it('runs nothing below the threshold, in a subagent, on a refused call or outside the repo', async () => {
    for (const [opts, result, e] of [[{ tokens: 90_000 }, undefined, {}], [{}, undefined, { agentId: 'a' }], [{}, { deny: 'no' }, {}], [{ inRepo: false }, undefined, {}]]) {
      const m = engine(opts);
      expect((await m.tool(result, e)).context).toBeUndefined();
      expect(m.calls).toEqual([]);
    }
  });
});

describe('compacting an idle teammate', () => {
  it('arms 45 minutes at the end of a turn and compacts after the gates pass', async () => {
    const m = engine({ tokens: 150_000 });
    await m.turnEnd();
    expect(m.live().map((t) => t.ms)).toEqual([45 * 60_000]);
    await m.fire();
    expect(m.ran('hitl-autocompact.sh')[0].argv.slice(2)).toEqual(['--recheck', '2026-01-01T00:00:00.000Z', 'sim']);
    expect(m.compacts).toHaveLength(1);
    expect(m.compacts[0].instructions).toContain('background job');
    expect(m.ran('idle-compact.log')).toHaveLength(1);
    expect(m.live()).toEqual([]);
  });
  it('is disarmed by a new turn, and a subagent turn changes nothing', async () => {
    const m = engine();
    await m.turnEnd({ agentId: 'a' });
    expect(m.live()).toEqual([]);
    await m.turnEnd();
    await m.turnStart({ agentId: 'a' });
    expect(m.live()).toHaveLength(1);
    await m.turnStart();
    expect(m.live()).toEqual([]);
  });
  it('looks again in five minutes while held: a gate, typed text, the pause file or a veto', async () => {
    for (const opts of [{ gates: 3 }, { draft: 'half a sentence' }, { paused: true }, { skip: true }]) {
      const m = engine(opts);
      await m.turnEnd();
      await m.fire();
      expect(m.compacts).toHaveLength(opts.skip ? 1 : 0);
      expect(m.live().map((t) => t.ms)).toEqual([5 * 60_000]);
    }
  });
  it('leaves the lead, a session of no team and a small context alone', async () => {
    for (const opts of [{ name: 'team-lead' }, { name: '' }, { tokens: 100_000 }]) {
      const m = engine(opts);
      await m.turnEnd();
      await m.fire();
      expect(m.compacts).toEqual([]);
      expect(m.live()).toEqual([]);
    }
  });
  it('arms what is left of the idle time after a reload', async () => {
    const m = engine();
    await m.start();
    expect(m.live().map((t) => t.ms)).toEqual([44 * 60_000]);
  });
});
