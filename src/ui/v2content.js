// Display helpers over the data for founding, goals, eras, unlocks and the build catalog.
import { B, INCIDENT_LABEL } from './content.js';
import { ITEMS } from '../data/items.js';
import { ARCHETYPES as ARCHETYPE_MAP, foundingWarning as pairWarning } from '../data/founders.js';
import { FUNDING as FUNDING_MAP } from '../data/funding.js';
import { GOALS } from '../data/goals.js';
import { ERAS as MODERN_ERAS } from '../data/eras.js';
import { EARLY_ERAS } from '../data/early-eras.js';
import { UNLOCKS_BY_KEY } from '../data/unlocks.js';
import { POLICIES } from '../data/policies.js';

export { GOALS };

export const ARCHETYPES = Object.values(ARCHETYPE_MAP);
export const FUNDING = Object.values(FUNDING_MAP);
export const ERAS = [...EARLY_ERAS, ...MODERN_ERAS];
export const ERA = Object.fromEntries(ERAS.map((e) => [e.id, e]));
export const GOAL = Object.fromEntries(GOALS.map((g) => [g.id, g]));

export function unlockInfo(key) {
  const d = UNLOCKS_BY_KEY[key];
  // The tab is what the player sees, so its name is the one used.
  if (d) return { title: key === 'research' ? 'Internal tools' : d.name, why: d.explainer };
  if (key.startsWith('policy.')) {
    const p = POLICIES[key.slice(7)];
    return { title: `New policy: ${p.name}`, why: p.desc };
  }
  return { title: key, why: '' };
}

// "+$5K, +2 brand" for a goal's reward, or '' when there is none.
export const goalReward = (g) => g.rewardText;

export const archetypeBlurb = (a) => a.blurb;

// A short name for lists: "Marketing", "Policy: Craft Fridays".
export function unlockShort(key) {
  return key.startsWith('policy.') ? `Policy: ${POLICIES[key.slice(7)].name}` : unlockInfo(key).title;
}

// A warning for a founder pair that cannot build, once both are picked.
export const foundingWarning = (ids) => (ids.length < 2 ? null : pairWarning(ids));

// True while the run has not yet reached eraId (AI-era content stays hidden until then).
export function beforeEra(s, eraId) {
  if (!s?.era || !eraId) return false;
  const at = ERAS.findIndex((e) => e.id === s.era.id);
  const need = ERAS.findIndex((e) => e.id === eraId);
  return at >= 0 && need >= 0 && at < need;
}

// Before the Agents era nothing is an agent yet: automation is scripts and bots, so copy says so.
export const agentsHere = (s) => !beforeEra(s, 'agents');
const PRE_AGENT_INCIDENT = { db_wipe: 'Automation wiped a database', pricing_rewrite: 'Automation rewrote pricing', mass_email: 'Automation emailed everyone' };
export function incidentLabel(s, kind, fallback = kind) {
  return (!agentsHere(s) && PRE_AGENT_INCIDENT[kind]) || INCIDENT_LABEL[kind] || fallback;
}

// Meaning stays hidden until the ChatGBT moment brings its unlock.
export const meaningShown = (s) => s.unlocks?.meaning != null;

// Strain (0..100) builds under sustained load; past B.strainWarn it is a warning sign.
export const STRAIN_WARN = B.strainWarn;
export const strainOf = (p) => (Number.isFinite(p.strain) ? p.strain : 0);
// The one number a player reads: what is left before burnout.
export const energyOf = (p) => Math.round(100 - strainOf(p));
export const isTired = (p) => strainOf(p) >= STRAIN_WARN;

export const fundingCash = (f) => B.funding[f.id].cash;
export const fundingMult = (f) => B.funding[f.id].scoreMult;

export const LOGO_COLORS = ['#ffb020', '#4f8cff', '#ff7eb6', '#34c38f', '#9b6bff', '#e08a3c', '#3fb6b0', '#e5484d'];

// A stable look for each archetype's card portrait.
export function archetypePerson(a, i = 0) {
  const skins = [1, 3, 0, 4, 2, 5];
  const hairs = [0, 4, 1, 6, 3, 7];
  const colors = ['#2b1d16', '#c68b4e', '#1c1c24', '#7a4b2a', '#e8c170', '#a3442f'];
  const acc = ['glasses', 'none', 'headphones', 'none', 'beanie', 'cap'];
  return {
    id: `arch-${a.id}`, role: a.role, mood: 'ok',
    appearance: { skin: skins[i % 6], hair: hairs[i % 6], hairColor: colors[i % 6], shirt: null, accessory: acc[i % 6], build: 1 },
  };
}

// Every placeable thing by id.
export const CATALOG = ITEMS;

export const isDesk = (itemId) => itemId === 'desk';
