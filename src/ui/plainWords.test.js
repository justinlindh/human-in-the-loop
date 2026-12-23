import { describe, it, expect } from 'vitest';
import { freshness, brokenFix } from './panels/reports.js';
import { patchEffect } from './panels/inventory.js';
import { createGame } from '../sim/state.js';

const product = (more) => ({ id: 'p', version: 2, boxed: true, health: 22, baseHealth: 78, novelty: 6, releaseFreshness: 6, ...more });

describe('plain words for a product', () => {
  it('says how new it still feels by what it has lost since release', () => {
    expect(freshness(product()).words).toBe('Feels new');
    expect(freshness(product({ novelty: 5 }))).toEqual({ words: 'Getting old', old: true });
    expect(freshness(product({ novelty: 4 })).words).toBe('Feels old');
    expect(freshness(product({ novelty: 0, releaseFreshness: 0.5 })).words).toBe('Feels old');
  });

  it('names what would stop it breaking', () => {
    const s = { week: 30, ops: { maintenanceShortfall: 0 } };
    expect(brokenFix(s, product())).toBe('Mail a patch.');
    expect(brokenFix(s, product({ boxed: false, migrationDueWeek: 30 }))).toBe('It needs its migration.');
    expect(brokenFix(s, product({ boxed: false, migrationDueWeek: 31 }))).toBe('It\'s getting better.');
    expect(brokenFix({ ...s, ops: { maintenanceShortfall: 0.2 } }, product({ boxed: false }))).toBe('It needs maintenance.');
  });

  it('says what a patch changes, or that it only brings the version up', () => {
    const s = createGame({ seed: 1, founders: [] });
    expect(patchEffect(s, product())).toMatch(/^Crashes .+ now, .+ after the patch · version 2$/);
    expect(patchEffect(s, product({ health: 78 }))).toBe('Brings installed copies up to version 2');
  });
});
