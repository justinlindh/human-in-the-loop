import { describe, it, expect } from 'vitest';
import { packChoices, defaultPacks, packsSummary, packUnlockToast, featUnlock } from './packs.js';
import { recordFeat, UNLOCKS_KEY } from '../save/unlocks.js';
import { PACKS, FEATS } from '../data/packs.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};

describe('founding packs', () => {
  it('starts with the base packs on and the earned ones locked, each saying what earns it', () => {
    const storage = memory();
    const choices = packChoices(storage);
    expect(choices.map((c) => c.pack.id)).toEqual(PACKS.map((p) => p.id));
    for (const c of choices) {
      expect(c.locked).toBe(!c.pack.base);
      if (c.locked) expect(c.hint).toBe(FEATS[c.pack.feat].hint);
    }
    expect(defaultPacks(storage)).toEqual(PACKS.filter((p) => p.base).map((p) => p.id));
    expect(packsSummary(choices, defaultPacks(storage))).toBe('2 on, 3 to earn');
  });

  it('opens an earned pack, on by default', () => {
    const storage = memory();
    const earned = recordFeat(storage, 'restored_from_backup');
    expect(earned).toBe('incident_room');
    expect(storage.getItem(UNLOCKS_KEY)).toContain('incident_room');
    expect(defaultPacks(storage)).toContain('incident_room');
    const choices = packChoices(storage);
    expect(choices.find((c) => c.pack.id === 'incident_room').locked).toBe(false);
    expect(packsSummary(choices, defaultPacks(storage))).toBe('3 on, 2 to earn');
  });

  it('counts only packs the player left on', () => {
    const choices = packChoices(memory());
    expect(packsSummary(choices, ['cubicle_classics'])).toBe('1 on, 3 to earn');
  });
});

describe('the unlock toast', () => {
  it('names the pack for a newly earned feat and says nothing the second time or for an unknown feat', () => {
    const storage = memory();
    expect(packUnlockToast(recordFeat(storage, 'outlasted_rival'))).toBe('Unlocked for your next company: Rival Trophies');
    expect(packUnlockToast(recordFeat(storage, 'outlasted_rival'))).toBeNull();
    expect(packUnlockToast(recordFeat(storage, 'no_such_feat'))).toBeNull();
  });
});

describe('what a feat does for the player', () => {
  it('toasts and sounds the sting once, when the pack newly unlocks', () => {
    const storage = memory();
    expect(featUnlock(storage, 'restored_from_backup')).toEqual({ text: 'Unlocked for your next company: Incident Room', sound: 'packUnlocked' });
  });

  it('shows and plays nothing for a feat whose pack is already unlocked, an unknown feat or a refusing storage', () => {
    const storage = memory();
    featUnlock(storage, 'restored_from_backup');
    expect(featUnlock(storage, 'restored_from_backup')).toBeNull();
    expect(featUnlock(storage, 'no_such_feat')).toBeNull();
    const refusing = { getItem: () => null, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    expect(featUnlock(refusing, 'outlasted_rival')).toBeNull();
  });
});
