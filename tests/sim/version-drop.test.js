import { describe, it, expect } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { launchEvent } from '../../src/sim/boxed.js';
import { game, addProduct, addStaff, withoutPace } from './helpers.js';

withoutPace();

// Ships an update to a product that scored `score`, built by `team`, with stats as shares of the project's points.
function ship({ score = 9, team = ['junior'], shares = { features: 0.2, polish: 0.15, reliability: 0.15, novelty: 0 }, over = {} } = {}) {
  const s = game();
  s.market.trend = 'steady';
  const pr = addProduct(s, { score, ...over });
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: pr.id });
  const j = s.projects.find((x) => x.id === projectId);
  for (const seniority of team) {
    const p = addStaff(s, 'engineer', seniority);
    dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: j.id } });
  }
  for (const [st, share] of Object.entries(shares)) j.stats[st] = share * j.pointsNeeded;
  j.progress = j.pointsNeeded;
  const ctx = makeCtx(s);
  projectsSystem(ctx);
  return { s, pr, launch: ctx.events.find((e) => e.type === 'launch'), toast: ctx.events.find((e) => e.type === 'toast' && /shipped/.test(e.text)) };
}

describe('issue #2167: an update that scores worse than the last version says so and why', () => {
  it('a new product launch has no previous score', () => {
    expect(launchEvent({ id: 'p1', boxed: null })).toMatchObject({ prevScore: null });
  });

  it('a weaker update carries the old score and its main reason, and the toast says both', () => {
    const { pr, launch, toast } = ship();
    expect(pr.version).toBe(2);
    expect(pr.score).toBeLessThan(9);
    expect(launch).toMatchObject({ productId: pr.id, prevScore: 9, scoreReason: { effect: 'hurt', text: 'One junior built it alone' } });
    expect(toast.text).toBe(`Inboxer v2 shipped. Reviews average ${pr.score}, down from 9. One junior built it alone.`);
    expect(9 - pr.score).toBeGreaterThanOrEqual(0.5);
    expect(toast.tone).toBe('warn');
  });

  it('a whole team of juniors is named as such', () => {
    expect(ship({ team: ['junior', 'junior'] }).launch.scoreReason.text).toBe('Only juniors built it');
  });

  it('a starved stat is named when it drags the most', () => {
    const { launch } = ship({ team: ['senior'], shares: { features: 0.7, polish: 0, reliability: 0.7, novelty: 0 } });
    expect(launch.scoreReason).toEqual({ cause: 'polish', effect: 'hurt', text: 'Not enough polish this time' });
  });

  it('a poor category fit is named when it drags the most', () => {
    const { launch } = ship({ team: ['senior'], shares: { features: 0.5, polish: 0.4, reliability: 0.4, novelty: 0 }, over: { angle: 'native' } });
    expect(launch.scoreReason.text).toBe('Category and approach clash');
  });

  it('an update that scores better says why too, without the old score', () => {
    const { pr, launch, toast } = ship({ score: 2 });
    expect(pr.score).toBeGreaterThan(2);
    expect(launch).toMatchObject({ prevScore: 2, scoreReason: pr.scoreReason });
    expect(toast).toMatchObject({ text: `Inboxer v2 shipped. Reviews average ${pr.score}. ${pr.scoreReason.text}.`, tone: 'good' });
  });
});
