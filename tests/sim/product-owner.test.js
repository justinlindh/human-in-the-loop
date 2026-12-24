import { describe, it, expect } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { meaningSystem } from '../../src/sim/meaning.js';
import { removeStaff } from '../../src/sim/staff.js';
import { makeCtx } from '../../src/sim/registry.js';
import { game, addStaff, addProduct } from './helpers.js';

const start = (s, over) => {
  const id = dispatch(s, { type: 'startProject', ...over }).projectId;
  return s.projects.find((j) => j.id === id);
};
const build = (s, name = 'Inboxer') => start(s, { kind: 'new', name, category: 'email', angle: 'summarizer', model: 'chatgbt', size: 'small' });

// Puts exactly these people on the project and finishes it.
function finish(s, j, people) {
  for (const p of s.staff) p.assignment = people.includes(p) ? { type: 'project', targetId: j.id } : { type: 'idle', targetId: null };
  j.stats.features = j.progress = j.pointsNeeded;
  s.stats.launches = 1; // only a company's first launch waits for its user test
  projectsSystem(makeCtx(s));
  expect(s.projects).not.toContain(j);
}
const person = (s, level, hiredWeek) => addStaff(s, 'engineer', 'mid', { traits: [], level, hiredWeek });

describe('the game names a product\'s owner (#2572)', () => {
  it('is the highest level on the team at launch, however good somebody off the team is', () => {
    const s = game();
    const low = person(s, 4, 0), high = person(s, 9, 5);
    person(s, 20, 0);
    finish(s, build(s), [low, high]);
    expect(s.products.at(-1).ownerId).toBe(high.id);
  });

  it('goes to whoever joined first on a tie', () => {
    const s = game();
    const later = person(s, 9, 30), first = person(s, 9, 10);
    finish(s, build(s), [later, first]);
    expect(s.products.at(-1).ownerId).toBe(first.id);
  });

  it('is picked again from the team of each finished update', () => {
    const s = game();
    const old = person(s, 12, 0), updater = person(s, 6, 20);
    const p = addProduct(s, { ownerId: old.id });
    finish(s, start(s, { kind: 'update', productId: p.id }), [updater]);
    expect(p.version).toBe(2);
    expect(p.ownerId).toBe(updater.id);
  });

  it('is nobody after the owner leaves, until the next update', () => {
    const s = game();
    const owner = person(s, 12, 0), other = person(s, 6, 20);
    const p = addProduct(s, { ownerId: owner.id });
    removeStaff(s, owner);
    expect(p.ownerId).toBe(null);
    finish(s, start(s, { kind: 'update', productId: p.id }), [other]);
    expect(p.ownerId).toBe(other.id);
  });

  it('changes nobody\'s Meaning, week by week or when the product is shut down', () => {
    const s = game();
    s.automation.engineering.level = 1;
    const twin = () => addStaff(s, 'sales', 'mid', { traits: [], meaning: 50, assignment: { type: 'sales', targetId: null } });
    const a = twin(), b = twin();
    const p = addProduct(s, { score: 9, ownerId: b.id });
    meaningSystem(makeCtx(s));
    expect(b.meaning).toBe(a.meaning);
    dispatch(s, { type: 'killProduct', productId: p.id });
    expect(b.meaning).toBe(a.meaning);
    expect(p.ownerId).toBe(null);
  });

  it('has no action to pick one by hand', () => {
    const s = game();
    const p = addProduct(s);
    expect(dispatch(s, { type: 'setOwner', productId: p.id, staffId: s.staff[0].id })).toMatchObject({ ok: false, reason: 'Unknown action' });
    expect(p.ownerId).toBe(null);
  });
});
