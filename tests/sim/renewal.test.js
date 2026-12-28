import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as sim from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { makeCtx as simCtx } from '../../src/sim/registry.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { maintenanceNeed, productAppeal, joinRate, salesForce, relaunchFor, marketSize } from '../../src/sim/products.js';
import { ageing, relaunchLeft } from '../../src/sim/pace.js';
import { renewalChoices, renewalGain, renewalSystem } from '../../src/sim/renewal.js';
import { EVENTS } from '../../src/data/events.js';
import { runBot } from '../../src/sim/bots.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { importantChat } from '../../src/yak-pacing.js';
import { game, addProduct, addStaff, dispatch, makeCtx } from './helpers.js';

const R = B.pace.renewal;
const choice = (id, key, value) => EVENTS[id].choices.findIndex((c) => c.effects[key] === value);
const ALL = choice('renewal_offer', 'renew', 'all');
const SOME = choice('renewal_offer', 'renew', 'some');
const LATER = choice('renewal_offer', 'renew', 'later');
const EXTEND = choice('renewal_release', 'letOut', 'extend');
const RELEASE = choice('renewal_release', 'letOut', 'release');
const DROP = choice('renewal_release', 'letOut', 'drop');
const parts = (over = {}) => ({ quality: 1.2, bar: 1, combo: 1, trend: 1, low: [], by: null, ...over });

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

const old = (s, over = {}) => addProduct(s, { novelty: 2, releaseFreshness: 7, customers: 4000, score: 8, scoreParts: parts(), relaunch: undefined, ...over });

// A company with idle builders and an aged product, with the office's suggestion on screen.
function offered(over = {}, more = []) {
  const s = game();
  s.market.trend = 'steady';
  const pr = old(s, over);
  const rest = more.map((x) => old(s, x));
  const people = [addStaff(s, 'engineer', 'senior'), addStaff(s, 'designer', 'mid'), addStaff(s, 'engineer', 'junior')];
  for (const p of people) p.assignment = { type: 'idle', targetId: null };
  renewalSystem(makeCtx(s));
  return { s, pr, rest, people };
}

describe('issue #3192: the office suggests products to renew', () => {
  it('has all, some and not now as its answers, in that order', () => expect([ALL, SOME, LATER]).toEqual([0, 1, 2]));

  it('names the product that brings the most, with what it brings a month and the weeks of work', () => {
    const { s, pr } = offered({ name: 'Pigeon Post' });
    const d = s.pendingDecision;
    expect(d.renewal).toMatchObject({ productId: pr.id, gain: renewalGain(s, pr), others: [] });
    expect(d.renewal.gain).toBeGreaterThan(0);
    expect(d.renewal.weeks).toBeGreaterThan(0);
    expect(d.title).toBe('Let\'s renew Pigeon Post');
    expect(d.text).toMatch(/^Pigeon Post .* about \$[\d.]+[KM]? more a month/);
    expect(d.text).not.toMatch(/[{}]/);
    expect(d.choices[SOME]).toMatchObject({ available: false, reason: 'Nothing else needs it yet' });
    const before = JSON.stringify(s);
    expect(dispatch(s, { type: 'resolveDecision', choice: SOME, productIds: [pr.id] })).toMatchObject({ ok: false, reason: 'Nothing else needs it yet' });
    expect(JSON.stringify(s)).toBe(before);
  });

  it('names the best three at most, the one that brings the most first', () => {
    const { s } = offered({ name: 'Pigeon Post' }, [{ name: 'Small Fry', customers: 100, score: 4.2 }, { name: 'Minnow', customers: 90, score: 4.1 }, { name: 'Haddock', customers: 2000, score: 7 }]);
    const d = s.pendingDecision;
    expect(d.eventId).toBe('renewal_offer');
    const best = renewalChoices(s);
    expect(best).toHaveLength(4);
    expect([d.renewal, ...d.renewal.others].map((x) => x.productId)).toEqual(best.slice(0, R.round).map((x) => x.productId));
    expect(best.map((x) => x.gain)).toEqual(best.map((x) => x.gain).sort((a, b) => b - a));
    expect(d.subjectId).toBe(best[0].productId);
    for (const { productId } of [d.renewal, ...d.renewal.others]) expect(d.text).toContain(s.products.find((p) => p.id === productId).name);
    expect(d.text).not.toMatch(/[{}]/);
    expect(d.choices.map((c) => [c.label, c.available])).toEqual([['Agree', true], ['Only some', true], ['Not now', true]]);
  });

  it('waits until a product has lost enough freshness, and lists only those that lost some', () => {
    const { s } = offered({ novelty: 7 - R.offerLost + 0.1 });
    expect(s.pendingDecision).toBe(null);
    const two = offered({}, [{ novelty: 7 - R.listLost + 0.1 }]);
    expect(two.s.pendingDecision.renewal.others).toEqual([]);
  });

  it('"Agree" starts the work and puts the free people on it, a usual crew at most', () => {
    const { s, pr, people } = offered({ size: 'small' });
    const { crewIds } = s.pendingDecision.renewal;
    expect(dispatch(s, { type: 'resolveDecision', choice: ALL }).ok).toBe(true);
    const j = s.projects.find((x) => x.kind === 'update');
    expect(j.productId).toBe(pr.id);
    const crew = s.staff.filter((p) => p.assignment.targetId === j.id);
    expect(crew.map((p) => p.id).sort()).toEqual([...crewIds].sort());
    expect(crew.length).toBe(B.jobs.crew.small);
    expect(people.filter((p) => p.assignment.type === 'idle').length).toBeGreaterThan(0);
  });

  it('"Only some" takes the products the player picks, and refuses anything else without changing the game', () => {
    const { s, pr, rest } = offered({}, [{ customers: 100, score: 4.5 }, { customers: 90, score: 4.4 }, { customers: 5, score: 4.05 }]);
    const [a, b] = s.pendingDecision.renewal.others.map((x) => x.productId);
    const before = JSON.stringify(s);
    for (const productIds of [undefined, null, [], 'nope', [pr.id, pr.id], [a, 'gone'], [rest[2].id]]) {
      expect(dispatch(s, { type: 'resolveDecision', choice: SOME, ...(productIds === undefined ? {} : { productIds }) }), `${productIds}`).toMatchObject({ ok: false, reason: 'Pick a product' });
    }
    expect(JSON.stringify(s)).toBe(before);
    const res = dispatch(s, { type: 'resolveDecision', choice: SOME, productIds: [b, a] });
    expect(res.ok).toBe(true);
    // In the order the card shows them, whatever order they were picked in.
    expect(res.events.find((e) => e.type === 'decisionResolved').subjectId).toBe(a);
    expect(s.projects.map((j) => j.productId)).toEqual([a]);
    expect(s.flags.renewalQueue).toEqual([b]);
  });

  it('"Not now" renews nothing and asks again after the gap', () => {
    const { s } = offered();
    dispatch(s, { type: 'resolveDecision', choice: LATER });
    expect(s.projects).toEqual([]);
    s.week += R.gapWeeks - 1;
    renewalSystem(makeCtx(s));
    expect(s.pendingDecision).toBe(null);
    s.week += 1;
    renewalSystem(makeCtx(s));
    expect(s.pendingDecision?.eventId).toBe('renewal_offer');
  });

  it('never asks while an update is being worked on, and counts the gap from its last week', () => {
    const { s, pr } = offered();
    dispatch(s, { type: 'resolveDecision', choice: ALL });
    s.week += 200;
    renewalSystem(makeCtx(s));
    expect(s.pendingDecision).toBe(null);
    expect(s.flags.lastRenewalWeek).toBe(s.week);
    s.projects = [];
    s.week += 1;
    renewalSystem(makeCtx(s));
    expect(s.pendingDecision).toBe(null);
    expect(pr.version).toBe(1);
  });

  // Ends the renewal being worked on, a week later.
  const finish = (s) => {
    s.projects = [];
    for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
    s.week++;
    renewalSystem(makeCtx(s));
  };
  const working = (s) => s.projects.map((j) => j.productId);
  function round() {
    const { s } = offered({}, [{ customers: 100, score: 4.5 }, { customers: 90, score: 4.4 }]);
    const { renewal } = s.pendingDecision;
    return { s, ids: [renewal, ...renewal.others].map((x) => x.productId) };
  }

  it('"Agree" renews all it names, one after another, and asks again a gap after the last one is done', () => {
    const { s, ids } = round();
    dispatch(s, { type: 'resolveDecision', choice: ALL });
    for (const id of ids) {
      expect(working(s)).toEqual([id]);
      s.week += 30;
      renewalSystem(makeCtx(s));
      expect(working(s)).toEqual([id]);
      finish(s);
    }
    expect(working(s)).toEqual([]);
    const last = s.flags.lastRenewalWeek;
    expect(last).toBe(s.week - 1);
    s.week = last + R.gapWeeks - 1;
    renewalSystem(makeCtx(s));
    expect(s.pendingDecision).toBe(null);
    s.week++;
    renewalSystem(makeCtx(s));
    expect(s.pendingDecision?.eventId).toBe('renewal_offer');
  });

  it.each([
    ['retired', (s, id) => { s.products.find((p) => p.id === id).killed = true; }],
    ['sold', (s, id) => { s.products = s.products.filter((p) => p.id !== id); }],
    ['already being worked on', (s, id) => { s.projects.push({ id: 'j-own', kind: 'migration', productId: id, size: 'small', progress: 0, pointsNeeded: 9 }); }],
  ])('a product in the round that is %s before its turn is skipped', (_, change) => {
    const { s, ids } = round();
    dispatch(s, { type: 'resolveDecision', choice: ALL });
    s.projects = [];
    change(s, ids[1]);
    for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
    s.week++;
    renewalSystem(makeCtx(s));
    expect(s.projects.filter((j) => j.kind === 'update').map((j) => j.productId)).toEqual([ids[2]]);
    expect(s.flags.renewalQueue).toEqual([]);
  });

  it('a round waits while nobody is there to build, and goes on in a loaded save', () => {
    const { s, ids } = round();
    dispatch(s, { type: 'resolveDecision', choice: ALL });
    s.projects = [];
    const moods = s.staff.map((p) => p.mood);
    for (const p of s.staff) Object.assign(p, { mood: 'away', assignment: { type: 'idle', targetId: null } });
    s.week++;
    renewalSystem(makeCtx(s));
    expect([working(s), s.flags.renewalQueue]).toEqual([[], ids.slice(1)]);
    s.staff.forEach((p, i) => { p.mood = moods[i]; });
    const files = new Map();
    const storage = { getItem: (k) => files.get(k) ?? null, setItem: (k, v) => files.set(k, v), removeItem: (k) => files.delete(k) };
    saveGame(s, storage);
    const loaded = loadGame(storage).state;
    renewalSystem(makeCtx(loaded));
    expect(working(loaded)).toEqual([ids[1]]);
  });

  it('names who would leave which project for it, and nobody while free people do it', () => {
    const { s, people } = offered();
    expect(s.pendingDecision.renewal.borrowed).toBe(null);
    s.pendingDecision = null;
    dispatch(s, { type: 'startProject', kind: 'refactor' });
    const [big] = s.projects;
    for (const p of s.staff) p.assignment = { type: 'support', targetId: null };
    for (const p of people.slice(0, 2)) p.assignment = { type: 'project', targetId: big.id };
    const [plan] = renewalChoices(s);
    expect(plan.crewIds).toHaveLength(1);
    expect(plan.borrowed).toEqual({ staffId: plan.crewIds[0], projectId: big.id });
  });

  it('waits in the ask queue for an answer, however long it takes, and one at a time', () => {
    const s = game();
    old(s);
    renewalSystem(simCtx(s));
    s.week += 200;
    renewalSystem(simCtx(s));
    expect(s.asks.map((a) => [a.ref.eventId, a.expiresWeek])).toEqual([['renewal_offer', null]]);
    s.products[0].killed = true;
    expect(sim.dispatch(s, { type: 'presentAsk' })).toMatchObject({ ok: true, opened: false });
    expect(s.pendingDecision).toBe(null);
  });

  it('with nobody idle it borrows from maintenance only while that stays covered', () => {
    const s = game();
    s.staff.forEach((p) => { p.assignment = { type: 'project', targetId: 'elsewhere' }; });
    old(s, { customers: 10 });
    const [a, b] = [addStaff(s, 'engineer', 'senior'), addStaff(s, 'engineer', 'senior')];
    for (const p of [a, b]) p.assignment = { type: 'maintenance', targetId: null };
    expect(renewalChoices(s)[0].crewIds).toHaveLength(1);
    b.assignment = { type: 'project', targetId: 'elsewhere' };
    for (let i = 0; i < 12; i++) addProduct(s);
    expect(renewalChoices(s)[0].crewIds).toEqual([]);
  });

  it('a renewal everybody left gets one person from the biggest crew, never the only one on a project', () => {
    const { s, people } = offered();
    dispatch(s, { type: 'resolveDecision', choice: ALL });
    const j = s.projects.find((x) => x.kind === 'update');
    const other = { ...j, id: 'j-big', kind: 'new', productId: null };
    s.projects.push(other);
    for (const p of s.staff) p.assignment = { type: 'support', targetId: null };
    people[0].assignment = { type: 'project', targetId: other.id };
    renewalSystem(makeCtx(s));
    expect(s.staff.filter((p) => p.assignment.targetId === j.id)).toEqual([]);
    people[1].assignment = { type: 'project', targetId: other.id };
    renewalSystem(makeCtx(s));
    expect(s.staff.filter((p) => p.assignment.targetId === j.id)).toHaveLength(1);
    expect(s.staff.filter((p) => p.assignment.targetId === other.id)).toHaveLength(1);
  });

  it('a boxed product has a figure of its own', () => {
    const s = game();
    const boxed = { stock: 500, stockCost: 0, installed: 300, deliveries: [], salesHistory: [] };
    const p = old(s, { customers: 0, mrr: 0, boxed });
    expect(renewalGain(s, p)).toBeGreaterThan(0);
    expect(p.boxed).toEqual(boxed);
  });

  it('working out a card changes nothing in the game', () => {
    const { s } = offered();
    s.pendingDecision = null;
    const before = JSON.stringify(s);
    renewalChoices(s);
    sim.renewalPreview(s, s.products[0].id);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('issue #3192: a renewal is a second launch', () => {
  // Finishes an update whose work has this quality, and lets it out.
  function ship(quality, { over = {}, crew = true, events = [], shares = { features: 0.3, polish: 0.3, reliability: 0.3, novelty: 0.1 } } = {}) {
    const s = game();
    s.market.trend = 'steady';
    const pr = old(s, over);
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: pr.id });
    const j = s.projects.find((x) => x.id === projectId);
    const p = addStaff(s, 'engineer', 'senior');
    p.assignment = crew ? { type: 'project', targetId: j.id } : { type: 'idle', targetId: null };
    for (const [st, share] of Object.entries(shares)) j.stats[st] = share * quality * j.pointsNeeded;
    j.progress = j.pointsNeeded;
    const ctx = makeCtx(s);
    projectsSystem(ctx);
    events.push(...ctx.events);
    return { s, pr, j, p };
  }

  // The same after the extra weeks the office takes by itself, so the question about it is on screen.
  function shipLate(...how) {
    const made = ship(...how);
    made.s.week += 1 + R.extraWeeks;
    projectsSystem(makeCtx(made.s));
    return made;
  }

  function extraWork({ s, j }) {
    while (s.week < j.renewal.extraUntil) {
      const ctx = makeCtx(s);
      ctx.weekEffort = { [j.id]: { features: 20, polish: 5, reliability: 5, novelty: 0 } };
      ctx.weekStats = { [j.id]: { features: 40, polish: 5, reliability: 5, novelty: 0 } };
      projectsSystem(ctx);
      s.week++;
    }
    projectsSystem(makeCtx(s));
  }
  const lopsided = { shares: { features: 0.6, polish: 0.36, reliability: 0.04, novelty: 0 } };

  it('makes the product as fresh as it was, and brings new customers for a year', () => {
    const { s, pr } = ship(1.2);
    expect(pr.version).toBe(2);
    expect(pr.novelty).toBe(7);
    expect(pr.relaunch.until).toBe(s.week + R.launchWeeks);
    const plain = { ...pr, relaunch: undefined };
    expect(productAppeal(s, pr)).toBeCloseTo(productAppeal(s, plain) * (1 + pr.relaunch.pull), 6);
    expect(joinRate(s, pr, salesForce(s))).toBeCloseTo(joinRate(s, plain, salesForce(s)) * (1 + R.launchJoin), 8);
    s.week += R.launchWeeks / 2;
    expect(relaunchLeft(s, pr)).toBe(0.5);
    s.week += R.launchWeeks;
    expect(productAppeal(s, pr)).toBe(productAppeal(s, plain));
  });

  it('pulls more with better reviews, and not at all for a product that holds its share of the market', () => {
    const s = game();
    const at = (score, share = 0) => relaunchFor(s, addProduct(s, { score, customers: share * marketSize(s, 'email') })).pull;
    expect(at(R.launchScore[0])).toBe(0);
    expect(at(6)).toBeCloseTo(R.launchPull / 2, 9);
    expect(at(R.launchScore[1])).toBe(R.launchPull);
    expect(at(10)).toBe(R.launchPull);
    expect(at(10, R.launchShare / 2)).toBeCloseTo(R.launchPull / 2, 6);
    expect(at(10, R.launchShare)).toBeCloseTo(0, 9);
  });

  it('sound work keeps the score, better work raises it', () => {
    const same = ship(1.2).pr;
    const sound = ship(R.sound + 0.01).pr;
    const better = ship(1.5).pr;
    expect(same.score).toBeGreaterThanOrEqual(8);
    expect(sound.score).toBeGreaterThanOrEqual(8);
    expect(better.score).toBeGreaterThan(same.score);
  });

  it('weak work gets extra weeks by itself, and says so', () => {
    const events = [];
    const { s, pr, j } = ship(0.5, { events });
    expect(s.pendingDecision).toBe(null);
    expect(pr.version).toBe(1);
    expect(j.renewal).toMatchObject({ extra: true, extraUntil: s.week + 1 + R.extraWeeks });
    // An ordinary post, so it neither pauses the game nor lights the unread badge, and with dice of its own.
    const [post, ...more] = events.filter((e) => e.type === 'chat');
    expect(post).toMatchObject({ channel: 'general', id: `renewal-extra-${j.id}`, text: `${pr.name} gets ${R.extraWeeks} more weeks. It isn't as good as the last version yet.` });
    expect(importantChat(post)).toBe(false);
    expect([more, events.filter((e) => e.type === 'toast'), s.flags.reactSeq]).toEqual([[], [], undefined]);
  });

  it('once: when they help it comes out by itself, with the old score at most', () => {
    const made = ship(1.2, lopsided);
    extraWork(made);
    expect(made.s.pendingDecision).toBe(null);
    expect(made.pr.version).toBe(2);
    expect(made.pr.score).toBeLessThanOrEqual(8.05);
    expect(made.pr.score).toBeGreaterThanOrEqual(7.9);
  });

  it('weak work that stays weak asks before it goes out, with both scores and the reason', () => {
    const { s, pr, j } = shipLate(0.5);
    const d = s.pendingDecision;
    expect(d.eventId).toBe('renewal_release');
    expect(d.release).toMatchObject({ projectId: j.id, was: 8 });
    expect(d.release.score).toBeLessThanOrEqual(8 - R.askDrop);
    expect(d.text).toContain(`${d.release.score.toFixed(1)} instead of 8.0`);
    expect(d.text).not.toMatch(/[{}]/);
    expect(d.choices.map((c) => c.label)).toEqual(['Keep working on it', 'Release it anyway', 'Drop it']);
    expect(pr.version).toBe(1);
  });

  it('"Release it anyway" lets it out that week with about the score it named', () => {
    const { s, pr } = shipLate(0.5);
    const { score } = s.pendingDecision.release;
    dispatch(s, { type: 'resolveDecision', choice: RELEASE });
    projectsSystem(makeCtx(s));
    expect(s.pendingDecision).toBe(null);
    expect(pr.version).toBe(2);
    expect(Math.abs(pr.score - score)).toBeLessThan(0.15);
  });

  it('"Drop it" loses the work, frees the people and keeps the old version', () => {
    const { s, pr, p } = shipLate(0.5);
    dispatch(s, { type: 'resolveDecision', choice: DROP });
    expect(s.projects).toEqual([]);
    expect(p.assignment.type).toBe('idle');
    expect([pr.version, pr.score, pr.novelty]).toEqual([1, 8, 2]);
  });

  it('"Keep working on it" gives it as many weeks again, which win back the old score at most', () => {
    const made = shipLate(1.2, lopsided);
    const { s, pr, j } = made;
    expect(s.pendingDecision.release.reason).toBe('Not enough reliability this time');
    dispatch(s, { type: 'resolveDecision', choice: EXTEND });
    expect(j.renewal.extraUntil).toBe(s.week + R.extraWeeks);
    extraWork(made);
    expect(pr.version).toBe(2);
    expect(pr.score).toBeLessThanOrEqual(8.05);
    expect(pr.score).toBeGreaterThanOrEqual(7.9);
  });

  it('asks again after the extra weeks only while the score would still be clearly lower', () => {
    const { s, pr } = shipLate(0.4);
    dispatch(s, { type: 'resolveDecision', choice: EXTEND });
    s.week += R.extraWeeks;
    projectsSystem(makeCtx(s));
    expect(s.pendingDecision?.eventId).toBe('renewal_release');
    expect(pr.version).toBe(1);
  });

  it('says how many weeks of work "Drop it" loses: worked ones and extra ones, not the waiting', () => {
    const s = game();
    s.market.trend = 'steady';
    const pr = old(s);
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: pr.id });
    const j = s.projects.find((x) => x.id === projectId);
    addStaff(s, 'engineer', 'senior').assignment = { type: 'project', targetId: j.id };
    const week = (effort) => {
      const ctx = makeCtx(s);
      ctx.weekEffort = { [j.id]: { features: effort, polish: 0, reliability: 0, novelty: 0 } };
      ctx.weekStats = { [j.id]: { features: effort / 4, polish: 0, reliability: 0, novelty: 0 } };
      projectsSystem(ctx);
      s.week++;
    };
    week(0);
    for (let i = 0; i < 3; i++) week(j.pointsNeeded / 3 + 1);
    expect(s.pendingDecision).toBe(null);
    for (let i = 0; i < R.extraWeeks; i++) week(0.01);
    week(0);
    expect(s.pendingDecision.release.weeks).toBe(3 + R.extraWeeks);
    week(5);
    expect(j.renewal.worked).toBe(3 + R.extraWeeks);
  });

  it('asks right away when nobody is on it, and then nobody can keep working', () => {
    const { s, j } = ship(0.5, { crew: false });
    expect(j.renewal?.extra).toBeUndefined();
    expect(s.pendingDecision.choices[EXTEND]).toMatchObject({ available: false, reason: 'Nobody works on it' });
    const before = JSON.stringify(s);
    expect(dispatch(s, { type: 'resolveDecision', choice: EXTEND })).toMatchObject({ ok: false, reason: 'Nobody works on it' });
    expect(JSON.stringify(s)).toBe(before);
  });

  it('from halfway a renewal heading for a lower score says so', () => {
    const { s, j } = ship(0.5);
    s.pendingDecision = null;
    j.progress = 0.4 * j.pointsNeeded;
    for (const st of Object.keys(j.stats)) j.stats[st] *= 0.4;
    expect(sim.renewalOutlook(s, j.id)).toBe(null);
    j.progress = 0.6 * j.pointsNeeded;
    for (const st of Object.keys(j.stats)) j.stats[st] *= 1.5;
    expect(sim.renewalOutlook(s, j.id)).toMatchObject({ was: 8, reason: expect.any(String) });
    for (const st of Object.keys(j.stats)) j.stats[st] *= 3;
    expect(sim.renewalOutlook(s, j.id)).toBe(null);
  });

  it('a product with nothing kept about its last version keeps its score with sound work', () => {
    expect(ship(1, { over: { scoreParts: null, score: 9 } }).pr.score).toBeGreaterThanOrEqual(9);
  });
});

describe('issue #3192: what products ask for', () => {
  it('maintenance is counted with the sizes under B.pace.upkeep, and covered products age more slowly', () => {
    const s = game();
    addProduct(s, { customers: 8000 });
    const on = maintenanceNeed(s);
    expect(ageing(0)).toBeCloseTo(B.noveltyDecay * (1 - B.pace.upkeep.keepsFresh), 9);
    expect(ageing(1)).toBe(B.noveltyDecay);
    B.pace.enabled = false;
    expect(on / maintenanceNeed(s)).toBeCloseTo((B.maintenancePerProduct * B.pace.upkeep.product + 8000 * B.maintenancePerCustomer * B.pace.upkeep.customer)
      / (B.maintenancePerProduct + 8000 * B.maintenancePerCustomer), 9);
    expect(ageing(0)).toBe(B.noveltyDecay);
  });

  it('switched off, nothing is suggested, held or changed', () => {
    B.pace.enabled = false;
    const { s, pr } = offered();
    expect(s.pendingDecision).toBe(null);
    expect(s.flags.lastRenewalWeek).toBeUndefined();
    expect(sim.renewalPreview(s, pr.id)).toBe(null);
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: pr.id });
    const j = s.projects.find((x) => x.id === projectId);
    j.progress = j.pointsNeeded;
    projectsSystem(makeCtx(s));
    expect(pr.version).toBe(2);
    expect('relaunch' in pr && pr.relaunch !== undefined).toBe(false);
  });

  it('bots renew through the card for a whole game, and the numbers stay finite', () => {
    let offers = 0;
    let updates = 0;
    runBot('balanced', 3, 420, { onEvents: (events) => {
      for (const e of events) if (e.type === 'decisionResolved' && e.eventId === 'renewal_offer') offers++;
    }, onWeek: (s, events) => { updates += events.filter((e) => e.type === 'launch' && e.prevScore !== null).length; JSON.stringify(s); } });
    expect(offers).toBeGreaterThan(1);
    expect(updates).toBeGreaterThan(0);
    expect(updates).toBeLessThanOrEqual(offers * R.round);
  });
});
