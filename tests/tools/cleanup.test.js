import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const TOOL = resolve(__dirname, '../../scripts/tools/cleanup.mjs');
let root, repo, cache, gh, sleeper;

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const at = (name) => join(root, name);
const branches = () => git(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n');
const age = (path, days) => { const t = new Date(Date.now() - days * 86400e3); utimesSync(path, t, t); };
const file = (path, bytes, days) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, Buffer.alloc(bytes, 1)); age(path, days); };
const worktree = (name, branch) => {
  git(repo, 'worktree', 'add', '-q', '-b', branch, at(name), 'main');
  git(repo, 'push', '-q', 'origin', branch);
  return at(name);
};
// The stand-in team led from the test's main checkout; the lanes it lists besides the lead.
const team = (...names) => {
  mkdirSync(at('teams/session-a'), { recursive: true });
  writeFileSync(at('teams/session-a/config.json'), JSON.stringify({ members: [{ name: 'team-lead', cwd: repo }, ...names.map((name) => ({ name }))] }));
};
const environment = (more) => ({ ...process.env, GH: gh, HITL_TEAMS_DIR: at('teams'), HITL_WORK_TRANSCRIPTS: at('sessions'), HITL_WORK_HOURS: at('work-hours'), ...more });
const run = (...args) => spawnSync(process.execPath, [TOOL, '--repo', repo, '--cache', cache, '--days', '0', '--scratch-hours', '0', ...args], { encoding: 'utf8', env: environment() });

beforeEach(() => {
  root = makeTemp('cleanup-test-');
  repo = at('game');
  cache = at('cache');
  gh = at('gh');
  writeFileSync(gh, '#!/bin/sh\necho \'[{"headRefName":"topic/open-pr"}]\'\n');
  chmodSync(gh, 0o755);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', at('origin.git')]);
  execFileSync('git', ['clone', '-q', at('origin.git'), repo], { stdio: 'ignore' });
  git(repo, 'config', 'user.email', 't@example.com');
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'commit.gpgsign', 'false');
  mkdirSync(join(repo, 'scripts/hooks/claude'), { recursive: true });
  writeFileSync(join(repo, 'scripts/hooks/claude/lanes.txt'), '# lanes\nart src/render/\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'base');
  git(repo, 'push', '-q', 'origin', 'HEAD:main');
  mkdirSync(join(cache, 'tmp'), { recursive: true });
  mkdirSync(at('sessions'));
  team();
});

afterEach(() => {
  sleeper?.kill('SIGKILL');
  sleeper = null;
  rmSync(root, { recursive: true, force: true });
});

// One of everything that must survive, and one of everything that may go.
function scene() {
  const done = worktree('done', 'topic/done');
  const loose = worktree('loose', 'topic/loose');
  writeFileSync(join(loose, 'scripts/hooks/claude/lanes.txt'), 'edited\n');
  const untracked = worktree('untracked', 'topic/untracked');
  writeFileSync(join(untracked, 'new-file'), 'x');
  const unpushed = worktree('unpushed', 'topic/unpushed');
  writeFileSync(join(unpushed, 'work'), 'x');
  git(unpushed, 'add', 'work');
  git(unpushed, 'commit', '-qm', 'work');
  const open = worktree('open', 'topic/open-pr');
  const lane = worktree('game-art', 'art/topic');
  const lab = worktree('game-artlab-x', 'topic/lab');
  const busy = worktree('busy', 'topic/busy');
  sleeper = spawn('sleep', ['600'], { cwd: busy, stdio: 'ignore' });
  git(repo, 'branch', 'topic/merged');
  git(repo, 'branch', 'lab/idea');
  const finished = join(cache, 'tmp', 'finished');
  file(join(finished, 'run.log'), 10, 2);
  age(finished, 2);
  const held = join(cache, 'tmp', 'held');
  execFileSync('git', ['clone', '-q', at('origin.git'), join(held, 'clone')], { stdio: 'ignore' });
  writeFileSync(join(held, 'clone', 'edit'), 'x');
  const foreign = join(cache, 'tmp', 'foreign');
  execFileSync('git', ['init', '-q', foreign]);
  return { done, loose, untracked, unpushed, open, lane, lab, busy, finished, held, foreign };
}

describe('cleanup', () => {
  it('only lists without --apply', () => {
    const s = scene();
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`would remove ${s.done}`);
    expect(r.stdout).toContain('would remove topic/merged');
    expect(r.stdout).toContain(`would remove ${s.finished}`);
    for (const path of Object.values(s)) expect(existsSync(path), path).toBe(true);
    expect(branches()).toContain('topic/merged');
  });

  it('removes what is safe and keeps loose edits, unpushed commits, work in use and protected checkouts', () => {
    const s = scene();
    const r = run('--apply');
    expect(r.status, r.stdout + r.stderr).toBe(0);
    for (const path of [s.done, s.finished]) expect(existsSync(path), path).toBe(false);
    for (const path of [s.loose, s.untracked, s.unpushed, s.open, s.lane, s.lab, s.busy, s.held, s.foreign]) expect(existsSync(path), `${path}\n${r.stdout}`).toBe(true);
    const left = branches();
    expect(left).not.toContain('topic/merged');
    for (const b of ['lab/idea', 'topic/loose', 'topic/unpushed', 'topic/open-pr', 'art/topic']) expect(left).toContain(b);
    expect(r.stdout).toContain(`kept ${s.loose}: 1 loose edit(s)`);
    expect(r.stdout).toContain(`kept ${s.unpushed}: 1 commit(s) not on GitHub`);
    expect(r.stdout).toContain(`kept ${s.busy}: in use`);
  });

  // Sessions that answered in each of these hours before now; a `refused` one holds only a limit's reply.
  const sessions = (hoursAgo, { refused = false } = {}) => {
    const dir = at(join('sessions', `${repo.replace(/[^a-zA-Z0-9]/g, '-')}-art`, 'run', 'subagents'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, refused ? 'refused.jsonl' : 'work.jsonl'), hoursAgo.map((h) => JSON.stringify({
      type: 'assistant', timestamp: new Date(Date.now() - h * 3600e3).toISOString(),
      message: { model: refused ? '<synthetic>' : 'a-model' }, ...(refused ? { isApiErrorMessage: true } : {}),
    })).join('\n'));
  };
  const hours = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => from - i);
  const worked = () => spawnSync(process.execPath, [TOOL, '--repo', repo, '--cache', cache, '--days', '14', '--scratch-hours', '24', '--apply'], { encoding: 'utf8', env: environment() });
  const scratchFolder = (hoursOld) => {
    const dir = join(cache, 'tmp', 'notes');
    file(join(dir, 'draft'), 10, hoursOld / 24);
    age(dir, hoursOld / 24);
    return dir;
  };

  it('keeps scratch through a three-day stop, limit refusals and all, and for a day of work after it', () => {
    const dir = scratchFolder(80);
    sessions(hours(120, 73));
    sessions(hours(72, 0), { refused: true });
    const stopped = worked();
    expect(stopped.status, stopped.stderr).toBe(0);
    expect(existsSync(dir), stopped.stdout).toBe(true);
    sessions(hours(5, 0));
    const back = worked();
    expect(existsSync(dir), back.stdout).toBe(true);
  });

  it('removes no scratch when the work history cannot be read, and starts the record again after a bad one', () => {
    const dir = scratchFolder(80);
    sessions(hours(30, 0));
    writeFileSync(at('work-hours'), 'not a record');
    const bad = worked();
    expect(existsSync(dir), bad.stdout).toBe(true);
    expect(bad.stdout).toContain('work history cannot be read');
    rmSync(at('sessions'), { recursive: true });
    const none = worked();
    expect(existsSync(dir), none.stdout).toBe(true);
    sessions(hours(30, 0));
    const again = worked();
    expect(existsSync(dir), again.stdout).toBe(false);
  });

  it('removes scratch once a day has been worked since it changed', () => {
    const dir = scratchFolder(80);
    sessions(hours(30, 0));
    const r = worked();
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(dir), r.stdout).toBe(false);
  });

  it('keeps what is newer than the age limit', () => {
    const s = scene();
    const r = run('--apply', '--days', '14', '--scratch-hours', '96');
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(s.done)).toBe(true);
    expect(existsSync(s.finished)).toBe(true);
    expect(branches()).toContain('topic/merged');
  });

  it('trims the oldest large cache entries, never a clone, a recent one or a small record', () => {
    const old = join(cache, 'gates', 'old'), newer = join(cache, 'gates', 'newer'), recent = join(cache, 'gates', 'recent');
    for (const [dir, days] of [[old, 9], [newer, 5], [recent, 0]]) { file(join(dir, 'log'), 2e6, days); age(dir, days); }
    const clone = join(cache, 'main-guard', 'clone', 'pack');
    file(clone, 2e6, 30);
    const record = join(cache, 'clip', 'a.pass');
    file(record, 10, 30);
    const kept = join(cache, 'keep', 'draft');
    file(kept, 2e6, 30);
    const r = run('--apply', '--cache-gb', '0.005');
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(old)).toBe(false);
    for (const path of [newer, recent, clone, record, kept]) expect(existsSync(path), `${path}\n${r.stdout}`).toBe(true);
  });

  it('keeps the guard logs of a commit a release-red issue names and of the newest release run', () => {
    const [titled, commented, latest, earlier, other] = ['aaaaaaa', 'bbbbbbb', 'ccccccc', 'ddddddd', 'eeeeeee'];
    const issue = { title: `release blocked at ${titled}1: test:full`, body: '', comments: [{ body: `failed on \`${commented}2\`` }] };
    writeFileSync(gh, `#!/bin/sh\n[ "$1" = issue ] && echo '${JSON.stringify([issue]).replaceAll('`', '')}' && exit\necho '[]'\n`);
    file(join(cache, 'release', `${earlier}${'0'.repeat(33)}.tsv`), 10, 5);
    file(join(cache, 'release', `${latest}${'0'.repeat(33)}.tsv`), 10, 3);
    const logs = (sha) => [`${sha}-steps`, `strict-${sha}`].map((n) => join(cache, 'main-guard', n));
    for (const sha of [titled, commented, latest, earlier, other]) for (const dir of logs(sha)) { file(join(dir, 'test.log'), 2e6, 9); age(dir, 9); }
    const r = run('--apply', '--cache-gb', '0');
    expect(r.status, r.stderr).toBe(0);
    for (const sha of [titled, commented, latest]) for (const dir of logs(sha)) expect(existsSync(dir), `${dir}\n${r.stdout}`).toBe(true);
    for (const sha of [earlier, other]) for (const dir of logs(sha)) expect(existsSync(dir), `${dir}\n${r.stdout}`).toBe(false);
  });

  it('removes nothing when the release-red issues cannot be listed', () => {
    const s = scene();
    writeFileSync(gh, '#!/bin/sh\n[ "$1" = issue ] && exit 1\necho \'[]\'\n');
    const r = run('--apply');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('release-red issues cannot be listed');
    expect(existsSync(s.done)).toBe(true);
    expect(existsSync(s.finished)).toBe(true);
  });

  it('leaves a large cache entry holding a read-only folder', () => {
    const entry = join(cache, 'gates', 'theirs'), locked = join(entry, 'locked');
    file(join(entry, 'log'), 2e6, 9);
    mkdirSync(locked);
    chmodSync(locked, 0o500);
    age(locked, 9);
    age(entry, 9);
    try {
      const r = run('--apply', '--cache-gb', '0');
      expect(r.status, r.stdout).toBe(0);
      expect(r.stdout).toContain(`kept ${entry}: not from this repo`);
      expect(existsSync(join(entry, 'log'))).toBe(true);
    } finally {
      chmodSync(locked, 0o700);
    }
  });

  it('exits 1 when a merged branch cannot be deleted', () => {
    git(repo, 'branch', 'topic/stuck');
    file(join(repo, '.git', 'refs', 'heads', 'topic', 'stuck.lock'), 1, 0);
    const r = run('--apply');
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('FAILED to remove topic/stuck');
  });

  it('removes nothing when the open PRs cannot be listed', () => {
    const s = scene();
    writeFileSync(gh, '#!/bin/sh\nexit 1\n');
    const r = run('--apply');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('cannot prove anything safe');
    for (const path of Object.values(s)) expect(existsSync(path), path).toBe(true);
    expect(branches()).toContain('topic/merged');
  });

  it('keeps a worktree git refuses to remove, with its branch and the scratch entry holding it', () => {
    execFileSync('git', ['init', '-q', '-b', 'main', at('sub')]);
    git(at('sub'), '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'sub');
    git(repo, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', at('sub'), 'sub');
    git(repo, 'commit', '-qm', 'submodule');
    git(repo, 'push', '-q', 'origin', 'HEAD:main');
    const outside = worktree('refused', 'topic/refused');
    const inScratch = worktree(join('cache', 'tmp', 'job', 'wt'), 'topic/job');
    // A submodule checked out and then dropped leaves its repository under the worktree's git directory,
    // which is enough for git to refuse the removal while the tree itself holds no second checkout.
    for (const dir of [outside, inScratch]) {
      git(dir, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'update', '--init');
      git(dir, 'submodule', '--quiet', 'deinit', '-f', 'sub');
    }
    const r = run('--apply');
    // Reported, but a folder that will not go is not the cleanup breaking.
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('FAILED to remove');
    for (const dir of [outside, inScratch]) expect(existsSync(dir), `${dir}\n${r.stdout}`).toBe(true);
    for (const b of ['topic/refused', 'topic/job']) expect(branches()).toContain(b);
  });

  it('leaves a scratch folder holding read-only folders alone, contents and permissions', () => {
    const theirs = join(cache, 'tmp', 'theirs'), locked = join(theirs, 'fixture');
    mkdirSync(locked, { recursive: true });
    writeFileSync(join(theirs, 'beside'), 'x');
    writeFileSync(join(locked, 'data'), 'x');
    chmodSync(locked, 0o500);
    try {
      const r = run('--apply');
      expect(r.status, r.stdout).toBe(0);
      expect(r.stdout).toContain(`kept ${theirs}: not from this repo`);
      for (const f of [join(theirs, 'beside'), join(locked, 'data')]) expect(existsSync(f), r.stdout).toBe(true);
      expect(statSync(locked).mode & 0o777).toBe(0o500);
    } finally {
      chmodSync(locked, 0o700);
    }
  });

  it('keeps a worktree holding another checkout with work in an ignored folder', () => {
    writeFileSync(join(repo, '.gitignore'), '.vite/\n');
    git(repo, 'add', '.gitignore');
    git(repo, 'commit', '-qm', 'ignore');
    git(repo, 'push', '-q', 'origin', 'HEAD:main');
    const holder = worktree('holder', 'topic/holder');
    const nested = join(holder, '.vite', 'perf-refs', 'abc');
    git(repo, 'worktree', 'add', '-q', '--detach', nested, 'main');
    writeFileSync(join(nested, 'work'), 'x');
    const scratchHolder = join(cache, 'tmp', 'clone');
    execFileSync('git', ['clone', '-q', at('origin.git'), scratchHolder], { stdio: 'ignore' });
    execFileSync('git', ['init', '-q', join(scratchHolder, '.vite', 'mine')]);
    const r = run('--apply');
    expect(r.status, r.stdout).toBe(0);
    for (const dir of [holder, nested, scratchHolder]) expect(existsSync(dir), `${dir}\n${r.stdout}`).toBe(true);
    expect(r.stdout).toContain(`holds another checkout, ${nested}`);
  });

  it('says how many ignored paths go with a worktree', () => {
    writeFileSync(join(repo, '.gitignore'), 'shots/\n');
    git(repo, 'add', '.gitignore');
    git(repo, 'commit', '-qm', 'ignore');
    git(repo, 'push', '-q', 'origin', 'HEAD:main');
    const done = worktree('done', 'topic/done');
    file(join(done, 'shots', 'a.png'), 10, 0);
    expect(run().stdout).toContain(`would remove ${done} (topic/done, 1 ignored path(s) go with it)`);
  });

  it("keeps a lane's checkout, and a sibling of it only until its work is merged", () => {
    const own = worktree('game-art', 'art/topic');
    const merged = worktree('game-art-done', 'art/done');
    const unmerged = worktree('game-art-more', 'art/more');
    git(unmerged, 'commit', '-q', '--allow-empty', '-m', 'more');
    git(unmerged, 'push', '-q', 'origin', 'art/more');
    const r = run('--apply');
    expect(r.status, r.stdout).toBe(0);
    expect(existsSync(own)).toBe(true);
    expect(existsSync(merged), r.stdout).toBe(false);
    expect(r.stdout).toContain(`kept ${unmerged}: a lane's sibling, not merged into main`);
  });

  it('keeps the checkout of a lane only the team lists, and every sibling when there is no team', () => {
    team('ui2', 'lab-outdoors');
    const listed = worktree('game-ui2', 'ui/two');
    const lab = worktree('game-art-outdoors', 'art/outdoors');
    // Not running and listed nowhere, but a numbered second of a lanes.txt lane.
    const second = worktree('game-art2', 'art/second');
    const nobody = worktree('game-helper', 'ui/three');
    let r = run('--apply');
    expect(r.status, r.stdout).toBe(0);
    for (const dir of [listed, lab, second])expect(existsSync(dir), `${dir}\n${r.stdout}`).toBe(true);
    expect(existsSync(nobody), r.stdout).toBe(false);
    const sibling = worktree('game-art-done', 'art/done');
    rmSync(at('teams'), { recursive: true });
    r = run('--apply');
    expect(existsSync(sibling), r.stdout).toBe(true);
    expect(existsSync(listed), r.stdout).toBe(true);
  });

  it('removes a checkout whose only local commit is a merge git makes again, not one edited by hand', () => {
    const branch = (name, file_) => {
      const dir = worktree(name, `topic/${name}`);
      writeFileSync(join(dir, file_), 'x');
      git(dir, 'add', file_);
      git(dir, 'commit', '-qm', name);
      git(dir, 'push', '-q', 'origin', `topic/${name}`);
    };
    branch('one', 'a');
    branch('two', 'b');
    const review = (name, edit) => {
      const dir = at(name);
      git(repo, 'worktree', 'add', '-q', '--detach', dir, 'topic/one');
      git(dir, 'merge', '-q', '--no-ff', '-m', 'try', 'topic/two');
      if (edit) {
        writeFileSync(join(dir, 'a'), 'by hand');
        git(dir, 'commit', '-q', '-a', '--amend', '--no-edit');
      }
      return dir;
    };
    const clean = review('review', false);
    const edited = review('edited', true);
    const r = run('--apply');
    expect(r.status, r.stdout).toBe(0);
    expect(existsSync(clean), r.stdout).toBe(false);
    expect(r.stdout).toContain(`kept ${edited}: 1 commit(s) not on GitHub`);
  });

  it('finishes a node_modules swap that was killed partway, leaving no loose edit', () => {
    writeFileSync(join(repo, '.gitignore'), 'node_modules\n.vite/\n');
    git(repo, 'add', '.gitignore');
    git(repo, 'commit', '-qm', 'ignore');
    git(repo, 'push', '-q', 'origin', 'HEAD:main');
    const install = (dir) => {
      mkdirSync(join(dir, 'node_modules/dep'), { recursive: true });
      writeFileSync(join(dir, 'node_modules/.package-lock.json'), JSON.stringify({ packages: { 'node_modules/dep': {} } }));
      writeFileSync(join(dir, 'node_modules/dep/package.json'), '1');
    };
    install(repo);
    const lane = worktree('game-art', 'art/swap');
    install(lane);
    const ino = (dir) => statSync(join(dir, 'node_modules/dep/package.json')).ino;
    // A cp that makes the hard links and then kills the tool.
    const bin = at('bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'cp'), '#!/bin/sh\n/bin/cp "$@"\n[ "$1" = -al ] && kill -9 $PPID\n');
    chmodSync(join(bin, 'cp'), 0o755);
    const killed = spawnSync(process.execPath, [TOOL, '--repo', repo, '--cache', cache, '--days', '0', '--scratch-hours', '0', '--apply'], { encoding: 'utf8', env: environment({ PATH: `${bin}:${process.env.PATH}` }) });
    expect(killed.signal).toBe('SIGKILL');
    expect(git(lane, 'status', '--porcelain')).toBe('');
    // Killed between the two renames: no install in place, the old one set aside.
    renameSync(join(lane, 'node_modules'), join(lane, '.vite', 'relink-old'));
    const r = run('--apply');
    expect(r.status, r.stdout).toBe(0);
    expect(ino(lane), r.stdout).toBe(ino(repo));
    expect(existsSync(join(lane, '.vite', 'relink-new'))).toBe(false);
    expect(existsSync(join(lane, '.vite', 'relink-old'))).toBe(false);
    expect(git(lane, 'status', '--porcelain')).toBe('');
  });

  it('replaces a copied node_modules with hard links, and leaves a different or dirty one', () => {
    writeFileSync(join(repo, '.gitignore'), 'node_modules\n.vite/\n');
    git(repo, 'add', '.gitignore');
    git(repo, 'commit', '-qm', 'ignore');
    git(repo, 'push', '-q', 'origin', 'HEAD:main');
    const install = (dir, version) => {
      mkdirSync(join(dir, 'node_modules/dep'), { recursive: true });
      writeFileSync(join(dir, 'node_modules/.package-lock.json'), JSON.stringify({ packages: { 'node_modules/dep': { version } } }));
      writeFileSync(join(dir, 'node_modules/dep/package.json'), version);
    };
    install(repo, '1');
    // Lanes' own checkouts stay, so what happens to their installs shows.
    const same = worktree('game-art', 'art/same');
    install(same, '1');
    const other = worktree('game-mods', 'topic/other');
    install(other, '2');
    const dirty = worktree('game-tools2', 'topic/dirty');
    install(dirty, '1');
    writeFileSync(join(dirty, 'new-file'), 'x');
    const ino = (dir) => statSync(join(dir, 'node_modules/dep/package.json')).ino;
    expect(run().stdout).toContain(`the copy at ${join(same, 'node_modules')}`);
    expect(ino(same)).not.toBe(ino(repo));
    const r = run('--apply');
    expect(r.status, r.stdout).toBe(0);
    expect(ino(same), r.stdout).toBe(ino(repo));
    expect(statSync(join(same, 'node_modules/.package-lock.json')).ino).not.toBe(statSync(join(repo, 'node_modules/.package-lock.json')).ino);
    expect(ino(other)).not.toBe(ino(repo));
    expect(ino(dirty)).not.toBe(ino(repo));
    expect(r.stdout).toContain(`kept ${join(dirty, 'node_modules')}: loose edits`);
    expect(existsSync(join(same, '.vite', 'relink-old'))).toBe(false);
    expect(git(same, 'status', '--porcelain')).toBe('');
  });

  it('refuses a blank number', () => {
    const s = scene();
    for (const value of ['', ' ']) {
      const r = run('--apply', '--days', value);
      expect(r.status, r.stdout).toBe(2);
    }
    expect(existsSync(s.done)).toBe(true);
  });

  it('refuses a bad argument', () => {
    const r = run('--aply');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage:');
  });

  // A caller passes the age from a variable and deletes what is older than the printed time.
  it.each(['', ' ', '0', '-1', 'soon', '1e3', 'Infinity', undefined])('work-clock prints 0 and exits 2 for the age %j', (value) => {
    const args = [resolve(__dirname, '../../scripts/tools/work-clock.mjs'), 'cutoff', ...(value === undefined ? [] : [value])];
    const r = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, HITL_WORK_TRANSCRIPTS: at('sessions'), HITL_WORK_HOURS: at('work-hours') } });
    expect(r.status, r.stdout).toBe(2);
    expect(r.stdout).toBe('0\n');
    expect(r.stderr).toContain('usage:');
  });
});
