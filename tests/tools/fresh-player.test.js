// The fresh player's launcher (scripts/tools/fresh-player.mjs): what it starts, and what it refuses.
import { describe, expect, it, afterAll } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';
import { addTokens, againPrompt, busyReason, contextOf, estimateLine, firstPrompt, holdTable, isolationProblems, KINDS, main, playerArgs, playerEnv, playSessions, PROMPT, reviewPrompt, SYSTEM, sessionTokens, tokenLine, withoutPictures } from '../../scripts/tools/fresh-player.mjs';
import { FROM } from '../../scripts/tools/fresh-words.mjs';
import { actionGaps, endingSeen, limits,openQuestions, serveDir, toolList }from '../../scripts/tools/fresh-game.mjs';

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

describe('the critic', () => {
  it('is sent its own prompt, word for word, with the link where the prompt puts it', () => {
    const file = readFileSync('scripts/tools/fresh-critic-prompt.md', 'utf8').trim();
    expect(file).toContain('Here is the link.');
    const p = firstPrompt('critic', 'http://x/');
    expect(p.replace('\n\nhttp://x/', '')).toBe(file);
    expect(p).toContain('Here is the link.\n\nhttp://x/');
    expect(p).not.toContain(PROMPT);
  });

  it('keeps far more of its diary, and reviews from all of it', () => {
    const diary = `first ${'a'.repeat(60000)} middle ${'b'.repeat(60000)} last`;
    expect(againPrompt('critic', 'http://x/', diary.slice(0, 70000))).toContain(diary.slice(0, 70000));
    expect(againPrompt('critic', 'http://x/', diary)).not.toContain(' middle ');
    expect(reviewPrompt('critic', 'http://x/', diary).endsWith(diary)).toBe(true);
  });

  // A game and its sessions, played out: each entry is one session's result and what it left behind.
  const play = async (kind, sessions, { returning = false, over: says } = {}) => {
    const log = { prompts: [], closed: false, pickedUp: 0 };
    let n = 0, actions = 0, up = false, over = false;
    const game = {
      url: 'http://x/', timeUp: () => up, over: says ?? (async () => over),
      pickUp: async () => { log.pickedUp++; }, close: async () => { log.closed = true; },
    };
    const out = await playSessions({
      kind, returning, game, diary: () => `- entry ${n}`, actions: () => actions,
      turn: async (prompt, { review }) => {
        log.prompts.push(review ? 'review' : prompt.includes('You have been playing') ? 'again' : 'first');
        const s = sessions[n++] ?? {};
        actions += s.acts ?? 0;
        up ||= !!s.up;
        over ||= !!s.over;
        return { code: 0, putDown: false, report: `report ${n}`, ...s };
      },
    });
    return { ...out, ...log };
  };

  it('plays one whole game across sessions, then writes the review with the game shut', async () => {
    const r = await play('critic', [{ acts: 5, putDown: true }, { acts: 3 }, { acts: 2, over: true }]);
    expect(r.prompts).toEqual(['first', 'again', 'again', 'review']);
    expect(r).toMatchObject({ report: 'report 4', failed: null, closed: true, pickedUp: 2 });
  });

  it('remembers the ending once the end screen is left, and reviews at the next stop', async () => {
    // The game says over once and then, after "New Game" or "Keep playing", not over.
    const ending = endingSeen();
    const looks = [true, false, false];
    const r = await play('critic', [{ acts: 2 }, { acts: 2 }], { over: async () => ending({ over: looks.shift() }) });
    expect(r.prompts).toEqual(['first', 'review']);
    expect(endingSeen([{ over: false }, { over: true }, { over: false }])()).toBe(true);
    expect(endingSeen([{ over: false }])()).toBe(false);
  });

  it('stops at its time, or when a session does nothing, and still reviews', async () => {
    expect((await play('critic', [{ acts: 5, up: true }])).prompts).toEqual(['first', 'review']);
    expect((await play('critic', [{ acts: 0 }])).prompts).toEqual(['first', 'review']);
    expect((await play('critic', [{ timedOut: true }])).prompts).toEqual(['first', 'review']);
  });

  it('writes no review after a failed session, and says when the review itself fails', async () => {
    expect(await play('critic', [{ code: 1 }])).toMatchObject({ prompts: ['first'], failed: 'claude exited 1', ended: 'failed' });
    const r = await play('critic', [{ acts: 1, up: true }, { code: 1 }]);
    expect(r.report).toBeNull();
    expect(r.failed).toContain('no review');
  });

  it('leaves the other players as they were', async () => {
    expect((await play('first', [{ acts: 5 }])).prompts).toEqual(['first']);
    const r = await play('first', [{ putDown: true }, { acts: 1 }], { returning: true });
    expect(r).toMatchObject({ prompts: ['again', 'again'], report: 'report 2', closed: false });
  });

  it('gets no price for a model whose price is not known', () => {
    expect(estimateLine(240, 'opus', 100000)).toContain('list price for a opus player is not known');
    expect(estimateLine(240, 'opus', 100000)).not.toContain('$');
    expect(estimateLine(45)).toContain('$8.93');
    expect(estimateLine(240, 'sonnet', 80000, true)).toContain('$19.36');
  });
});

describe('the table', () => {
  it('seats a wall-clock player alone and human-time players two at most', async () => {
    const dir = makeTemp('fresh-table-');
    const alone = await holdTable(dir, false);
    expect(alone).toBeTruthy();
    expect(await holdTable(dir, true)).toBeNull();
    expect(await holdTable(dir, false)).toBeNull();
    alone();
    await expect.poll(async () => {
      const first = await holdTable(dir, true);
      if (!first) return false;
      const second = await holdTable(dir, true);
      const third = await holdTable(dir, true);
      const wall = await holdTable(dir, false);
      for (const release of [first, second, third, wall]) release?.();
      return !!second && !third && !wall;
    }).toBe(true);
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

  it('is nothing on an idle machine', () => {
    writeFileSync(join(dir, 'timing.lock'), '');
    expect(busyReason({ dir, proc })).toBeNull();
  });

  it('is a held quiet window or a timed command', async () => {
    writeFileSync(join(dir, 'quiet.request'), '41 bench\n');
    expect(busyReason({ dir, proc })).toContain('quiet window');
    writeFileSync(join(dir, 'quiet.request'), '999999 gone\n');
    const holder = spawn('flock', ['-s', join(dir, 'timing.lock'), 'sh', '-c', 'echo held; read _'], { stdio: ['pipe', 'pipe', 'ignore'] });
    await new Promise((ok) => holder.stdout.once('data', ok));
    expect(busyReason({ dir, proc })).toContain('frame-time');
    await new Promise((ok) => { holder.once('exit', ok); holder.stdin.end(); });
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

  it('gives only the critic four hours', () => {
    const critic = run('sit', 'c', '--kind', 'critic', '--release', 'v1', '--minutes', '240', '--model', 'opus');
    expect(critic.status).toBe(1);
    expect(critic.stdout).toContain('estimate for 240 minutes');
    expect(critic.stdout).toContain('opus player is not known');
    expect(run('sit', 'c', '--kind', 'critic', '--release', 'v1', '--minutes', '241').status).toBe(2);
    expect(run(...sit, '--minutes', '121').status).toBe(2);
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

// The command's own code from end to end, with a fake game and the stand-in in place of Claude.
describe('a critic\'s sitting', () => {
  it('records the sessions, keeps the review as the report and asks it for nothing with the game open', async () => {
    const dir = join(tmp, 'whole');
    const said = join(tmp, 'said.jsonl');
    const critic = join(tmp, 'critic.mjs');
    writeFileSync(critic, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const url = JSON.parse(readFileSync(process.argv[process.argv.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.game.url;
appendFileSync(${JSON.stringify(said)}, JSON.stringify({ url, prompt: readFileSync(0, 'utf8') }) + '\\n');
console.log(JSON.stringify({ type: 'system', subtype: 'init', tools: [], mcp_servers: [{ name: 'game' }] }));
console.log(JSON.stringify({ type: 'assistant', message: { id: 'm', content: [] } }));
console.log(JSON.stringify({ type: 'result', result: url.endsWith(':9/') ? 'My review.' : 'Stopping here.' }));
`, { mode: 0o755 });
    const before = { ...process.env };
    Object.assign(process.env, { HITL_PLAYERS: dir, HITL_PLAYER_CLAUDE: critic, HITL_LOCK_DIR: tmp });
    delete process.env.CI;
    const open = async () => ({ url: 'http://game/', mcpUrl: 'http://game/mcp', timeUp: () => false, over: async () => false, putDown() {}, async pickUp() {}, async close() {} });
    try {
      const code = await main(['sit', 'k', '--kind', 'critic', '--release', 'v1', '--minutes', '240', '--approved', 'test'],
        { open, release: () => tmp, busy: () => null });
      expect(code).toBe(0);
    } finally {
      for (const name of ['HITL_PLAYERS', 'HITL_PLAYER_CLAUDE', 'HITL_LOCK_DIR', 'CI']) {
        if (name in before) process.env[name] = before[name];
        else delete process.env[name];
      }
    }
    const asked = readFileSync(said, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(asked.map((a) => a.url)).toEqual(['http://game/mcp', 'http://127.0.0.1:9/']);
    expect(asked[1].prompt).toContain('write your review');
    expect(readFileSync(join(dir, 'k/report.md'), 'utf8')).toBe('## Sitting 1\n\nMy review.\n\n');
    expect(JSON.parse(readFileSync(join(dir, 'k/player.json'), 'utf8')).sittings[0]).toMatchObject({ sessions: 2, ended: 'left', isolated: true });
  }, 60000);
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
