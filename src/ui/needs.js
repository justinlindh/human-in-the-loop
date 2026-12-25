// "Things need you": every row, with what's wrong, what happens if it is left, and the button that deals
// with it. One problem makes one row. Read from state; nothing here changes it.
import { B } from './content.js';
import { fmtMoney } from './dom.js';
import { projectLabel, stalledProject } from './panels/common.js';
import { strainOf, STRAIN_WARN } from './v2content.js';
import { clearedByRetailer } from './panels/boxedOrder.js';
import { upkeepShort, upkeepBeyond } from './staffing.js';
import { weekChecks } from './lateNeeds.js';
import { losing } from './losing.js';
import { deskCost, deskFits, desksNeeded, hireFee } from './panels/hire.js';
import { runwayAfterHire } from '../sim/hire-runway.js';
import { needsSignals } from '../sim/needs.js';
import { brokenTime, supportLoad } from '../sim/products.js';
import { offered } from '../sim/advisors.js';
import { outageHeadline, rogueRisk } from '../sim/incidents.js';
import { overseers } from '../sim/automation.js';
import { jobAfterLeave } from '../sim/staff.js';
import { chatAppName } from '../data/early-eras.js';

// How long maintenance, and a person with nothing to do, stay off the list after "Leave it", whatever happens in
// between: both clear and start again every time a project ends.
export const LEFT_WEEKS = 52;
export const quiet = (key) => key === 'upkeep' || key.startsWith('idle:');
// A failing product has to climb this far over the warning line before it counts as solved.
const SOLVED_MARGIN = 10;

const first = (p) => p.name.split(' ')[0];
const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const live = (s) => s.products.filter((p) => !p.killed);
const overdue = (s, p) => p.migrationDueWeek != null && s.week > p.migrationDueWeek;
const moving = (s, p) => s.projects.some((j) => j.kind === 'migration' && j.productId === p.id);

// The weekly chance that some agent goes wrong: nothing before there are agents, or with none running.
const agentRisk = (s) => Object.keys(s.automation ?? {}).reduce((sum, fn) => sum + rogueRisk(s, fn), 0);

export const idleStaff =(s) => s.staff.filter((p) => p.assignment?.type === 'idle' && p.mood !== 'away');
// Tickets go unanswered and this person's role is never offered support. Without saying so, the People list's
// "covered" figure has no answer on their row.
export function cantAnswerTickets(s, p) {
  const { have, need } = supportLoad(s);
  return need > 0 && have / need < 0.995 && !offered(p, 'support');
}
export const TICKETS_NOTE = 'Only engineers and support staff can answer tickets.';
export const exhaustedStaff =(s) => s.staff
  .filter((p) => p.mood !== 'away' && p.mood !== 'burnout' && !s.flags?.leaveBooked?.[p.id] && strainOf(p) >= STRAIN_WARN)
  .sort((a, b) => strainOf(b) - strainOf(a));

export { upkeepShort, upkeepBeyond };

// Which of the rows for exhausted and idle people and unstaffed projects have lasted long enough to show.
export const dueRows = (s) => weekChecks(s, [
  ...exhaustedStaff(s).map((p) => `strain:${p.id}`),
  ...idleStaff(s).map((p) => `idle:${p.id}`),
  ...s.projects.filter((j) => stalledProject(s, j)).map((j) => `proj:${j.id}`),
]);

const moreHands = (s, short) => (short === Infinity || upkeepBeyond(s, short) ? null : `${short === 1 ? '1 more person' : `${short} more people`}`);

// Why a failing product keeps failing: 'box' (copies already sold only mend with a patch), 'move' (its move to
// a new model is overdue), 'maint' (maintenance is so short that online products lose health), or null while it is
// mending by itself. A sim without `upkeepLosing` loses health at any shortage.
function failingCause(s, p, sig) {
  if (p.boxed) return 'box';
  if (overdue(s, p) && !moving(s, p)) return 'move';
  return (s.ops?.maintenanceShortfall ?? 0) > 0 && sig.upkeepLosing !== false ? 'maint' : null;
}

const smallLine = (n) => `${n} small ${n === 1 ? 'product is' : 'products are'} breaking down`;

// A failing product's note where maintenance is why, with the head count where one would help.
function leaving(s, needs) {
  const short = upkeepShort(s);
  const more = short ? moreHands(s, short) : null;
  return more ? `Maintenance needs ${more}.` : `${needs} more people on maintenance.`;
}

// Said of a failing product: that customers are leaving, only while that is true of the worst one.
const says = (s, worst, rest) => (!B.pace?.enabled || losing(s, worst.p) === 'alarm' ? `Customers are leaving. ${rest}` : rest);

function failingRow(s, weak) {
  const name = (w) => w.p.name;
  const [worst] = weak;
  const leave = weak.map((w) => `weak:${w.p.id}`);
  const base = { icon: 'warn', leave };
  if (weak.length === 1) {
    const { p, cause } = worst;
    const { words } = brokenTime(s, p);
    const row = { ...base, key: `weak:${p.id}`, text: p.boxed ? `${p.name} ${words}` : `${p.name} is ${words}` };
    if (cause === 'box') return { ...row, note: 'Buyers are staying away. A patch fixes the copies already sold.', verb: 'See the patch', go: ['reports', { tab: 'inventory' }] };
    if (cause === 'move') return { ...row, note: says(s, worst, 'It has to move to a new AI model.'), verb: 'Plan the move', go: ['models'] };
    return { ...row, note: says(s, worst, leaving(s, 'It needs')), verb: 'Pick someone', go: ['pick', 'maintenance'] };
  }
  const row = { ...base, key: `weak:${weak.length}`, text: `${weak.length} products keep ${weak.every((w) => w.cause === 'box') ? 'crashing' : 'breaking'}` };
  if (weak.every((w) => w.cause === 'box')) return { ...row, note: 'Buyers are staying away. Patches fix the copies already sold.', verb: 'See the patches', go: ['reports', { tab: 'inventory' }] };
  if (weak.every((w) => w.cause === 'maint')) return { ...row, note: says(s, worst, leaving(s, 'They need')), verb: 'Pick someone', go: ['pick', 'maintenance'] };
  return { ...row, note: says(s, worst, `${name(worst)} is the worst.`), verb: `See ${name(worst)}`, go: ['reports', { productId: worst.p.id }] };
}

// The products breaking down for lack of maintenance, among those with a row of their own.
function sickProducts(s, sig) {
  return sig.weakProducts.filter((w) => w.productId !== s.outage?.productId)
    .map((w) => { const p = s.products.find((x) => x.id === w.productId); return { p, cause: failingCause(s, p, sig) }; })
    .filter((w) => w.cause);
}

// With the paced weeks on, one row stands for all the trouble maintenance is the reason for. 'now' while there
// is trouble, 'over' for some weeks after it ends, else null. Kept per game, in memory only.
const lastShort = new WeakMap();
function upkeepTrouble(s, sig, sick) {
  if (!B.pace?.enabled) return null;
  if (sick.some((w) => w.cause === 'maint') || (sig.upkeepShort && sig.upkeepLosing !== false)) {
    lastShort.set(s, s.week);
    return 'now';
  }
  const since = s.week - (lastShort.get(s) ?? -Infinity);
  return sig.upkeepShort || (since >= 0 && since <= B.pace.chores.solvedWeeks) ? 'over' : null;
}

// The rows, most urgent first. `extra` are rows other parts of the interface add (ready made), and `left(key)`
// says whether the player left that problem. A row with `urgent` set can't be left.
export function needList(s, { extra = [], left = () => false } = {}) {
  const sig = needsSignals(s);
  const out = [];
  const open = (keys) => keys.filter((k) => !left(k));
  const due = dueRows(s);

  const o = s.outage;
  if (o) {
    const p = s.products.find((x) => x.id === o.productId);
    const boxed = !!p?.boxed;
    const note = o.unrecoverable
      ? `Nobody here can fix it. ${boxed ? 'Nobody buys it until you bring in help.' : 'It stays down until you bring in help.'}`
      : `${boxed ? "Nobody buys it until it's fixed." : "Customers leave every week it's down."} Your team is on it.`;
    out.push({
      key: 'outage', icon: 'tray.outage', urgent: true, text: outageHeadline(p, o.kind), note,
      verb: o.unrecoverable ? 'Find help' : 'See the repair', go: o.unrecoverable ? ['ops'] : ['incident'],
    });
  }
  if (s.cash < 0) {
    const n = sig.redWeeksLeft;
    out.push({
      key: 'cash', icon: 'money', urgent: true, text: "You're out of money", verb: 'See the money', go: ['money'],
      note: n > 1 ? `${n} more losing weeks and the company closes.` : 'One more losing week and the company closes.',
    });
  } else if (sig.lowRunway) {
    out.push({
      key: 'runway', icon: 'money', urgent: true, verb: 'See the money', go: ['money'],
      text: `Your money runs out ${sig.runwayWeeks ? `in ${weeks(sig.runwayWeeks)}` : 'this week'}`,
      note: `Below zero, you get ${B.runwayLoseWeeks} losing weeks before the company closes.`,
    });
  }
  for (const id of sig.outOfStock ?? []) {
    const p = s.products.find((x) => x.id === id);
    const name = p?.name ?? 'A product';
    const cleared = clearedByRetailer(p);
    const lead = weeks(B.preinternet.leadWeeks);
    out.push({
      key: `sold:${id}`, icon: 'warn', urgent: true, orders: id, verb: 'Order copies', go: ['reports', { tab: 'inventory' }],
      text: cleared ? `Shops sent ${name} back` : `${name} is sold out`,
      note: cleared ? `None sold, so there are no copies on the shelf. New ones take ${lead} to arrive.` : `Buyers go home empty-handed. New copies take ${lead} to arrive.`,
    });
  }
  for (const p of s.chatPrompts ?? []) {
    if (p.resolved || left(`prompt:${p.id}`)) continue;
    const who = s.staff.find((x) => x.id === p.fromId);
    out.push({
      key: `prompt:${p.id}`, icon: 'chat', verb: 'Answer', go: ['yak', p.id], leave: [`prompt:${p.id}`],
      text: who ? `${first(who)} asked you something in ${chatAppName(s)}` : `There's a question for you in ${chatAppName(s)}`,
      note: who ? "They won't wait forever, and silence has a price." : "If you don't answer, the team settles it.",
    });
  }
  // Failing products, one row for all of them. A product in an outage has the outage's row.
  const paced = !!B.pace?.enabled;
  const sick = sickProducts(s, sig);
  const upkeep = upkeepTrouble(s, sig, sick);
  const merged = paced ? sick.filter((w) => w.cause === 'maint') : [];
  const weak = sick.filter((w) => !merged.includes(w) && !left(`weak:${w.p.id}`));

  const count = live(s).length;
  const one = count === 1 ? live(s)[0].name : null;
  const short = upkeepShort(s);
  // A product already failing for lack of maintenance says so on its own row. With the office doing the chores a
  // little short is nothing to act on, so the sim's one warning takes the place of the head count.
  const onItsRow = sick.some((w) => w.cause === 'maint');
  if (paced ? upkeep === 'now' : sig.upkeepShort) {
    if (!onItsRow && !left('upkeepShort')) {
      out.push({
        key: 'upkeepShort', icon: 'refresh', verb: 'Pick someone', go: ['pick', 'maintenance'], leave: ['upkeepShort'],
        text: sig.smallWeak ? smallLine(sig.smallWeak) : 'Your products are breaking down',
        note: "Maintenance can't keep up, and nobody is free to help.",
      });
    }
  } else if (((sig.noMaintenance && sig.upkeepLosing !== false) || (short && !B.pace?.enabled)) && !onItsRow && !left('upkeep')) {
    const row = { icon: 'refresh', verb: 'Pick someone', go: ['pick', 'maintenance'], leave: ['upkeep'] };
    if (sig.noMaintenance) {
      out.push({ ...row, key: 'upkeep', text: `Nobody is looking after ${one ?? 'your products'}`,
        note: `${one ? 'It breaks' : 'They break'} more every week until someone is on maintenance.` });
    } else {
      // The line carries the number, so it is read without opening the row.
      const more = moreHands(s, short);
      const wearing = `${one ? `${one} is` : 'Your products are'} slowly wearing out.`;
      out.push({ ...row, key: `upkeep:${short}`,
        text: more ? `Maintenance needs ${more}` : short === Infinity ? 'Maintenance needs an engineer' : 'Maintenance is short: no room for more',
        note: more ? `${wearing} Every product, and every customer or sold box, adds to maintenance.`
          : short === Infinity ? `${wearing} Nobody on maintenance can keep it up.`
            : `${wearing} An update, or a stronger engineer on it, would help.` });
    }
  }
  const withSmall = (row, rows) => (sig.upkeepShort && sig.smallWeak && rows.some((w) => w.cause === 'maint')
    ? { ...row, note: `${row.note} ${smallLine(sig.smallWeak)} too.` } : row);
  // The same key as the warning above, so it stays one row, left or not, as its words change.
  if (merged.length && !left('upkeepShort')) {
    out.push(withSmall({ ...failingRow(s, merged), key: 'upkeepShort', leave: ['upkeepShort'], productId: merged[0].p.id }, merged));
  }
  if (weak.length) out.push(withSmall(failingRow(s, weak), weak));
  if (upkeep === 'over' && !left('upkeepShort') && !out.some((r) => r.key === 'upkeep')) {
    out.push({ key: 'upkeepShort', icon: 'refresh', calm: true, leave: [], text: 'Maintenance keeps up again', note: 'Broken products are being repaired.' });
  }
  if (!checked(s) && agentRisk(s) >= B.needsYou.oversightRisk && !left('oversight')) {
    out.push({
      key: 'oversight', icon: 'oversight', verb: 'Pick someone', go: ['pick', 'oversight'], leave: ['oversight'],
      text: 'Nobody is checking the agents', note: 'They make more mistakes, and nobody catches them.',
    });
  }

  for (const p of live(s)) {
    if (p.migrationDueWeek == null || moving(s, p)) continue;
    // A failing product's row already sends the player to plan its move.
    if (weak.length === 1 && weak[0].p === p && weak[0].cause === 'move') continue;
    const n = p.migrationDueWeek - s.week;
    // Leaving it before the date doesn't cover missing it.
    const level = n < 0 ? 1 : 0;
    if (left(`mig:${p.id}`, level)) continue;
    out.push({
      key: `mig:${p.id}`, icon: 'migrate', verb: 'Plan the move', go: ['models'], leave: [`mig:${p.id}`], level,
      text: n < 0 ? `${p.name} missed its move to a new AI model` : `${p.name} has to move to a new AI model`,
      note: n < 0 ? 'It breaks more every week until it moves.' : `${n ? `You have ${weeks(n)}` : 'This is the last week'}. After that it breaks more every week.`,
    });
  }

  const empty = s.projects.filter((j) => stalledProject(s, j) && due(`proj:${j.id}`) && !left(`proj:${j.id}`));
  if (empty.length) {
    const [j] = empty;
    const many = empty.length > 1;
    out.push({
      key: `proj:${many ? empty.length : j.id}`, icon: 'tray.project', verb: 'Pick people', go: ['build', { projectId: j.id }], leave: empty.map((x) => `proj:${x.id}`),
      text: many ? `Nobody is working on ${empty.length} ${empty.every((x) => x.kind === 'update') ? 'updates' : 'projects'}` : `Nobody is working on ${projectLabel(s, j)}`,
      note: many ? "They won't ship until someone is." : "It won't ship until someone is.",
    });
  }
  for (const p of s.staff) {
    if (!p.pathPending || left(`path:${p.id}`)) continue;
    out.push({
      key: `path:${p.id}`, icon: 'path', verb: 'Choose a path', go: ['staff', { staffId: p.id, pickPath: true }], leave: [`path:${p.id}`],
      text: `${first(p)} can choose a career path`, note: "It makes them better at one thing. There's no hurry.",
    });
  }
  out.push(...peopleRows(s, left));
  const drained = exhaustedStaff(s).filter((p) => due(`strain:${p.id}`) && !left(`strain:${p.id}`));
  if (drained.length) {
    const [p] = drained;
    const many = drained.length > 1;
    out.push({
      key: `strain:${many ? drained.length : p.id}`, icon: 'battery.low', leave: drained.map((x) => `strain:${x.id}`),
      text: many ? `${drained.length} people are exhausted` : `${first(p)} is exhausted`, note: 'They work slower, and could burn out.',
      verb: many ? 'See who' : `See ${first(p)}`, go: many ? ['pick', 'exhausted'] : ['staff', { staffId: p.id }],
      quick: many ? undefined : { label: `Give ${weeks(B.timeOffWeeks)} off`, action: { type: 'timeOff', staffId: p.id } },
    });
  }
  const idle = idleStaff(s).filter((p) => due(`idle:${p.id}`) && !left(`idle:${p.id}`));
  if (idle.length) {
    const many = idle.length > 1;
    out.push({
      key: 'idle', icon: 'team', verb: 'Give them work', leave: idle.map((p) => `idle:${p.id}`), person: many ? null : idle[0],
      text: many ? `${idle.length} people have nothing to do` : `${first(idle[0])} has nothing to do`, note: !many && cantAnswerTickets(s, idle[0]) ? `You still pay them. ${TICKETS_NOTE}` : "They're resting, but you still pay them.",
      go: many ? ['pick', 'idle'] : ['staff', { staffId: idle[0].id }],
    });
  }
  if (!left(FIRST_HIRE)) out.push(...firstHireRow(s));
  for (const r of extra) if (!left(r.key)) out.push({ ...r, leave: [r.key] });
  // A row that only says trouble is over goes last.
  return out.sort((a, b) => !!a.calm - !!b.calm);
}

const FIRST_HIRE = 'firstHire';

// Says once that the company can carry another person: nobody has been hired yet, the first product has been
// out a while, and the cash lasts long enough with the cheapest candidate on the payroll. Left once, it stays
// left; it goes and comes back by itself as the cash does.
function firstHireRow(s) {
  if (s.stats?.hires || !s.candidates?.length || !s.products.length) return [];
  if (s.week - Math.min(...s.products.map((p) => p.launchedWeek)) < B.firstHire.afterLaunchWeeks) return [];
  const desks = desksNeeded(s);
  const c = s.candidates.reduce((a, b) => (a.salary <= b.salary ? a : b));
  const fee = hireFee(c, s);
  const desk = desks * deskCost();
  if (s.cash < fee + desk) return [];
  const { weeks: lasts } = runwayAfterHire({ ...s, cash: s.cash - desk }, { candidateId: c.id });
  if (lasts !== null && lasts < B.firstHire.runwayWeeks) return [];
  if (desks && !deskFits(s)) return [];
  const extras = `${fmtMoney(fee)} to hire${desk ? ` and ${fmtMoney(desk)} for ${desks === 1 ? 'a desk' : `${desks} desks`}` : ''}`;
  return [{
    key: FIRST_HIRE, icon: 'team', verb: 'See who', go: ['staff', { tab: 'hire', candidateId: c.id }], leave: [FIRST_HIRE],
    text: 'You can afford to hire', note: `${first(c)} asks ${fmtMoney(c.salary)}/wk, plus ${extras}.`,
  }];
}

const here = (s) => s.staff.filter((p) => p.mood !== 'away');
const PEOPLE = [
  { kind: 'burnout', icon: 'battery.low', of: (s) => here(s).filter((p) => p.mood === 'burnout'),
    one: 'is burnt out', many: 'are burnt out', note: 'Time off is what brings them back.' },
  { kind: 'coasting', icon: 'mood.coasting', of: (s) => here(s).filter((p) => p.mood === 'coasting'),
    one: 'is unhappy', many: 'are unhappy', note: 'Coasting like this, people can quit.' },
  { kind: 'deskless', icon: 'office', of: (s) => here(s).filter((p) => p.deskId === null),
    one: 'has no desk', many: 'have no desk', note: 'A free desk is taken as soon as there is one.' },
];

// One row for each kind of trouble a person is in. One person's row leads to them, or to a desk for them.
function peopleRows(s, left) {
  return PEOPLE.flatMap(({ kind, icon, of, one, many, note }) => {
    const who = of(s).filter((p) => !left(`${kind}:${p.id}`));
    if (!who.length) return [];
    const [p] = who;
    const single = who.length === 1;
    const row = {
      key: `${kind}:${single ? p.id : who.length}`, icon, leave: who.map((x) => `${kind}:${x.id}`), person: single ? p : null,
      text: single ? `${first(p)} ${one}` : `${who.length} people ${many}`, note,
    };
    if (kind === 'deskless') return [{ ...row, verb: 'Get a desk', go: ['office', { focus: 'desk' }] }];
    const rest = kind === 'burnout' && single && !s.flags?.leaveBooked?.[p.id]
      ? { label: `Give ${weeks(B.timeOffWeeks)} off`, action: { type: 'timeOff', staffId: p.id }, lead: true } : undefined;
    return [{ ...row, verb: single ? `See ${first(p)}` : 'See who', go: single ? ['staff', { staffId: p.id }] : ['staff'], quick: rest }];
  });
}

// Someone is on the job, or is away and comes back to it.
const checked = (s) => overseers(s).length > 0 || s.staff.some((p) => jobAfterLeave(s, p)?.type === 'oversight');

// The problems that are still there, by the key each was left under: a key that drops out of this is solved,
// so the same trouble starting again is a new row.
export function standing(s) {
  const keys = new Set();
  const sig = needsSignals(s);
  for (const p of s.chatPrompts ?? []) if (!p.resolved) keys.add(`prompt:${p.id}`);
  if (B.pace?.enabled ? upkeepTrouble(s, sig, sickProducts(s, sig)) : sig.upkeepShort) keys.add('upkeepShort');
  for (const p of s.staff) if (p.pathPending) keys.add(`path:${p.id}`);
  for (const p of live(s)) {
    if (p.health < B.needsYou.health + SOLVED_MARGIN) keys.add(`weak:${p.id}`);
    if (p.migrationDueWeek != null) keys.add(`mig:${p.id}`);
  }
  for (const j of s.projects) if (stalledProject(s, j)) keys.add(`proj:${j.id}`);
  for (const p of s.staff) if (p.mood !== 'away' && strainOf(p) >= B.strainRecoveredBelow) keys.add(`strain:${p.id}`);
  if (!checked(s) && agentRisk(s) > 0) keys.add('oversight');
  for (const { kind, of } of PEOPLE) for (const p of of(s)) keys.add(`${kind}:${p.id}`);
  return keys;
}

// Which left problems are forgotten once solved, so the same trouble starting again is a new row. A quiet one
// waits out its weeks instead, and anything else stays left for good.
export const comesBack = (key) => /^(weak:|mig:|proj:|strain:|prompt:|path:|burnout:|coasting:|deskless:|oversight$|upkeepShort$)/.test(key);

// Opens what a row's button points at.
export function goNeed(ui, go) {
  if (!go) return;
  const [to, arg] = go;
  if (to === 'pick') ui.pickPeople?.(arg);
  else if (to === 'product') ui.productPage?.open(arg);
  else if (to === 'incident') { if (ui.showIncident) ui.showIncident(); else ui.open('ops'); }
  else ui.open(to, arg);
}
