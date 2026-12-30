// A balance or pair run played on GitHub's runners instead of this machine.
//
//   node scripts/remote-balance.mjs balance [balance.js options] [--ref <ref>]
//   node scripts/remote-balance.mjs pair [pair.js options]          (--a and --b take a ref or a checkout)
//   node scripts/remote-balance.mjs exec [--ref <ref>] -- <command> ({shard} and {shards} are filled in)
//   node scripts/remote-balance.mjs tests --pr <n>    (the balance and era exit tests, on the PR merged into main)
//   either: [--shards N] [--min-shards N] [--start] [--fetch <run id>] [--workflow-ref <branch>]
//
// --wip (balance, pair, exec) plays a checkout as it stands, uncommitted rules included: it goes up as
// a commit on a wip/remote-* branch that is deleted when the command ends.
//
// With fewer shards free than asked for, balance and pair take the free ones once they are at least half
// (--min-shards moves that): their seeds are only split differently. exec takes fewer only with
// --min-shards, since a command may depend on the count.
//
// .github/workflows/balance.yml calls the same file as `ci plan`, `ci shard <i>` and `ci join`: the
// seeds are split over a matrix, each shard plays them with the ref's own sim, and the join job reports
// through balance.js or pair.js, so the table and JSON are the local tools' own.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFields, compare, markdown } from './events/pair-report.js';
import { SLOTS, clock, expectedEnd, hungShards, now, playing, shardsHeld, slowShards, stuckJobs, takeTurn, throughLimit } from './remote-queue.mjs';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/remote-balance.mjs <balance|pair|exec|tests --pr N> [options] [--shards N] [--min-shards N] [--start] [--fetch <run id>] [--workflow-ref <branch>] [--wip] [-- <command>]';
const MAX_SHARDS = 20;
const GAMES_PER_SHARD = 75;
// What a shard runs from this checkout inside the ref's tree, so an older ref can still be sharded.
const OVERLAY = ['scripts/balance.js', 'scripts/lib/timing.js', 'scripts/events/pair-report.js'];

const fail = (message, code = 2) => { console.error(`remote-balance: ${message}`); process.exit(code); };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 27, ...opts }).trim();
const git = (args, cwd = HARNESS) => run('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });

// Only commits on one of this repository's own branches are played. `lasting` leaves out the throwaway
// wip/ branches, which another run deletes when it ends.
function onABranch(sha, lasting = false) {
  try { return git(['branch', '-r', '--contains', sha]).split('\n').map((l) => l.trim()).some((l) => l.startsWith('origin/') && !(lasting && l.startsWith('origin/wip/'))); } catch { return false; }
}

// A pull request's merge commit is on no branch, so it is played when both its sides are: main's, and a
// head that is a branch of this repository, which a fork's never is.
function mergeOfBranches(sha) {
  try {
    try { git(['cat-file', '-e', `${sha}^{commit}`]); } catch { git(['fetch', '-q', 'origin', sha]); }
    const [, ...parents] = git(['rev-list', '--parents', '-n', '1', sha]).split(' ');
    return parents.length === 2 && parents.every((p) => onABranch(p));
  } catch { return false; }
}

// The balance and era exit tests, the long ones a review may want run: one shard for balance, the rest a
// part each of the exit games, which the join judges together.
const EXIT_PARTS = 7;
const TESTS = ['sh', '-c', `if [ {shard} = 0 ]; then npm run test:balance; else ERA_EXITS_PART={shard}/${EXIT_PARTS} npx vitest run tests/sim/era-exits.full.test.js; fi`];
const EXIT_JUDGE = 'tests/sim/era-exits-judge.mjs';

// The spec that plays them on a pull request as merged into main. A runner installs and runs that code, so
// a fork or an author outside main's scripts/ci-trusted is refused before anything is started.
async function testsOfPr(got) {
  const pr = Number(got.pr);
  if (!Number.isSafeInteger(pr) || pr < 1) fail('--pr must be a pull request number');
  let view;
  try { view = JSON.parse(await gh(['pr', 'view', String(pr), '--json', 'isCrossRepository,author,state,headRefOid'])); } catch { fail(`cannot read pull request ${pr}`); }
  if (view.isCrossRepository) fail(`#${pr} is from a fork; its code is not run`);
  try { git(['fetch', '-q', 'origin', 'main']); } catch { fail('cannot fetch origin/main'); }
  const trusted = git(['show', 'origin/main:scripts/ci-trusted']).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!trusted.includes(view.author?.login)) fail(`#${pr} is by ${view.author?.login}, who is not in scripts/ci-trusted; its code is not run`);
  if (view.state !== 'OPEN') fail(`#${pr} is ${String(view.state).toLowerCase()}`);
  let merge;
  try { git(['fetch', '-q', 'origin', `refs/pull/${pr}/merge`]); merge = git(['rev-parse', 'FETCH_HEAD']); } catch { fail(`#${pr} has no merged head (a conflict with main?)`); }
  // GitHub remakes the merge some time after a push.
  if (git(['rev-parse', `${merge}^2`]) !== view.headRefOid) fail(`GitHub has not merged #${pr}'s head ${view.headRefOid.slice(0, 8)} yet; try again shortly`);
  console.log(`remote-balance: #${pr} at ${view.headRefOid.slice(0, 8)}, merged with main ${git(['rev-parse', `${merge}^1`]).slice(0, 8)} as ${merge.slice(0, 8)}`);
  return { kind: 'exec', command: TESTS, judge: EXIT_JUDGE, b: merge, pr, shards: EXIT_PARTS + 1, options: {} };
}

function node(args, cwd, env = {}) {
  const r = spawnSync(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 27, env: { ...process.env, ...env } });
  process.stdout.write(r.stdout ?? '');
  if (r.status !== 0) fail(`${args[0]} exited ${r.status}`, 1);
  return r.stdout;
}

// ---- on the runner -------------------------------------------------------------------------------

function tree(spec, side) {
  const dir = join(process.env.RUNNER_TEMP, `side-${side}`);
  if (!existsSync(dir)) {
    git(['worktree', 'add', '-q', '--detach', dir, spec[side]]);
    // A balance run's side a is main as it is (--baseline main), and plays with its own harness, as locally.
    if (spec.kind === 'balance' && side !== 'a') for (const f of OVERLAY) { mkdirSync(dirname(join(dir, f)), { recursive: true }); copyFileSync(join(HARNESS, f), join(dir, f)); }
  }
  return dir;
}

// --set, --play and --training try something on the branch's side only: main plays without them.
const balanceArgs = (o, side) => ['--seeds', String(o.seeds), '--bots', o.bots.join(','), '--start-era', o.startEra ?? 'classic', '--start-mode', o.startMode,
  ...(side === 'a' ? [] : [...(o.training ? ['--training', o.training] : []), ...(o.plays ?? []).flatMap((s) => ['--play', s]), ...o.sets.flatMap((s) => ['--set', s])])];
const pairArgs = (o) => ['--seeds', String(o.seeds), '--bots', o.bots.join(','), ...(o.startEra ? ['--start-era', o.startEra] : []), ...(o.fields ? ['--fields', o.fields] : [])];

function ci(step, index) {
  const spec = JSON.parse(process.env.SPEC);
  const sides = ['a', 'b'].filter((s) => spec[s]);
  const trusted = (sha) => onABranch(sha) || (spec.pr !== undefined && mergeOfBranches(sha));
  // A branch that merges during a run is deleted, and the checkout holds main as it was when the run
  // started, so a commit that fails is looked for again against main as it is now.
  const playable = (sha) => {
    if (trusted(sha)) return true;
    try { git(['fetch', '-q', 'origin', '+refs/heads/main:refs/remotes/origin/main']); } catch { return false; }
    return trusted(sha);
  };
  for (const s of sides) if (!/^[0-9a-f]{40}$/.test(spec[s]) || !playable(spec[s])) fail(`side ${s} (${spec[s]}) is not a commit on a branch of this repository`);
  if (step === 'plan') {
    // A balance.js without the option would ignore it and play the bots as they are.
    for (const [name, wanted, code] of [['training', spec.options?.training, "arg('training'"], ['play', spec.options?.plays?.length, "'--play'"]]) {
      if (wanted && !readFileSync(join(HARNESS, 'scripts/balance.js'), 'utf8').includes(code)) {
        fail(`--${name}: the runner's scripts/balance.js has no such option; start the run with --workflow-ref <a branch that has it>`);
      }
    }
    appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(Array.from({ length: spec.shards }, (_, i) => i))}\n`);
    return;
  }
  const parts = join(process.env.RUNNER_TEMP, 'parts');
  const o = spec.options;
  if (step === 'shard' && spec.kind === 'exec') {
    const i = Number(index);
    mkdirSync(parts, { recursive: true });
    const dir = tree(spec, 'b');
    const [cmd, ...args] = spec.command.map((a) => a.replaceAll('{shards}', String(spec.shards)).replaceAll('{shard}', String(i)));
    // Only a command that is more than plain node needs the packages.
    if (cmd !== 'node') execFileSync('npm', ['ci'], { cwd: dir, stdio: 'inherit' });
    const r = spawnSync(cmd, args, { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 27 });
    process.stdout.write(r.stdout ?? '');
    // The join job reports a failed command with its output, so the shard itself passes.
    writeFileSync(join(parts, `b-${i}.out`), r.stdout ?? '');
    writeFileSync(join(parts, `b-${i}.code`), String(r.status ?? 1));
    return;
  }
  if (step === 'shard') {
    const i = Number(index);
    for (const side of sides) {
      mkdirSync(parts, { recursive: true });
      const out = join(parts, `${side}-${i}.json`);
      if (spec.kind === 'balance') node(['scripts/balance.js', ...balanceArgs(o, side), '--jobs', '4', '--shard', `${i}/${spec.shards}`, '--part-out', out], tree(spec, side));
      else {
        const PAIR_SPEC = JSON.stringify({ bots: o.bots, seeds: o.seeds, jobs: 4, fields: parseFields(o.fields ?? ''), startEra: o.startEra, shard: [i, spec.shards] });
        node([join(HARNESS, 'scripts/events/pair.js'), '--side', tree(spec, side), '--out', out], HARNESS, { PAIR_SPEC, PAIR_SIDE_NAME: side });
      }
    }
    return;
  }
  const out = join(process.env.RUNNER_TEMP, 'result');
  mkdirSync(out, { recursive: true });
  const json = join(out, 'result.json');
  let table;
  if (spec.kind === 'exec') {
    const shards = Array.from({ length: spec.shards }, (_, i) => i);
    table = shards.map((i) => readFileSync(join(parts, `b-${i}.out`), 'utf8')).join('');
    let code = Math.max(...shards.map((i) => Number(readFileSync(join(parts, `b-${i}.code`), 'utf8'))));
    // A judge is a plain node file of the ref's, run on every shard's output together.
    if (spec.judge) {
      const all = join(out, 'shards.txt');
      writeFileSync(all, table);
      const r = spawnSync(process.execPath, [spec.judge, all], { cwd: tree(spec, 'b'), stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 27 });
      process.stdout.write(r.stdout ?? '');
      table += `\n${r.stdout ?? ''}`;
      code = Math.max(code, r.status ?? 1);
    }
    writeFileSync(join(out, 'exit.txt'), String(code));
  } else if (spec.kind === 'pair') {
    table = node([join(HARNESS, 'scripts/events/pair.js'), ...pairArgs(o), '--a', tree(spec, 'a'), '--b', tree(spec, 'b'), '--parts', parts, '--json', json], HARNESS);
  } else {
    const report = (side, extra) => {
      const dir = join(process.env.RUNNER_TEMP, `parts-${side}`);
      mkdirSync(dir, { recursive: true });
      for (const f of readdirSync(parts)) if (f.startsWith(`${side}-`)) copyFileSync(join(parts, f), join(dir, f));
      return node(['scripts/balance.js', ...balanceArgs(o, side), '--parts', dir, ...extra], tree(spec, side));
    };
    if (spec.a) report('a', ['--json', join(out, 'base.json')]);
    table = report('b', ['--json', json, ...(spec.a ? ['--baseline', join(out, 'base.json')] : [])]);
  }
  writeFileSync(join(out, 'table.txt'), table);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${sides.map((s) => `${s}: \`${spec[s]}\``).join('  ')}\n\n\`\`\`\n${table.slice(-200000)}\`\`\`\n`);
}

// ---- on this machine -----------------------------------------------------------------------------

function parse(argv) {
  const kind = argv[0];
  if (kind === 'exec') {
    const cut = argv.indexOf('--');
    const command = cut < 0 ? [] : argv.slice(cut + 1);
    if (!command.length) fail(`exec wants -- and then the command\n${USAGE}`);
    return { ...parseOptions(kind, argv.slice(0, cut), ['shards', 'min-shards', 'fetch', 'workflow-ref', 'ref', 'front', 'wip', 'start-within', 'finish-within']), command };
  }
  if (kind === 'tests') {
    const got = parseOptions(kind, argv, ['pr', 'fetch', 'workflow-ref', 'start-within', 'finish-within']);
    if (got.pr === undefined && got.fetch === undefined) fail(`tests wants --pr <number>\n${USAGE}`);
    return got;
  }
  if (kind !== 'balance' && kind !== 'pair') fail(`the first argument is balance, pair, exec or tests\n${USAGE}`);
  const common = ['seeds', 'bots', 'start-era', 'json', 'jobs', 'shards', 'min-shards', 'fetch', 'workflow-ref', 'wip'];
  return parseOptions(kind, argv, [...common, ...(kind === 'balance' ? ['start-mode', 'set', 'play', 'training', 'baseline', 'ref'] : ['a', 'b', 'fields', 'screen', 'expect', 'timeout'])]);
}

function parseOptions(kind, argv, names) {
  const known = new Set(names);
  const got = { kind, sets: [], plays: [] };
  for (let i = 1; i < argv.length; i++) {
    const name = /^--([a-z-]+)$/.exec(argv[i])?.[1];
    if (name === 'start') { got.start = true; continue; }
    if (!name || !known.has(name)) fail(`unrecognised argument ${argv[i]}\n${USAGE}`);
    if (name === 'front' || name === 'wip') { got[name] = true; continue; }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) fail(`--${name} needs a value`);
    if (name === 'set') got.sets.push(value); else if (name === 'play') got.plays.push(value); else got[name] = value;
  }
  return got;
}

// Branches made for --wip, there only while this process runs.
const throwaway = [];
process.on('exit', () => {
  for (const branch of throwaway.splice(0)) {
    try { git(['push', '-q', '--no-verify', 'origin', `:refs/heads/${branch}`]); console.error(`remote-balance: deleted ${branch}`); } catch {
      let there = true;
      try { there = git(['ls-remote', '--heads', 'origin', branch]) !== ''; } catch { /* say it may be */ }
      if (there) console.error(`remote-balance: could not delete ${branch}; delete it with: git push --no-verify origin :${branch}`);
    }
  }
});

// The checkout at `dir` as a commit GitHub has: its tracked files as they stand, and new files under
// src, scripts and tests. Its own index is left alone. The pre-push tests are skipped, since rules being
// tried need not pass them.
function snapshot(dir) {
  const top = git(['rev-parse', '--show-toplevel'], dir);
  const scratch = mkdtempSync(join(tmpdir(), 'remote-wip-'));
  let sha;
  try {
    const index = join(scratch, 'index');
    copyFileSync(resolve(top, git(['rev-parse', '--git-path', 'index'], top)), index);
    const own = (args) => run('git', args, { cwd: top, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_INDEX_FILE: index } });
    // -z, so a name git would quote comes through as it is.
    const names = (args) => own([...args, '-z']).split('\0').filter(Boolean);
    own(['add', '-u']);
    const added = names(['ls-files', '--others', '--exclude-standard']).filter((f) => /^(src|scripts|tests)\//.test(f));
    if (added.length) own(['add', '--', ...added]);
    const left = names(['ls-files', '--others', '--exclude-standard']);
    if (left.length) console.log(`remote-balance: --wip leaves out new files outside src, scripts and tests: ${left.slice(0, 10).join(', ')}${left.length > 10 ? ` and ${left.length - 10} more` : ''}`);
    const tree = own(['write-tree']);
    const changed = names(['diff', '--name-only', 'HEAD', tree]);
    sha = changed.length ? own(['commit-tree', tree, '-p', 'HEAD', '-m', 'chore: a working copy for a remote run']) : own(['rev-parse', 'HEAD']);
    if (changed.length) console.log(`remote-balance: --wip plays ${sha.slice(0, 8)}, HEAD with ${changed.length} file(s) changed: ${changed.slice(0, 10).join(', ')}${changed.length > 10 ? ' ...' : ''}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (onABranch(sha, true)) return sha;
  const branch = `wip/remote-${process.pid}-${Date.now().toString(36)}-${throwaway.length}`;
  // Noted first, so an interrupted push is cleared too.
  throwaway.push(branch);
  try { run('git', ['push', '-q', '--no-verify', 'origin', `${sha}:refs/heads/${branch}`], { cwd: top, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) {
    fail(`--wip could not push ${branch}: ${String(e.stderr ?? e.message).trim()}`, 1);
  }
  return sha;
}

const isCheckout = (value) => existsSync(value) && statSync(value).isDirectory();

// A ref, or a checkout's HEAD when the value is a directory, as a commit GitHub has. With --wip a
// checkout, or HEAD for this one, is taken as it stands.
function commit(value, flag, wip) {
  let sha;
  const checkout = isCheckout(value);
  if (wip && (checkout || value === 'HEAD')) return snapshot(checkout ? value : HARNESS);
  if (checkout) {
    if (git(['status', '--porcelain', '--untracked-files=no', '--', 'src', 'scripts'], value)) fail(`${flag}: that checkout has uncommitted changes in src or scripts; commit and push them, or pass --wip`);
    sha = git(['rev-parse', 'HEAD'], value);
  } else {
    try { sha = git(['rev-parse', `${value}^{commit}`]); } catch { fail(`${flag}: unknown ref ${value}`); }
  }
  if (!onABranch(sha)) fail(`${flag}: ${sha.slice(0, 8)} is on no branch of origin; push it first`);
  return sha;
}

const shardCount = (value, flag = '--shards') => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > 256) fail(`${flag} must be 1 to 256`);
  return n;
};

async function build(got) {
  if (got.kind === 'tests') return testsOfPr(got);
  if (got.wip && got.start) fail('--wip cannot go with --start: its branch is deleted when this command ends');
  const sides = got.kind === 'pair' ? [got.a ?? 'origin/main', got.b ?? 'HEAD'] : [got.ref ?? 'HEAD'];
  if (got.wip && !sides.some((v) => v === 'HEAD' || isCheckout(v))) fail(`--wip: no side is this checkout or another (${sides.join(', ')}), so no working copy would be played; drop --wip, or give a checkout or HEAD`);
  if (got.kind === 'exec') {
    // Runs started together can collide on the fetch; the commit is still checked against origin's branches.
    try { git(['fetch', '-q', 'origin']); } catch { console.log('remote-balance: could not fetch origin; going by what is already here'); }
    return { kind: 'exec',command: got.command, b: commit(got.ref ?? 'HEAD', '--ref', got.wip), shards: shardCount(got.shards ?? 1), options: {} };
  }
  const { BOTS } = await import('../src/sim/bots.js');
  const seeds = Number(got.seeds ?? (got.kind === 'pair' ? 300 : 100));
  if (!Number.isSafeInteger(seeds) || seeds < 1) fail('--seeds must be a positive whole number');
  // Bots are named by the ref, which may have ones this checkout lacks; only the default list is read here.
  const bots = (got.bots ?? Object.keys(BOTS).join(',')).split(',');
  if (got.fields) { try { parseFields(got.fields); } catch (e) { fail(`--fields: ${e.message}`); } }
  if (got.screen) console.log('remote-balance: --screen is a local shortcut; the whole run is played');
  try { git(['fetch', '-q', 'origin']); } catch { fail('cannot fetch origin'); }
  const spec = { kind: got.kind, options: { seeds, bots, sets: got.sets, plays: got.plays, startMode: got['start-mode'] ?? 'garage', startEra: got['start-era'] ?? null, training: got.training ?? null, fields: got.fields ?? null } };
  if (got.kind === 'pair') {
    spec.a = commit(got.a ?? 'origin/main', '--a', got.wip);
    spec.b = commit(got.b ?? 'HEAD', '--b', got.wip);
  } else {
    if (got.baseline === 'main') spec.a = commit('origin/main', '--baseline main');
    else if (got.baseline && !existsSync(got.baseline)) fail('cannot read baseline JSON');
    spec.b = commit(got.ref ?? 'HEAD', '--ref', got.wip);
  }
  const games = seeds * bots.length * (spec.a ? 2 : 1);
  spec.shards = shardCount(got.shards ?? Math.min(MAX_SHARDS, Math.ceil(games / GAMES_PER_SHARD)));
  return spec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ghNow = (args) => run('gh', args, { cwd: HARNESS, stdio: ['ignore', 'pipe', 'pipe'] });
// When a spent API limit resets. Asking costs nothing; with no limit spent out it is the short-burst one.
function resetAt() {
  try {
    const { core, graphql } = JSON.parse(ghNow(['api', 'rate_limit'])).resources;
    const spent = [core, graphql].filter((r) => r?.remaining === 0);
    if (spent.length) return Math.max(...spent.map((r) => r.reset)) * 1000 + 5000;
  } catch { /* the short wait below, then ask again */ }
  return Date.now() + 60000;
}
const gh = (args) => throughLimit(() => ghNow(args), resetAt);

// `asked` is called with the run's tag once GitHub may hold the run, before its id is known.
async function dispatch(spec, workflowRef, asked) {
  // The run's name says how many shards it holds, for the runs that wait behind it.
  const tag = `n${Math.min(spec.shards, SLOTS)}-${process.pid}-${Date.now().toString(36)}`;
  try {
    await gh(['workflow', 'run', 'balance.yml', '--ref', workflowRef ?? 'main', '-f', `spec=${JSON.stringify(spec)}`, '-f', `tag=${tag}`, '-f', `node=${process.versions.node}`]);
  } catch (e) {
    // A gh killed by a signal (Ctrl-C reaches it too) may have started the run already.
    if (!e.signal) fail(`GitHub would not start the run: ${String(e.stderr ?? e.message).trim()}`, 1);
  }
  asked(tag);
  for (let i = 0; i < 40; i++) {
    await sleep(3000);
    // A list that fails is asked again: giving up here would leave the run playing with nobody to cancel it.
    let runs = [];
    try { runs = JSON.parse(await gh(['run', 'list', '--workflow', 'balance.yml', '--limit', '30', '--json', 'databaseId,displayTitle'])); } catch { /* next time round */ }
    const found = runs.find((r) => r.displayTitle === `balance ${tag}`);
    if (found) return String(found.databaseId);
  }
  fail(`the run was asked for but never appeared in \`gh run list\`; if it is there, cancel "balance ${tag}"`, 1);
}

const busy = () => shardsHeld(gh);

const RESTARTS = 2;
// Tests shorten the waits between looks at a run.
const pause = (ms) => sleep(Number(process.env.HITL_REMOTE_POLL_MS) || ms);

// Cancels the run and plays again only what had not finished, so finished shards are kept. Returns the
// run's view when it succeeded before the cancel landed, else nothing once the new attempt is up.
async function restart(id, attempt) {
  const look = async () => { try { return JSON.parse(await gh(['run', 'view', id, '--json', 'status,conclusion,jobs,url,attempt'])); } catch { return null; } };
  const until = async (ready) => {
    for (let i = 0; i < 40; i++) {
      await pause(5000);
      const view = await look();
      if (view && ready(view)) return view;
    }
    return null;
  };
  try { await gh(['run', 'cancel', id]); } catch { /* a run that has just ended refuses; the look below says */ }
  const ended = await until((v) => v.status === 'completed');
  if (!ended) fail(`run ${id} had a hung job and did not cancel`, 1);
  if (ended.conclusion === 'success') return ended;
  try { await gh(['run', 'rerun', id, '--failed']); } catch (e) { fail(`run ${id} had a hung job and could not be restarted: ${String(e.stderr ?? e.message).trim()}`, 1); }
  // Until the new attempt shows, the view is still the cancelled one.
  if (!await until((v) => v.attempt > attempt)) fail(`run ${id} was restarted and no new attempt appeared; cancel it if it is playing`, 1);
  return null;
}

// Waits for the run to end. With `startBy` (on `now`'s clock), a run with no shard playing by then is
// cancelled, and with `finishBy` so is one still going. A job hung in setup is restarted, and the run is
// cancelled when one hangs again after RESTARTS. A run that has ended is collected however late.
async function wait(id, startBy = Infinity, finishBy = Infinity) {
  let last = '';
  let told = 0;
  let errors = 0;
  let restarts = 0;
  const slow = new Set();
  for (;;) {
    let view;
    try { view = JSON.parse(await gh(['run', 'view', id, '--json', 'status,conclusion,jobs,url,attempt'])); errors = 0; } catch (e) {
      if (++errors >= 10) fail(`cannot read run ${id}: ${String(e.stderr ?? e.message).trim()}`, 1);
      await pause(30000);
      continue;
    }
    const done = view.jobs.filter((j) => j.status === 'completed').length;
    const line = `${view.status}, ${done}/${view.jobs.length} jobs done`;
    if (line !== last) console.log(`remote-balance: ${line}${last ? '' : ` (${view.url})`}`);
    last = line;
    if (view.status === 'completed') {
      const played = view.jobs.filter((j) => j.name.startsWith('play') && j.conclusion === 'success').map((j) => (Date.parse(j.completedAt) - Date.parse(j.startedAt)) / 1000);
      if (played.length) console.log(`remote-balance: slowest shard ${Math.round(Math.max(...played))}s`);
      return view;
    }
    const count = view.jobs.filter((j) => j.name.startsWith('play')).length;
    const ends = expectedEnd(view.jobs);
    playing(id, count, ends);
    // Said once, and again when it has moved by more than a few minutes.
    if (ends && Math.abs(ends - told) > 5 * 60000) { console.log(`remote-balance: expects to end about ${clock(ends)}`); told = ends; }
    const started = view.jobs.some((j) => j.name.startsWith('play') && ['in_progress', 'completed'].includes(j.status));
    const late = now() >= finishBy ? 'finish' : now() >= startBy && !started ? 'start playing' : null;
    for (const s of slowShards(view.jobs)) {
      if (slow.has(s.name)) continue;
      slow.add(s.name);
      console.log(`remote-balance: ${s.name} has been playing ${s.mins} min, far longer than the finished shards (longest ${s.longest} min)`);
    }
    const shards = hungShards(view.jobs).map((j) => j.name).join(', ');
    const stuck = stuckJobs(view.jobs).map((j) => j.name).join(', ');
    const hung = [shards && `${shards} hung before its play step`, stuck && `${stuck} stuck in a setup step`].filter(Boolean).join('; ');
    const again = hung && !late && restarts < RESTARTS;
    if (hung) console.log(`remote-balance: ${hung} (${view.url}); ${again ? `restarting what had not finished (${restarts + 1} of ${RESTARTS})` : 'cancelling the run'}`);
    if (again) {
      restarts++;
      const ended = await restart(id, view.attempt);
      if (ended) return ended;
      continue;
    }
    if (late || hung) {
      try { await gh(['run', 'cancel', id]); } catch { /* the message below still says why nothing came back */ }
      fail(hung ? `run ${id} had a hung job and was cancelled` : `run ${id} did not ${late} in time and was cancelled`, 1);
    }
    await pause(30000);
  }
}

async function local(argv) {
  const got = parse(argv);
  let id = got.fetch;
  const within = (name) => {
    if (got[name] === undefined) return Infinity;
    const seconds = Number(got[name]);
    if (!(seconds > 0)) fail(`--${name} must be a number of seconds`);
    return now() + seconds * 1000;
  };
  const startBy = within('start-within'), finishBy = within('finish-within');
  // An interrupted run cancels what this process started; a fetched one is left alone. Before GitHub has
  // been asked there is nothing to cancel; once it has, the first interrupt waits for the run's id and a
  // second one gives up on it.
  let asked = null, stop = null;
  const cancel = (code) => {
    try { ghNow(['run', 'cancel', id]); console.error(`remote-balance: cancelled run ${id}`); } catch { console.error(`remote-balance: could not cancel run ${id}`); }
    process.exit(code);
  };
  if (!got.fetch) for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(sig, () => {
      if (id) cancel(code);
      else if (asked && stop === null) stop = code;
      else {
        if (asked) console.error(`remote-balance: not waiting for the run's id; if it is in \`gh run list\`, cancel "balance ${asked}"`);
        process.exit(code);
      }
    });
  }
  if (!id) {
    const spec = await build(got);
    // The next in line sees this run on GitHub as soon as dispatch returns, so the place is given up there.
    // A release's is held until this process ends, so no other run starts while it plays.
    const min = got['min-shards'] !== undefined ? shardCount(got['min-shards'], '--min-shards') : got.kind === 'exec' || got.kind === 'tests' ? spec.shards : Math.ceil(spec.shards / 2);
    const leave = await takeTurn(busy, spec.shards, { front: got.front, deadline: startBy, min });
    if (!leave) fail('not started in time: the shards it wants are still taken', 1);
    // A run over the line's size keeps its own count; only one given fewer is cut to them.
    if (leave.shards < Math.min(spec.shards, SLOTS)) spec.shards = leave.shards;
    id = await dispatch(spec, got['workflow-ref'], (tag) => { asked = tag; });
    if (stop !== null) cancel(stop);
    if (!got.front) leave();
    console.log(`remote-balance: run ${id}, ${spec.shards} shard(s); ${['a', 'b'].filter((s) => spec[s]).map((s) => `${s} ${spec[s].slice(0, 8)}`).join(', ')}`);
    if (got.start) { console.log(`remote-balance: bring it back with --fetch ${id}`); return; }
  }
  const view = await wait(id, startBy, finishBy);
  if (view.conclusion !== 'success') {
    let log = '';
    try { log = (await gh(['run', 'view', id, '--log-failed'])).split('\n').slice(-30).join('\n'); } catch { /* the URL has it */ }
    fail(`run ${id} ended ${view.conclusion}: ${view.url}\n${log}`, 1);
  }
  const tmpRoot = join(homedir(), '.cache', 'hitl-ci', 'tmp');
  mkdirSync(tmpRoot, { recursive: true });
  const dir = mkdtempSync(join(tmpRoot, 'remote-balance-'));
  try {
    await gh(['run', 'download', id, '--name', 'result', '--dir', dir]);
    process.stdout.write(readFileSync(join(dir, 'table.txt'), 'utf8'));
    if (got.kind === 'exec' || got.kind === 'tests') {
      process.exitCode = Number(readFileSync(join(dir, 'exit.txt'), 'utf8'));
      console.error(`remote-balance: ${view.url}`);
      return;
    }
    const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
    if (got.json) copyFileSync(join(dir, 'result.json'), got.json);
    if (got.baseline && got.baseline !== 'main') {
      const base = JSON.parse(readFileSync(got.baseline, 'utf8'));
      const paired = compare(base.runs, result.runs);
      if (paired.onlyA.length || paired.onlyB.length) fail('baseline and run seed sets differ');
      console.log(markdown(paired, { a: `${base.startEra}/${base.startMode ?? 'garage'}`, b: `${result.startEra}/${result.startMode}` }));
    }
    console.log(`remote-balance: ${view.url}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const argv = process.argv.slice(2);
if (argv[0] === 'ci') ci(argv[1], argv[2]);
else if (!argv.length || argv.includes('--help') || argv.includes('-h')) console.log(USAGE);
else await local(argv);
