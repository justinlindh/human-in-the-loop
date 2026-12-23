// The fresh player's launcher (scripts/tools/fresh-player.mjs): what it starts, and what it refuses.
import { describe, expect, it, afterAll } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { addTokens, againPrompt, busyReason, contextOf, firstPrompt,isolationProblems, KINDS, playerArgs, playerEnv, PROMPT, SYSTEM,sessionTokens, tokenLine, withoutPictures } from '../../scripts/tools/fresh-player.mjs';
import { FROM } from '../../scripts/tools/fresh-words.mjs';
import { actionGaps, limits,openQuestions, serveDir, toolList }from '../../scripts/tools/fresh-game.mjs';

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

  it('comes back with its diary and the same words', () => {
    const p = againPrompt('first', 'http://x/', '- Wk 3: hired Ada ([picture](shots/1-001.jpg))\n');
    expect(p.startsWith(firstPrompt('first', 'http://x/'))).toBe(true);
    expect(p).toContain('- Wk 3: hired Ada');
    expect(p).not.toContain('shots/');
    const long = againPrompt('first', 'http://x/', `first ${'a'.repeat(30000)} last`);
    expect(long.length).toBeLessThan(26000);
    expect(long).toContain('first ');
    expect(long.endsWith(' last')).toBe(true);
  });

  it('is told to put its diary down, and then can only write it', () => {
    const at = (o) => limits({ elapsedMin: 1, minutes: 45, putDown: false, since: 0, ...o });
    expect(at({})).toEqual({});
    expect(at({ putDown: true }).say).toContain('diary');
    expect(at({ putDown: true, since: 4 }).refuse).toContain('diary');
  });

  it('knows which words are from the people running the sitting', () => {
    expect(SYSTEM).toContain(FROM);
    const at = (o) => limits({ elapsedMin: 1, minutes: 45, putDown: false, since: 0, ...o });
    for (const l of [at({ putDown: true }), at({ putDown: true, since: 4 }), at({ elapsedMin: 45 }), at({ elapsedMin: 47 })]) {
      expect((l.say ?? l.refuse).startsWith(FROM)).toBe(true);
    }
  });

  it('has the question recorded by name', () => {
    expect(openQuestions({ pendingDecision: { eventId: 'printer_jam' }, asks: [{ id: 'ask1', kind: 'mail', ref: { eventId: 'vc_offer' } }, { id: 'ask2', kind: 'prompt', ref: { promptTemplate: 'coffee' } }, { id: 'ask3', kind: 'x' }] }))
      .toEqual({ question: 'printer_jam', asks: ['vc_offer', 'coffee', 'x'] });
    expect(openQuestions({})).toEqual({ question: null, asks: [] });
  });

  it('is told when time is up, and soon after can do nothing else', () => {
    const at = (elapsedMin) => limits({ elapsedMin, minutes: 45, putDown: false, since: 0 });
    expect(at(45).say).toContain('45 minutes are up');
    expect(at(47).refuse).toContain('over');
  });

  it('can only look and act', () => {
    const names = (touch) => toolList(touch).map((t) => t.name);
    expect(names(false)).toEqual(['look', 'click', 'scroll', 'type', 'key', 'wait', 'find', 'note']);
    expect(names(true)).toContain('tap');
    expect(names(true)).not.toContain('click');
  });
});

describe('what a session used', () => {
  const usage = { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 5 };
  const said = (id) => ({ type: 'assistant', message: { id, usage, content: [] } });

  it('is its own total, or the sum of its messages when it was stopped', () => {
    const result = { type: 'result', total_cost_usd: 0.5, modelUsage: { a: { inputTokens: 1, cacheCreationInputTokens: 2, cacheReadInputTokens: 3, outputTokens: 4 } } };
    expect(sessionTokens([said('1'), result])).toEqual({ input: 1, cacheWrite: 2, cacheRead: 3, output: 4, usd: 0.5 });
    expect(sessionTokens([said('1'), said('1'), said('2')])).toEqual({ input: 4, cacheWrite: 200, cacheRead: 2000, output: 10, usd: 0 });
    expect(contextOf(said('1'))).toBe(1102);
    expect(contextOf(result)).toBe(0);
    expect(tokenLine(addTokens(sessionTokens([said('1')]), undefined))).toContain('1k in');
  });

  it('is kept without the pictures', () => {
    const kept = withoutPictures({ content: [{ type: 'image', source: { data: 'x'.repeat(5000) } }, { type: 'text', text: 'y'.repeat(600) }] });
    expect(kept.length).toBeLessThan(800);
    expect(kept).toContain('y'.repeat(600));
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
    const at = (running, sitting = 1) => ({ action: 'click', running, sitting });
    expect(actionGaps([at(0), at(2), at(16), at(0, 2), at(3, 2)])).toEqual({ actions: 5, median: 3, p90: 14, max: 14, over10s: 1 });
    expect(actionGaps([])).toMatchObject({ actions: 0, max: 0 });
  });

  it('leaves out what the player spent waiting, and the change of session', () => {
    const at = (running) => ({ action: 'click', running, sitting: 1 });
    expect(actionGaps([at(0), { action: 'wait', waited: 30 }, { action: 'wait', waited: 10 }, at(42)])).toMatchObject({ actions: 2, max: 2, over10s: 0 });
    expect(actionGaps([at(0), { action: 'session' }, at(40)])).toMatchObject({ actions: 2, max: 0 });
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

// The command with a stand-in for Claude that leaves a mark when it is started, and no CI.
const players = join(tmp, 'players');
const started = join(tmp, 'started');
const standIn = join(tmp, 'claude.mjs');
writeFileSync(standIn, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(started)}, process.argv.slice(2).join(' '));
console.log(JSON.stringify({ type: 'system', subtype: 'init', tools: [], mcp_servers: [{ name: 'game' }] }));
console.log(JSON.stringify({ type: 'result', result: 'It was fine.' }));
`, { mode: 0o755 });
const { CI, ...shell } = process.env;
const runWith = (env, ...args) => spawnSync('node', ['scripts/tools/fresh-player.mjs', ...args],
  { encoding: 'utf8', env: { ...shell, HITL_PLAYERS: players, HITL_PLAYER_CLAUDE: standIn, ...env } });
const run = (...args) => runWith({}, ...args);

describe('who may start a player', () => {
  mkdirSync(join(players, 'b'), { recursive: true });
  writeFileSync(join(players, 'b/player.json'), JSON.stringify({ name: 'b', kind: 'first', release: 'v1', model: 'sonnet', session: 'id', sittings: [] }));
  const sit = ['sit', 'a', '--kind', 'first', '--release', 'v1'];
  const ask = ['ask', 'b', 'Was it fun?'];

  it('prints the estimate, then refuses without the owner\'s yes', () => {
    const r = run(...sit, '--minutes', '45');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('estimate for 45 minutes: about 21.15M tokens in');
    expect(r.stdout).toContain('$8.93');
    expect(r.stderr).toContain('--approved');
    expect(run(...ask).status).toBe(1);
    expect(run(...ask, '--approved', '  ').status).toBe(1);
    expect(existsSync(started)).toBe(false);
  });

  it('refuses in CI, yes or not', () => {
    for (const args of [sit, ask]) {
      const r = runWith({ CI: 'true' }, ...args, '--approved', 'owner: yes');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('CI');
    }
    expect(existsSync(started)).toBe(false);
  });

  it('keeps the yes in the player\'s folder', () => {
    const r = run(...ask, '--approved', 'owner: yes, this round');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('It was fine.');
    expect(readFileSync(started, 'utf8')).toContain('--model sonnet');
    expect(JSON.parse(readFileSync(join(players, 'b/approvals.jsonl'), 'utf8'))).toMatchObject({ command: 'ask', approved: 'owner: yes, this round' });
  });
});

describe('usage', () => {
  // The report is made with the game's file, which the running command has to be able to load.
  it('reports on a saved player', () => {
    mkdirSync(join(players, 'r'), { recursive: true });
    writeFileSync(join(players, 'r/player.json'), JSON.stringify({ name: 'r', kind: 'first', release: 'v1', sittings: [] }));
    const r = run('report', 'r');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('release v1');
  });

  it('exits 2 on bad arguments', () => {
    for (const args of [[], ['sit', 'a'], ['sit', '../a', '--kind', 'first', '--release', 'v1'], ['sit', 'a', '--kind', 'first', '--release', 'v1', '--minutes', '900'], ['report', 'nobody']]) {
      expect(run(...args).status, args.join(' ')).toBe(2);
    }
  });
});
