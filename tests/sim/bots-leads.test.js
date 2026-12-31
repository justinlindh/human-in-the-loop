// How the bots play their squads (#3458), with leads who hand out work and without them.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PLAY, assertFinite, botTurn, runBot } from '../../src/sim/bots.js';
import { dispatch } from '../../src/sim/index.js';
import { LEAD_STYLES, pickLead } from '../../src/sim/bots-leads.js';
import { leadWord } from '../../src/sim/squad-leads.js';
import { leadGood } from '../../src/sim/squads.js';
import { automationCap } from '../../src/sim/automation.js';
import { isUnlocked } from '../../src/sim/unlocks.js';
import { B } from '../../src/sim/balance.js';

const L = B.squadLeads;
let keep, falling, training;
beforeEach(() => { keep = structuredClone(L); falling = B.falling.enabled; training = B.bigTraining.enabled; });
afterEach(() => { Object.assign(L, keep); B.falling.enabled = falling; B.bigTraining.enabled = training; });

function play(leads, enabled, { seed = 3, weeks = 420, bot = 'balanced', startEra = 'classic', more = {}, onWeek } = {}) {
  L.enabled = enabled;
  const events = [], actions = [];
  const r = runBot(bot, seed, weeks, { founding: { startEra }, options: { ...(leads ? { leads } : {}), ...more },
    onEvents: (_, a) => actions.push(a),
    onWeek: (s, ev) => { events.push(...ev.map((e) => ({ ...e, week: s.week }))); if (s.week % 50 === 0) assertFinite(s); onWeek?.(s); } });
  return { r, s: r.state, events, actions, hash: [r.reason, r.weeks, r.score, r.state.cash, r.state.rng.s].join('|') };
}
const count = (x, type) => x.events.filter((e) => e.type === type).length;
// One turn in a company where one squad member of that role has nothing to do and every product needs an update: how
// many people are on each update afterwards.
function updateCrews(start, style, role, { bot = 'allHumans', automated = 0 } = {}) {
  const s = structuredClone(start);
  s.projects = [];
  for (const p of s.staff) if (p.mood !== 'away') Object.assign(p, { mood: 'ok', strain: 0, assignment: { type: 'maintenance', targetId: null }, placedBy: null });
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'refactor' });
  const [one, ...rest] = s.squads.flatMap((q) => q.memberIds).map((id) => s.staff.find((p) => p.id === id)).filter((p) => p.mood !== 'away');
  for (const p of rest.slice(0, 2)) p.assignment = { type: 'project', targetId: projectId };
  Object.assign(s.projects[0], { kind: 'new', size: 'large', pointsNeeded: 9999 });
  for (const p of s.products) p.novelty = 1;
  s.cash = 1e6;
  s.automation.engineering.level = automated;
  Object.assign(one, { role, assignment: { type: 'idle', targetId: null } });
  botTurn(bot, s, { leads: style });
  return s.projects.filter((j) => j.kind === 'update').map((j) => s.staff.filter((p) => p.assignment.targetId === j.id).length);
}

describe('switched off', () => {
  it.each([['preinternet', 'sensible', 1], ['classic', 'squads', 2], ['classic', 'follower', 1], ['agents', 'automateAll', 2]])(
    'none of its numbers and no way to play it reach a game from %s by %s (seed %i), which has none of its fields', (startEra, bot, seed) => {
      const plain = play(null, false, { startEra, bot, seed, weeks: 700 });
      const wild = (o) => { for (const [k, v] of Object.entries(o)) { if (typeof v === 'number') o[k] = v * 7 + 1; else if (v && typeof v === 'object') wild(v); } };
      wild(L);
      for (const style of ['hand', 'good']) {
        const other = play(style, false, { startEra, bot, seed, weeks: 700 });
        expect(other.hash).toBe(plain.hash);
        expect(JSON.stringify(other.s)).toBe(JSON.stringify(plain.s));
      }
      for (const x of [...plain.s.squads, ...plain.s.staff, plain.s.flags]) expect(['waiting', 'moves', 'placedBy', 'squadLeads'].filter((k) => k in x)).toEqual([]);
      expect(plain.events.filter((e) => /^(leadGaveWork|squadMemberWaiting|squadLeadLost)$/.test(e.type))).toEqual([]);
    }, 90000);
});

describe('with leads', () => {
  it('is a part of how every bot plays, by hand unless told', () => {
    expect(PLAY.leads).toEqual(LEAD_STYLES);
    expect(PLAY.leads[0]).toBe('hand');
    const x = play('hand', true);
    expect(x.s.squads).toEqual([]);
    expect(count(x, 'leadGaveWork')).toBe(0);
  }, 60000);

  it('the leads hand out the work of engineers, designers and founders, and the bot gives back whoever it moved', () => {
    const x = play('good', true, { onWeek: (s) => {
      for (const q of s.squads) for (const id of q.memberIds) {
        const p = s.staff.find((y) => y.id === id);
        expect(p.role === 'engineer' || p.role === 'designer' || p.founder, p.role).toBeTruthy();
        // The player's own word stands for the crew of an update, and for nothing that never ends. It waits for somebody
        // who is away and comes back to that job.
        if (p.placedBy === 'player' && p.mood !== 'away') expect(['project', 'hardProblem']).toContain(p.assignment.type);
      }
    } });
    expect(x.s.squads.length).toBeGreaterThan(0);
    for (const q of x.s.squads.filter((y) => y.memberIds.length)) expect(q.leadId).toBeTruthy();
    expect(count(x, 'leadGaveWork')).toBeGreaterThan(20);
    expect(x.s.stats.launches).toBeGreaterThan(3);
  }, 60000);

  it('a weak lead leaves people waiting longer than a good one, and a player who watches ends the long waits', () => {
    const waits = Object.fromEntries(['good', 'weak', 'watched'].map((style) => {
      let weeks = 0, longest = 0;
      for (const seed of [1, 2, 3]) play(style, true, { seed, onWeek: (s) => { for (const w of s.squads.flatMap((q) => q.waiting ?? [])) { weeks++; longest = Math.max(longest, s.week - w.since); } } });
      return [style, { weeks, longest }];
    }));
    expect(waits.weak.weeks).toBeGreaterThan(waits.good.weeks * 1.5);
    expect(waits.weak.longest).toBeGreaterThan(L.tellWeeks + 1);
    expect(waits.watched.longest).toBeLessThanOrEqual(L.tellWeeks + 1);
  }, 120000);

  it('starts an update for somebody with nothing to do, but not for somebody who only waits for their usual job', () => {
    const start = play('good', true, { bot: 'allHumans', weeks: 150 }).s;
    expect(updateCrews(start, 'good', 'designer').length).toBeGreaterThan(0);
    expect(updateCrews(start, 'good', 'engineer')).toEqual([]);
  }, 60000);

  it.each(['good', 'nobody'])('puts a crew on an update only while engineering is not automated (%s)', (style) => {
    const start = play(style, true, { bot: 'allHumans', weeks: 150 }).s;
    for (const q of start.squads) q.posting = { type: 'idle', targetId: null };
    const byHand = updateCrews(start, style, 'designer');
    const byAgents = updateCrews(start, style, 'designer', { bot: 'balanced', automated: 1 });
    expect(Math.max(...byHand)).toBeGreaterThan(0);
    expect(byAgents.length).toBeGreaterThan(0);
    expect(Math.max(...byAgents)).toBe(0);
  }, 60000);

  it.each(['good', 'nobody'])('the all-human player puts a crew on its updates once automation has opened too (%s)', (style) => {
    // How many people are on each update in the first week it is seen, from the week automation opens.
    const crews = {};
    play(style, true, { bot: 'allHumans', seed: 1, weeks: 700, onWeek: (s) => {
      if (!isUnlocked(s, 'automation') || !automationCap(s, 'engineering') || !s.squads.length) return;
      for (const j of s.projects) if (j.kind === 'update') crews[j.id] ??= s.staff.filter((p) => p.assignment.targetId === j.id).length;
    } });
    expect(Object.keys(crews).length).toBeGreaterThan(10);
    expect(Object.entries(crews).filter(([, n]) => n === 0)).toEqual([]);
  }, 60000);

  it('nobody leads: the squads get whole projects and work as they do today', () => {
    const x = play('nobody', true);
    expect(x.s.squads.length).toBeGreaterThan(0);
    expect(x.s.squads.every((q) => q.leadId === null)).toBe(true);
    expect(count(x, 'leadGaveWork')).toBe(0);
    expect(count(x, 'squadFreed')).toBeGreaterThan(3);
  }, 60000);

  it('mixed has a weak, an okay and a good lead in turn', () => {
    const members = [[4, 'junior'], [6, 'mid'], [12, 'senior'], [19, 'senior']].map(([level, seniority]) => ({ level, seniority }));
    const words = (kind, list = members) => { const p = pickLead(list, kind); return [p.level, leadWord(leadGood(p))]; };
    expect(['weak', 'okay', 'good'].map((k) => words(k))).toEqual([[6, 'weak'], [12, 'okay'], [19, 'good']]);
    expect(words('weak', members.slice(0, 1))).toEqual([4, 'weak']);
    expect(pickLead([], 'good')).toBe(null);
  });

  it.each(['balanced', 'sensible', 'squads', 'follower', 'automateAll', 'recklessHumans'])('%s plays every style to the end of a long game', (bot) => {
    for (const style of ['good', 'weak', 'nobody']) {
      const x = play(style, true, { bot, weeks: 700, seed: 2 });
      expect(x.r.weeks, style).toBeGreaterThan(100);
      if (x.s.squads.length && style !== 'nobody') expect(count(x, 'leadGaveWork'), style).toBeGreaterThan(0);
    }
  }, 180000);

  it('goes together with "Falling" and the new training', () => {
    B.falling.enabled = B.bigTraining.enabled = true;
    for (const startEra of ['preinternet', 'agents']) {
      const x = play('mixed', true, { startEra, weeks: 700, more: { updates: 'well', training: 'lot' } });
      expect(count(x, 'leadGaveWork')).toBeGreaterThan(0);
      expect(x.actions.some((a) => a.type === 'startProject' && a.kind === 'update')).toBe(true);
      expect(x.s.learning.level).toBe('lot');
    }
  }, 120000);
});
