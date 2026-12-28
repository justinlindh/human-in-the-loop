import { describe, it, expect } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { workSystem } from '../../src/sim/work.js';
import { projectsSystem, reviewScore } from '../../src/sim/projects.js';
import { game, addProduct, addStaff, withoutPace } from './helpers.js';

withoutPace();

const SHARES = { features: 0.2, polish: 0.15, reliability: 0.15, novelty: 0 };

// Starts an update to a product that scored `score`, with `team` on it and the stats filled as shares of its points.
function setup({ score = 7, team = ['mid'], agentShare = 0 } = {}) {
  const s = game();
  s.market.trend = 'steady';
  const pr = addProduct(s, { score });
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: pr.id });
  const j = s.projects.find((x) => x.id === projectId);
  for (const seniority of team) {
    const p = addStaff(s, 'engineer', seniority);
    dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: j.id } });
  }
  for (const [st, share] of Object.entries(SHARES)) j.stats[st] = share * j.pointsNeeded;
  j.progress = j.pointsNeeded;
  j.agentEffort = agentShare * j.pointsNeeded;
  return { s, pr, j, base: reviewScore(s, j).base };
}

function ship(s) {
  const ctx = makeCtx(s);
  projectsSystem(ctx);
  return { launch: ctx.events.find((e) => e.type === 'launch'), toast: ctx.events.find((e) => e.type === 'toast' && /shipped/.test(e.text)) };
}

describe('issue #2179: an update score moves with the work, not the review noise', () => {
  it('a first launch stores its review base on the product', () => {
    const s = game();
    s.flags.openingBeats = 3;
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'new', name: 'Probe', category: 'notes', angle: 'copilot', model: 'chatgbt', size: 'small' });
    const j = s.projects.find((x) => x.id === projectId);
    for (const [st, share] of Object.entries(SHARES)) j.stats[st] = share * j.pointsNeeded;
    j.progress = j.pointsNeeded;
    const base = reviewScore(s, j).base;
    projectsSystem(makeCtx(s));
    expect(s.products[0].reviewBase).toBe(base);
  });

  it('an update built as well as the last version ships at the same score', () => {
    // Four outlets scored in half points average to these; a product's score is always one of them.
    for (const score of [1, 4, 6.5, 7, 8.1, 8.9, 10]) {
      const { s, pr, base } = setup({ score });
      pr.reviewBase = base;
      const { launch } = ship(s);
      expect(pr.version).toBe(2);
      expect(pr.score).toBe(score);
      expect(launch.scoreReason).toEqual({ cause: 'none', effect: 'same', text: 'About as good as v1' });
      expect(pr.reviewBase).toBe(base);
    }
  });

  it('a weaker update drops by the gap in base and says why', () => {
    const { s, pr, base } = setup({ score: 7 });
    pr.reviewBase = base + 1.5;
    const { launch, toast } = ship(s);
    expect(pr.score).toBe(5.5);
    expect(pr.score).toBeLessThan(7);
    expect(launch).toMatchObject({ prevScore: 7 });
    expect(launch.scoreReason.effect).toBe('hurt');
    expect(toast.text).toContain(`down from 7. ${launch.scoreReason.text}.`);
    expect(toast.tone).toBe('warn');
    expect(pr.reviewBase).toBe(base);
  });

  it('a drop under half a point is an info toast, half a point or more a warning', () => {
    const tones = {};
    for (const gap of [0.3, 0.5]) {
      const { s, pr, base } = setup({ score: 7 });
      pr.reviewBase = base + gap;
      const { toast } = ship(s);
      tones[Math.round((7 - pr.score) * 10) / 10] = toast.tone;
    }
    expect(tones).toEqual({ 0.2: 'info', 0.5: 'warn' });
  });

  it('a product saved without a review base measures the update against its score', () => {
    const { s, pr, base } = setup({ score: 7 });
    delete pr.reviewBase;
    ship(s);
    expect(pr.score).toBeCloseTo(Math.min(10, Math.max(1, base)), 0);
  });

  it('an update built mostly by agents, with a person on it, says so', () => {
    const { s, pr, base } = setup({ score: 7, agentShare: 0.7 });
    s.automation.engineering.level = 1;
    pr.reviewBase = base + 1.5;
    const { launch } = ship(s);
    expect(launch.scoreReason.text).toBe('Mostly built by agents');
  });

  it('half the effort from agents is not mostly agents', () => {
    const { s, pr, base } = setup({ score: 7, agentShare: 0.5 });
    s.automation.engineering.level = 1;
    pr.reviewBase = base + 1.5;
    const { launch } = ship(s);
    expect(launch.scoreReason.text).toBe('The team needs more skill');
  });

  it('an update nobody worked on still says the agents built it alone', () => {
    const { s, pr, base } = setup({ score: 7, team: [], agentShare: 1 });
    s.automation.engineering.level = 1;
    pr.reviewBase = base + 1.5;
    const { launch } = ship(s);
    expect(launch.scoreReason.text).toBe('Agents built it alone');
  });

  it("the work system counts the agents' share of a project's effort", () => {
    const s = game();
    s.automation.engineering.level = 1;
    const pr = addProduct(s);
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: pr.id });
    const j = s.projects.find((x) => x.id === projectId);
    expect(j.agentEffort).toBe(0);
    for (const p of s.staff) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'idle', targetId: null } });
    const ctx = makeCtx(s);
    workSystem(ctx);
    projectsSystem(ctx);
    expect(j.progress).toBeGreaterThan(0);
    expect(j.agentEffort).toBeCloseTo(j.progress, 6);
  });
});
