import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { announceLaunch } from '../../src/sim/launch-note.js';
import { launchMoonshot } from '../../src/sim/moonshot.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addProduct } from './helpers.js';

const reload = (s, change = () => {}) => {
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const copy = structuredClone(s);
  change(copy);
  saveGame(copy, store);
  return loadGame(store).state;
};
const { updateNotes } = B.launchCard;
beforeEach(() => { B.launchCard.updateNotes = true; });
afterEach(() => { B.launchCard.updateNotes = updateNotes; });

// Finishes a project of this kind, and returns the events with a copy of the product at the moment of its launch event.
function ship(s, action) {
  expect(dispatch(s, { type: 'startProject', ...action }).ok).toBe(true);
  const j = s.projects.at(-1), ctx = makeCtx(s);
  Object.assign(j, { progress: j.pointsNeeded, stats: { features: 60.4, polish: 90.2, reliability: 30, novelty: 20 } });
  let atEvent = null;
  const emit = ctx.emit;
  ctx.emit = (e) => { if (e.type === 'launch') atEvent = structuredClone(s.products.find((p) => p.id === e.productId)); emit(e); };
  projectsSystem(ctx);
  return { events: ctx.events, atEvent };
}

describe('issue #3205: what a release looked like on the day', () => {
  it('a launch keeps its points and score, with nothing before', () => {
    const s = game();
    s.week = 40;
    const { atEvent } = ship(s, { kind: 'new', name: 'Notely', category: 'notes', angle: 'web', model: null, size: 'small', audience: null });
    const p = s.products.at(-1);
    expect(p.release).toEqual({ week: 40, version: 1, score: p.score, stats: p.stats, before: null });
    expect(atEvent.release).toEqual(p.release);
  });

  it('an update keeps what it had just before, drops included, and leaves a note without a card', () => {
    const s = game();
    const fit = { met: 2, asks: [{ key: 'kind', want: 'first', met: true }], campaign: 'ran', name: 'Ads', cost: 5 };
    const p = addProduct(s, { category: 'notes', score: 7, stats: { features: 200, polish: 10, reliability: 100, novelty: 50 }, audience: 'fans', audienceFit: fit });
    s.week = 80;
    const { events, atEvent } = ship(s, { kind: 'update', productId: p.id });
    expect(events.find((e) => e.type === 'launch')).toMatchObject({ card: false, prevScore: 7 });
    expect(p.release).toEqual({ week: 80, version: 2, score: p.score, stats: p.stats,
      before: { score: 7, stats: { features: 200, polish: 10, reliability: 100, novelty: 50 }, audienceFit: fit } });
    expect(p.release.stats.features).toBeLessThan(200);
    expect(p.release.stats.polish).toBeGreaterThan(10);
    expect(atEvent.release).toEqual(p.release);
    expect(p.launchNote).toBe(true);
    // The next one takes its place.
    dispatch(s, { type: 'dismissLaunchNote', productId: p.id });
    const { stats, score } = structuredClone(p);
    s.week = 90;
    ship(s, { kind: 'update', productId: p.id });
    expect(p.release).toMatchObject({ week: 90, version: 3, before: { score, stats } });
    expect(p.launchNote).toBe(true);
  });

  it('never changes afterwards', () => {
    const s = game();
    const p = addProduct(s, { category: 'notes', audienceFit: { met: 1, asks: [] } });
    ship(s, { kind: 'update', productId: p.id });
    const kept = structuredClone(p.release);
    p.stats.polish += 50;
    p.score = 1;
    expect(p.release).toEqual(kept);
  });

  it('a moonshot has one, and an acquired product gets its first with its next update', () => {
    const s = game();
    launchMoonshot(makeCtx(s), { name: 'Sunbeam' });
    expect(s.products[0].release).toMatchObject({ version: 1, before: null, stats: s.products[0].stats });
    const bought = addProduct(s, { category: 'email', release: null });
    ship(s, { kind: 'update', productId: bought.id });
    expect(bought.release.before).toMatchObject({ score: 7, stats: { features: 150, polish: 100, reliability: 100, novelty: 50 } });
  });

  it('an older save starts with what it has now, and knows nothing from before', () => {
    const s = game();
    const p = addProduct(s, { category: 'notes', version: 3, score: 6.4, reviews: [{ outlet: 'x', score: 6, quote: 'y' }] });
    announceLaunch(makeCtx(s), p);
    const bought = addProduct(s, { category: 'email', reviews: [] });
    const old = reload(s, (o) => { for (const x of o.products) delete x.release; });
    expect(old.products[0].release).toEqual({ week: null, version: 3, score: 6.4, stats: p.stats, before: null });
    expect(old.products.find((x) => x.id === bought.id).release).toBe(null);
    expect(reload(s).products[0].release).toEqual(p.release);
  });
});
