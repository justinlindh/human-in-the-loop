// One pool of simulated games for the whole machine: at most HITL_GAME_SLOTS (12) play at once, over every
// lane and worktree, first come first served. Games that share a core only take longer, so more of them
// finish no sooner. Renders, captures and tests take no place here.
//
//   node scripts/tools/game-pool.mjs run [--games N] [--label <text>] -- <command...>
//       holds N places (default 1) while the command runs, its exit code passed through. {games} in an
//       argument is the number granted: with fewer free than asked, a run starts on 3 or more.
//   node scripts/tools/game-pool.mjs status
//
// A tool that starts its own games calls takeGames(). Under vitest and on GitHub nothing waits
// (HITL_GAME_POOL=on overrides, off turns the pool off). A command run under a place takes no second one.
// Env: HITL_GAME_SLOTS, HITL_GAME_DIR (~/.cache/hitl-ci/games), HITL_GAME_POLL (ms, 250),
//      HITL_GAME_WAIT_MAX (seconds, 7200; exit 75), HITL_GAME_NO_GITHUB (status without GitHub's line).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: node scripts/tools/game-pool.mjs run [--games N] [--label <text>] -- <command...> | status';
// A run starts on fewer places than it asked for once this many are free: one place for a long batch would
// make it slow for its whole life.
const MIN_GRANT = 3;
const slots = () => Number(process.env.HITL_GAME_SLOTS) || 12;
const poll = () => Number(process.env.HITL_GAME_POLL) || 250;
const waitMax = () => Number(process.env.HITL_GAME_WAIT_MAX ?? 7200) * 1000;
const poolDir = () => process.env.HITL_GAME_DIR || join(homedir(), '.cache', 'hitl-ci', 'games');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const unpooled = (env = process.env) => env.HITL_GAME_POOL === 'off' || (env.HITL_GAME_POOL !== 'on' && !!(env.VITEST || env.GITHUB_ACTIONS));

// When a process started, which tells it from a later one given the same pid; null when it has gone.
function started(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch { return null; }
}
const alive = (p) => !!p && started(p[0]) === p[1];

// The lane a run belongs to: its checkout's directory name, less the repo's.
function laneOf(cwd = process.cwd()) {
  let dir = cwd;
  while (dir !== dirname(dir) && !existsSync(join(dir, '.git'))) dir = dirname(dir);
  const name = basename(dir === dirname(dir) ? cwd : dir);
  return name === 'gamedev' ? 'main' : name.replace(/^gamedev-/, '');
}

function writeTicket(file, ticket) {
  const tmp = join(dirname(file), `.${basename(file)}.tmp`);
  writeFileSync(tmp, JSON.stringify(ticket));
  renameSync(tmp, file);
}

// The tickets, earliest first, clearing those whose processes have all gone. `games` is 0 while waiting.
function tickets(dir = poolDir()) {
  let names = [];
  try { names = readdirSync(dir).filter((n) => /^\d+-\d+$/.test(n)).sort(); } catch { return []; }
  return names.flatMap((name) => {
    let t;
    try { t = JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { return []; }
    if (!alive(t.owner) && !(t.children ?? []).some(alive)) { rmSync(join(dir, name), { force: true }); return []; }
    return [{ ...t, name }];
  });
}

// The command's process until its pid is in the ticket: it becomes the command (same pid) on a line from
// fd 3, and ends without running it when this process dies first.
const GATE = 'read -r go <&3 || exit 75; exec 3<&-; exec "$@"';

// Holds up to `want` places, waiting in line for them. Resolves to { games, spawn(cmd, args, options),
// release() }; a command started with spawn() keeps the places if it outlives this process.
// Under a place already held (HITL_GAME_HELD), or with the pool off, it waits for nothing.
export async function takeGames(want, { label, log = (m) => console.error(m) } = {}) {
  if (!Number.isSafeInteger(want) || want < 1) throw new Error('games must be a positive whole number');
  const none = (games) => ({ games, spawn, release() {} });
  const held = Number(process.env.HITL_GAME_HELD);
  if (held >= 1) return none(Math.min(want, held));
  if (unpooled()) return none(want);
  const total = slots(), ask = Math.min(want, total), need = Math.min(ask, MIN_GRANT);
  const dir = poolDir();
  mkdirSync(dir, { recursive: true });
  // Only the head of the line takes places, and others only give them back, so no lock is needed.
  const name = `${String(Date.now()).padStart(15, '0')}-${process.pid}`;
  const file = join(dir, name);
  const ticket = { owner: [process.pid, started(process.pid)], games: 0, want: ask, at: Date.now(), lane: laneOf(), label: (label ?? process.argv.slice(1).map((a) => basename(a)).join(' ')).replace(/\s+/g, ' ').slice(0, 100) };
  writeTicket(file, ticket);
  const release = () => rmSync(file, { force: true });
  process.once('exit', release);
  const t0 = Date.now();
  let said = 0;
  for (;;) {
    // A ticket stamped just before ours may still be on its way to disk.
    await sleep(said ? poll() : Math.min(poll(), 50));
    if (!existsSync(file)) writeTicket(file, ticket);
    const all = tickets(dir);
    const free = total - all.reduce((n, t) => n + t.games, 0);
    const waiting = all.filter((t) => !t.games);
    const place = waiting.findIndex((t) => t.name === name) + 1;
    if (place === 1 && free >= need) {
      // With others in line, the free places are shared with them.
      const share = Math.max(need, Math.floor(total / waiting.length));
      const games = Math.min(ask, free, share);
      writeTicket(file, { ...ticket, games, since: Date.now() });
      if (said) log(`games: got ${games} of ${ask} asked after ${Math.round((Date.now() - t0) / 1000)}s`);
      else if (games < want) log(`games: playing ${games} at once, not ${want} (this machine's pool is ${total})`);
      const children = [], since = Date.now();
      return {
        games,
        // A child that outlives this process keeps the places, as long as any of them lives. It is in the
        // ticket before the command runs, so no kill of this process leaves it playing without them.
        spawn: (cmd, args, { stdio = 'pipe', ...options } = {}) => {
          const three = Array.isArray(stdio) ? stdio : [stdio, stdio, stdio];
          const child = spawn('/bin/sh', ['-c', GATE, 'sh', cmd, ...args], { ...options, stdio: [...three, 'pipe'] });
          if (child.pid) { children.push([child.pid, started(child.pid)]); writeTicket(file, { ...ticket, games, since, children }); }
          child.stdio[3]?.on('error', () => {}).end('go\n');
          return child;
        },
        release,
      };
    }
    if (place !== said) {
      log(`games: waiting, number ${place} in line for ${ask} of ${total} places (${Math.max(0, free)} free); node scripts/tools/game-pool.mjs status`);
      said = place;
    }
    if (Date.now() - t0 >= waitMax()) { release(); throw Object.assign(new Error(`no place in ${Math.round(waitMax() / 1000)}s`), { code: 'GAME_WAIT' }); }
  }
}

const age = (ms) => { const s = Math.round(ms / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m${s % 60}s` : `${s}s`; };

export function statusLines(all = tickets(), at = Date.now()) {
  const playing = all.filter((t) => t.games), waiting = all.filter((t) => !t.games);
  const lines = [`games: ${playing.reduce((n, t) => n + t.games, 0)} of ${slots()} places taken, ${waiting.length} waiting`];
  for (const t of [...playing].sort((a, b) => a.lane.localeCompare(b.lane))) lines.push(`  ${t.lane}: ${t.games} playing for ${age(at - t.since)}, ${t.label}`);
  waiting.forEach((t, i) => lines.push(`  waiting ${i + 1}: ${t.lane} wants ${t.want}, ${age(at - t.at)}, ${t.label}`));
  return lines;
}

async function githubLine() {
  try {
    const { SLOTS, shardsHeld } = await import('../remote-queue.mjs');
    const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000, maxBuffer: 1 << 26 });
    const held = await shardsHeld(gh);
    return `GitHub: ${Math.max(0, SLOTS - held)} of ${SLOTS} places free (scripts/remote-balance.mjs)`;
  } catch {
    return 'GitHub: could not read its places';
  }
}

async function main(argv) {
  const fail = (message) => { console.error(`game-pool: ${message}\n${USAGE}`); process.exit(2); };
  if (argv.includes('--help') && !argv.includes('--')) { console.log(USAGE); return; }
  if (argv[0] === 'status') {
    if (argv.length > 1) fail(`unrecognised argument ${argv[1]}`);
    console.log(statusLines().join('\n'));
    if (!process.env.HITL_GAME_NO_GITHUB) console.log(await githubLine());
    return;
  }
  if (argv[0] !== 'run') fail('the first argument is run or status');
  const cut = argv.indexOf('--');
  const command = cut < 0 ? [] : argv.slice(cut + 1);
  if (!command.length) fail('run wants -- and then the command');
  let want = 1, label;
  for (let i = 1; i < cut; i += 2) {
    if (argv[i] === '--games') want = Number(argv[i + 1]);
    else if (argv[i] === '--label' && i + 1 < cut) label = argv[i + 1];
    else fail(`unrecognised argument ${argv[i]}`);
  }
  if (!Number.isSafeInteger(want) || want < 1) fail('--games must be a positive whole number');
  let lease;
  try { lease = await takeGames(want, { label: label ?? command.join(' ') }); } catch (e) {
    console.error(`game-pool: ${e.message}`);
    process.exit(e.code === 'GAME_WAIT' ? 75 : 1);
  }
  const [cmd, ...args] = command.map((a) => a.replaceAll('{games}', String(lease.games)));
  // A signal to this process alone is passed on; one to the whole group reaches the child by itself.
  // Listening starts before the command does, so none lands in between.
  let child;
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child?.kill(sig));
  child = lease.spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, HITL_GAME_HELD: String(lease.games) } });
  child.on('error', (e) => { console.error(`game-pool: ${e.message}`); lease.release(); process.exit(127); });
  child.on('exit', (code, signal) => { lease.release(); process.exit(code ?? 128 + constants.signals[signal]); });
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
