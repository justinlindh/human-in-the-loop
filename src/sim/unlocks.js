import { registerSystem } from './registry.js';
import { B } from './balance.js';
import { eraIndex } from './eras.js';
import { ASIDE_UNLOCKS, UNLOCKS, UNLOCKS_BY_KEY } from '../data/unlocks.js';
import { POLICIES } from '../data/policies.js';
import { offerPaths } from './progression.js';

export const isUnlocked = (state, key) => state.unlocks?.[key] !== undefined;

// The refusal reason for a locked system, or null when it is open.
export function lockedReason(state, key) {
  if (isUnlocked(state, key)) return null;
  if (key.startsWith('policy.')) return POLICIES[key.slice(7)]?.lockText ?? 'Not available yet';
  return UNLOCKS_BY_KEY[key]?.reason ?? 'Not available yet';
}

// Everything that can unlock, in priority order: { key, ready(state, h), era, aside, with }.
// era: arrives with an era and skips the spacing. aside: skips it too, and never pauses the game. with: opens silently
// alongside that key.
const CANDIDATES = [
  ...UNLOCKS.map((u) => ({ key: u.key, ready: u.when, era: !!u.era, with: null })),
  ...ASIDE_UNLOCKS.map((u) => ({ key: u.key, ready: u.when, era: false, aside: true, with: null })),
  ...Object.values(POLICIES).map((p) => ({ key: `policy.${p.id}`, ready: (s) => p.unlock(s), era: !!p.era, with: p.with ? p.with : null })),
];

// The unlock keys among this tick's (keys, in the order they were emitted) that the player sees only as a toast:
// with no era arriving, every new policy once a policy or standups unlocked before. ui shows these as toasts and
// the rest as cards; only cards count as a pause.
const inPolicies = (k) => k.startsWith('policy.') || k === 'standups';
export function toastUnlocks(state, keys, era) {
  if (era) return [];
  const had = Object.keys(state.unlocks ?? {}).some((k) => inPolicies(k) && !keys.includes(k));
  return had ? keys.filter((k) => k.startsWith('policy.')) : [];
}

// Whether an unlock opening now shows a pausing card, given what this tick has emitted so far.
export function showsCard(ctx, key) {
  if (ASIDE_UNLOCKS.some((u) => u.key === key)) return false;
  const keys = [...ctx.events.filter((e) => e.type === 'unlock').map((e) => e.key), key];
  return !toastUnlocks(ctx.state, keys, ctx.events.some((e) => e.type === 'era')).includes(key);
}

// Opens systems whose triggers are true. Era-bound ones open at once; the rest arrive one at a time,
// at least B.unlockGapWeeks apart, so the opening introduces one new thing at a time.
export function checkUnlocks(ctx) {
  const { state } = ctx;
  const h = { eraIndex: eraIndex(state) };
  const open = (key, quiet = false) => {
    state.unlocks[key] = state.week;
    if (key === 'paths') offerPaths(state);
    for (const c of CANDIDATES) if (c.with === key && !isUnlocked(state, c.key) && c.ready(state, h)) open(c.key, true);
    if (!quiet) {
      ctx.emit({ type: 'unlock', key });
      if (showsCard(ctx, key)) ctx.state.flags.lastPauseWeek = ctx.state.week;
    }
  };
  // In the founding week they belong to the era the company was founded in, like the ones it starts with: no news.
  const founded = state.week === 0 && !!state.founding.startEra;
  for (const c of CANDIDATES) if (c.era && !isUnlocked(state, c.key) && c.ready(state, h)) open(c.key, founded);
  for (const c of CANDIDATES) if (c.aside && !isUnlocked(state, c.key) && c.ready(state, h)) open(c.key);
  // A silent companion whose host opened before it existed (an older save) opens as soon as its own trigger holds.
  for (const c of CANDIDATES) if (c.with && isUnlocked(state, c.with) && !isUnlocked(state, c.key) && c.ready(state, h)) open(c.key, true);
  const last = state.flags.lastUnlockWeek;
  if (last !== undefined && state.week - last < B.unlockGapWeeks) return;
  const next = CANDIDATES.find((c) => !c.era && !c.aside && !c.with && !isUnlocked(state, c.key) && c.ready(state, h));
  if (!next) return;
  state.flags.lastUnlockWeek = state.week;
  open(next.key);
}

registerSystem('unlocks', checkUnlocks, 86);
