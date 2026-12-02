// The packs this player has earned, kept outside any save so they carry to every later company. storage
// defaults to globalThis.localStorage; a storage that throws (private mode, blocked site data) reads as
// nothing earned and writes nothing.
import { PACKS, BASE_PACKS, FEATS } from '../data/packs.js';

export const UNLOCKS_KEY = 'hitl.unlocks.v1';

const store = (storage) => storage ?? globalThis.localStorage;
const EARNABLE = PACKS.filter((p) => !p.base).map((p) => p.id);

// { packs: [packId] }: the earned packs, known ids only, in pack order.
export function loadUnlocks(storage) {
  try {
    const saved = JSON.parse(store(storage).getItem(UNLOCKS_KEY) ?? 'null');
    const packs = Array.isArray(saved?.packs) ? saved.packs : [];
    return { packs: EARNABLE.filter((id) => packs.includes(id)) };
  } catch {
    return { packs: [] };
  }
}

// Every pack a new company may be founded with: the base packs and the earned ones.
export const unlockedPacks = (storage) => [...BASE_PACKS, ...loadUnlocks(storage).packs];

// Records the pack a featEarned unlocks. Returns that pack's id when it is newly unlocked, or null when it was
// already unlocked, the feat is unknown, or storage refused the write.
export function recordFeat(storage, featId) {
  const packId = FEATS[featId]?.pack;
  const { packs } = loadUnlocks(storage);
  if (!packId || packs.includes(packId)) return null;
  try {
    store(storage).setItem(UNLOCKS_KEY, JSON.stringify({ packs: EARNABLE.filter((id) => id === packId || packs.includes(id)) }));
    return packId;
  } catch {
    return null;
  }
}

// Settings' "Reset unlocks": forgets every earned pack.
export function resetUnlocks(storage) {
  try {
    store(storage).removeItem(UNLOCKS_KEY);
  } catch {
    // Nothing stored that can be reached; nothing to forget.
  }
}
