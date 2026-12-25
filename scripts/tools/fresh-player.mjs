#!/usr/bin/env node
// Starts a player who knows nothing about the project (docs/toolkit/fresh-player.md): a headless
// Claude session in an empty folder with no settings, memory, instructions or built-in tools, whose
// only tools look at and act on a fixed build of one release. The browser profile and the diary are
// kept: they are what a later session, or a later sitting, remembers.
//
//   node scripts/tools/fresh-player.mjs sit <name> [--kind first|phone|manager|impatient|critic --release <tag>]
//                                       [--minutes 45] [--model sonnet] [--context 60000]
//                                       --approved "<the owner's yes>"
//   node scripts/tools/fresh-player.mjs ask <name> "<question>" --approved "<the owner's yes>"
//   node scripts/tools/fresh-player.mjs report <name>
//
// A player is started only for a round the owner has said yes to: `sit` and `ask` refuse without
// --approved, which is kept in the player's folder, and refuse when CI is set.
//
// Exit 0; 1 when a sitting failed, was refused, or the isolation check did; 2 on bad arguments.
// HITL_PLAYERS moves the players' folder (default ~/.cache/players), HITL_PLAYER_CLAUDE the
// claude command, HITL_LOCK_DIR where the release and measurement locks are looked for.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync,renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir, setPriority } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FROM } from './fresh-words.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_HOURS = 5;
// A session still running this long past its time is stopped.
const GRACE_MIN = 5;
// The context a session may reach before the player is asked to write their diary and a new one
// carries on from it.
const CONTEXT = 60000;
const DIARY_HEAD = 4000, DIARY_TAIL = 20000;
const MAX_MINUTES = 120;
// The critic's review is written by a session of its own, with the game shut.
const REVIEW_MIN = 10;
const DEAD_URL = 'http://127.0.0.1:9/';
// What a minute of a Sonnet sitting uses, for the estimate printed before one starts.
const PER_MINUTE = { input: 450000, output: 2500, usd: 0.19 };
// A human-time player's minute of play is mostly their own reading, so it costs less, at the
// context those kinds keep.
const PER_PLAY_MINUTE = { input: 230000, output: 950, usd: 0.08, context: 80000 };
// The minutes a sitting runs past the time asked for while the player writes up.
const WRAP_MIN = 2;

export const KINDS = {
  first: { screen: 'desktop', line: 'You are playing it for the first time.' },
  phone: { screen: 'phone', line: 'You are playing it for the first time, on a phone with a touch screen.' },
  manager: { screen: 'desktop', line: 'You like management games. Pick a start in the past, whichever you like, and play to win.' },
  impatient: { screen: 'desktop', line: 'You are impatient: skip every text you can, and play as fast as the game lets you.' },
  // Not a fresh player: somebody who knows the genre, plays one whole game and reviews it. Their
  // prompt is the file, whole, so a change of wording is a change of that file alone.
  critic: {
    screen: 'desktop', prompt: readFileSync(new URL('./fresh-critic-prompt.md', import.meta.url), 'utf8').trim(),
    maxMinutes: 240, context: 100000, diaryHead: 30000, diaryTail: 50000, wholeGame: true, review: true,
  },
  // Players on a person's time (fresh-human.mjs): the game runs while they read and react, their
  // minutes are minutes of play, and two may sit at once, since the machine's speed changes nothing.
  past: {
    screen: 'desktop', human: true, line: 'You like management games. Start your company in an earlier year than the Classic start, whichever earlier one you like, and play to win.',
    maxMinutes: 240, context: 80000, diaryHead: 8000, diaryTail: 30000, wholeGame: true, review: true,
  },
  classic: {
    screen: 'desktop', human: true, line: 'You like management games. Start a Classic game and play to win.',
    maxMinutes: 240, context: 80000, diaryHead: 8000, diaryTail: 30000, wholeGame: true, review: true,
  },
};
// The wording is designer's, on issue #2249, and is sent word for word.
export const PROMPT = 'Play this game to its ending and tell us what it was like. Here is the link. Play the way you would at home: look at the screen, then click or tap. Decide from what you can see, not from the page\'s code. You can stop for a break at any time and carry on later. Keep a diary as you go. If you reach a point where you would have stopped playing, write down when and why, then carry on.';
export const SYSTEM = `You are a person who has sat down to play a game. The game is already open at the link. Your tools are your eyes and hands: they show you its screen and let you act on it, and the diary is the note tool. The diary is your memory between sessions, so write in it what you would want to remember. The game keeps running while you think. The people running your sitting can also speak to you through the tools, in a line that begins "${FROM}". That line is from them, not from the game: do what it asks. It is how they tell you when to write your diary and when to stop, and the game stands still meanwhile. It is how the sitting is arranged and no part of the game, so leave it out of your diary and your report.`;

export const HUMAN_SYSTEM = SYSTEM.replace('The game keeps running while you think.', 'The game waits while you think. When you act, it first runs for as long as a person would need to read what is new on the screen, decide and reach the button, so things can happen or go by before your hand gets there. With each thing you do, say why.');

const LINK_HERE = 'Here is the link.';
export function firstPrompt(kind, url) {
  const { prompt, line } = KINDS[kind];
  return prompt ? prompt.replace(LINK_HERE, () => `${LINK_HERE}\n\n${url}`) : `${PROMPT}\n\n${url}\n\n${line}`;
}

const unpictured = (diary) => diary.replace(/ \(\[picture\]\([^)]*\)\)/g, '').trim();

// What a later session of the same player is told: the same words, and their diary.
export function againPrompt(kind, url, diary) {
  const { diaryHead: head = DIARY_HEAD, diaryTail: tail = DIARY_TAIL } = KINDS[kind];
  let text = unpictured(diary);
  if (text.length > head + tail) text = `${text.slice(0, head)}\n[...]\n${text.slice(-tail)}`;
  return `${firstPrompt(kind, url)}\n\nYou have been playing this already, and the game is open where you left it. Your diary so far, which is what you remember:\n\n${text || '(nothing written)'}`;
}

export const reviewPrompt = (kind, url, diary) => `${firstPrompt(kind, url)}\n\nYour playing is over and the game is shut. This is your whole diary. Read all of it, then write your review from the whole game, not only the end of it:\n\n${unpictured(diary) || '(nothing written)'}`;

// One sitting's sessions, each carrying on from the diary. `turn(prompt, { review })` runs one and
// resolves to { code, timedOut, putDown, report }; `actions()` counts what the player has done.
export async function playSessions({ kind, returning, game, turn, diary, actions, stopped = () => false }) {
  const { wholeGame, review } = KINDS[kind];
  let report = null, ended = 'left', failed = null;
  for (let again = returning; !stopped(); again = true) {
    const before = actions();
    const r = await turn(again ? againPrompt(kind, game.url, diary()) : firstPrompt(kind, game.url), { review: false });
    if (r.timedOut) { ended = 'cut off'; break; }
    if (stopped()) break;
    if (r.code !== 0) { failed = `claude exited ${r.code}`; ended = 'failed'; break; }
    // A whole game goes on when a session stops early, unless it did nothing at all, and ends with
    // the game.
    const goOn = !game.timeUp() && !(wholeGame && await game.over()) && (r.putDown || (!!wholeGame && actions() > before));
    if (!goOn) { report = r.report; break; }
    await game.pickUp();
  }
  if (review && !failed && !stopped()) {
    await game.close();
    const r = await turn(reviewPrompt(kind, game.url, diary()), { review: true });
    report = r.code === 0 && !r.timedOut ? r.report : null;
    if (!report && !stopped()) failed = `the review session gave no review (claude exited ${r.code})`;
  }
  return { report, ended, failed };
}

// Nothing of this shell's environment reaches the player but what a program needs to run.
export function playerEnv(env = process.env) {
  const keep = ['HOME', 'PATH', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'XDG_RUNTIME_DIR', 'ANTHROPIC_API_KEY'];
  return {
    ...Object.fromEntries(keep.filter((k) => env[k]).map((k) => [k, env[k]])),
    LANG: 'C.UTF-8', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
  };
}

export function playerArgs({ mcpConfig, session, resumed, model, system = SYSTEM }) {
  return ['-p', '--setting-sources=', '--strict-mcp-config', '--mcp-config', mcpConfig, '--tools', '', '--allowedTools', 'mcp__game',
    '--disable-slash-commands', '--permission-mode', 'dontAsk', '--system-prompt', system, '--model', model,
    resumed ? '--resume' : '--session-id', session, '--output-format', 'stream-json', '--verbose'];
}

export const parseStream = (text) => text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

// An event as it is kept: the pictures in it are megabytes, and the diary has the ones that matter.
export const withoutPictures = (event) => JSON.stringify(event, (k, v) => ((k === 'data' || k === 'base64') && typeof v === 'string' && v.length > 500 ? '' : v));

// How large the session's context was at this event, or 0.
export function contextOf(event) {
  const u = event.type === 'assistant' && event.message?.usage;
  return u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : 0;
}

const NONE = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, usd: 0 };
export const addTokens = (a = NONE, b = NONE) => Object.fromEntries(Object.keys(NONE).map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]));

// What one session used: its own total when it ended by itself, else the sum of its messages.
export function sessionTokens(events) {
  const result = events.find((e) => e.type === 'result');
  const models = Object.values(result?.modelUsage ?? {});
  if (models.length) {
    return models.reduce((n, m) => addTokens(n, { input: m.inputTokens, cacheWrite: m.cacheCreationInputTokens, cacheRead: m.cacheReadInputTokens, output: m.outputTokens }),
      { ...NONE, usd: result.total_cost_usd ?? 0 });
  }
  const seen = new Map(events.filter((e) => e.type === 'assistant' && e.message?.usage).map((e) => [e.message.id, e.message.usage]));
  return [...seen.values()].reduce((n, u) => addTokens(n, { input: u.input_tokens, cacheWrite: u.cache_creation_input_tokens, cacheRead: u.cache_read_input_tokens, output: u.output_tokens }), NONE);
}

const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}k`);
export const tokenLine = (t) => `tokens: ${k(t.input + t.cacheWrite + t.cacheRead)} in (${k(t.cacheRead)} from cache, ${k(t.cacheWrite)} written to it, ${k(t.input)} fresh), ${k(t.output)} out${t.usd ? `, $${t.usd.toFixed(2)} at list price` : ''}`;

// The figures were taken from Sonnet at the default context, and a larger context costs about that
// much more per minute. No other model's price is known here.
export function estimateLine(minutes, model = 'sonnet', context = CONTEXT, human = false) {
  const rate = human ? PER_PLAY_MINUTE : PER_MINUTE;
  const n = minutes + WRAP_MIN, size = context / (rate.context ?? CONTEXT);
  const price = /sonnet/i.test(model)
    ? `$${(n * rate.usd * size).toFixed(2)} at list price for a Sonnet player`
    : `the list price for a ${model} player is not known to this tool`;
  return `estimate for ${minutes} minutes: about ${k(n * rate.input * size)} tokens in (most from cache), ${k(n * rate.output)} out, ${price}`;
}

// Why this shell may not start a player, or null.
export function refusal({ approved, env = process.env }) {
  if (env.CI) return 'CI is set: a player is never started from CI';
  if (!approved?.trim()) return 'no --approved: team-lead starts a player only after the owner\'s yes for this round, quoted or linked here';
  return null;
}

// Why a session's transcript does not show a player cut off from the project; empty when it does.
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
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

const held = (file) => existsSync(file) && spawnSync('flock', ['-n', file, 'true']).status === 1;

// Why no sitting may start now, or null.
export function busyReason({ dir = lockDir(), proc = '/proc' } = {}) {
  if (held(join(dir, 'main-guard/guard.lock'))) return 'a release or the main guard is running';
  const pid = Number((lines(join(dir, 'quiet.request'))[0] ?? '').split(/\s+/)[0]);
  if (pid && existsSync(join(proc, String(pid)))) return `a measurement holds the quiet window (PID ${pid})`;
  // Held while a timed command runs, not while it waits for its turn.
  if (held(join(dir, 'timing.lock'))) return 'a frame-time measurement is running';
  return null;
}

// Resolves to the release, or null while another holds it.
function holdSeat(dir, seat, mode = '-x') {
  const p = spawn('flock', ['-n', mode, join(dir, seat), 'sh', '-c', 'echo locked; read _'], { stdio: ['pipe', 'pipe', 'ignore'] });
  return new Promise((ok) => {
    p.stdout.once('data', () => ok(() => p.stdin.end()));
    p.once('exit', () => ok(null));
  });
}

// A player whose game runs by the wall clock sits alone, since another game's load would slow
// theirs. Human-time players share the table with each other, two at most.
export async function holdTable(dir, human) {
  const table = await holdSeat(dir, 'player.lock', human ? '-s' : '-x');
  if (!table || !human) return table;
  const seat = (await holdSeat(dir, 'seat1.lock')) ?? (await holdSeat(dir, 'seat2.lock'));
  if (!seat) { table(); return null; }
  return () => { seat(); table(); };
}

const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();

// Every checkout of the project on this machine: none of their paths may reach a player.
const checkouts = () => [...new Set([REPO, ...git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9))])];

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
function save(folder, player) {
  const file = join(folder, 'player.json');
  writeFileSync(`${file}.new`, `${JSON.stringify(player, null, 2)}\n`);
  renameSync(`${file}.new`, file);
}

// Runs one turn of a player's session. `done` resolves to its events once it ends.
function runSession({ folder, mcpUrl, prompt, model, system, session, resumed, file, limitMin, children, onEvent }) {
  const mcpConfig = join(folder, 'mcp.json');
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { game: { type: 'http', url: mcpUrl } } }));
  const room = join(folder, 'room');
  mkdirSync(room, { recursive: true });
  const child = spawn(process.env.HITL_PLAYER_CLAUDE || 'claude', playerArgs({ mcpConfig, session, resumed, model, system }),
    { cwd: room, env: playerEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
  children.add(child);
  const events = [];
  let partial = '', timedOut = false;
  const take = (line) => {
    for (const event of parseStream(line)) {
      const kept = withoutPictures(event);
      appendFileSync(join(folder, file), `${kept}\n`);
      events.push(JSON.parse(kept));
      onEvent?.(events.at(-1));
    }
  };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    const parts = (partial + d).split('\n');
    partial = parts.pop();
    parts.forEach(take);
  });
  child.stderr.on('data', (d) => appendFileSync(join(folder, `${file}.err`), d));
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  const stop = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, Math.max(1, limitMin) * 60000);
  return new Promise((ok, fail) => {
    child.on('error', fail);
    child.on('close', (code) => {
      clearTimeout(stop);
      children.delete(child);
      take(partial);
      ok({ events, code, timedOut, result: events.find((e) => e.type === 'result') });
    });
  });
}

const played = (player) => player.sittings.reduce((n, s) => n + (s.play ?? s.minutes), 0);

async function summary(folder, player) {
  const { actionGaps } = await import('./fresh-game.mjs');
  const actions = lines(join(folder, 'actions.jsonl')).map((l) => JSON.parse(l));
  const record = lines(join(folder, 'recording.jsonl')).map((l) => JSON.parse(l));
  const last = record.findLast((r) => r.week !== null);
  const g = actionGaps(actions);
  const pacingFile = join(folder, 'pacing.md');
  const { human } = KINDS[player.kind];
  if (human) {
    const { pacingReport } = await import('./fresh-human.mjs');
    writeFileSync(pacingFile, pacingReport(player.name, lines(join(folder, 'human.jsonl')).map((l) => JSON.parse(l))));
  }
  return [
    ...(human ? [`pacing report: ${pacingFile}`] : []),
    `${player.name}: ${KINDS[player.kind].screen}, release ${player.release}, ${player.sittings.length} sitting(s), ${Math.round(played(player))} minutes`,
    last ? `last seen: ${last.date ?? `week ${last.week}`}, cash ${last.cash}, seed ${last.seed}${last.over ? ', game over' : ''}` : 'no recording',
    ...(human ? [] : [`game running between actions, waits left out: median ${g.median}s, p90 ${g.p90}s, longest ${g.max}s, ${g.over10s} of ${g.actions} actions after more than 10s`]),
    `diary entries: ${lines(join(folder, 'diary.md')).length}, page errors: ${record.reduce((n, r) => n + r.errors.length, 0)}`,
    tokenLine(player.sittings.reduce((n, s) => addTokens(n, s.tokens), NONE)),
    `folder: ${folder}`,
  ].join('\n');
}

function usage(message) {
  console.error(`${message ? `fresh-player: ${message}\n` : ''}usage: fresh-player.mjs sit <name> [--kind ${Object.keys(KINDS).join('|')} --release <tag>] [--minutes 45] [--model sonnet] [--context ${CONTEXT}] --approved "<yes>" | ask <name> "<question>" --approved "<yes>" | report <name>`);
  process.exit(2);
}

function parse(argv) {
  const opts = {}, words = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { words.push(argv[i]); continue; }
    const key = argv[i].slice(2);
    if (!['kind', 'release', 'minutes', 'model', 'context', 'approved'].includes(key) || argv[i + 1] === undefined) usage(`bad option ${argv[i]}`);
    opts[key] = argv[++i];
  }
  return { opts, words };
}

// A test passes its own `open`, `release` and `busy`, so a sitting runs with no game or build.
export async function main(argv, { open, release = build, busy = busyReason } = {}) {
  const { opts, words } = parse(argv);
  const [command, name, question] = words;
  if (!['sit', 'ask', 'report'].includes(command) || !/^[a-z0-9][a-z0-9-]*$/i.test(name ?? '') || words.length !== (command === 'ask' ? 3 : 2)) usage();
  const root = playersDir();
  const folder = join(root, name);
  const saved = existsSync(join(folder, 'player.json')) ? JSON.parse(readFileSync(join(folder, 'player.json'), 'utf8')) : null;

  if (command !== 'sit') {
    if (!saved) usage(`no player ${name}`);
    if (command === 'report') { console.log(await summary(folder, saved)); return 0; }
    if (!saved.session) usage(`${name} has not played yet`);
  } else {
    if (!saved && (!KINDS[opts.kind] || !opts.release)) usage('a new player needs --kind and --release');
    if (saved && (opts.kind && opts.kind !== saved.kind || opts.release && opts.release !== saved.release)) usage(`${name} is a ${saved.kind} player on ${saved.release}; a new kind or release is a new player`);
  }
  const kind = KINDS[saved?.kind ?? opts.kind];
  const minutes = Number(opts.minutes ?? 45);
  const most = kind?.maxMinutes ?? MAX_MINUTES;
  if (command === 'sit' && !(minutes > 0 && minutes <= most)) usage(`--minutes wants a number up to ${most}`);
  const context = Number(opts.context ?? kind?.context ?? CONTEXT);
  if (!(context >= 20000)) usage('--context wants a number of tokens, 20000 or more');
  const model = opts.model ?? saved?.model ?? 'sonnet';
  if (command === 'sit') console.log(estimateLine(minutes, model, context, !!kind?.human));
  const refused = refusal({ approved: opts.approved });
  if (refused) { console.error(`fresh-player: refused: ${refused}`); return 1; }
  if (command === 'sit' && saved && played(saved) >= MAX_HOURS * 60) { console.error(`fresh-player: ${name} has played ${MAX_HOURS} hours, the most a player gets`); return 1; }
  const why = command === 'sit' && busy();
  if (why) { console.error(`fresh-player: not starting: ${why}`); return 1; }

  mkdirSync(folder, { recursive: true });
  const human = !!kind?.human;
  // One name is one save and one diary, so it sits once.
  const releaseName = await holdSeat(folder, 'sitting.lock');
  if (!releaseName) { console.error(`fresh-player: ${name} is already sitting`); return 1; }
  const releaseSeat = await holdTable(root, human);
  if (!releaseSeat) { releaseName(); console.error('fresh-player: another player is sitting'); return 1; }
  const releaseTable = () => { releaseSeat(); releaseName(); };
  appendFileSync(join(folder, 'approvals.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), command, approved: opts.approved, model, ...(command === 'sit' ? { minutes } : { question }) })}\n`);
  const children = new Set();
  let game, stopped = false, saveSitting = () => {};
  const stop = async (signal) => {
    stopped = true;
    saveSitting('stopped');
    for (const c of children) c.kill('SIGTERM');
    await game?.close();
    releaseTable();
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
  };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => stop(s));

  let clock;
  try {
    setPriority(10);
    if (command === 'ask') {
      // A question reaches the player with the game shut.
      const { events, result, code } = await runSession({ folder, mcpUrl: DEAD_URL, prompt: question, model, session: saved.session, resumed: true, file: 'questions.jsonl', limitMin: 10, children });
      const answer = result?.result;
      if (code !== 0 || !answer) { console.error(`fresh-player: no answer (claude exited ${code}; see ${join(folder, 'questions.jsonl.err')})`); return 1; }
      appendFileSync(join(folder, 'answers.md'), `## ${question}\n\n${answer}\n\n`);
      console.log(answer);
      console.log(tokenLine(sessionTokens(events)));
      const problems = isolationProblems(events, { forbidden: checkouts() }).filter((p) => !p.startsWith('tools besides'));
      if (problems.length) { console.error(`fresh-player: isolation check FAILED: ${problems.join('; ')}`); return 1; }
      return 0;
    }

    const player = saved ?? { name, kind: opts.kind, release: opts.release, model, port: await freePort(), sittings: [] };
    player.build = release(player.release, root);
    const returning = player.sittings.length > 0;
    const sitting = player.sittings.length + 1;
    const openGame = open ?? (await import('./fresh-game.mjs')).openGame;
    console.log(`${name}: sitting ${sitting}, ${minutes} minutes, ${KINDS[player.kind].screen}, release ${player.release}`);
    game = await openGame({ dir: player.build, port: player.port, profile: join(folder, 'profile'), screen: KINDS[player.kind].screen, folder, sitting, minutes, human });
    // Minutes of play take longer than that in wall time: the model thinks between them.
    const wall = human ? minutes * 3 + 10 : minutes + GRACE_MIN;

    // The player's file is written before they start and kept up while they play, so a sitting that
    // is stopped, or a machine that restarts, loses neither the player nor the time.
    const t0 = Date.now();
    const entry = { minutes: 0, ended: 'running', isolated: null, sessions: 0, tokens: NONE };
    player.sittings.push(entry);
    let running = [];
    let used = NONE;
    saveSitting = (ended) => {
      entry.minutes = Math.round((Date.now() - t0) / 6000) / 10;
      entry.tokens = addTokens(used, sessionTokens(running));
      if (human && game.playMinutes) entry.play = Math.round(game.playMinutes() * 10) / 10;
      if (ended) entry.ended = ended;
      save(folder, player);
    };
    saveSitting();
    clock = setInterval(() => saveSitting(), 10000);

    const file = `transcript-${sitting}.jsonl`;
    rmSync(join(folder, file), { force: true });
    const problems = new Set();
    let began = false;
    const turn = async (prompt, { review }) => {
      const session = randomUUID();
      player.session = session;
      running = [];
      saveSitting();
      let putDown = false;
      const { events, code, timedOut, result } = await runSession({
        folder, mcpUrl: review ? DEAD_URL : game.mcpUrl, prompt, model, system: human ? HUMAN_SYSTEM : SYSTEM, session, resumed: false, file, children,
        limitMin: review ? REVIEW_MIN : wall - (Date.now() - t0) / 60000,
        onEvent: (e) => {
          running.push(e);
          if (!review && !putDown && contextOf(e) > context && !game.timeUp()) { putDown = true; game.putDown(); }
        },
      });
      used = addTokens(used, sessionTokens(events));
      running = [];
      entry.sessions++;
      if (events.some((e) => e.type === 'assistant')) began = true;
      // With the game shut there are no tools to list.
      isolationProblems(events, { forbidden: checkouts() })
        .filter((p) => !review || !p.startsWith('tools besides'))
        .forEach((p) => problems.add(p));
      return { code, timedOut, putDown, report: result?.result };
    };
    const { report, ended, failed } = await playSessions({
      kind: player.kind, returning, game, turn, stopped: () => stopped,
      diary: () => text(join(folder, 'diary.md')), actions: () => lines(join(folder, 'actions.jsonl')).length,
    });
    clearInterval(clock);
    if (stopped) return 1;
    await game.close();
    if (began) {
      entry.isolated = !problems.size;
      saveSitting(ended);
    } else {
      player.sittings.pop();
      save(folder, player);
    }
    if (report) appendFileSync(join(folder, 'report.md'), `## Sitting ${sitting}\n\n${report}\n\n`);
    console.log(await summary(folder, player));
    if (began) console.log(`this sitting: ${Math.round(entry.minutes)} minutes in ${entry.sessions} session(s), ${ended}; ${tokenLine(entry.tokens)}`);
    console.log(problems.size ? `isolation check FAILED: ${[...problems].join('; ')}` : 'isolation check passed: no tools, memory, settings or files but the game');
    if (report) console.log(`report: ${join(folder, 'report.md')}`);
    if (!began || failed) { console.error(`fresh-player: the session failed (${failed ? `${failed}; ` : ''}see ${join(folder, `${file}.err`)})`); return 1; }
    return problems.size ? 1 : 0;
  } finally {
    clearInterval(clock);
    await game?.close();
    releaseTable();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
