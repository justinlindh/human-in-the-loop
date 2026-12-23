#!/usr/bin/env node
// Starts a player who knows nothing about the project (docs/toolkit/fresh-player.md): a headless
// Claude session in an empty folder with no settings, memory, instructions or built-in tools, whose
// only tools look at and act on a fixed build of one release. The browser profile and the session
// are kept, so a later sitting is the same player coming back.
//
//   node scripts/tools/fresh-player.mjs sit <name> [--kind first|phone|manager|impatient --release <tag>]
//                                       [--minutes 45] [--model sonnet]
//   node scripts/tools/fresh-player.mjs ask <name> "<question>"
//   node scripts/tools/fresh-player.mjs report <name>
//
// Exit 0; 1 when a sitting failed, was refused, or the isolation check did; 2 on bad arguments.
// HITL_PLAYERS moves the players' folder (default ~/.cache/players), HITL_PLAYER_CLAUDE the
// claude command, HITL_LOCK_DIR where the release and measurement locks are looked for.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir, setPriority } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_HOURS = 5;
const GRACE_MIN = 15;

export const KINDS = {
  first: { screen: 'desktop', line: 'You are playing it for the first time.' },
  phone: { screen: 'phone', line: 'You are playing it for the first time, on a phone with a touch screen.' },
  manager: { screen: 'desktop', line: 'You like management games. Pick a start in the past, whichever you like, and play to win.' },
  impatient: { screen: 'desktop', line: 'You are impatient: skip every text you can, and play as fast as the game lets you.' },
};
// The wording is designer's, on issue #2249, and is sent word for word.
export const PROMPT = 'Play this game to its ending and tell us what it was like. Here is the link. Play the way you would at home: look at the screen, then click or tap. Decide from what you can see, not from the page\'s code. You can stop for a break at any time and carry on later. Keep a diary as you go. If you reach a point where you would have stopped playing, write down when and why, then carry on.';
const SYSTEM = 'You are a person who has sat down to play a game. The game is already open at the link. Your tools are your eyes and hands: they show you its screen and let you act on it, and the diary is the note tool. The game keeps running while you think.';
const BACK = 'You are back. The game is open again, as you left it. Carry on where you were.';

export const firstPrompt = (kind, url) => `${PROMPT}\n\n${url}\n\n${KINDS[kind].line}`;

// Nothing of this shell's environment reaches the player but what a program needs to run.
export function playerEnv(env = process.env) {
  const keep = ['HOME', 'PATH', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'XDG_RUNTIME_DIR', 'ANTHROPIC_API_KEY'];
  return {
    ...Object.fromEntries(keep.filter((k) => env[k]).map((k) => [k, env[k]])),
    LANG: 'C.UTF-8', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
  };
}

export function playerArgs({ mcpConfig, session, resumed, model }) {
  return ['-p', '--setting-sources=', '--strict-mcp-config', '--mcp-config', mcpConfig, '--tools', '', '--allowedTools', 'mcp__game',
    '--disable-slash-commands', '--permission-mode', 'dontAsk', '--system-prompt', SYSTEM, '--model', model,
    resumed ? '--resume' : '--session-id', session, '--output-format', 'stream-json', '--verbose'];
}

export const parseStream = (text) => text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

// Why a sitting's transcript does not show a player cut off from the project; empty when it does.
export function isolationProblems(events, { forbidden = [] } = {}) {
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  if (!init) return ['the transcript has no start record'];
  const out = [];
  const extra = (name, list) => { if (list.length) out.push(`${name}: ${list.join(', ')}`); };
  extra('tools besides the game', (init.tools ?? []).filter((t) => !t.startsWith('mcp__game__')));
  extra('other tool servers', (init.mcp_servers ?? []).map((s) => s.name).filter((n) => n !== 'game'));
  extra('skills', init.skills ?? []);
  extra('commands', init.slash_commands ?? []);
  extra('plugins', (init.plugins ?? []).map((p) => p.name).filter((n) => !n.startsWith('cc-plugin-')));
  extra('memory', Object.values(init.memory_paths ?? {}));
  const used = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message?.content ?? []).filter((c) => c.type === 'tool_use').map((c) => c.name);
  extra('used a tool besides the game', [...new Set(used.filter((n) => !n.startsWith('mcp__game__')))]);
  const all = JSON.stringify(events.filter((e) => e !== init));
  extra('the transcript names the project', forbidden.filter((f) => all.includes(f)));
  return out;
}

const playersDir = () => process.env.HITL_PLAYERS || join(homedir(), '.cache/players');
const lockDir = () => process.env.HITL_LOCK_DIR || join(homedir(), '.cache/hitl-ci');
const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);

const held = (file) => existsSync(file) && spawnSync('flock', ['-n', file, 'true']).status === 1;

// Why no sitting may start now, or null.
export function busyReason({ dir = lockDir(), proc = '/proc' } = {}) {
  if (held(join(dir, 'main-guard/guard.lock'))) return 'a release or the main guard is running';
  const pid = Number((lines(join(dir, 'quiet.request'))[0] ?? '').split(/\s+/)[0]);
  if (pid && existsSync(join(proc, String(pid)))) return `a measurement holds the quiet window (PID ${pid})`;
  for (const entry of readdirSync(proc).filter((n) => /^\d+$/.test(n))) {
    let argv;
    try { argv = readFileSync(join(proc, entry, 'cmdline'), 'utf8').split('\0'); } catch { continue; }
    const at = argv.findIndex((a) => a.endsWith('/wait-quiet.sh'));
    if ((at === 0 || at === 1) && argv[at + 1] === '--timing') return `a frame-time measurement is running (PID ${entry})`;
  }
  return null;
}

// One player at a time on this machine. Resolves to the release, or null while another holds it.
function holdTable(dir) {
  const p = spawn('flock', ['-n', join(dir, 'player.lock'), 'sh', '-c', 'echo locked; read _'], { stdio: ['pipe', 'pipe', 'ignore'] });
  return new Promise((ok) => {
    p.stdout.once('data', () => ok(() => p.stdin.end()));
    p.once('exit', () => ok(null));
  });
}

const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();

// The built release, made once per commit.
export function build(release, root = playersDir()) {
  const sha = git('rev-parse', '--verify', `${release}^{commit}`);
  const out = join(root, 'builds', sha.slice(0, 12));
  if (existsSync(join(out, 'index.html'))) return out;
  const src = `${out}.src`;
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  execFileSync('bash', ['-c', 'set -o pipefail; git -C "$1" archive "$2" | tar -x -C "$3"', 'archive', REPO, sha, src]);
  const same = (f) => existsSync(join(REPO, f)) && readFileSync(join(REPO, f), 'utf8') === readFileSync(join(src, f), 'utf8');
  if (same('package-lock.json') && existsSync(join(REPO, 'node_modules'))) symlinkSync(join(REPO, 'node_modules'), join(src, 'node_modules'));
  else execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: src, stdio: ['ignore', 2, 2] });
  execFileSync(join(src, 'node_modules/.bin/vite'), ['build', '--outDir', `${out}.new`, '--emptyOutDir'],
    { cwd: src, env: { ...process.env, HITL_VERSION: release }, stdio: ['ignore', 2, 2] });
  rmSync(out, { recursive: true, force: true });
  renameSync(`${out}.new`, out);
  rmSync(src, { recursive: true, force: true });
  return out;
}

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const save = (folder, player) => writeFileSync(join(folder, 'player.json'), `${JSON.stringify(player, null, 2)}\n`);

// Runs one turn of the player's session and resolves to its transcript events.
function runSession({ folder, player, mcpUrl, prompt, model, file, limitMin, children }) {
  const mcpConfig = join(folder, 'mcp.json');
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { game: { type: 'http', url: mcpUrl } } }));
  const room = join(folder, 'room');
  mkdirSync(room, { recursive: true });
  const child = spawn(process.env.HITL_PLAYER_CLAUDE || 'claude', playerArgs({ mcpConfig, session: player.session, resumed: player.started, model }),
    { cwd: room, env: playerEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
  children.add(child);
  let text = '';
  child.stdout.on('data', (d) => { text += d; appendFileSync(join(folder, file), d); });
  child.stderr.on('data', (d) => appendFileSync(join(folder, `${file}.err`), d));
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  const stop = setTimeout(() => child.kill('SIGTERM'), limitMin * 60000);
  return new Promise((ok, fail) => {
    child.on('error', fail);
    child.on('close', (code, signal) => {
      clearTimeout(stop);
      children.delete(child);
      const events = parseStream(text);
      ok({ events, code, signal, result: events.find((e) => e.type === 'result') });
    });
  });
}

async function summary(folder, player) {
  const { actionGaps } = await import('./fresh-game.mjs');
  const actions = lines(join(folder, 'actions.jsonl')).map((l) => JSON.parse(l));
  const record = lines(join(folder, 'recording.jsonl')).map((l) => JSON.parse(l));
  const last = record.findLast((r) => r.week !== null);
  const g = actionGaps(actions);
  return [
    `${player.name}: ${KINDS[player.kind].screen}, release ${player.release}, ${player.sittings.length} sitting(s), ${Math.round(player.sittings.reduce((n, s) => n + s.minutes, 0))} minutes`,
    last ? `last seen: ${last.date ?? `week ${last.week}`}, cash ${last.cash}, seed ${last.seed}${last.over ? ', game over' : ''}` : 'no recording',
    `game running between actions: median ${g.median}s, p90 ${g.p90}s, longest ${g.max}s, ${g.over10s} of ${g.actions} actions after more than 10s`,
    `diary entries: ${lines(join(folder, 'diary.md')).length}, page errors: ${record.reduce((n, r) => n + r.errors.length, 0)}`,
    `folder: ${folder}`,
  ].join('\n');
}

function usage(message) {
  console.error(`${message ? `fresh-player: ${message}\n` : ''}usage: fresh-player.mjs sit <name> [--kind ${Object.keys(KINDS).join('|')} --release <tag>] [--minutes 45] [--model sonnet] | ask <name> "<question>" | report <name>`);
  process.exit(2);
}

function parse(argv) {
  const opts = {}, words = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { words.push(argv[i]); continue; }
    const key = argv[i].slice(2);
    if (!['kind', 'release', 'minutes', 'model'].includes(key) || argv[i + 1] === undefined) usage(`bad option ${argv[i]}`);
    opts[key] = argv[++i];
  }
  return { opts, words };
}

async function main(argv) {
  const { opts, words } = parse(argv);
  const [command, name, question] = words;
  if (!['sit', 'ask', 'report'].includes(command) || !/^[a-z0-9][a-z0-9-]*$/i.test(name ?? '') || words.length !== (command === 'ask' ? 3 : 2)) usage();
  const root = playersDir();
  const folder = join(root, name);
  const saved = existsSync(join(folder, 'player.json')) ? JSON.parse(readFileSync(join(folder, 'player.json'), 'utf8')) : null;

  if (command !== 'sit') {
    if (!saved) usage(`no player ${name}`);
    if (command === 'report') { console.log(await summary(folder, saved)); return 0; }
  } else {
    if (!saved && (!KINDS[opts.kind] || !opts.release)) usage('a new player needs --kind and --release');
    if (saved && (opts.kind && opts.kind !== saved.kind || opts.release && opts.release !== saved.release)) usage(`${name} is a ${saved.kind} player on ${saved.release}; a new kind or release is a new player`);
  }
  const minutes = Number(opts.minutes ?? 45);
  if (!(minutes > 0 && minutes <= 120)) usage('--minutes wants a number up to 120');
  const model = opts.model ?? saved?.model ?? 'sonnet';
  const played = saved?.sittings.reduce((n, s) => n + s.minutes, 0) ?? 0;
  if (command === 'sit' && played >= MAX_HOURS * 60) { console.error(`fresh-player: ${name} has played ${MAX_HOURS} hours, the most a player gets`); return 1; }
  const why = command === 'sit' && busyReason();
  if (why) { console.error(`fresh-player: not starting: ${why}`); return 1; }

  mkdirSync(folder, { recursive: true });
  const releaseTable = await holdTable(root);
  if (!releaseTable) { console.error('fresh-player: another player is sitting'); return 1; }
  const children = new Set();
  let game, stopped = false;
  const stop = async (signal) => {
    stopped = true;
    for (const c of children) c.kill('SIGTERM');
    await game?.close();
    releaseTable();
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
  };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => stop(s));

  try {
    setPriority(10);
    if (command === 'ask') {
      // A question reaches the player with the game shut.
      const { events, result, code } = await runSession({ folder, player: saved, mcpUrl: 'http://127.0.0.1:9/', prompt: question, model, file: 'questions.jsonl', limitMin: 10, children });
      const answer = result?.result;
      if (code !== 0 || !answer) { console.error(`fresh-player: no answer (claude exited ${code}; see ${join(folder, 'questions.jsonl.err')})`); return 1; }
      appendFileSync(join(folder, 'answers.md'), `## ${question}\n\n${answer}\n\n`);
      console.log(answer);
      const problems = isolationProblems(events, { forbidden: [REPO] }).filter((p) => !p.startsWith('tools besides'));
      if (problems.length) { console.error(`fresh-player: isolation check FAILED: ${problems.join('; ')}`); return 1; }
      return 0;
    }

    const player = saved ?? { name, kind: opts.kind, release: opts.release, model, session: randomUUID(), started: false, port: await freePort(), sittings: [] };
    const dir = build(player.release, root);
    player.build ??= dir;
    const sitting = player.sittings.length + 1;
    const { openGame } = await import('./fresh-game.mjs');
    console.log(`${name}: sitting ${sitting}, ${minutes} minutes, ${KINDS[player.kind].screen}, release ${player.release}`);
    game = await openGame({ dir: player.build, port: player.port, profile: join(folder, 'profile'), screen: KINDS[player.kind].screen, folder, sitting, minutes });
    const t0 = Date.now();
    const file = `transcript-${sitting}.jsonl`;
    rmSync(join(folder, file), { force: true });
    const { events, code, signal, result } = await runSession({
      folder, player, mcpUrl: game.mcpUrl, prompt: player.started ? BACK : firstPrompt(player.kind, game.url), model, file, limitMin: minutes + GRACE_MIN, children,
    });
    await game.close();
    const problems = isolationProblems(events, { forbidden: [REPO] });
    const began = events.some((e) => e.type === 'assistant');
    if (began) {
      player.started = true;
      player.sittings.push({ minutes: Math.round((Date.now() - t0) / 6000) / 10, ended: signal ? 'cut off' : 'left', isolated: !problems.length });
      save(folder, player);
    }
    if (result?.result) appendFileSync(join(folder, 'report.md'), `## Sitting ${sitting}\n\n${result.result}\n\n`);
    console.log(await summary(folder, player));
    console.log(problems.length ? `isolation check FAILED: ${problems.join('; ')}` : 'isolation check passed: no tools, memory, settings or files but the game');
    if (!stopped && (!began || code !== 0 && !signal)) { console.error(`fresh-player: the session failed (claude exited ${code}; see ${join(folder, `${file}.err`)})`); return 1; }
    return problems.length ? 1 : 0;
  } finally {
    await game?.close();
    releaseTable();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
