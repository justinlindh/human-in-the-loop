// What the screen shows, worked out from game state. No DOM here.
import { needList } from '../needs.js';
import { B } from '../content.js';
import { fmtMoney } from '../dom.js';
import { strainOf } from '../v2content.js';
import { projectLabel } from '../panels/common.js';
import { officeGateReason, officeStage, totalMrr } from '../../sim/products.js';
import { OFFICE_STAGES } from '../../data/office.js';
import { UNLOCKS_BY_KEY } from '../../data/unlocks.js';

export { idleStaff as idlePeople, upkeepShort } from '../needs.js';

export const firstName = (p) => String(p?.name ?? '').split(' ')[0];

// The line for a system that is still locked, or null. A save that keeps no unlocks has everything.
// Systems open one at a time, so one whose condition is already met says it is coming, not what to do.
export function lockLine(s, key) {
  if (!s?.unlocks || s.unlocks[key] != null) return null;
  const u = UNLOCKS_BY_KEY[key];
  return u.when(s) ? 'Opens in a few weeks' : u.reason;
}

// Panels that share one menu on the screen, each menu's own panel first. A tab with an unlock opens
// once the company has it. Until then a `shown` one is listed last, locked, and the rest are left out.
const SECTIONS = [
  { menu: 'build', title: 'Products', tabs: [{ id: 'build', label: 'Build' }, { id: 'marketing', label: 'Marketing', unlock: 'marketing', shown: 'marketing' }, { id: 'ops', label: 'Ops', unlock: 'ops', shown: 'ops' }] },
  { menu: 'reports', title: 'Company', tabs: [{ id: 'reports', label: 'Reports' }, { id: 'goals', label: 'Goals' }, { id: 'policies', label: 'Policies', unlock: 'policies', shown: 'standups', lockedLabel: 'Standups' }] },
  { menu: 'models', title: 'AI', tabs: [{ id: 'models', label: 'Models' }, { id: 'automation', label: 'Automation', unlock: 'automation' }] },
  { menu: 'staff', title: 'People', tabs: [{ id: 'staff', label: 'Team' }] },
];
// Policies has no unlock of its own: the first policy, or standups, brings it.
const has = (unlocks, key) => (key === 'policies'
  ? Object.keys(unlocks).some((k) => k.startsWith('policy.') || k === 'standups')
  : unlocks[key] != null);
export function sectionsFor(id, s) {
  const group = SECTIONS.find((g) => g.tabs.some((t) => t.id === id));
  if (!group) return null;
  const open = (t) => !t.unlock || t.id === id || !s.unlocks || has(s.unlocks, t.unlock);
  const locked = group.tabs.filter((t) => !open(t) && t.shown && lockLine(s, t.shown))
    .map((t) => ({ id: t.id, label: t.lockedLabel ?? t.label, locked: lockLine(s, t.shown) }));
  return { title: group.title, tabs: [...group.tabs.filter(open), ...locked] };
}
// The menu a panel is reached through: its own name when it is a menu itself.
export const menuFor = (id) => SECTIONS.find((g) => g.tabs.some((t) => t.id === id))?.menu ?? id;

// Team energy, 0 to 100: what is left of each person's strain, over everyone who is in.
export function teamEnergy(s) {
  const here = (s.staff ?? []).filter((p) => p.mood !== 'away');
  if (!here.length) return 0;
  return Math.round(here.reduce((a, p) => a + (100 - strainOf(p)), 0) / here.length);
}

// Questions in the company chat that still wait for a reply.
export const openPrompts = (s) => (s.chatPrompts ?? []).filter((p) => !p.resolved);

// Whether the awards bot also announces this award in the chat. Chat arrives apart from other events and
// later, so this goes by the award itself: the worst-outage trophy is the one with no line.
export const chatCarriesAward = (e) => !e.text.startsWith('Worst Outage:');

const EARNED = { office: 'office', reports: 'company' };
// Office and Company wait to be earned. A menu that something on screen points at is never hidden.
export function menuHidden(s, id, rows = []) {
  const key = EARNED[id];
  // A menu a link has already taken the player into stays: the save keeps that under its own tip key.
  return !!key && !!s.unlocks && s.unlocks[key] === undefined && !Object.hasOwn(s.tipsSeen ?? {}, `menu.${id}`) &&!rows.some((r) => numberOn(r) === id);
}

// Messy code this high is worth a meter before anything has broken.
const DEBT_SHOWN = 20;

// Whether the company chat has had no message and waits on no question, so there is nothing to reply to.
export const nothingSaid = (s) => !s.chatLog?.length && !openPrompts(s).length;

// Which parts of the screen are worth showing yet: income and brand once something has shipped, know-how and
// messy code once something has broken or either is in a bad way. The chat is on screen from the start.
export function arrived(s) {
  const shipped = s.stats?.launches !== 0 || (s.products?.length ?? 0) > 0;
  // By what has happened, not by whether Ops is open: most starts are founded with it.
  const broke = !s.stats || s.stats.incidents > 0 || !!s.outage;
  return {
    income: shipped,
    brand: shipped,
    ik: broke || s.institutionalKnowledge < B.debtLowIkThreshold,
    debt: broke || s.comprehensionDebt >= DEBT_SHOWN,
  };
}

// Nothing has been built yet and nothing is being built.
export const beforeFirstProduct = (s) => s.stats?.launches === 0 && !s.projects.length && !s.products.length;

// The rows of "things need you", most urgent first. `left(key)` says whether the player left that problem.
export function needRows(s, extra = [], left = () => false) {
  return needList(s, { extra, left }).map((n) => ({
    key: n.key, tone: n.urgent ? 'danger' : 'ask', icon: n.icon, title: n.text, note: n.note ?? '',
    verb: n.verb ?? 'Look', go: n.go, quick: n.quick, person: n.person ?? null, leave: n.leave ?? [n.key], level: n.level ?? 0,
    ...toProduct(n, s),
  }));
}

// The list in the first week, where the first product is what needs the player.
export function firstWeekRows(s, rows) {
  if (!beforeFirstProduct(s)) return rows;
  // Everyone is idle until there is something to build, so this one row says it. It can't be left.
  const who = s.staff.length === 2 ? 'you two' : 'the team';
  const first = { key: 'first', tone: 'ask', title: 'Your first product', note: `Pick what ${who} will build.`, verb: 'Choose one', go: ['build'], leave: [], level: 0, stays: true };
  return [...rows.filter((r) => r.tone === 'danger'), first, ...rows.filter((r) => r.tone !== 'danger' && r.key !== 'idle')];
}

// Here a failing product has a page of its own, with its causes and who could help, so its row opens that
// (the worst one's, when the row stands for several). So does an outage's row.
function toProduct(n, s) {
  const [to, arg] = n.go ?? [];
  if (n.key === 'outage' && s.outage) return { go: ['product', s.outage.productId] };
  // The People list has the jobs for whoever is idle in it; a person's page keeps them a press away.
  if (n.key === 'idle' && to === 'staff') return { go: ['staff', { tab: 'team' }] };
  if (!n.key.startsWith('weak:') || !((to === 'pick' && arg === 'maintenance') || (to === 'reports' && arg?.productId))) return null;
  return { verb: 'See why', go: ['product', arg?.productId ?? n.leave[0].slice('weak:'.length)] };
}

// What a row's number is counted on: a menu on the bar, the money, the chat, or nothing. A number only sits
// where pressing it leads to the thing.
export function numberOn(row) {
  const to = row.go?.[0];
  if (to === 'money') return 'cash';
  if (to === 'yak') return 'chat';
  const menu = menuFor(to === 'pick' ? 'staff' : to === 'product' ? 'build' : to);
  return ['build', 'staff', 'office', 'reports', 'models'].includes(menu) ? menu : null;
}

// Dates ahead on the calendar line, soonest first.
export function dates(s, committed = []) {
  const out = [];
  const seen = new Set();
  for (const c of committed) out.push({ week: c.week, tone: 'money', text: `${c.label}: ${fmtMoney(c.cash, { sign: true })}` });
  for (const m of s.modifiers ?? []) {
    if (!(m.untilWeek > s.week) || seen.has(`${m.label}|${m.untilWeek}`)) continue;
    seen.add(`${m.label}|${m.untilWeek}`);
    out.push({ week: m.untilWeek, tone: 'good', text: `${m.label} ends` });
  }
  for (const p of s.products ?? []) if (!p.killed && p.migrationDueWeek > s.week) out.push({ week: p.migrationDueWeek, tone: 'news', text: `${p.name} migration due` });
  return out.map((d) => ({ ...d, in: Math.max(0, d.week - s.week) })).sort((a, b) => a.in - b.in).slice(0, 4);
}

// The calmer pace names what is coming: the next release, and what the next office still needs.
export function comingUp(s, soonest) {
  const out = [];
  if (soonest) {
    const { project, weeks } = soonest;
    out.push(`${projectLabel(s, project)} comes out in about ${weeks} ${weeks === 1 ? 'week' : 'weeks'}`);
  }
  const next = s.officeStage + 1;
  const need = next < OFFICE_STAGES.length ? officeGateReason(s, next) : null;
  if (need) {
    const short = (officeStage(s, next)?.gate?.mrr ?? 0) - totalMrr(s);
    const rest = need.replace(/^Available /, '').replace(/ · /g, ' ').replace(/^Needs/, 'needs');
    out.push(need.includes('monthly income') && short > 0 ? `bigger office, ${fmtMoney(short)} a month to go` : `bigger office ${rest}`);
  }
  return out.map((text, i) => `${i ? 'Then' : 'Next'}: ${text}`);
}

// A choice's hint can restate what the card works out beside it. The parts of it that one of `figures` already
// says are left out, unless the hint names a condition: cutting a part would cut it off from what it hangs on.
export function hintBeyond(hint, figures) {
  if (!hint) return '';
  if (/\b(if|unless|when)\b/i.test(hint)) return hint;
  // "$5K" and "$5,000" are the same figure.
  const plain = (t) => t.trim().toLowerCase().replace(/,/g, '').replace(/\$([\d.]+)k\b/g, (_, n) => `$${Math.round(n * 1000)}`);
  const said = new Set(figures.filter(Boolean).map(plain));
  // A meter with nothing left to move is said by the figure, not by the hint's number for it.
  const spent = [...said].flatMap((f) => f.match(/^(.+) already (?:empty|full)$/)?.[1] ?? []);
  const repeats = (part) => said.has(plain(part)) || spent.some((label) => new RegExp(`^${label} [+-]\\d`).test(plain(part)));
  let cut = false;
  // A sentence of its own is never taken along with the figure before it.
  const sentences = hint.split(/\.\s+/).map((sentence) => {
    const parts = sentence.split(/[;,]\s+/);
    const left = parts.filter((p) => !repeats(p));
    if (left.length === parts.length) return sentence;
    cut = true;
    const text = left.join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  });
  return cut ? sentences.filter(Boolean).join('. ') : hint;
}

const COLUMNS = ['cash', 'strain', 'brand', 'score'];
export function shortAmount(part) {
  if (part.amount == null) return '';
  const a = part.amount;
  // Nothing left to move: the meter is at its end.
  if (a === 0) return part.direction === 'down' || part.good === false ? 'already empty' : 'already full';
  if (part.unit === 'cash') return fmtMoney(a, { sign: true });
  if (part.unit === 'cashPerWeek') return `${fmtMoney(a, { sign: true })}/wk`;
  if (part.unit === 'pct') return `${a > 0 ? '+' : ''}${a}%`;
  // Points are whole; a sliver of one still says which way it goes.
  const n = Math.round(a);
  return n ? `${n > 0 ? '+' : ''}${n.toLocaleString('en-US')}` : a > 0 ? 'up a little' : 'down a little';
}

// One choice's parts as the card draws them: a cell for each column it moves, the other changes as words,
// whether any of it is unknown, and who pays.
// `here` holds the ids of people on staff: a part can name someone who is not in the office yet.
// Parts add up only when they land together: the same key, the same week and the same length, each with an
// amount. Company amounts simply add; people's are averaged over the team. Anything else keeps its own line.
export function together(parts, team) {
  const groups = new Map();
  parts.forEach((p, i) => {
    const key = p.amount == null || p.vague ? i : `${p.key}|${p.inWeeks ?? 0}|${p.weeks ?? 0}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  });
  return [...groups.values()].map((g) => {
    if (g.length === 1) return g[0];
    const whoIds = [...new Set(g.flatMap((p) => p.whoIds ?? []))];
    const amount = whoIds.length
      ? Math.round(g.reduce((n, p) => n + p.amount * (p.whoIds?.length ?? 0), 0) / (team || whoIds.length))
      : g.reduce((n, p) => n + p.amount, 0);
    return { ...g[0], amount, whoIds };
  });
}

// A hint that gives its odds and names what is at stake has already said what "may fall" and "hard to say"
// would. Only what it names after the odds counts, so a price paid up front does not stand for a risk, and a
// vague part it leaves unnamed keeps its label.
const ODDS = /\b(half the time|coin flip|\d+ in \d+)\b/i;
const STAKES = { cash: /\$\d|\bcash\b/i, brand: /\bbrand\b/i, customers: /\bcustomers\b/i, debt: /\bcode\b/i, score: /\bfinal score\b/i };

function beyondOdds(parts, hint) {
  const at = hint?.search(ODDS) ?? -1;
  if (at < 0) return parts;
  const after = hint.slice(at);
  if (!Object.values(STAKES).some((re) => re.test(after))) return parts;
  const risks = parts.filter((p) => p.vague && p.key !== 'surprise');
  const left = risks.filter((p) => !STAKES[p.key]?.test(after));
  return parts.filter((p) => !p.vague || left.includes(p) || (p.key === 'surprise' && left.length > 0));
}

// `named`: whether Meaning has been revealed; until then nothing a choice does is listed under its name.
export function choiceView(parts = [], here = null, named = true, hint = '') {
  parts = beyondOdds(parts, hint);
  // What is left out for having no name yet is still owned up to, so a card never says a choice does nothing.
  let unsaid = '';
  if (!named) {
    const about = (p) => /meaning/i.test(`${p.key} ${p.label ?? ''}`);
    const left = parts.filter(about);
    if (left.length) unsaid = left.some((p) => p.good === false || p.direction === 'down' || p.amount < 0) ? 'people are unhappier' : 'people are happier';
    parts = parts.filter((p) => !about(p));
  }
  const cells = {};
  const moved = {};
  const notes = [];
  const who = new Set();
  // What each person would pay in stamina, and the sum of it over everyone who does.
  const each = new Map();
  let pooled = 0;
  let vague = false;
  // Energy that lands now is counted person by person, so each can be shown their own share.
  const stamina = (p) => (p.key === 'strain' || p.key === 'teamStrain') && p.amount != null && !p.inWeeks && !p.weeks;
  for (const p of [...parts.filter(stamina), ...together(parts.filter((q) => !stamina(q)), here?.size)]) {
    const ids = p.who === 'product' ? [] : (p.whoIds ?? []).filter((id) => !here || here.has(id));
    for (const id of ids) who.add(id);
    if (p.vague) vague = true;
    const key = p.key === 'teamStrain' ? 'strain' : p.key;
    if (p.amount != null && !p.inWeeks) {
      if (stamina(p)) {
        for (const id of ids) each.set(id, (each.get(id) ?? 0) + p.amount);
        pooled += p.amount * ids.length;
        moved[key] = (moved[key] ?? 0) + p.amount;
        // The column shows what most of them pay.
        if (!cells[key] || ids.length > cells[key].count) cells[key] = { ...p, key, count: ids.length };
        continue;
      }
      moved[key] = (moved[key] ?? 0) + p.amount;
      if (COLUMNS.includes(key) && !p.weeks) { cells[key] = { ...p, key, amount: moved[key] }; continue; }
    }
    if (p.key === 'surprise') continue;
    const size = p.vague ? (p.direction === 'down' ? 'may fall' : 'hard to say') : shortAmount(p);
    const when = p.inWeeks ? `in ${p.inWeeks} wk` : p.weeks ? `for ${p.weeks} wk` : '';
    // Everyone's Meaning reads apart from one person's.
    notes.push([p.key === 'teamMeaning' ? 'Team Meaning' : p.label, size, when].filter(Boolean).join(' '));
  }
  return { cells, moved, notes, unsaid, vague, who: [...who], each, pooled };
}

// "You have now" and, with a choice previewed, what it would leave. A figure the choice does not move stays.
export function totals(s, view) {
  const now = { cash: s.cash, strain: teamEnergy(s), brand: Math.round(s.brand ?? 0) };
  if (!view) return { now, next: null };
  const next = { ...now };
  const { cells } = view;
  if (cells.cash) next.cash += cells.cash.amount;
  if (cells.brand) next.brand = Math.max(0, Math.min(100, next.brand + cells.brand.amount));
  if (cells.strain && s.staff.length) {
    const sum = view.each.size ? view.pooled : cells.strain.amount * s.staff.length;
    next.strain = Math.max(0, Math.min(100, Math.round(next.strain + sum / s.staff.length)));
  }
  if (cells.score) next.score = cells.score.amount;
  return { now, next };
}
