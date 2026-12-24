import { B } from './balance.js';
import { clamp } from './util.js';
import { chance, pick } from './rng.js';
import { registerSystem } from './registry.js';
import { staffMods, mentorOf, menteeOf, onSickLeave, removeStaff } from './staff.js';
import { automationExposure, oversightRequired, oversightProvided } from './automation.js';
import { liveProducts } from './projects.js';
import { CHATTER } from '../data/chatter.js';
import { isPeriod, periodChatter } from '../data/period-content.js';
import { emitChat } from './chat.js';
import { modifierBonus } from './modifiers.js';
import { itemBonus } from './bonus.js';
import { eraLines } from './eras.js';
import { petComfort } from './ladder.js';
import { purposeLift } from './purpose.js';
import { robotRefusal } from './robot.js';

const SIGHS = ['sigh', '...', 'meh', 'ugh', 'zzz', 'why'];

// The meaning someone gains or loses in a week in the job they're in.
export function weeklyMeaning(state, p) {
  const mods = staffMods(p);
  const exposure = automationExposure(state, p);
  const a = p.assignment.type;
  const mentored = p.seniority === 'junior' && !!mentorOf(state, p);
  const mentoring = !!menteeOf(state, p);
  let drain = exposure * B.meaningDrain[p.seniority] * mods.meaningDrain * (state.policies.pair ? B.pairMeaningDrainMult : 1);
  if ((p.seniority === 'senior' && (a === 'hardProblem' || mentoring)) || mentored) drain *= 0.5;
  let bonus = 0;
  if (mentoring) bonus += B.meaningRecovery.mentor;
  if (a === 'hardProblem') bonus += B.meaningRecovery.hardProblem;
  if (a === 'oversight') bonus += B.meaningRecovery.oversight * mods.oversightMeaning;
  if (mentored) bonus += B.meaningRecovery.mentee;
  if (a === 'project' && state.projects.some((j) => j.id === p.assignment.targetId && j.kind === 'craft')) bonus += B.meaningRecovery.craft;

  if (liveProducts(state).some((pr) => pr.ownerId === p.id && pr.score >= 6)) bonus += B.meaningRecovery.owner;
  // Office comforts and decision modifiers scale the recovery people earn; craft Fridays is a flat policy bonus.
  // Someone refusing the office robot's coffee on principle gets none of its share.
  const comfort = Math.max(0, 1 + modifierBonus(state, 'meaningRecovery') + itemBonus(state, 'meaningRecovery') - robotRefusal(state, p) + petComfort(state) + B.purposeMeaning * purposeLift(state)
    + (state.policies.office_upkeep ? B.upkeepMeaningRecovery : 0));
  // Recovery slows near the top, so even well-cared-for people settle below 100.
  const ceiling = clamp((100 - p.meaning) / B.meaningCeilingBand, 0, 1);
  const recovery = ((B.meaningBaseRecovery * (1 - exposure) + bonus) * mods.meaningRecovery * comfort
    + (state.policies.craft_fridays ? B.meaningRecovery.craftFridays : 0)) * ceiling;
  // Everyday grind, heavier as the company grows past the size where everyone knows everyone.
  const grind = B.meaningGrind + B.meaningGrindPerHead * Math.max(0, state.staff.length - B.overheadFreeHeadcount) + (p.remote ? B.remoteMeaningGrind : 0);
  const crunch = state.policies.crunch && (p.assignment.type === 'project' || p.assignment.type === 'maintenance') ? B.crunchMeaningDrain : 0;
  return recovery - drain * Math.max(0, 1 + modifierBonus(state, 'meaningDrain')) - grind - crunch;
}

// Whether someone is too strained to be anything but burnt out. It starts at strainBurnout, and for someone already
// burnt out it lets go only once strain has eased below strainRecoveredBelow.
const isExhausted = (p) => (p.strain ?? 0) >= (p.mood === 'burnout' ? B.strainRecoveredBelow : B.strainBurnout);

// The mood someone at work is in. Burnout comes from emptiness (meaning) or exhaustion (strain).
export function moodOf(p) {
  return p.meaning < B.burnoutBelow || isExhausted(p) ? 'burnout' : p.meaning < B.coastingBelow ? 'coasting' : 'ok';
}

export function meaningSystem(ctx) {
  const { state } = ctx;
  state.ops.oversightRequired = oversightRequired(state);
  state.ops.oversightProvided = oversightProvided(state);

  // Deltas use this week's staff before anyone moods or leaves.
  const deltas = state.staff.map((p) => (onSickLeave(state, p) ? 0 : p.mood === 'away' ? B.meaningRecovery.sabbatical : weeklyMeaning(state, p)));
  // Weeks in a row each person has been burnt out from low Energy; a week away or recovered starts it again. Someone
  // burnt out on low Meaning counts only once they are exhausted too, or once Meaning is no longer what holds them there.
  const worn = state.flags.wornOutWeeks ?? {};
  const fromEnergy = (p) => p.strain >= B.strainBurnout || worn[p.id] > 0 || p.meaning >= B.burnoutBelow;
  state.flags.wornOutWeeks = {};
  state.staff.forEach((p, i) => {
    p.meaning = clamp(p.meaning + deltas[i], 0, 100);
    if (p.mood === 'away') return;
    const prev = p.mood;
    const exhausted = isExhausted(p);
    p.mood = moodOf(p);
    p.burnoutWeeks = p.mood === 'burnout' ? p.burnoutWeeks + 1 : 0;
    if (exhausted && fromEnergy(p)) state.flags.wornOutWeeks[p.id] = (worn[p.id] ?? 0) + 1;
    if (p.mood === 'burnout' && prev !== 'burnout') {
      // Someone exhausted never recovers at work, so the news says what helps.
      ctx.emit({ type: 'toast', text: exhausted ? `${p.name} is burnt out and needs time off to recover.` : `${p.name} is running on empty.`,
        tone: 'warn', topic: 'mood', subjectId: p.id, short: exhausted ? 'Burnt out, needs time off' : 'Running on empty' });
    } else if (p.mood === 'coasting' && prev === 'ok') {
      ctx.emit({ type: 'toast', text: `${p.name} seems checked out lately.`, tone: 'warn', topic: 'mood', subjectId: p.id, short: 'Checked out lately' });
    }
  });

  const leavers = state.staff.filter((p) => {
    if (p.founder || p.mood === 'away') return false;
    const mult = staffMods(p).resign * Math.max(0, 1 - B.purposeRetention * purposeLift(state));
    if (p.mood === 'coasting') {
      // Freshly coasting people rarely quit; the chance ramps up as meaning sinks toward burnout.
      const depth = clamp((B.coastingBelow - p.meaning) / (B.coastingBelow - B.burnoutBelow), 0, 1);
      return chance(ctx.rng, B.resignChance.coasting * depth * mult);
    }
    if (p.mood === 'burnout' && p.burnoutWeeks >= B.burnoutWeeksBeforeResign) {
      return chance(ctx.rng, B.resignChance.burnout * mult * Math.max(0, 1 + itemBonus(state, 'burnoutResign')));
    }
    return false;
  });
  for (const p of leavers) {
    const recent = state.flags.recentFarewells ?? [];
    const safe = eraLines(state, periodChatter(state, 'farewell', CHATTER.farewell));
    const fresh = safe.filter((l) => !recent.includes(l));
    const line = pick(ctx.rng, !fresh.length && isPeriod(state) ? safe : fresh);
    state.flags.recentFarewells = [...recent, line].slice(-4);
    emitChat(ctx, { person: p, text: line, kind: 'farewell' });
    ctx.emit({ type: 'resign', staffId: p.id, name: p.name, fired: false, reason: 'burnout' });
    ctx.emit({ type: 'toast', text: `${p.name} resigned.`, tone: 'bad' });
    removeStaff(state, p);
    state.stats.resignations++;
  }

  const present = state.staff.filter((p) => p.mood !== 'away');
  const glum = present.filter((p) => p.mood === 'coasting' || p.mood === 'burnout');
  if (glum.length) ctx.emit({ type: 'bubble', staffId: pick(ctx.rng, glum).id, text: pick(ctx.rng, SIGHS), tone: 'bad' });
}

registerSystem('meaning', meaningSystem, 50);
