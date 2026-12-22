import { describe, it, expect } from 'vitest';
import { register } from '../../scripts/tools/mods/hitl-guards/hooks/register.ts';

// The mod's Bash hooks against a fake engine: a session in /w, `$.process.run` answered by `answer`, the load
// read from a list (each entry the busy cores of 32 for one look), `$.clock.sleep` counted instead of waited,
// its long sleeps only. `bash(command)` runs the Bash chain the way the
// engine does and returns what the last hook answers; `ran` is the commands the chain let through.
// The session sits in `cwd`; unless `answer` says otherwise git's top level is `top` (none: not a repo), which
// has lanes.txt unless `lanes` is false.
function engine({ loads = [10], answer = () => undefined, cwd = '/w', top = '/w', lanes = true } = {}) {
  const hooks = [];
  register((event, matcher, hook) => hooks.push({ event, matcher: hook ? matcher : undefined, hook: hook ?? matcher }));
  const ran = [], statuses = [], calls = [];
  let sleeps = 0, reads = 0, busy = 0, idle = 0, looks = 0;
  // Each pair of reads is one look: the second adds 100 ticks with `loads[look]` of 32 cores busy.
  const stat = () => {
    if (!loads.length) return '';
    if (reads++ % 2) { const b = loads[Math.min(looks++, loads.length - 1)]; busy += b * 100; idle += (32 - b) * 100; }
    return `cpu  ${busy} 0 0 ${idle} 0 0 0 0 0 0\n${Array.from({ length: 32 }, (_, i) => `cpu${i} 0`).join('\n')}\n`;
  };
  const $ = {
    session: { cwd: async () => cwd },
    env: { get: async () => '/home/u' },
    ui: { status: (s) => statuses.push(s) },
    clock: { sleep: async (ms) => { if (ms > 2000) sleeps++; } },
    fs: {
      read: async (path) => {
        if (path === '/proc/stat') return stat();
        if (path.endsWith('/scripts/hooks/claude/lanes.txt') && lanes) return 'tools    scripts/tools/\n';
        throw new Error('no such file');
      },
      stat: async () => { throw new Error('no such file'); },
      list: async () => { throw new Error('no such dir'); },
    },
    process: {
      run: async (argv) => {
        calls.push(argv.join(' '));
        const topOf = argv.join(' ') === 'git rev-parse --show-toplevel' ? (top ? { stdout: `${top}\n` } : { exitCode: 128, stderr: 'fatal: not a git repository' }) : undefined;
        const r = answer(argv) ?? topOf ?? { exitCode: 1, stdout: '', stderr: '' };
        return { exitCode: 0, stdout: '', stderr: '', ...r };
      },
    },
  };
  const bashHooks = hooks.filter((h) => h.event === 'tool.call' && h.matcher?.tool === 'Bash');
  const bash = (command, output = 'ok', extra = {}) => {
    const chain = (i, e) => (i === bashHooks.length ? Promise.resolve({ text: output, _command: e.command }) : bashHooks[i].hook($, e, Object.assign((x) => chain(i + 1, x ?? e), { signal: undefined })));
    return chain(0, { tool: 'Bash', command, ...extra }).then((r) => { ran.push(r._command ?? null); return r; });
  };
  return { bash, ran, statuses, calls, get sleeps() { return sleeps; } };
}

const CREATED = 'https://github.com/me/repo/pull/77\n';
const view = (info) => (argv) => (argv[1] === 'pr' && argv[2] === 'view' ? { stdout: JSON.stringify(info) } : argv[1] === 'pr' && argv[2] === 'merge' ? { exitCode: 0 } : argv[0] === 'git' ? { stdout: '/w\n' } : undefined);

describe('holding a render for the load', () => {
  it('waits while three quarters of the cores are busy, then runs the render and says how long it held', async () => {
    const t = engine({ loads: [31, 24, 12] });
    const r = await t.bash('node blender/checks/golden.mjs');
    expect(t.sleeps).toBe(2);
    expect(r.text).toBe('ok');
    expect(r.context.join('\n')).toContain('held 30 s');
    expect(t.statuses.at(-1)).toBeUndefined();
  });

  it('runs after ten minutes on a machine that stays busy, but refuses a bench', async () => {
    const t = engine({ loads: [32] });
    const r = await t.bash('npm run capture -- --only x');
    expect(r.text).toBe('ok');
    expect(r.context.join('\n')).toContain('held 600 s for cores to free up, with 32 of 32 cores still busy, then ran it.');
    expect(t.sleeps).toBe(40);
    const bench = engine({ loads: [32] });
    expect((await bench.bash('node scripts/perf/bench.js')).deny).toMatch(/still busy after 10 min, so this timing run did not start/);
  });

  it('refuses a hand-written wait on the load average', async () => {
    const t = engine();
    expect((await t.bash('while [ $(cut -d. -f1 /proc/loadavg) -gt 40 ]; do sleep 30; done; npm test')).deny).toMatch(/wait-quiet\.sh/);
  });

  it('does not hold a command that only mentions a render, or any command below the limit', async () => {
    const heavy = engine({ loads: [32] });
    expect((await heavy.bash('grep -n capture scripts/capture.js')).text).toBe('ok');
    expect(heavy.sleeps).toBe(0);
    const calm = engine({ loads: [3] });
    expect((await calm.bash('node blender/checks/stage.mjs')).context).toBeUndefined();
    expect(calm.sleeps).toBe(0);
  });

  it('does not hold the turn for a background render: the wait moves into the shell', async () => {
    const t = engine({ loads: [32] });
    const r = await t.bash('node blender/checks/stage.mjs', 'ok', { run_in_background: true });
    expect(t.sleeps).toBe(0);
    expect(r._command).toBe('bash "$(git rev-parse --show-toplevel)/scripts/tools/wait-quiet.sh"; node blender/checks/stage.mjs');
    expect((await t.bash('node scripts/perf/bench.js', 'ok', { run_in_background: true }))._command).toContain('wait-quiet.sh" --timing; ');
    const plain = engine({ loads: [32] });
    expect((await plain.bash('git status', 'ok', { run_in_background: true }))._command).toBe('git status');
  });

  it('runs the render when the load cannot be read', async () => {
    // An empty list makes the fake's read of /proc/stat return nothing to parse.
    const t = engine({ loads: [] });
    expect((await t.bash('node blender/checks/stage.mjs')).text).toBe('ok');
    expect(t.sleeps).toBe(0);
  });
});

describe('auto-merge after gh pr create', () => {
  it('turns it on when the PR has none and is neither a draft nor held', async () => {
    const t = engine({ answer: view({ isDraft: false, autoMergeRequest: null, labels: [] }) });
    const r = await t.bash('gh pr create --title t --body b', CREATED);
    expect(t.calls).toContain('gh pr merge https://github.com/me/repo/pull/77 --auto --merge');
    expect(r.context.join('\n')).toContain('auto-merge was off on https://github.com/me/repo/pull/77; turned it on');
  });

  it('acts on the URL the create printed, so a create in another repo is read there', async () => {
    const t = engine({ answer: view({ isDraft: false, autoMergeRequest: null, labels: [] }) });
    await t.bash('cd ../site && gh pr create --title t --body b', 'https://github.com/me/site/pull/12\n');
    expect(t.calls).toContain('gh pr view https://github.com/me/site/pull/12 --json isDraft,autoMergeRequest,labels');
  });

  it('leaves a PR that has it, a draft, and one labelled awaiting-user or codex alone', async () => {
    for (const info of [{ isDraft: false, autoMergeRequest: { enabledAt: 'x' }, labels: [] }, { isDraft: true, autoMergeRequest: null, labels: [] }, { isDraft: false, autoMergeRequest: null, labels: [{ name: 'awaiting-user' }] }, { isDraft: false, autoMergeRequest: null, labels: [{ name: 'codex' }] }]) {
      const t = engine({ answer: view(info) });
      const r = await t.bash('gh pr create --title t --body b', CREATED);
      expect(t.calls.some((c) => c.includes('pr merge')), JSON.stringify(info)).toBe(false);
      expect(r.context).toBeUndefined();
    }
  });

  it('asks about nothing for --draft, for another command, or when the create printed no PR', async () => {
    for (const [command, output] of [['gh pr create --draft --title t', CREATED], ['gh pr view 77', CREATED], ['gh pr create --title t', 'error: nothing to compare']]) {
      const t = engine({ answer: view({ isDraft: false, autoMergeRequest: null, labels: [] }) });
      await t.bash(command, output);
      expect(t.calls.some((c) => c.includes('pr view') || c.includes('pr merge')), command).toBe(false);
    }
  });

  it('says so when turning it on fails, and does not break the create', async () => {
    const t = engine({ answer: (argv) => (argv[2] === 'merge' ? { exitCode: 1, stderr: 'not allowed' } : view({ isDraft: false, autoMergeRequest: null, labels: [] })(argv)) });
    const r = await t.bash('gh pr create --title t --body b', CREATED);
    expect(r.text).toBe(CREATED);
    expect(r.context.join('\n')).toContain('turning it on failed: not allowed');
  });
});

describe('local paths in gh pr text', () => {
  it('reach the command as repo-relative paths', async () => {
    const t = engine({ answer: (argv) => (argv.join(' ') === 'git rev-parse --show-toplevel' ? { stdout: '/home/u/src/gamedev-tools2\n' } : argv.join(' ') === 'git worktree list --porcelain' ? { stdout: 'worktree /home/u/src/gamedev\nHEAD x\n\nworktree /home/u/src/gamedev-art\n' } : undefined) });
    const r = await t.bash('gh pr comment 5 --body "see /home/u/src/gamedev-tools2/docs/toolkit/x.md and /home/u/src/gamedev-art/a.js and /home/u/src/other/b.js"');
    expect(r._command).toBe('gh pr comment 5 --body "see docs/toolkit/x.md and a.js and /home/u/src/other/b.js"');
  });
});

describe('only in a checkout of this repo', () => {
  const RENDER = 'node blender/checks/golden.mjs';
  const TRAILER = 'git commit -m "x\n\nClaude-Session: https://claude.ai/code/session_01ABC"';
  const HOT = [32];
  it('passes every call on untouched in a session outside any git repo, and in another git repo', async () => {
    for (const where of [{ cwd: '/home/u', top: null }, { cwd: '/home/u/src/other', top: '/home/u/src/other', lanes: false }]) {
      const t = engine({ ...where, loads: HOT });
      const render = await t.bash(RENDER);
      expect(render.deny, where.cwd).toBeUndefined();
      expect(t.sleeps, where.cwd).toBe(0);
      await t.bash(TRAILER);
      expect(t.ran, where.cwd).toEqual([RENDER, TRAILER]);
    }
  });
  it('acts in a lane worktree, found by its own top level', async () => {
    const t = engine({ cwd: '/home/u/src/gamedev-art/src', top: '/home/u/src/gamedev-art', loads: HOT });
    expect((await t.bash(RENDER)).context.join('\n')).toContain('cores still busy');
    await t.bash(TRAILER);
    expect(t.ran.at(-1)).toBe('git commit -m "x\n\n"');
  });
});
