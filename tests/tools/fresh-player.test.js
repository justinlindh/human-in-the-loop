// The fresh player's launcher (scripts/tools/fresh-player.mjs): what it starts, and what it refuses.
import { describe, expect, it, afterAll } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { busyReason, firstPrompt, isolationProblems, KINDS, playerArgs, playerEnv, PROMPT } from '../../scripts/tools/fresh-player.mjs';
import { actionGaps, serveDir, toolList } from '../../scripts/tools/fresh-game.mjs';

const tmp = makeTemp('fresh-player-');
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('the player session', () => {
  it('has no built-in tools, settings or other servers', () => {
    const args = playerArgs({ mcpConfig: 'm.json', session: 'id', resumed: false, model: 'sonnet' });
    expect(args).toEqual(expect.arrayContaining(['--setting-sources=', '--strict-mcp-config', '--disable-slash-commands', '--session-id']));
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(playerArgs({ mcpConfig: 'm.json', session: 'id', resumed: true, model: 'sonnet' })).toContain('--resume');
  });

  it('inherits nothing of the launching session and loads no memory or instructions', () => {
    const env = playerEnv({ HOME: '/h', PATH: '/p', CLAUDE_CODE_SESSION: 'x', HITL_PR: '3', GH_TOKEN: 't' });
    expect(Object.keys(env).sort()).toEqual(['CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS', 'HOME', 'LANG', 'PATH']);
  });

  it('is given the prompt word for word, the link and its own line', () => {
    const p = firstPrompt('phone', 'http://x/');
    expect(p.startsWith(PROMPT)).toBe(true);
    expect(p).toContain('http://x/');
    expect(p.endsWith(KINDS.phone.line)).toBe(true);
  });

  it('can only look and act', () => {
    const names = (touch) => toolList(touch).map((t) => t.name);
    expect(names(false)).toEqual(['look', 'click', 'scroll', 'type', 'key', 'wait', 'find', 'note']);
    expect(names(true)).toContain('tap');
    expect(names(true)).not.toContain('click');
  });
});

describe('the isolation check', () => {
  const init = { type: 'system', subtype: 'init', tools: ['mcp__game__look'], mcp_servers: [{ name: 'game' }], skills: [], slash_commands: [], plugins: [{ name: 'cc-plugin-flag' }] };
  const uses = (name) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name }] } });

  it('passes a session with the game alone', () => {
    expect(isolationProblems([init, uses('mcp__game__look')], { forbidden: ['/repo'] })).toEqual([]);
  });

  it('names what leaked', () => {
    const bad = { ...init, tools: ['Read'], plugins: [{ name: 'merman' }], memory_paths: { auto: '/m' } };
    const text = isolationProblems([bad, uses('Read'), { type: 'user', message: '/repo/CLAUDE.md' }], { forbidden: ['/repo'] }).join('\n');
    for (const part of ['tools besides the game: Read', 'plugins: merman', 'memory: /m', 'used a tool besides the game: Read', 'names the project: /repo']) expect(text).toContain(part);
    expect(isolationProblems([])).toHaveLength(1);
  });
});

describe('what stops a sitting', () => {
  const dir = join(tmp, 'locks');
  const proc = join(tmp, 'proc');
  mkdirSync(join(dir, 'main-guard'), { recursive: true });
  mkdirSync(join(proc, '41'), { recursive: true });
  writeFileSync(join(proc, '41/cmdline'), ['bash', '-c', 'grep wait-quiet.sh --timing', ''].join('\0'));

  it('is nothing on an idle machine', () => {
    expect(busyReason({ dir, proc })).toBeNull();
  });

  it('is a held quiet window or a timing run', () => {
    writeFileSync(join(dir, 'quiet.request'), '41 bench\n');
    expect(busyReason({ dir, proc })).toContain('quiet window');
    writeFileSync(join(dir, 'quiet.request'), '999999 gone\n');
    mkdirSync(join(proc, '42'));
    writeFileSync(join(proc, '42/cmdline'), ['bash', '/r/scripts/tools/wait-quiet.sh', '--timing', ''].join('\0'));
    expect(busyReason({ dir, proc })).toContain('frame-time');
    rmSync(join(proc, '42'), { recursive: true });
  });

  it('is a release holding the guard', async () => {
    const lock = join(dir, 'main-guard/guard.lock');
    const holder = spawn('flock', [lock, 'sh', '-c', 'echo held; read _'], { stdio: ['pipe', 'pipe', 'ignore'] });
    await new Promise((ok) => holder.stdout.once('data', ok));
    expect(busyReason({ dir, proc })).toContain('release');
    holder.stdin.end();
  });
});

describe('the record', () => {
  it('measures running game between actions of one sitting', () => {
    const at = (running, sitting = 1) => ({ running, sitting });
    expect(actionGaps([at(0), at(2), at(16), at(0, 2), at(3, 2)])).toEqual({ actions: 5, median: 3, p90: 14, max: 14, over10s: 1 });
    expect(actionGaps([])).toMatchObject({ actions: 0, max: 0 });
  });

  it('serves the build and nothing above it', async () => {
    mkdirSync(join(tmp, 'site'));
    writeFileSync(join(tmp, 'site/index.html'), 'hi');
    writeFileSync(join(tmp, 'secret'), 'no');
    const server = await serveDir(join(tmp, 'site'), 0);
    const get = (path) => fetch(`http://127.0.0.1:${server.address().port}${path}`);
    expect(await (await get('/?quality=low')).text()).toBe('hi');
    for (const path of ['/..%2fsecret', '/%2e%2e/secret', '/%']) expect((await get(path)).ok).toBe(false);
    server.close();
  });
});

describe('usage', () => {
  const run = (...args) => spawnSync('node', ['scripts/tools/fresh-player.mjs', ...args], { encoding: 'utf8', env: { ...process.env, HITL_PLAYERS: join(tmp, 'players') } });

  it('exits 2 on bad arguments', () => {
    for (const args of [[], ['sit', 'a'], ['sit', '../a', '--kind', 'first', '--release', 'v1'], ['sit', 'a', '--kind', 'first', '--release', 'v1', '--minutes', '900'], ['report', 'nobody']]) {
      expect(run(...args).status, args.join(' ')).toBe(2);
    }
  });
});
