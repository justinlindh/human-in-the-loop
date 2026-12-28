import { describe, it, expect } from 'vitest';
import { newReason, updateReason, scoreParts } from '../../src/sim/score-reason.js';
import { projectsSystem, reviewScore } from '../../src/sim/projects.js';
import { launchMoonshot } from '../../src/sim/moonshot.js';
import { runBot } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addProduct, addStaff, dispatch, makeCtx } from './helpers.js';

const EVEN = { quality: 1.2, bar: 1.2, combo: 1, trend: 1, low: [], by: null };
const parts = (over = {}) => ({ ...EVEN, ...over });
const said = (r) => [r.cause, r.effect, r.text];

describe('issue #2814: why a new product scored what it did', () => {
  it('at 8 or more it names what helped most', () => {
    expect(said(newReason(8, parts({ quality: 1.6 })))).toEqual(['work', 'helped', 'A skilled team built it']);
    expect(said(newReason(8.4, parts({ combo: 1.4 })))).toEqual(['category', 'helped', 'Category and approach click']);
    expect(said(newReason(8.4, parts({ combo: 1.1, trend: 1.4 })))).toEqual(['trend', 'helped', 'Right on trend']);
    // Even when something else held it back.
    expect(said(newReason(9, parts({ combo: 1.4, low: ['polish'] })))).toEqual(['category', 'helped', 'Category and approach click']);
  });

  it('under 8 it names what held it back most', () => {
    expect(said(newReason(5, parts({ quality: 0.9, bar: 1 })))).toEqual(['work', 'hurt', 'The team needs more skill']);
    expect(said(newReason(6, parts({ quality: 1.1, bar: 1.5 })))).toEqual(['bar', 'hurt', 'Reviewers expect more by now']);
    expect(said(newReason(6, parts({ combo: 0.7 })))).toEqual(['category', 'hurt', 'Category and approach clash']);
    expect(said(newReason(6, parts({ trend: 0.7 })))).toEqual(['trend', 'hurt', 'The trend is against it']);
    expect(said(newReason(6, parts({ low: ['reliability', 'polish'] })))).toEqual(['reliability', 'hurt', 'Not enough reliability']);
  });

  it('names what helped when nothing cost 0.3 points, and says so when nothing stands out', () => {
    expect(said(newReason(7.9, parts({ quality: 1.15, combo: 1.2 })))).toEqual(['category', 'helped', 'Category and approach click']);
    expect(said(newReason(6.1, parts()))).toEqual(['none', 'helped', 'Nothing special about it yet']);
  });

  it('says who built it when the work held it back', () => {
    const by = (who) => newReason(4, parts({ quality: 0.6, bar: 1, by: who })).text;
    expect(['junior', 'juniors', 'agents', 'mostlyAgents', 'nobody'].map(by)).toEqual([
      'One junior built it alone', 'Only juniors built it', 'Agents built it alone', 'Mostly built by agents', 'Nobody was left to build it']);
    expect(newReason(8.5, parts({ quality: 1.7, by: 'juniors' })).text).toBe('A skilled team built it');
  });
});

describe('issue #2814: why an update scored what it did', () => {
  const why = (score, prevScore, now, last) => said(updateReason(score, prevScore, parts(now), parts(last), 3));

  it('names what changed most, in the direction the score went', () => {
    expect(why(7, 6, { quality: 1.5 }, {})).toEqual(['work', 'helped', 'The team did better work']);
    expect(why(6, 7, { quality: 1 }, {})).toEqual(['work', 'hurt', 'Weaker work than last time']);
    expect(why(6.5, 7, { bar: 1.4 }, {})).toEqual(['bar', 'hurt', 'Reviewers expect more by now']);
    expect(why(8, 7, { trend: 1.3 }, {})).toEqual(['trend', 'helped', 'Right on trend now']);
    expect(why(7, 6, {}, { trend: 0.7 })).toEqual(['trend', 'helped', 'The trend stopped hurting it']);
    expect(why(6, 7, { trend: 0.7 }, {})).toEqual(['trend', 'hurt', 'The trend turned against it']);
    expect(why(6, 7, {}, { trend: 1.3 })).toEqual(['trend', 'hurt', 'The trend that helped is over']);
    expect(why(7, 6, {}, { low: ['polish'] })).toEqual(['polish', 'helped', 'Enough polish this time']);
    expect(why(6, 7, { low: ['features'] }, {})).toEqual(['features', 'hurt', 'Not enough features this time']);
  });

  it('never names a weakness that was already there', () => {
    // The fit is still what drags it most, but only the work got worse.
    expect(why(4.5, 5.2, { combo: 0.6, quality: 1 }, { combo: 0.6 })).toEqual(['work', 'hurt', 'Weaker work than last time']);
    expect(why(5, 6, { low: ['polish', 'features'] }, { low: ['polish'] })).toEqual(['features', 'hurt', 'Not enough features this time']);
    // One junior built the last version too, so that isn't what changed.
    expect(why(4, 5, { quality: 0.8, by: 'junior' }, { by: 'junior' })[2]).toBe('Weaker work than last time');
    expect(why(4, 5, { quality: 0.8, by: 'junior' }, {})[2]).toBe('One junior built it alone');
  });

  it('a trend that only eased does not claim to be over', () => {
    expect(why(6, 7, { trend: 1.1 }, { trend: 1.4 })).toEqual(['none', 'hurt', 'Reviewers were pickier']);
    expect(why(7, 6, { trend: 0.85 }, { trend: 0.7 })).toEqual(['none', 'helped', 'Reviewers liked it more']);
  });

  it('within 0.2 it is about as good as the version before', () => {
    expect(why(7.2, 7, { quality: 1.5 }, {})).toEqual(['none', 'same', 'About as good as v2']);
    expect(why(6.8, 7, { quality: 1 }, {})).toEqual(['none', 'same', 'About as good as v2']);
    expect(why(6.7, 7, { quality: 1 }, {})[1]).toBe('hurt');
  });

  it('with nothing kept from the last version it is judged alone, in the direction the score went', () => {
    const alone = (score, prevScore, now) => said(updateReason(score, prevScore, parts(now), null, 2));
    expect(alone(5, 7, { combo: 0.7 })).toEqual(['category', 'hurt', 'Category and approach clash']);
    expect(alone(8.4, 9, { quality: 1.8, low: ['polish'] })).toEqual(['polish', 'hurt', 'Not enough polish this time']);
    expect(alone(8.4, 9, { quality: 1.8 })).toEqual(['none', 'hurt', 'Reviewers were pickier']);
    expect(alone(6, 5, { combo: 1.2, low: ['polish'] })).toEqual(['category', 'helped', 'Category and approach click']);
    expect(alone(6, 5, {})).toEqual(['none', 'helped', 'Reviewers liked it more']);
    expect(said(updateReason(7.1, 7, parts({ combo: 0.7 }), null, 2))).toEqual(['none', 'same', 'About as good as v1']);
  });
});

describe('issue #2814: the reason in the game', () => {
  const land = (s, action, team = ['senior']) => {
    const r = dispatch(s, action);
    expect(r).toMatchObject({ ok: true });
    const j = s.projects.find((x) => x.id === r.projectId);
    for (const seniority of team) addStaff(s, 'engineer', seniority, { assignment: { type: 'project', targetId: j.id } });
    for (const [st, share] of Object.entries({ features: 0.5, polish: 0.4, reliability: 0.4, novelty: 0.1 })) j.stats[st] = share * j.pointsNeeded;
    j.progress = j.pointsNeeded;
    const ctx = makeCtx(s);
    projectsSystem(ctx);
    return ctx.events.find((e) => e.type === 'launch');
  };

  it('is on the launch event and on the product, for a new product and for an update', () => {
    const s = game();
    s.market.trend = 'steady';
    s.flags.openingBeats = 3;
    const first = land(s, { type: 'startProject', kind: 'new', name: 'Planio', category: 'pm', angle: 'web', size: 'small' });
    const p = s.products[0];
    expect(first).toMatchObject({ productId: p.id, prevScore: null });
    expect(first.scoreReason).toEqual(p.scoreReason);
    expect(p.scoreParts).toMatchObject({ combo: 1.2, trend: 1, low: [], by: null });
    const second = land(s, { type: 'startProject', kind: 'update', productId: p.id });
    expect(second.scoreReason).toEqual(p.scoreReason);
    expect(second).not.toHaveProperty('dropReason');
  });

  it('reading it draws no randomness', () => {
    const s = game();
    addProduct(s);
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: s.products[0].id });
    const j = s.projects.find((x) => x.id === projectId);
    j.stats.features = 10;
    const review = reviewScore(s, j);
    const before = JSON.stringify(s);
    scoreParts(s, j, [], review);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('a moonshot launch has one too, and its next version has nothing to compare with', () => {
    const s = game();
    const ctx = makeCtx(s);
    launchMoonshot(ctx, { name: 'Sunbeam' });
    expect(ctx.events.find((e) => e.type === 'launch').scoreReason).toEqual({ cause: 'work', effect: 'helped', text: 'A skilled team built it' });
    expect(s.products.at(-1).scoreParts).toBeNull();
  });

  it('an older save has neither until the next release', () => {
    const s = game();
    const p = addProduct(s);
    delete p.scoreReason;
    delete p.scoreParts;
    const m = new Map();
    const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
    saveGame(s, storage);
    expect(loadGame(storage).state.products[0]).toMatchObject({ scoreReason: null, scoreParts: null });
  });

  it('every launch in whole games has a reason of at most 32 characters, without a full stop', () => {
    const seen = new Set();
    for (const [startEra, seed] of [['classic', 1], ['preinternet', 2]]) {
      runBot('sensible', seed, null, { founding: { startEra }, onWeek: (s, events) => {
        for (const e of events) if (e.type === 'launch') {
          const { cause, effect, text } = e.scoreReason;
          expect(['work', 'bar', 'category', 'trend', 'features', 'polish', 'reliability', 'none']).toContain(cause);
          expect(['helped', 'hurt', 'same']).toContain(effect);
          if (e.prevScore === null) expect(effect).not.toBe('same');
          expect(text.length, text).toBeLessThanOrEqual(32);
          expect(text).toMatch(/^[A-Z].*[^.]$/);
          seen.add(cause);
        }
      } });
    }
    expect(seen.size).toBeGreaterThanOrEqual(5);
  }, 60000);
});
