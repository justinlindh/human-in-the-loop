// How a bot handles updates, on top of whatever else it does. With B.falling on it goes by the "Falling" marks, and
// otherwise by what the bots update today: a product that has little freshness left.
import { B } from './balance.js';
import { sum } from './util.js';
import { CAUSE_JOBS, productCauses } from './causes.js';
import { fallingInfo, newFix, updatePreview, withUpdate } from './falling.js';
import { fallingOn, weeksOld } from './fade.js';
import { liveProducts } from './projects.js';
import { responding } from './responders.js';
import { defaultAssignment } from './staff.js';
import { builds, here, shortWithout, suggestUpdateCrew } from './update-crew.js';

// usual: each mark gets what the game offers for it, an update with the crew it suggests, and waits while it suggests
// nobody. well: only an update that pays, by the two best at what it needs. badly: an update for every mark, by the two
// worst. never: no update at all. always: one more every week.
export const UPDATE_STYLES = ['usual', 'well', 'badly', 'never', 'always'];

// Whether the bots' own rule from before the marks decides about updates.
export const updatesAsToday = (style) => style === 'usual' && !fallingOn();

// Bots that never update a product, unless they are told how.
const NEVER_UPDATES = new Set(['automateAll', 'recklessHumans']);

const CREW = 2;
const USUAL_CREW = 3;
// The shortage of maintenance the game warns above.
const SHORT = 0.05;
// Weeks before a bot sends somebody else to help the same product.
const HELP_GAP = 4;

// Each game's crews by update, and when its bot last sent help to a product. They are the player's own memory, so they
// aren't in the state.
const crews = new WeakMap();
const helped = new WeakMap();
const memory = (map, s) => map.get(s) ?? map.set(s, new Map()).get(s);

// Whether the bot chose who works on this project, so nobody else is put on it or taken off it.
export const isPicked = (s, projectId) => !!crews.get(s)?.has(projectId);

const agents = (s) => s.automation.engineering.level > 0;
const updating = (s, p) => s.projects.some((j) => j.kind === 'update' && j.productId === p.id);

// The crew the window "Who works on it" has picked when it opens: with the marks the game's own suggestion, which can be
// nobody, and without them suggestCrew in src/ui/crew.js.
export function suggestedCrew(s, product) {
  if (fallingOn()) return suggestUpdateCrew(s, product.id).staffIds;
  const squads = new Set(s.squads.flatMap((q) => q.crewIds ?? []));
  const did = new Set(s.flags.releaseCrew?.[product.id] ?? []);
  const shippedFirst = (a, b) => did.has(b.id) - did.has(a.id);
  const idle = (p) => p.assignment.type === 'idle';
  const free = s.staff.filter((p) => here(p) && builds(p) && (idle(p) || p.assignment.type === defaultAssignment(p).type)).sort(shippedFirst);
  const picked = [];
  for (const p of free) if (idle(p) && (did.has(p.id) || picked.length < USUAL_CREW)) picked.push(p.id);
  for (const p of free) {
    if (picked.length >= USUAL_CREW) break;
    if (idle(p) || squads.has(p.id)) continue;
    if (p.assignment.type !== 'maintenance' || shortWithout(s, [...picked, p.id]) <= SHORT) picked.push(p.id);
  }
  const weeksWith = (ids) => (ids.length ? withUpdate(s, product, ids).weeks : null);
  if (weeksWith(picked) !== null) return picked;
  // Nobody can be spared, so one comes off maintenance: whoever costs it least until the update ships.
  const now = shortWithout(s, []);
  const rest = free.filter((p) => !picked.includes(p.id)).map((p) => ({ p, short: shortWithout(s, [...picked, p.id]), weeks: weeksWith([...picked, p.id]) }));
  const cost = (r) => (r.short - now) * r.weeks;
  const able = rest.filter((r) => r.weeks !== null).sort((a, b) => cost(a) - cost(b) || a.weeks - b.weeks || shippedFirst(a.p, b.p));
  rest.sort((a, b) => a.short - b.short || shippedFirst(a.p, b.p));
  const one = able[0] ?? rest[0];
  return one ? [...picked, one.p.id] : picked;
}

// The two builders who are best, or worst, at what an update needs, off whatever they do but another update. The best
// never leave maintenance short, as the window sees it, and the worst never leave it without anybody. With nothing that
// the update needs, all their skills count.
export function skilledCrew(s, stat, worst = false) {
  const skill = (p) => (stat ? p.skills[stat] : sum(Object.values(p.skills))) * (worst ? -1 : 1);
  const upkeep = s.staff.filter((p) => here(p) && p.assignment.type === 'maintenance').map((p) => p.id);
  const out = [];
  const needed = (id) => upkeep.includes(id) && (worst ? upkeep.every((x) => x === id || out.includes(x)) : shortWithout(s, [...out, id]) > SHORT);
  for (const p of s.staff.filter((x) => here(x) && builds(x) && x.mood !== 'burnout' && !responding(s, x.id)).sort((a, b) => skill(b) - skill(a))) {
    if (out.length >= CREW) break;
    if (p.assignment.type === 'project' && isPicked(s, p.assignment.targetId)) continue;
    if (!needed(p.id)) out.push(p.id);
  }
  return out;
}

const crewFor = (s, product, style, stat) => (style === 'well' || style === 'badly' ? skilledCrew(s, stat, style === 'badly') : suggestedCrew(s, product));

const putOn = (s, projectId, ids, dispatch) => { for (const staffId of ids) dispatch(s, { type: 'assign', staffId, assignment: { type: 'project', targetId: projectId } }); };

function startUpdate(s, product, ids, dispatch) {
  if (!ids.length && !agents(s)) return;
  const res = dispatch(s, { type: 'startProject', kind: 'update', productId: product.id });
  if (!res.ok) return;
  memory(crews, s).set(res.projectId, ids);
  putOn(s, res.projectId, ids, dispatch);
}

// An update whose whole crew has gone to other work gets a new one.
function keepGoing(s, style, dispatch) {
  const mine = memory(crews, s);
  for (const id of [...mine.keys()]) {
    const j = s.projects.find((x) => x.id === id);
    if (!j) { mine.delete(id); continue; }
    if (s.staff.some((p) => p.assignment.type === 'project' && p.assignment.targetId === id) || (agents(s) && !mine.get(id).length)) continue;
    const product = s.products.find((p) => p.id === j.productId);
    const ids = crewFor(s, product, style, j.fix?.stat ?? null);
    if (style === 'usual' && !ids.length) continue;
    mine.set(id, ids);
    putOn(s, id, ids, dispatch);
  }
}

// What the game offers for a reason that no update helps with.
function otherFix(s, product, reason, dispatch) {
  const cause = productCauses(s, product.id).find((c) => c.key === reason);
  if (cause?.fix === 'patch') dispatch(s, { type: 'mailPatch', productId: product.id });
  else if (cause?.fix === 'migrate') dispatch(s, { type: 'startProject', kind: 'migration', productId: product.id });
  else if (cause?.fix === 'staff') {
    const last = memory(helped, s), one = cause.helpers.find((h) => s.staff.find((p) => p.id === h.staffId).mood !== 'burnout');
    if (!one || s.week - (last.get(product.id) ?? -Infinity) < HELP_GAP) return;
    if (dispatch(s, { type: 'assign', staffId: one.staffId, assignment: { type: CAUSE_JOBS[reason], targetId: null } }).ok) last.set(product.id, s.week);
  }
}

// What there is to answer about a product now, or null. Without the marks it is always an update, for the products the
// bots update today.
function askOf(s, p) {
  if (fallingOn()) return fallingInfo(s, p.id);
  return p.novelty < 3 && s.cash > 50000 ? { update: true } : null;
}

// Whether a mark has had its update, which gets the time to show what it does before the bot tries another.
const answered = (s, p) => !!p.falling && (s.flags.releasedWeek?.[p.id] ?? -Infinity) > p.falling.since && weeksOld(s, p) < B.falling.fullAfter;

export function handleUpdates(s, name, style, dispatch) {
  if (s.gameOver || updatesAsToday(style) || (style === 'usual' && NEVER_UPDATES.has(name))) return;
  keepGoing(s, style, dispatch);
  if (style === 'always') {
    const [p] = liveProducts(s).filter((x) => !updating(s, x)).sort((a, b) => b.mrr + (b.boxed?.weeklyNet ?? 0) * 52 / 12 - a.mrr - (a.boxed?.weeklyNet ?? 0) * 52 / 12);
    if (p) startUpdate(s, p, suggestedCrew(s, p), dispatch);
  }
  for (const p of liveProducts(s)) {
    if (updating(s, p)) continue;
    const ask = askOf(s, p);
    if (!ask) continue;
    if (!ask.stat && !ask.update && style !== 'badly') { otherFix(s, p, ask.reason, dispatch); continue; }
    if (style === 'never' || style === 'always' || answered(s, p)) continue;
    const ids = crewFor(s, p, style, newFix(s, p).stat);
    if (style === 'usual' && !ids.length) continue;
    if (style === 'well' && fallingOn() && updatePreview(s, p.id, ids).outlook === 'little') continue;
    startUpdate(s, p, ids, dispatch);
  }
}
