// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { B } from '../../sim/balance.js';
import { createBuilds, soonest, stuckWhy, weeksLeft } from './builds.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

const job = (over = {}) => ({ id: 'j1', kind: 'new', name: 'Inboxer', progress: 20, pointsNeeded: 100, ...over });
function game(projects) {
  const s = createGame({ seed: 11 });
  s.projects = projects;
  for (const p of s.staff) p.assignment = { type: 'project', targetId: 'j1' };
  return s;
}

describe('what is being built', () => {
  it('says why one is not moving', () => {
    const s = game([job()]);
    expect(stuckWhy(s, s.projects[0])).toBe(null);
    for (const p of s.staff) p.mood = 'away';
    expect(stuckWhy(s, s.projects[0])).toBe('Its people are away');
    for (const p of s.staff) p.assignment = { type: 'idle' };
    expect(stuckWhy(s, s.projects[0])).toBe('Nobody is on it');
  });

  it('counts the weeks left from the last week worked', () => {
    expect(weeksLeft(job(), 0)).toBe(null);
    expect(weeksLeft(job({ progress: 40 }), 20)).toBe(3);
  });

  it('names the product or update nearest to coming out', () => {
    const projects = [job({ id: 'tool', kind: 'research', progress: 90 }), job({ progress: 40 }), job({ id: 'j2', kind: 'update', progress: 60 })];
    const paces = new Map(projects.map((j) => [j.id, { pace: 10 }]));
    expect(soonest(projects, paces)).toEqual({ project: projects[2], weeks: 4 });
  });

  it('says when a finished first product waits for its user test', () => {
    const s = game([job({ progress: 100, userTest: { fixed: null } })]);
    s.asks = [{ ref: { eventId: 'first_user_test' } }];
    const builds = createBuilds({ open: () => {}, watch: () => {} });
    document.body.append(builds.el);
    builds.update(s, 'desktop');
    expect(builds.el.querySelector('.hud-bnote').textContent).toBe('Waiting for the user test');
    s.asks = [];
    builds.update(s, 'desktop');
    expect(builds.el.querySelector('.hud-bnote').textContent).toBe('100%');
  });

  it('says when the cash won\u2019t cover a campaign, and keeps that one in view', () => {
    const was = B.audience.enabled;
    B.audience.enabled = true;
    const builds = createBuilds({ open: () => {}, watch: () => {} });
    document.body.append(builds.el);
    const s = game([job({ progress: 80 }), job({ id: 'j2', name: 'Dear', progress: 5, audience: 'fans', audienceCost: 9000 })]);
    s.staff[0].assignment = { type: 'project', targetId: 'j2' };
    s.cash = 100;
    builds.update(s, 'phone');
    const poor = builds.el.querySelector('.hud-bpoor');
    expect(poor.hidden).toBe(false);
    expect(poor.textContent).toMatch(/at launch, \$.+: not enough cash today\.$/);
    expect(builds.el.querySelector('.hud-bfit').textContent).toMatch(/^For Fans: /);
    s.cash = 100000;
    builds.update(s, 'phone');
    expect([...builds.el.querySelectorAll('.hud-bpoor')].every((e) => e.hidden)).toBe(true);
    B.audience.enabled = was;
  });

  it('says on the shipped card that a campaign did not run for want of cash', () => {
    const was = B.audience.enabled;
    B.audience.enabled = true;
    const builds = createBuilds({ open: () => {}, watch: () => {} });
    document.body.append(builds.el);
    const s = game([job({ progress: 90, audience: 'fans', audienceCost: 9000 })]);
    s.cash = 100;
    builds.update(s, 'desktop');
    const name = s.projects[0].name;
    s.projects = [];
    s.week++;
    s.products = [{ id: 'p9', name, version: 1, audienceFit: { name: 'Paid Ads', campaign: 'noCash', cost: 9000 } }];
    builds.update(s, 'desktop');
    expect(builds.el.querySelector('.hud-bpoor').hidden).toBe(false);
    expect(builds.el.querySelector('.hud-bpoor').textContent).toMatch(/^Paid Ads \(\$.+\) didn\u2019t run: not enough cash\. Nothing charged\.$/);
    B.audience.enabled = was;
  });

  it('never folds a stuck one away', () => {
    const builds = createBuilds({ open: () => {}, watch: () => {} });
    document.body.append(builds.el);
    builds.update(game([job({ progress: 80 }), job({ id: 'j2', name: 'Orphan', progress: 5 })]), 'phone');
    expect(builds.el.querySelector('.hud-bnote').textContent).toBe('Nobody is on it');
  });

  it('shows the furthest along first, folds the rest, and says when one ships', () => {
    let t = 0;
    const builds = createBuilds({ open: () => {}, watch: () => {}, now: () => t });
    document.body.append(builds.el);
    const s = game([job(), job({ id: 'j2', name: 'Later', progress: 5 }), job({ id: 'j3', kind: 'refactor' })]);
    s.staff[0].assignment = { type: 'project', targetId: 'j2' };
    builds.update(s, 'phone');
    const notes = () => [...builds.el.querySelectorAll('.hud-bnote')].map((n) => n.textContent);
    expect(notes()).toEqual(['20%']);
    expect(builds.el.querySelector('.hud-morebuilds').textContent).toBe('+2');
    s.week += 1;
    s.projects[0].progress = 80;
    builds.update(s, 'phone');
    expect(notes()).toEqual(['about 1 wk']);
    s.week += 1;
    s.projects = [];
    builds.update(s, 'desktop');
    expect(notes()).toEqual(['Shipped!']);
    t = 5000;
    builds.update(s, 'desktop');
    expect(builds.el.hidden).toBe(true);
  });

  it('says how a shipped update went, puts a change first, and leads to the product', () => {
    B.audience.enabled = true;
    let t = 0;
    const opened = [];
    const builds = createBuilds({ open: () => {}, openProduct: (id) => opened.push(id), watch: () => {}, now: () => t });
    document.body.append(builds.el);
    const stats = { features: 1, polish: 1, reliability: 1, novelty: 1 };
    const s = game([job(), job({ id: 'u1', kind: 'update', name: 'Mailer', productId: 'p1', progress: 5, stats })]);
    const asks = (polish, have) => [{ key: 'kind', want: 'everyday', met: true }, { key: 'approach', met: true }, { key: 'strength', stat: 'polish', need: 27, have, met: polish }];
    s.products = [{ id: 'p1', name: 'Mailer', category: 'email', audience: 'everybody', version: 2, stats,audienceFit: { met: 3, asks: asks(true, 28), name: 'Paid Ads', campaign: 'update', cost: 0 } }];
    builds.update(s, 'desktop');
    s.week += 1;
    s.projects = [];
    builds.launched('p1', { met: 2, asks: asks(false, 22) });
    builds.update(s, 'phone');
    const card = builds.el.querySelector('.hud-build.hud-told');
    expect(card.querySelector('.hud-btold').textContent).toBe('Everybody loves it now: 3 of 3, was 2Polish made it: 28%, needs 27%');
    card.click();
    expect(opened).toEqual(['p1']);
    t = 6000;
    builds.update(s, 'phone');
    expect(builds.el.querySelector('.hud-build.hud-told')).not.toBeNull();
    t = 9000;
    builds.update(s, 'phone');
    expect(builds.el.querySelector('.hud-build.hud-told')).toBeNull();
    B.audience.enabled = false;
  });

  it('opens Products from "+N" on a phone instead of stacking rows over the office', () => {
    const opened = [];
    const builds = createBuilds({ open: (id) => opened.push(id), watch: () => {} });
    document.body.append(builds.el);
    const s = game([job(), job({ id: 'j2', name: 'Later', progress: 5 })]);
    builds.update(s, 'desktop');
    builds.update(s, 'phone');
    builds.el.querySelector('.hud-morebuilds').click();
    builds.update(s, 'phone');
    expect(builds.el.querySelectorAll('.hud-build')).toHaveLength(1);
    expect(opened).toHaveLength(1);
  });

  const tool = (over = {}) => job({ id: 'r1', kind: 'research', name: 'CI/CD Pipeline', researchId: 'ci_cd', ...over });
  const shown = (builds, sel) => [...builds.el.querySelectorAll(sel)].map((n) => n.textContent);

  it('gives an internal tool its card, behind a product where there is room for one', () => {
    const builds = createBuilds({ open: () => {}, watch: () => {} });
    document.body.append(builds.el);
    builds.update(game([tool()]), 'phone');
    expect(shown(builds, '.hud-bname')).toEqual(['CI/CD Pipeline']);
    expect(shown(builds, '.hud-bkind')).toEqual(['Internal tool']);
    builds.update(game([tool({ progress: 90 }), job({ progress: 5 })]), 'phone');
    expect(shown(builds, '.hud-bname')).toEqual(['Inboxer']);
    expect(builds.el.querySelector('.hud-morebuilds').textContent).toBe('+1');
  });

  it('says what a finished tool gave and opens Internal tools, and says nothing of a cancelled one', () => {
    const opened = [];
    const builds = createBuilds({ open: () => {}, openTools: () => opened.push('tools'), watch: () => {} });
    document.body.append(builds.el);
    const s = game([tool({ progress: 95 }), tool({ id: 'r2', name: 'Design System', researchId: 'design_system', progress: 99 })]);
    builds.update(s, 'desktop');
    s.week += 1;
    s.projects = [];
    s.research.done = ['ci_cd'];
    builds.update(s, 'desktop');
    expect(shown(builds, '.hud-bname')).toEqual(['CI/CD Pipeline']);
    expect(shown(builds, '.hud-btold > :not([hidden])')).toEqual([expect.stringMatching(/^Done: \+10% reliability, products wear out 20% slower/)]);
    builds.el.querySelector('.hud-build').click();
    expect(opened).toEqual(['tools']);
  });

  it('names a migration by its product and says what it runs on when done', () => {
    const opened = [];
    const builds = createBuilds({ open: () => {}, openProduct: (id) => opened.push(id), watch: () => {} });
    document.body.append(builds.el);
    const s = game([job({ id: 'm1', kind: 'migration', name: 'Mailer migration', productId: 'p1', model: 'chatgbt', progress: 90 })]);
    s.products = [{ id: 'p1', name: 'Mailer', migrationDueWeek: 30 }];
    builds.update(s, 'desktop');
    expect(shown(builds, '.hud-bname')).toEqual(['Mailer']);
    expect(shown(builds, '.hud-bkind')).toEqual(['Migration']);
    s.week += 1;
    s.projects = [];
    s.products[0].migrationDueWeek = null;
    builds.update(s, 'desktop');
    expect(shown(builds, '.hud-btold > :not([hidden])')).toEqual([expect.stringMatching(/^Done: Mailer runs on .+/)]);
    builds.el.querySelector('.hud-build').click();
    expect(opened).toEqual(['p1']);
  });

  it('never calls the last company\'s project shipped', () => {
    const builds = createBuilds({ open: () => {}, watch: () => {} });
    document.body.append(builds.el);
    builds.update(game([job({ progress: 85 })]), 'desktop');
    const other = game([]);
    other.week = 40;
    builds.update(other, 'desktop');
    expect(builds.el.hidden).toBe(true);
  });
});
