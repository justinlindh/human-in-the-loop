import { PACKS, FEATS } from '../data/packs.js';
import { unlockedPacks, recordFeat } from '../save/unlocks.js';

// One row per pack for the founding screen: whether this player can switch it on yet, and while locked, what
// earns it.
export function packChoices(storage) {
  const open = new Set(unlockedPacks(storage));
  return PACKS.map((pack) => ({ pack, locked: !open.has(pack.id), hint: pack.feat ? FEATS[pack.feat]?.hint ?? '' : '' }));
}

// The packs a new company starts with: every pack this player has unlocked (earned ones default on).
export const defaultPacks = (storage) => unlockedPacks(storage);

// "2 on, 1 to earn", the closed summary of the Packs row.
export function packsSummary(choices, chosen) {
  const on = choices.filter((c) => !c.locked && chosen.includes(c.pack.id)).length;
  const locked = choices.filter((c) => c.locked).length;
  return `${on} on${locked ? `, ${locked} to earn` : ''}`;
}

export const packUnlockToast = (packId) => {
  const pack = PACKS.find((p) => p.id === packId);
  return pack ? `Unlocked for your next company: ${pack.name}` : null;
};

// What a featEarned does for the player: records it, and when it newly unlocks a pack returns the toast text and
// the sound to play. A feat for an already unlocked pack, an unknown feat or a refusing storage returns null: no
// toast and no sound.
export function featUnlock(storage, featId) {
  const text = packUnlockToast(recordFeat(storage, featId));
  return text ? { text, sound: 'packUnlocked' } : null;
}
