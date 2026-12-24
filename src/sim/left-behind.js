import { B } from './balance.js';
import { sideRng, pick } from './rng.js';
import { registerSystem } from './registry.js';
import { emitChat, reactionsFor } from './chat.js';
import { seatOf } from './office.js';
import { LEFT_LINES, THING_NAMES } from '../data/left-behind.js';

// What people leave behind: state.leftBehind = [{ deskId, staffId, thing, untilWeek }], and the line a colleague
// writes the week after somebody was let go. No number in the game changes: every draw has a stream of its own and
// the line an id of its own, so with B.leftBehind.enabled false a seeded game plays out the same. Lists are replaced
// rather than changed in place, because the preview of a choice plays it on a shallow copy of the state.

const THINGS = Object.keys(THING_NAMES);
const firstName = (name) => name.split(' ')[0];

// Puts something on the desk of a person who is about to leave.
export function leaveThing(state, person) {
  if (!B.leftBehind.enabled || person.founder || !person.deskId) return;
  const entry = {
    deskId: person.deskId, staffId: person.id, thing: pick(sideRng(0, `thing:${person.id}`), THINGS),
    untilWeek: state.week + B.leftBehind.weeks,
  };
  state.leftBehind = [...state.leftBehind.filter((e) => e.deskId !== person.deskId), entry];
}

// Drops the things whose desk is gone.
export function clearSoldDesks(state) {
  if (!state.leftBehind?.length) return;
  const desks = new Set(state.office.placed.map((d) => d.id));
  if (state.leftBehind.some((e) => !desks.has(e.deskId))) state.leftBehind = state.leftBehind.filter((e) => desks.has(e.deskId));
}

const canWrite = (p) => !!p && !p.founder && p.mood !== 'away';

// Of these people, whoever worked with somebody hired in `hiredWeek` the longest, or null.
function longestWith(state, people, hiredWeek, id) {
  const since = (p) => Math.max(p.hiredWeek, hiredWeek);
  const best = Math.min(...people.map(since));
  const equal = people.filter((p) => since(p) === best);
  return equal.length ? pick(sideRng(state.seed, `misses:${id}`), equal) : null;
}

// Who will miss this person, picked while their seat and their mentoring still exist.
function friendOf(state, person) {
  const others = state.staff.filter((p) => p.id !== person.id && canWrite(p));
  const mentor = others.find((p) => p.menteeId === person.id);
  if (mentor) return { friendId: mentor.id, bond: 'mentor' };
  const junior = person.menteeId ? others.find((p) => p.id === person.menteeId) : null;
  if (junior) return { friendId: junior.id, bond: 'junior' };
  const at = seatOf(state, person.id);
  const near = at ? others.filter((p) => {
    const seat = seatOf(state, p.id);
    return seat && Math.max(Math.abs(seat[0] - at[0]), Math.abs(seat[1] - at[1])) <= B.neighbourTiles;
  }) : [];
  return { friendId: longestWith(state, near, person.hiredWeek, person.id)?.id ?? null, bond: null };
}

// Remembers that somebody is being let go, for the line the week after. Runs before they are removed.
export function missPerson(state, person) {
  if (!B.leftBehind.enabled || person.founder) return;
  const missed = { staffId: person.id, name: person.name, hiredWeek: person.hiredWeek, week: state.week, ...friendOf(state, person) };
  state.flags.missed = [...(state.flags.missed ?? []), missed];
}

// A line that fits and was not among the last B.leftBehind.lineMemory. A mentor or a junior whose one line was
// used lately says what any friend would; elsewhere the line used longest ago comes back.
function chooseLine(state, kind, hasThing, id) {
  const recent = state.flags.missedLines ?? [];
  const fresh = (k) => Object.keys(LEFT_LINES).map(Number).filter((n) => LEFT_LINES[n].kind === k
    && !recent.includes(n) && (hasThing || !LEFT_LINES[n].text.includes('{thing}')));
  let pool = fresh(kind);
  if (!pool.length && (kind === 'mentor' || kind === 'junior')) pool = fresh('friend');
  if (!pool.length) pool = [recent.find((n) => LEFT_LINES[n].kind === kind)];
  const n = pick(sideRng(state.seed, `line:${id}`), pool);
  state.flags.missedLines = [...recent.filter((x) => x !== n), n].slice(-B.leftBehind.lineMemory);
  return LEFT_LINES[n].text;
}

function writeLine(ctx, missed, several) {
  const { state } = ctx;
  const friend = state.staff.find((p) => p.id === missed.friendId);
  const worked = state.staff.filter((p) => canWrite(p) && p.hiredWeek <= missed.week);
  const person = canWrite(friend) ? friend : longestWith(state, worked, missed.hiredWeek, missed.staffId);
  if (!person) return;
  const short = missed.week - missed.hiredWeek < B.leftBehind.shortWeeks;
  const kind = several ? 'several' : short ? 'short' : (person === friend && missed.bond) || 'friend';
  const left = state.leftBehind.find((e) => e.staffId === missed.staffId);
  const text = chooseLine(state, kind, !!left, missed.staffId)
    .replaceAll('{gone}', firstName(missed.name)).replaceAll('{thing}', THING_NAMES[left?.thing]);
  const reactions = reactionsFor(state, sideRng(state.seed, `hearts:${missed.staffId}`), 'general', 'farewell');
  // Important, because quiet Yak drops ordinary lines and the player should see this one.
  emitChat(ctx, { id: `lb-${missed.staffId}`, person, text, reactions, important: true });
}

export function leftBehindSystem(ctx) {
  if (!B.leftBehind.enabled) return;
  const { state } = ctx;
  const due = (state.flags.missed ?? []).filter((m) => m.week < state.week);
  if (due.length) {
    state.flags.missed = state.flags.missed.filter((m) => m.week >= state.week);
    const several = due.length >= B.leftBehind.several;
    for (const m of several ? due.slice(0, 1) : due) writeLine(ctx, m, several);
  }
  clearSoldDesks(state);
  // This runs at the end of a week, so what is over when the next one begins goes now.
  if (state.leftBehind.some((e) => e.untilWeek <= state.week + 1)) state.leftBehind = state.leftBehind.filter((e) => e.untilWeek > state.week + 1);
}
registerSystem('left-behind', leftBehindSystem, 88.5);
