import { B } from './balance.js';
import { clamp } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { modifierBonus } from './modifiers.js';
import { itemBonus } from './bonus.js';
import { VACATION_PUSHES } from '../data/modifiers.js';
import { goAway, leavingNow, SICK_LEAVE, staffMods, startBookedLeave } from './staff.js';
import { carryStrain } from './squads.js';
import { emitChat } from './chat.js';
import { paceOn } from './pace.js';
import { pick } from './rng.js';
import { isPeriod, PERIOD_VACATIONS } from '../data/period-content.js';

// Weekly change in strain; the player reads it as Energy, which is 100 minus strain. A week at work costs
// B.strainWork plus any extra load (understaffed, a push on output, on call during an outage, covering for a
// burnt-out colleague, Crunch Mode), scaled by the person's traits and by drain items, and gives a little back.
// Recovery items add to what comes back at work and idle; being away is worth the same in any office.
export function strainDelta(state, p, burntOut) {
  if (p.mood === 'away') return -B.strainRecoverAway;
  const a = p.assignment.type;
  const recovery = 1 + itemBonus(state, 'staminaRecovery');
  if (a === 'idle' || a === 'sabbatical') return -B.strainRecoverRest * recovery;
  let extra = 0;
  if (a === 'support') extra += B.strainUnderstaffed * state.ops.supportShortfall;
  if (p.role === 'engineer' && (a === 'maintenance' || a === 'project')) extra += B.strainUnderstaffed * state.ops.maintenanceShortfall;
  extra += Math.max(0, modifierBonus(state, 'output')) * B.strainPerCrunch;
  // On-call pressure lasts the first weeks of an outage; after that people stop pulling all-nighters.
  if (state.outage && state.outage.weeks < B.strainOnCallWeeks && (p.role === 'engineer' || p.founder)) extra += B.strainOnCall;
  extra += Math.min(B.strainSlackMax, burntOut * B.strainSlack) + carryStrain(state, p);
  if (state.policies.crunch && (a === 'project' || a === 'maintenance')) extra += B.crunchStrain * (1 + itemBonus(state, 'crunchStrain'));
  if (state.policies.no_crunch) extra *= B.noCrunchStrainMult;
  const drain = Math.max(0, 1 + modifierBonus(state, 'staminaDrain') + itemBonus(state, 'staminaDrain'));
  return (B.strainWork + extra) * staffMods(p).stamina * drain - B.strainRecoverWorking * recovery;
}

export function strainSystem(ctx) {
  const { state } = ctx;
  const burntOut = state.staff.filter((p) => p.mood === 'burnout').length;
  for (const p of state.staff) {
    const before = p.strain ?? 0;
    p.strain = clamp(before + strainDelta(state, p, burntOut - (p.mood === 'burnout' ? 1 : 0)), 0, 100);
    // Under B.pace the office sends them home by itself, so there is nothing to warn about.
    if (!paceOn() && before < B.strainWarn && p.strain >= B.strainWarn && p.mood !== 'away') {
      ctx.emit({ type: 'toast', text: `${p.name} looks exhausted.`, tone: 'warn', topic: 'mood', subjectId: p.id, short: 'Exhausted' });
    }
  }
}

registerSystem('strain', strainSystem, 49);

registerAction('timeOff', (ctx, { staffId }) => {
  const { state } = ctx;
  const p = state.staff.find((x) => x.id === staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  if (p.mood === 'away') return { ok: false, reason: 'They are away' };
  if (goAway(state, p, { weeks: B.timeOffWeeks, label: TIME_OFF })) sayTimeOff(ctx, p);
  else ctx.emit({ type: 'toast', text: `${p.name} is taking two weeks off, right after the workshop.`, tone: 'good', topic: 'timeoff', subjectId: p.id, short: 'Workshop first, then away' });
  return { ok: true };
});

const TIME_OFF = 'Time off';
function sayTimeOff(ctx, p) {
  ctx.emit({ type: 'toast', text: `${p.name} is taking two weeks off. Their out-of-office is a photo of a hammock.`, tone: 'good', topic: 'timeoff', subjectId: p.id, short: 'Two weeks off. Hammock mode.' });
}

export const VACATION_POSTS = [
  'Out for a week. Please do not break anything I would have to fix.',
  'Vacation starts tomorrow. My out-of-office is a photo of a lake.',
  'Off for a week. If something is on fire, it will still be on fire when I am back.',
  'Taking my vacation. Handover doc is in the usual place, which is my head. Kidding. Mostly.',
  'A whole week off. I have promised my family I will not check Yak. I am lying to them.',
];

// Natural vacations: everyone takes about a week a year, staggered so few are away at once. An outage,
// Crunch Mode or a push (VACATION_PUSHES) postpones a vacation (with strain and a toast saying why), at most vacationMaxPostpones times
// in a row; after that the person goes anyway. Someone in a workshop goes once it has landed, and someone with booked
// leave takes that first.
const firstName = (p) => p.name.split(' ')[0];
const listNames = (names) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`);

function vacationBlocker(state) {
  const push = state.modifiers.find((m) => m.key === 'output' && m.value > 0 && m.untilWeek > state.week && VACATION_PUSHES[m.label]);
  return state.outage ? 'the outage' : state.policies.crunch ? 'the crunch' : push ? VACATION_PUSHES[push.label] : null;
}

// One person's vacation this week, with `away` people already gone: 'left', 'postponed', or null.
export function takeVacation(state, p, away, blockedBy = vacationBlocker(state)) {
  const due = (state.flags.vacationDue ??= {});
  const postponedCount = (state.flags.vacationPostponed ??= {});
  // Spread by the person's name, which is fixed when they are hired, rather than by an id from the shared counter.
  // Two people with the same name are told apart by their place on the staff list when the date is set.
  const spread = ([...p.name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0) + state.staff.indexOf(p) * 101) >>> 0;
  // The first vacation falls somewhere in the person's first year.
  due[p.id] ??= p.hiredWeek + B.vacationFirstAfter + (spread * 7) % 52;
  if (p.mood === 'away' || p.training || leavingNow(state, p) || state.week < due[p.id]) return null;
  if (blockedBy && (postponedCount[p.id] ?? 0) < B.vacationMaxPostpones) {
    postponedCount[p.id] = (postponedCount[p.id] ?? 0) + 1;
    due[p.id] = state.week + B.vacationPostponeWeeks;
    p.strain = clamp((p.strain ?? 0) + B.vacationPostponeStrain, 0, 100);
    return 'postponed';
  }
  if (away + 1 > Math.max(1, Math.floor(state.staff.length * B.vacationMaxShare))) {
    due[p.id] = state.week + 1;
    return null;
  }
  delete postponedCount[p.id];
  due[p.id] = state.week + 52 + ((spread * 13) % 9) - 4;
  goAway(state, p, { weeks: B.vacationWeeks, label: 'Vacation' });
  return 'left';
}

export function vacationSystem(ctx) {
  const { state, rng } = ctx;
  const due = (state.flags.vacationDue ??= {});
  for (const id of Object.keys(due)) if (!state.staff.some((p) => p.id === id)) delete due[id];
  let away = state.staff.filter((p) => p.mood === 'away' || leavingNow(state, p)).length;
  const postponedCount = (state.flags.vacationPostponed ??= {});
  const blockedBy = vacationBlocker(state);
  const postponed = [];
  for (const p of state.staff) {
    const turn = takeVacation(state, p, away, blockedBy);
    if (turn === 'postponed') postponed.push(firstName(p));
    if (turn !== 'left') continue;
    away++;
    emitChat(ctx, { person: p, text: pick(rng, isPeriod(state) ? PERIOD_VACATIONS : VACATION_POSTS) });
  }
  for (const id of Object.keys(postponedCount)) if (!(id in due)) delete postponedCount[id];
  if (postponed.length) {
    const whose = postponed.length === 1 ? `${postponed[0]}'s vacation is` : `Vacations for ${listNames(postponed)} are`;
    ctx.emit({ type: 'toast', tone: 'warn', text: `${whose} postponed because of ${blockedBy}. They are not thrilled.` });
  }
}

registerSystem('vacation', vacationSystem, 48);

// Leave booked behind a workshop starts at the end of a week they worked, so it gives the rest of its own weeks and
// no more. It runs before staffUpkeep, where the workshop lands, so they are at their desk for the cheer.
registerSystem('booked-leave', (ctx) => {
  startBookedLeave(ctx.state, (p, leave) => { if (leave.label === TIME_OFF) sayTimeOff(ctx, p); });
}, 84);

// Someone too tired to recover at work is signed off sick once they have been burnt out from low Energy for
// B.sickLeave.after weeks in a row (counted in flags.wornOutWeeks by the meaning system). Booked leave and vacations
// come first. It runs after strain, because they have worked this week, and before the meaning system, so nobody
// signed off quits.
export function sickLeaveSystem(ctx) {
  const { state } = ctx;
  const worn = state.flags.wornOutWeeks ?? {};
  const off = state.staff.filter((p) => p.mood !== 'away' && !p.training && !leavingNow(state, p) && worn[p.id] >= B.sickLeave.after && p.strain >= B.strainRecoveredBelow);
  if (!off.length) return;
  for (const p of off) goAway(state, p, { weeks: B.sickLeave.weeks, label: SICK_LEAVE });
  const names = off.map(firstName);
  const who = names.length > 3 ? `${names[0]}, ${names[1]}, and ${names.length - 2} others` : listNames(names);
  // No topic, so it is always shown as a notice and never only as a bubble over a desk.
  ctx.emit({ type: 'toast', tone: 'bad', text: `${who} ${names.length > 1 ? 'are' : 'is'} burnt out and signed off sick for ${B.sickLeave.weeks} weeks. Two weeks off at the first warning would have prevented it.` });
}

registerSystem('sick-leave', sickLeaveSystem, 49.5);
