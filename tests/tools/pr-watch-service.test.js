import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeTemp, toolTmp } from '../../scripts/tools/tmp.mjs';
import { affectsSomeone, authorLane, codeStamp, failingChecks, findTeam, pushedLanes, siteLane, worktreeBranches } from '../../scripts/tools/pr-watch-service.mjs';

const SERVICE = resolve(__dirname, '../../scripts/tools/pr-watch-service.mjs');
const MEMBERS = ['team-lead', 'reviewer', 'reviewer2', 'tools', 'tools2', 'integrator', 'sim', 'art', 'ui', 'video'];

const run_ = (name, c) => ({ __typename: 'CheckRun', name, status: c === 'PENDING' ? 'IN_PROGRESS' : 'COMPLETED', conclusion: c === 'PENDING' ? '' : c });
// `smoke` carries the state given; `commits` always passes.
const pr = (number, branch, over = {}, smoke = 'SUCCESS', review = null) => ({
  number, title: `t${number}`, state: 'OPEN', baseRefName: 'main', isDraft: false, isCrossRepository: false, labels: [], mergeable: 'MERGEABLE',
  headRefOid: `${number}`.padEnd(40, 'a'), headRefName: branch, author: { login: 'justinlindh' },
  statusCheckRollup: [run_('commits', 'SUCCESS'), run_('smoke', smoke), ...(review ? [{ __typename: 'StatusContext', context: 'review', state: review }] : [])],
  ...over,
});

// A fake gh on PATH that answers from world.json: { prs, closed: { n: {state, mergeCommit} }, verdict }.
function setup() {
  const dir = mkdtempSync(join(toolTmp(), 'pr-watch-test-'));
  const fake = join(dir, 'fake-gh.mjs');
  writeFileSync(fake, `import { readFileSync } from 'node:fs';
const w = JSON.parse(readFileSync(${JSON.stringify(join(dir, 'world.json'))}, 'utf8'));
const a = process.argv.slice(2), s = a.join(' ');
// The site repository (-R or a repos/ path naming it) answers from site and siteClosed.
const site = s.includes('humanintheloopgame-site'), prs = (site ? w.site : w.prs) ?? [], closed = (site ? w.siteClosed : w.closed) ?? {};
if (a[0] === 'pr' && a[1] === 'list') console.log(JSON.stringify(prs));
else if (a[0] === 'pr' && a[1] === 'view') { const c = prs.find((p) => String(p.number) === a[2]) ?? closed[a[2]]; if (!c) process.exit(1); console.log(JSON.stringify(c)); }
else if (s.includes('/protection')) console.log(JSON.stringify({ required_status_checks: { contexts: site ? ['check', 'commits', 'review'] : ['commits', 'smoke', 'review'] } }));
// wait-for's verdict query prints "changes <sha> <login> <url>"; the service's prints "<sha> <login> <url>".
else if (s.includes('/reviews') && s.includes('then "changes"')) console.log(w.verdict ? 'changes ' + w.verdict : '');
else if (s.includes('/reviews') && s.includes('user.login')) console.log(w.verdict ?? '');
else if (s.includes('/comments')) console.log('[]');
else console.log('');
`);
  writeFileSync(join(dir, 'gh'), `#!/bin/sh\nexec node ${fake} "$@"\n`);
  chmodSync(join(dir, 'gh'), 0o755);
  const team = join(dir, 'teams', 'session-x');
  mkdirSync(join(team, 'inboxes'), { recursive: true });
  writeFileSync(join(team, 'config.json'), JSON.stringify({ createdAt: 1, members: MEMBERS.map((name) => ({ name })) }));
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, HITL_TEAMS_DIR: join(dir, 'teams'), HITL_PR_WATCH_STATE: join(dir, 'state.json'), HITL_BRANCH_LANES: join(dir, 'branch-lanes'),
    HITL_PR_WATCH_LOG: join(dir, 'watch.log'), HITL_PR_SNAPSHOT: join(dir, 'snap.json') };
  const world = (w) => writeFileSync(join(dir, 'world.json'), JSON.stringify(w));
  const run = (...args) => spawnSync(process.execPath, [SERVICE, ...args], { env, encoding: 'utf8', timeout: 60000 });
  const once = (...args) => run('--once', ...args);
  const inbox = (name) => { try { return JSON.parse(readFileSync(join(team, 'inboxes', `${name}.json`), 'utf8')); } catch { return []; } };
  // What a lane's harness does on delivery: empties the inbox.
  const drain = () => { for (const n of MEMBERS) if (existsSync(join(team, 'inboxes', `${n}.json`))) writeFileSync(join(team, 'inboxes', `${n}.json`), '[]'); };
  const told = () => Object.fromEntries(MEMBERS.map((n) => [n, inbox(n).map((m) => m.text)]).filter(([, t]) => t.length));
  const empty = () => writeFileSync(join(dir, 'state.json'), JSON.stringify({ sent: {}, open: {}, assigned: {}, next: 0, pending: [] }));
  return { dir, team, world, run, once, inbox, drain, told, empty, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const PRS = [
  pr(1, 'tools/a'), pr(2, 'ui/b'),
  pr(3, 'integ/c', {}, 'FAILURE'), pr(4, 'sim/d', {}, 'SUCCESS', 'FAILURE'), pr(5, 'art/e', { mergeable: 'CONFLICTING' }, 'PENDING'),
  pr(6, 'ui/f', { isDraft: true }, 'FAILURE'), pr(7, 'ui/g', { labels: [{ name: 'awaiting-user' }] }, 'FAILURE'),
  pr(8, 'lead/h', {}, 'PENDING'), pr(9, 'sim/i', {}, 'SUCCESS', 'SUCCESS'),
];

describe('pr-watch-service', () => {
  it('tells each lane only what it must act on, once per PR, head and event', () => {
    const t = setup();
    try {
      t.empty();
      t.world({ prs: PRS, verdict: 'abc reviewer2 https://example/review/1' });
      expect(t.once().status).toBe(0);
      const told = t.told();
      expect(Object.keys(told).sort()).toEqual(['art', 'integrator', 'reviewer', 'reviewer2', 'sim']);
      expect(told.reviewer).toEqual([expect.stringMatching(/^PR #1 \(tools\/a\) at 1aaaaaaa is ready for review: t1\. It is assigned to you/)]);
      expect(told.reviewer2).toEqual([expect.stringMatching(/^PR #2 \(ui\/b\) at 2aaaaaaa is ready for review/)]);
      expect(told.integrator).toEqual([expect.stringMatching(/^PR #3 \(integ\/c\) at 3aaaaaaa: required check failed: smoke=failure\./)]);
      expect(told.sim).toEqual([expect.stringMatching(/^PR #4 \(sim\/d\) at 4aaaaaaa: changes requested by reviewer2: https:\/\/example\/review\/1\./)]);
      expect(told.art).toEqual([expect.stringMatching(/^PR #5 \(art\/e\) at 5aaaaaaa conflicts with main\. Merge origin\/main into art\/e/)]);
      // The entry is the one SendMessage writes.
      expect(Object.keys(t.inbox('art')[0]).sort()).toEqual(['from', 'msgV', 'msg_id', 'read', 'summary', 'text', 'timestamp', 'type']);
      expect(t.inbox('art')[0]).toMatchObject({ from: 'pr-watch', msgV: 1, type: 'message', read: false });

      // The same state again tells nobody.
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});

      // A new head on #1 goes back to its reviewer, not the other one; #3 merging tells integrator once.
      t.world({ prs: [pr(1, 'tools/a', { headRefOid: '1'.padEnd(40, 'b') }), ...PRS.slice(1).filter((p) => p.number !== 3)], closed: { 3: { state: 'MERGED', mergeCommit: { oid: 'feedface12345678' } } } });
      expect(t.once().status).toBe(0);
      const later = t.told();
      expect(later.reviewer).toEqual([expect.stringMatching(/^PR #1 \(tools\/a\) at 1bbbbbbb is ready/)]);
      expect(later.reviewer2).toBeUndefined();
      expect(later.integrator).toEqual(['PR #3 (integ/c) merged at feedface. Message the teammates its Affects section names who must act now; nothing else to watch.']);
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
      expect(readFileSync(join(t.dir, 'watch.log'), 'utf8')).toMatch(/merged 3:merged -> integrator sent /);
      // A merged PR, once told, leaves no record behind.
      expect(Object.keys(JSON.parse(readFileSync(join(t.dir, 'state.json'), 'utf8')).sent).filter((k) => k.startsWith('3'))).toEqual([]);
    } finally { t.done(); }
  }, 120000);

  it('holds a merge nobody must act on and puts it on top of the lane\'s next message', () => {
    const t = setup();
    const affects = (text) => ({ state: 'MERGED', mergeCommit: { oid: 'feedface12345678' }, body: `## What\nx\n\n## Affects\n\n${text}\n\n## Checklist\n- [x] reviewer` });
    const open = [pr(40, 'sim/a', {}, 'PENDING'), pr(41, 'art/b', {}, 'PENDING'), pr(42, 'ui/c', {}, 'PENDING'), pr(43, 'video/d', {}, 'PENDING')];
    try {
      t.empty();
      t.world({ prs: open });
      expect(t.once().status).toBe(0);
      const rest = [pr(44, 'tools/e', { body: 'Starts when #42 merges.' }, 'PENDING'), pr(45, 'video/f', { isDraft: true }, 'PENDING')];
      t.world({ prs: rest, closed: { 40: affects('None'), 41: affects('- reviewer: merge main before the next review.'), 42: affects('None'), 43: affects('None') } });
      expect(t.once().status).toBe(0);
      // #40 is held; #41 gives someone work, #42 is waited for, #43's lane has a draft open.
      expect(Object.keys(t.told()).sort()).toEqual(['art', 'ui', 'video']);
      expect(readFileSync(join(t.dir, 'watch.log'), 'utf8')).toMatch(/merged 40:merged -> sim held/);
      t.drain();
      t.world({ prs: [...rest, pr(46, 'sim/g', {}, 'FAILURE')] });
      expect(t.once().status).toBe(0);
      expect(t.told().sim).toEqual([expect.stringMatching(/^Merged since your last message, with nothing for anyone to do:\n- PR #40 \(sim\/a\) merged at feedface\.\n\nPR #46 \(sim\/g\) .*required check failed/)]);
      expect(readFileSync(join(t.dir, 'watch.log'), 'utf8')).toMatch(/held 40:merged -> sim went out with 46@/);
      expect(JSON.parse(readFileSync(join(t.dir, 'state.json'), 'utf8')).held).toEqual({});
    } finally { t.done(); }
  }, 120000);

  it('reads an Affects section for somebody with something to do', () => {
    const names = ['team-lead', 'reviewer', 'tools', 'sim', 'integrator', 'video'];
    const says = (text) => affectsSomeone(`## Affects\n${text}\n## Closes\nsim: no`, 'tools', names);
    for (const text of ['- reviewer, team lead: a pass needs a flag.', '- **Every lane:** merge main.', '- Whoever cuts a release: the output changed.', '- tools: x\n- sim: export `isDated`.', 'the picker in sim should use it']) expect(says(text), text).toBe(true);
    for (const text of ['None', '-', '- tools: rerun yours.', '- video: the names (agreed). Nothing to do.', '- integrator: `scripts/x.sh` is in your lane.', '- sim: asked for this.', '<!-- sim: a comment -->', 'scripts/sim/x.js moved']) expect(says(text), text).toBe(false);
    expect(affectsSomeone('no sections', 'tools', names)).toBe(true);
  });

  it('hands a Dependabot PR to one reviewer with the --allow-bot path, and its failures and conflicts to that reviewer', () => {
    const t = setup();
    try {
      t.empty();
      const bot = { author: { login: 'app/dependabot' } };
      t.world({ prs: [pr(30, 'dependabot/npm_and_yarn/vite-7.1.0', bot, 'PENDING'), pr(31, 'dependabot/github_actions/x', bot, 'FAILURE')] });
      expect(t.once().status).toBe(0);
      const told = t.told();
      expect(Object.keys(told)).toEqual(['reviewer', 'reviewer2']);
      expect(told.reviewer).toEqual([expect.stringMatching(/^PR #30 .* is ready for review: t30\. .*Dependabot: read the diff \(gh pr diff 30\) and the changelogs first, with no install; on a pass, take the --allow-bot path: scripts\/ci-pr\.sh 30 --allow-bot --head 30a{38}, then gh pr merge 30 --auto --merge\.$/)]);
      expect(told.reviewer2).toEqual([
        expect.stringMatching(/^PR #31 .*a Dependabot PR assigned to you\): required check failed: smoke=failure\. Read the failing job \(no install\)/),
        expect.stringMatching(/^PR #31 .*ci-pr\.sh 31 --allow-bot/),
      ]);
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
      // After its pass, #30's check fails and it conflicts: its reviewer hears both, the other reviewer and team-lead nothing.
      t.world({ prs: [pr(30, 'dependabot/npm_and_yarn/vite-7.1.0', { ...bot, mergeable: 'CONFLICTING' }, 'FAILURE', 'SUCCESS'), pr(31, 'dependabot/github_actions/x', bot, 'FAILURE')] });
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ reviewer: [
        expect.stringMatching(/^PR #30 .*conflicts with main\. Comment "@dependabot rebase"/),
        expect.stringMatching(/^PR #30 .*required check failed: smoke/),
      ] });
    } finally { t.done(); }
  }, 120000);

  it('watches the site repository too: ready to a reviewer, a changelog PR\'s author events to video, numbers kept apart', () => {
    const t = setup();
    // A site PR: the site requires check and commits.
    const sitePr = (number, branch, over = {}, check = 'SUCCESS') => ({ ...pr(number, branch, over), statusCheckRollup: [run_('check', check), run_('commits', 'SUCCESS')] });
    try {
      t.empty();
      t.world({ prs: [pr(1, 'tools/a')], site: [sitePr(33, 'changelog/2026-10-03'), sitePr(34, 'changelog/2026-10-05', {}, 'FAILURE'), sitePr(35, 'video/x', { mergeable: 'CONFLICTING' }, 'PENDING'), sitePr(1, 'web/y')] });
      expect(t.once().status).toBe(0);
      const S = 'justinlindh/humanintheloopgame-site';
      expect(t.told()).toEqual({
        reviewer: [expect.stringMatching(/^PR #1 \(tools\/a\) at 1aaaaaaa is ready/),
          `Site PR ${S}#1 (web/y) at 1aaaaaaa is ready for review: t1. It is assigned to you; no one else is told. Review it and post the verdict with scripts/review-verdict.sh 1 pass|changes <body-file> --repo ${S}.`],
        reviewer2: [expect.stringMatching(/^Site PR justinlindh\/humanintheloopgame-site#33 \(changelog\/2026-10-03\) at 33aaaaaa is ready for review: .*--repo justinlindh\/humanintheloopgame-site\.$/)],
        video: [expect.stringMatching(/^Site PR justinlindh\/humanintheloopgame-site#34 \(changelog\/2026-10-05\) at 34aaaaaa: required check failed: check=failure\./),
          `Site PR ${S}#35 (video/x) at 35aaaaaa conflicts with main. Merge origin/main into video/x in your checkout of ${S} (merge, never rebase) and push.`],
      });
      expect(t.inbox('reviewer2')[0].summary).toBe('pr-watch: site#33 ready');
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
      // Site #1 merging tells its author lane once and leaves game #1 alone.
      t.world({ prs: [pr(1, 'tools/a')], site: [sitePr(33, 'changelog/2026-10-03'), sitePr(34, 'changelog/2026-10-05', {}, 'FAILURE'), sitePr(35, 'video/x', { mergeable: 'CONFLICTING' }, 'PENDING')],
        siteClosed: { 1: { state: 'MERGED', mergeCommit: { oid: 'c0ffee0012345678' } } } });
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ 'team-lead': [`Site PR ${S}#1 (web/y) merged at c0ffee00. Message the teammates its Affects section names who must act now; nothing else to watch.`] });
      const st = JSON.parse(readFileSync(join(t.dir, 'state.json'), 'utf8'));
      expect(st.open['1']).toMatchObject({ branch: 'tools/a', lane: 'tools' });
      expect(st.open['site#1']).toBeUndefined();
      expect(Object.keys(st.sent).filter((k) => k.startsWith('site#1@') || k.startsWith('site#1:'))).toEqual([]);
      expect(readFileSync(join(t.dir, 'watch.log'), 'utf8')).toMatch(/ready site#33@33a{38}:ready>reviewer2 -> reviewer2 sent /);
    } finally { t.done(); }
  }, 120000);

  it('gives a new review to the reviewer with fewer open ones, in turn only on a tie', () => {
    const t = setup();
    try {
      // One reviewer holds three, one of them a re-review still running its checks, and the other none;
      // the turn is the busy one's.
      writeFileSync(join(t.dir, 'state.json'), JSON.stringify({ sent: {}, open: {}, assigned: { 1: 'reviewer', 2: 'reviewer', 3: 'reviewer' }, next: 0, pending: [] }));
      const held = [pr(1, 'tools/a'), pr(2, 'ui/b'), pr(3, 'art/c', {}, 'PENDING')];
      t.world({ prs: [...held, pr(10, 'sim/d'), pr(11, 'sim/e')] });
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer2).toEqual([expect.stringMatching(/^PR #10 /), expect.stringMatching(/^PR #11 /)]);
      t.drain();
      // #1 passes and #2 is sent back: reviewer holds one (#3), reviewer2 two, so the next is reviewer's.
      t.world({ prs: [pr(1, 'tools/a', {}, 'SUCCESS', 'SUCCESS'), pr(2, 'ui/b', {}, 'SUCCESS', 'FAILURE'), held[2], pr(10, 'sim/d'), pr(11, 'sim/e'), pr(12, 'sim/f')] });
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer).toEqual([expect.stringMatching(/^PR #12 /)]);
      expect(t.told().reviewer2).toBeUndefined();
    } finally { t.done(); }
  }, 120000);

  it('leaves a PR sent back for a check or a conflict out of the count', () => {
    const t = setup();
    try {
      // reviewer has two, both back with their authors; reviewer2 has one open, so the new one is reviewer's.
      writeFileSync(join(t.dir, 'state.json'), JSON.stringify({ sent: {}, open: {}, assigned: { 1: 'reviewer', 2: 'reviewer', 3: 'reviewer2' }, next: 1, pending: [] }));
      t.world({ prs: [pr(1, 'tools/a', {}, 'FAILURE'), pr(2, 'ui/b', { mergeable: 'CONFLICTING' }), pr(3, 'art/c'), pr(10, 'sim/d')] });
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer).toContainEqual(expect.stringMatching(/^PR #10 /));
    } finally { t.done(); }
  }, 120000);

  it('sends the next head to whoever gave the last verdict', () => {
    const t = setup();
    try {
      // The review was handed to reviewer, and reviewer2 gave the verdict.
      writeFileSync(join(t.dir, 'state.json'), JSON.stringify({ sent: {}, open: {}, assigned: { 1: 'reviewer' }, next: 0, pending: [] }));
      t.world({ prs: [pr(1, 'tools/a', { headRefOid: '1'.padEnd(40, 'b') })], verdict: 'abc loop-reviewer https://example/review/1 reviewer2' });
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer2).toEqual([expect.stringMatching(/^PR #1 \(tools\/a\) at 1bbbbbbb is ready/)]);
      expect(t.told().reviewer).toBeUndefined();
    } finally { t.done(); }
  }, 120000);

  it('moves a review by hand, and keeps it moved over the verdict it had', () => {
    const t = setup();
    const head = (c) => pr(1, 'sim/a', { headRefOid: '1'.padEnd(40, c) });
    const verdict = 'abc loop-reviewer https://example/review/1 reviewer 2000-01-01T00:00:00Z';
    try {
      t.empty();
      t.world({ prs: [head('b')], verdict });
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer).toHaveLength(1);
      t.drain();
      t.drain();
      expect(t.run('--move', '1', 'reviewer2').status).toBe(0);
      // A pass that died after taking the move still has it.
      renameSync(join(t.dir, 'state.json.moves'), join(t.dir, 'state.json.moves.taken'));
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer2).toEqual([expect.stringMatching(/^PR #1 \(sim\/a\) at 1bbbbbbb is ready/)]);
      expect(t.told().reviewer).toEqual(["PR #1 (sim/a): its review has moved to reviewer2. Don't review it."]);
      t.drain();
      // The next head, before reviewer2 has posted anything, is theirs too.
      t.world({ prs: [head('c')], verdict });
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer2).toEqual([expect.stringMatching(/at 1ccccccc is ready/)]);
      expect(t.told().reviewer).toBeUndefined();
    } finally { t.done(); }
  }, 120000);

  it('keeps a PR moved after it was sent back, until a later verdict', () => {
    const t = setup();
    const head = (c, review) => pr(1, 'sim/a', { headRefOid: '1'.padEnd(40, c) }, 'SUCCESS', review);
    const by = (at) => `abc loop-reviewer https://example/review/1 reviewer ${at}`;
    const verdict = by('2000-01-01T00:00:00Z');
    try {
      t.empty();
      t.world({ prs: [head('b')] });
      expect(t.once().status).toBe(0);
      t.world({ prs: [head('b', 'FAILURE')], verdict });
      expect(t.once().status).toBe(0);
      t.drain();
      expect(t.run('--move', '1', 'reviewer2').status).toBe(0);
      expect(t.once().status).toBe(0);
      expect(t.told().reviewer2).toBeUndefined();
      for (const c of ['c', 'd']) {
        t.drain();
        t.world({ prs: [head(c)], verdict });
        expect(t.once().status).toBe(0);
        expect(t.told()).toEqual({ reviewer2: [expect.stringContaining(`at 1${c.repeat(7)} is ready`)] });
      }
      t.drain();
      t.world({ prs: [head('e')], verdict: by('2999-01-01T00:00:00Z') });
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ reviewer: [expect.stringContaining('at 1eeeeeee is ready')] });
    } finally { t.done(); }
  }, 120000);

  it.each([
    [['--move', '1'], 'takes a PR and a reviewer'],
    [['--move', '1', 'sim'], 'sim cannot take 1: give reviewer or reviewer2'],
    [['--move', '1', 'integrator'], 'integrator cannot take 1'],
    [['--move', '99', 'reviewer2'], 'not an open PR'],
    [['extra'], 'unexpected extra'],
  ])('refuses %j and records nothing', (args, says) => {
    const t = setup();
    try {
      writeFileSync(join(t.dir, 'state.json'), JSON.stringify({ sent: {}, open: { 1: { branch: 'sim/a' } }, assigned: {}, next: 0, pending: [] }));
      const r = t.run(...args);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(says);
      expect(existsSync(join(t.dir, 'state.json.moves'))).toBe(false);
    } finally { t.done(); }
  }, 120000);

  // `held` is the record of who has which of the open PRs 1 to 4; each reviewer holds two of them unless said.
  const FULL = { 1: 'reviewer', 2: 'reviewer', 3: 'reviewer2', 4: 'reviewer2' };
  const OPEN = [pr(1, 'sim/a'), pr(2, 'sim/b'), pr(3, 'sim/c'), pr(4, 'sim/d')];
  const overflow = (t, held, prs) => {
    writeFileSync(join(t.dir, 'state.json'), JSON.stringify({ sent: {}, open: {}, assigned: held, next: 0, pending: [] }));
    t.world({ prs });
    expect(t.once().status).toBe(0);
  };

  it('keeps a tools/ PR with the reviewers while one of them holds fewer than two', () => {
    const t = setup();
    try {
      overflow(t, { 1: 'reviewer', 2: 'reviewer', 3: 'reviewer2' }, [...OPEN.slice(0, 3), pr(10, 'tools/x')]);
      expect(t.told().reviewer2).toContainEqual(expect.stringMatching(/^PR #10 /));
      expect(t.told().integrator).toBeUndefined();
    } finally { t.done(); }
  }, 120000);

  it('sends a tools/ PR to integrator when every reviewer holds two, and leaves it there', () => {
    const t = setup();
    try {
      overflow(t, FULL, [...OPEN, pr(10, 'tools/x'), pr(11, 'sim/e'), pr(12, 'integ/f')]);
      expect(t.told().integrator).toEqual([expect.stringMatching(/^PR #10 \(tools\/x\) .*It is assigned to you; no one else is told\./)]);
      // Every other branch, integrator's own included, stays with the reviewers.
      expect([...t.told().reviewer, ...t.told().reviewer2]).toEqual(expect.arrayContaining([expect.stringMatching(/^PR #11 /), expect.stringMatching(/^PR #12 /)]));
      t.drain();
      // The reviewers are free again: the new head still goes to integrator.
      t.world({ prs: [pr(10, 'tools/x', { headRefOid: '10'.padEnd(40, 'b') })] });
      expect(t.once().status).toBe(0);
      expect(t.told().integrator).toEqual([expect.stringMatching(/^PR #10 \(tools\/x\) at 10bbbbbb is ready/)]);
      expect(t.told().reviewer).toBeUndefined();
      expect(t.told().reviewer2).toBeUndefined();
    } finally { t.done(); }
  }, 120000);

  it('keeps a tools/ PR with the reviewers when integrator is not on the team', () => {
    const t = setup();
    try {
      writeFileSync(join(t.team, 'config.json'), JSON.stringify({ createdAt: 1, members: MEMBERS.filter((n) => n !== 'integrator').map((name) => ({ name })) }));
      overflow(t, FULL, [...OPEN, pr(10, 'tools/x')]);
      expect([...t.told().reviewer ?? [], ...t.told().reviewer2 ?? []]).toContainEqual(expect.stringMatching(/^PR #10 /));
      expect(t.told().integrator).toBeUndefined();
    } finally { t.done(); }
  }, 120000);

  it('hands ready PRs to the reviewers the team has now', () => {
    const t = setup();
    // team-lead works in this checkout, so the team is this repository's even with no reviewer.
    const lead = resolve(__dirname, '../..');
    const members = (names) => writeFileSync(join(t.team, 'config.json'), JSON.stringify({ createdAt: 1, members: names.map((name) => ({ name, ...(name === 'team-lead' ? { cwd: lead } : {}) })) }));
    try {
      t.empty();
      // One reviewer: both ready PRs go to it.
      members(MEMBERS.filter((n) => n !== 'reviewer2'));
      t.world({ prs: [pr(1, 'tools/a'), pr(2, 'ui/b')] });
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ reviewer: [expect.stringMatching(/^PR #1 /), expect.stringMatching(/^PR #2 /)] });
      t.drain();
      // That reviewer leaves and reviewer2 joins: both waiting PRs move to reviewer2 and are told again.
      members(MEMBERS.filter((n) => n !== 'reviewer'));
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ reviewer2: [expect.stringMatching(/^PR #1 \(tools\/a\) at 1aaaaaaa is ready/), expect.stringMatching(/^PR #2 /)] });
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
      // No reviewer at all: team-lead hears it.
      members(MEMBERS.filter((n) => !n.startsWith('reviewer')));
      t.world({ prs: [pr(1, 'tools/a', { headRefOid: '1'.padEnd(40, 'd') })] });
      const alone = t.once();
      expect(alone.status).toBe(0);
      expect(alone.stderr).toMatch(/WARNING: team session-x has no reviewers: every ready PR goes to team-lead \(pin a team with HITL_PR_WATCH_TEAM\)/);
      expect(t.told()).toEqual({ 'team-lead': [expect.stringMatching(/^PR #1 \(tools\/a\) at 1ddddddd is ready/)] });
    } finally { t.done(); }
  }, 120000);

  it('its first pass records the author events already true without sending them, and still hands out ready PRs', () => {
    const t = setup();
    try {
      t.world({ prs: PRS });
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ reviewer: [expect.stringMatching(/^PR #1 /)], reviewer2: [expect.stringMatching(/^PR #2 /)] });
      expect(readFileSync(join(t.dir, 'watch.log'), 'utf8')).toMatch(/first pass: recorded 3 author event\(s\) already true without sending them/);
      t.drain();
      t.world({ prs: [...PRS, pr(10, 'art/j', {}, 'FAILURE')] });
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ art: [expect.stringMatching(/^PR #10 \(art\/j\) at 10aaaaaa: required check failed/)] });
    } finally { t.done(); }
  }, 120000);

  it('moves a PR first seen without its lane to that lane once it joins, with what team-lead heard in its place', () => {
    const t = setup();
    const members = (names) => writeFileSync(join(t.team, 'config.json'), JSON.stringify({ createdAt: 1, members: names.map((name) => ({ name })) }));
    const away = MEMBERS.filter((n) => !['sim', 'art', 'ui'].includes(n));
    const review = { verdict: 'abc reviewer2 https://example/review/1' };
    // #4 changes and #5 conflict are true at once; #2 and #11 have nothing for their author yet; lead/ and codex/ stay team-lead's.
    const mine = [pr(4, 'sim/d', {}, 'SUCCESS', 'FAILURE'), pr(5, 'art/e', { mergeable: 'CONFLICTING' }, 'PENDING'),
      pr(8, 'lead/h', { mergeable: 'CONFLICTING' }, 'PENDING'), pr(12, 'codex/m', { mergeable: 'CONFLICTING' }, 'PENDING')];
    const quiet = [pr(2, 'ui/b', {}, 'PENDING'), pr(11, 'art/k', {}, 'PENDING')];
    const lanes = () => JSON.parse(readFileSync(join(t.dir, 'state.json'), 'utf8')).open;
    try {
      t.empty();
      members(away);
      t.world({ prs: [...mine, ...quiet], ...review });
      expect(t.once().status).toBe(0);
      expect(Object.keys(t.told())).toEqual(['team-lead']);
      expect(t.told()['team-lead']).toHaveLength(4);
      t.drain();
      // Still away: nothing is said twice.
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
      // The lanes join, and #2 merges before a pass sees it open with its lane there.
      members(MEMBERS);
      t.world({ prs: [...mine, quiet[1]], closed: { 2: { state: 'MERGED', mergeCommit: { oid: 'feedface12345678' } } }, ...review });
      const dry = t.once('--dry-run');
      expect(dry.stdout.split('\n').filter(Boolean).map((l) => l.match(/^would tell (\S+): PR #(\d+)/).slice(1).join(' ')).sort()).toEqual(['art 5', 'sim 4', 'ui 2']);
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({
        art: [expect.stringMatching(/^PR #5 \(art\/e\) .*conflicts with main/)],
        sim: [expect.stringMatching(/^PR #4 \(sim\/d\) .*changes requested by reviewer2: https:\/\/example\/review\/1\./)],
        ui: [expect.stringMatching(/^PR #2 \(ui\/b\) merged at feedface/)],
      });
      expect(lanes()).toMatchObject({ 4: { lane: 'sim' }, 5: { lane: 'art' }, 8: { lane: 'team-lead' }, 11: { lane: 'art' }, 12: { lane: 'team-lead' } });
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
      // A lane once found is kept while it is away again.
      members(away);
      t.world({ prs: [pr(11, 'art/k', {}, 'FAILURE')], closed: Object.fromEntries([4, 5, 8, 12].map((n) => [n, { state: 'CLOSED' }])), ...review });
      expect(t.once().status).toBe(0);
      expect(t.told().art).toEqual(expect.arrayContaining([expect.stringMatching(/^PR #11 .*required check failed/), expect.stringMatching(/^PR #5 .*closed without merging/)]));
    } finally { t.done(); }
  }, 120000);

  it("sends a reviewer who joins a Dependabot PR's conflict that team-lead heard with no reviewer on the team", () => {
    const t = setup();
    // team-lead works in this checkout, so the team is this repository's even with no reviewer.
    const lead = resolve(__dirname, '../..');
    const members = (names) => writeFileSync(join(t.team, 'config.json'), JSON.stringify({ createdAt: 1, members: names.map((name) => ({ name, ...(name === 'team-lead' ? { cwd: lead } : {}) })) }));
    try {
      t.empty();
      members(MEMBERS.filter((n) => !n.startsWith('reviewer')));
      t.world({ prs: [pr(30, 'dependabot/npm_and_yarn/vite-7.1.0', { author: { login: 'app/dependabot' }, mergeable: 'CONFLICTING' })] });
      expect(t.once().status).toBe(0);
      expect(t.told()['team-lead']).toHaveLength(2);
      t.drain();
      members(MEMBERS);
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({ reviewer: [expect.stringMatching(/^PR #30 .*conflicts with main/), expect.stringMatching(/^PR #30 .*is ready for review/)] });
      t.drain();
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
    } finally { t.done(); }
  }, 120000);

  it('never sends what a first pass recorded, even when the lane joins later', () => {
    const t = setup();
    const members = (names) => writeFileSync(join(t.team, 'config.json'), JSON.stringify({ createdAt: 1, members: names.map((name) => ({ name })) }));
    try {
      members(MEMBERS.filter((n) => n !== 'art'));
      t.world({ prs: [pr(5, 'art/e', { mergeable: 'CONFLICTING' }, 'PENDING')] });
      expect(t.once().status).toBe(0);
      members(MEMBERS);
      expect(t.once().status).toBe(0);
      expect(t.told()).toEqual({});
    } finally { t.done(); }
  }, 120000);

  it('--dry-run prints who would be told what and writes no inbox and no state', () => {
    const t = setup();
    try {
      t.world({ prs: [pr(1, 'tools/a'), pr(3, 'integ/c', {}, 'FAILURE')] });
      const r = t.once('--dry-run');
      expect(r.status).toBe(0);
      expect(r.stdout.split('\n').filter(Boolean)).toEqual([
        expect.stringMatching(/^would tell reviewer: PR #1 /), expect.stringMatching(/^would tell integrator: PR #3 .*smoke=failure/)]);
      expect(t.told()).toEqual({});
      expect(existsSync(join(t.dir, 'state.json'))).toBe(false);
    } finally { t.done(); }
  }, 120000);

  // wait-for.sh on the same PRs, once each (--timeout 0), in a scratch repo with no remote so it reads
  // nothing but the fake gh. Its exit and the service's event agree on every PR the service watches;
  // drafts and awaiting-user PRs are the lead's watcher's, so the service says nothing there.
  it('agrees with wait-for on the same PRs', () => {
    const t = setup();
    const repo = join(t.dir, 'repo');
    mkdirSync(repo);
    spawnSync('git', ['init', '-q', repo]);
    try {
      t.empty();
      const closed = { 20: { number: 20, state: 'MERGED', mergeCommit: { oid: 'beef'.padEnd(40, '0') }, headRefOid: '20'.padEnd(40, 'a'), headRefName: 'art/k', statusCheckRollup: [] },
        21: { number: 21, state: 'CLOSED', mergeCommit: null, headRefOid: '21'.padEnd(40, 'a'), headRefName: 'ui/l', statusCheckRollup: [] } };
      // The service sees 20 and 21 open first, then gone.
      t.world({ prs: [...PRS, pr(20, 'art/k', {}, 'PENDING'), pr(21, 'ui/l', {}, 'PENDING')], verdict: 'abc reviewer2 https://example/review/1' });
      expect(t.once().status).toBe(0);
      t.world({ prs: PRS, closed, verdict: 'abc reviewer2 https://example/review/1' });
      expect(t.once().status).toBe(0);
      const events = {};
      for (const m of MEMBERS.flatMap((n) => t.inbox(n))) events[m.summary.match(/#(\d+)/)[1]] = m.summary.split(' ').pop();
      const waitFor = (n) => spawnSync('bash', [resolve(__dirname, '../../scripts/wait-for.sh'), String(n), '--no-update', '--timeout', '0', '--poll', '1'],
        { cwd: repo, encoding: 'utf8', timeout: 60000, env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), PATH: `${t.dir}:${process.env.PATH}`, HITL_WAIT_SNAPSHOT: '0' } }).status;
      const rows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 21].map((n) => [n, waitFor(n), events[n] ?? 'none']);
      expect(rows).toEqual([
        [1, 0, 'ready'], [2, 0, 'ready'], [3, 2, 'failed'], [4, 2, 'changes'], [5, 3, 'conflict'],
        [6, 2, 'none'], [7, 2, 'none'], [8, 124, 'none'], [9, 0, 'none'], [20, 0, 'merged'], [21, 6, 'closed'],
      ]);
    } finally { t.done(); }
  }, 300000);

  it('exits 2 on bad options and when no team lists the reviewers', () => {
    const t = setup();
    try {
      expect(t.once('--interval', '5').status).toBe(2);
      expect(t.once('--nope').status).toBe(2);
      rmSync(join(t.team, 'config.json'));
      const r = t.once();
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/no team of this repository in .*teams/);
    } finally { t.done(); }
  }, 120000);
});

describe('pr-watch-service parts', () => {
  it('finds the newest team that lists team-lead, whatever its directory is called, with its reviewers', () => {
    const dir = mkdtempSync(join(toolTmp(), 'pr-watch-teams-'));
    try {
      const mk = (name, createdAt, members) => { mkdirSync(join(dir, name)); writeFileSync(join(dir, name, 'config.json'), JSON.stringify({ createdAt, members: members.map((n) => ({ name: n })) })); };
      mk('session-old', 1, MEMBERS); mk('session-new', 5, ['team-lead', 'reviewer2', 'sim', 'reviewer']); mk('other-project', 9, ['lead', 'worker']);
      expect(findTeam(dir)).toMatchObject({ dir: join(dir, 'session-new'), reviewers: ['reviewer', 'reviewer2'] });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("passes over a newer team of another project, takes one led from this repository's checkout, and honours a pin", () => {
    const root = mkdtempSync(join(toolTmp(), 'pr-watch-teams-')), dir = join(root, 'teams');
    try {
      // A checkout of this repository (lanes.txt at its top level), another git repository, and a plain directory.
      const repo = (name, lanes) => {
        const at = join(root, name);
        mkdirSync(join(at, 'scripts/hooks/claude'), { recursive: true });
        if (lanes) writeFileSync(join(at, 'scripts/hooks/claude/lanes.txt'), 'tools scripts/tools/\n');
        spawnSync('git', ['init', '-q', at]);
        return at;
      };
      const ours = repo('gamedev', true), theirs = repo('dockers', false), plain = join(root, 'plain');
      mkdirSync(join(ours, 'src'));
      mkdirSync(plain);
      mkdirSync(dir);
      const mk = (name, createdAt, members) => { mkdirSync(join(dir, name)); writeFileSync(join(dir, name, 'config.json'), JSON.stringify({ createdAt, members: members.map(([n, cwd]) => ({ name: n, cwd })) })); };
      mk('session-ours', 1, [['team-lead', ours], ['reviewer', ours], ['tools', ours]]);
      mk('session-theirs', 5, [['team-lead', theirs]]);
      mk('session-plain', 6, [['team-lead', plain]]);
      expect(findTeam(dir, undefined)).toMatchObject({ dir: join(dir, 'session-ours'), reviewers: ['reviewer'] });
      // A newer team of this repository without reviewers, its lead in a subdirectory of the checkout.
      mk('session-lead-only', 7, [['team-lead', join(ours, 'src')]]);
      expect(findTeam(dir, undefined)).toMatchObject({ dir: join(dir, 'session-lead-only'), reviewers: [] });
      expect(findTeam(dir, 'session-ours')).toMatchObject({ dir: join(dir, 'session-ours') });
      expect(findTeam(dir, join(dir, 'session-theirs'))).toMatchObject({ dir: join(dir, 'session-theirs'), reviewers: [] });
      expect(findTeam(dir, 'session-missing')).toBeNull();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('names the author lane from the branch, and a tools/ branch from the worktree that has it', () => {
    const wts = new Map([['tools/x', '/src/gamedev-tools2'], ['tools/y', '/src/gamedev-tools'], ['tools/z', '/src/gamedev-tools2-scratch']]);
    expect(authorLane('tools/x', MEMBERS, wts)).toBe('tools2');
    expect(authorLane('tools/z', MEMBERS, wts)).toBe('tools2');
    expect(authorLane('tools/y', MEMBERS, wts)).toBe('tools');
    expect(authorLane('tools/nowhere', MEMBERS, wts)).toBe('tools');
    expect(authorLane('integ/a', MEMBERS)).toBe('integrator');
    expect(authorLane('lead/a', MEMBERS)).toBe('team-lead');
    expect(authorLane('sim/a', MEMBERS)).toBe('sim');
    expect(authorLane('codex/a', MEMBERS)).toBe('team-lead');
    expect(authorLane('dependabot/npm/x', MEMBERS)).toBe(null);
    expect(siteLane('changelog/2026-10-07', MEMBERS)).toBe('video');
    expect(siteLane('ui/a', MEMBERS)).toBe('ui');
    expect(siteLane('web/a', MEMBERS)).toBe('team-lead');
  });

  it('tells lanes that share a branch prefix apart by the worktree', () => {
    const members = [...MEMBERS, 'ui2', 'ui-clean', 'lab-outdoors'];
    const lane = (branch, dir) => authorLane(branch, members, new Map([[branch, `/src/${dir}`]]));
    expect(lane('ui/a', 'gamedev-ui')).toBe('ui');
    expect(lane('ui/a', 'gamedev-ui2')).toBe('ui2');
    expect(lane('ui/a', 'gamedev-ui-clean')).toBe('ui-clean');
    expect(lane('ui/a', 'gamedev-ui-scratch')).toBe('ui');
    expect(lane('art/a', 'gamedev-art')).toBe('art');
    expect(lane('art/a', 'gamedev-art-outdoors')).toBe('lab-outdoors');
    expect(lane('art/a', 'gamedev')).toBe('art');
    expect(lane('sim/a', 'gamedev-ui2')).toBe('sim');
    expect(authorLane('art/a', MEMBERS, new Map([['art/a', '/src/gamedev-art-outdoors']]))).toBe('art');
  });

  it('takes the lane that pushed a branch over its worktree and prefix', () => {
    const dir = makeTemp('pr-watch-pushed-');
    try {
      writeFileSync(join(dir, 'lanes'), 'ui/a ui2\nui/b gone\n');
      const pushed = pushedLanes(join(dir, 'lanes'));
      const at = new Map([['ui/a', '/src/gamedev-ui']]);
      expect(authorLane('ui/a', ['ui', 'ui2'], at, pushed)).toBe('ui2');
      // A pusher who is not on the team, or no record, leaves it to the worktree and prefix.
      expect(authorLane('ui/b', ['ui', 'ui2'], at, pushed)).toBe('ui');
      expect(pushedLanes(join(dir, 'missing')).size).toBe(0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('stamps its code with every file it imports, so a change to one restarts it', () => {
    const dir = makeTemp('pr-watch-code-');
    try {
      writeFileSync(join(dir, 'main.mjs'), "import { a } from './a.mjs';\n");
      writeFileSync(join(dir, 'a.mjs'), "export { b } from './b.mjs';\n");
      writeFileSync(join(dir, 'b.mjs'), 'export const b = 1;\n');
      const stamp = () => codeStamp(join(dir, 'main.mjs'));
      const first = stamp();
      expect(stamp()).toBe(first);
      writeFileSync(join(dir, 'b.mjs'), 'export const b = 2;\n');
      expect(stamp()).not.toBe(first);
      rmSync(join(dir, 'b.mjs'));
      expect(stamp()).not.toBe(first);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("finds a branch's worktree after the lane has switched away from it", () => {
    const root = makeTemp('pr-watch-wt-');
    const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { stdio: 'ignore' });
    try {
      const main = join(root, 'gamedev'), ui2 = join(root, 'gamedev-ui2');
      execFileSync('git', ['init', '-q', '-b', 'main', main]);
      git(main, 'commit', '-q', '--allow-empty', '-m', 'base');
      git(main, 'worktree', 'add', '-q', '-b', 'ui2-home', ui2);
      git(ui2, 'switch', '-q', '-c', 'ui/first');
      git(ui2, 'switch', '-q', '-c', 'ui/second');
      const found = worktreeBranches(main);
      expect(found.get('ui/second')).toBe(ui2);
      expect(found.get('ui/first')).toBe(ui2);
      // A scratch checkout of a lane's branch doesn't take it over.
      git(main, 'worktree', 'add', '-q', join(root, 'scratch'), 'ui/first');
      expect(worktreeBranches(main).get('ui/first')).toBe(ui2);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('reports a failed required check only once nothing on the head is running', () => {
    const p = (...runs) => ({ statusCheckRollup: runs.map(([n, c]) => run_(n, c)) });
    expect(failingChecks(p(['commits', 'SUCCESS'], ['smoke', 'FAILURE']), ['commits', 'smoke'])).toEqual(['smoke=failure']);
    expect(failingChecks(p(['commits', 'PENDING'], ['smoke', 'FAILURE']), ['commits', 'smoke'])).toEqual([]);
    expect(failingChecks(p(['commits', 'SUCCESS'], ['balance', 'FAILURE']), ['commits', 'smoke'])).toEqual([]);
  });
});
