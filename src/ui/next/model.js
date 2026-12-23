// What the new screen shows, worked out from game state. No DOM here.
import { needsYou } from '../hud.js';
import { fmtMoney } from '../dom.js';
import { strainOf } from '../v2content.js';
import { chatAppName } from '../../data/early-eras.js';

export const firstName = (p) => String(p?.name ?? '').split(' ')[0];

// Panels that share one menu on the new screen, each menu's own panel first. A tab with an unlock shows
// once the company has it.
const SECTIONS = [
  { menu: 'build', title: 'Products', tabs: [{ id: 'build', label: 'Build' }, { id: 'marketing', label: 'Marketing', unlock: 'marketing' }, { id: 'ops', label: 'Ops', unlock: 'ops' }] },
  { menu: 'reports', title: 'Company', tabs: [{ id: 'reports', label: 'Reports' }, { id: 'policies', label: 'Policies', unlock: 'policies' }] },
  { menu: 'models', title: 'AI', tabs: [{ id: 'models', label: 'Models' }, { id: 'automation', label: 'Automation', unlock: 'automation' }] },
];
// Policies has no unlock of its own: the first policy, or standups, brings it.
const has = (unlocks, key) => (key === 'policies'
  ? Object.keys(unlocks).some((k) => k.startsWith('policy.') || k === 'standups')
  : unlocks[key] != null);
export function sectionsFor(id, s) {
  const group = SECTIONS.find((g) => g.tabs.some((t) => t.id === id));
  if (!group) return null;
  const tabs = group.tabs.filter((t) => !t.unlock || t.id === id || !s.unlocks || has(s.unlocks, t.unlock));
  return { title: group.title, tabs };
}
// The menu a panel is reached through: its own name when it is a menu itself.
export const menuFor = (id) => SECTIONS.find((g) => g.tabs.some((t) => t.id === id))?.menu ?? id;

// Team stamina, 0 to 100: what is left of each person's strain, over everyone who is in.
export function teamStamina(s) {
  const here = (s.staff ?? []).filter((p) => p.mood !== 'away');
  if (!here.length) return 0;
  return Math.round(here.reduce((a, p) => a + (100 - strainOf(p)), 0) / here.length);
}

export const idlePeople = (s) => s.staff.filter((p) => p.assignment?.type === 'idle' && p.mood !== 'away');

const VERB = { money: 'See money', refresh: 'Assign', team: 'Give work', warn: 'Look', path: 'Choose', migrate: 'Plan', 'tray.project': 'Choose', 'tray.outage': 'Send help', 'battery.low': 'Look', chat: 'Answer' };

// How long "Leave it" keeps a row, or a person, off the list.
export const LEAVE_WEEKS = 8;

// Questions in the company chat that still wait for a reply.
export const openPrompts = (s) => (s.chatPrompts ?? []).filter((p) => !p.resolved);

// Whether the awards bot also announces this award in the chat. Chat arrives apart from other events and
// later, so this goes by the award itself: the worst-outage trophy is the one with no line.
export const chatCarriesAward = (e) => !e.text.startsWith('Worst Outage:');

// How many more people maintenance needs:the shortfall in units of what one person on it covers now. With nobody
// on it, needsYou's own row says so.
export function upkeepShort(s) {
  const short = s.ops?.maintenanceShortfall ?? 0;
  const on = s.staff.filter((p) => p.assignment?.type === 'maintenance' && p.mood !== 'away').length;
  if (!(short > 0.05) || !on) return 0;
  return Math.max(1, Math.ceil((on * short) / Math.max(0.05, 1 - short)));
}

// The rows of "things need you", most urgent first. `left` maps what the player left to the week it comes
// back: a row's key, or `idle:<staffId>` for a person.
export function needRows(s, extra = [], left = new Map()) {
  const gone = (key) => left.get(key) > s.week;
  const out = [];
  if (s.outage) {
    const p = s.products.find((x) => x.id === s.outage.productId);
    out.push({ key: 'outage', tone: 'danger', title: `${p?.name ?? 'A product'} is down`, note: s.outage.unrecoverable ? 'Nobody can fix it' : 'Customers are waiting', verb: 'Send help', go: ['ops'] });
  }
  const more = upkeepShort(s);
  const upkeep = more ? [{ key: `upkeep:${more}`, icon: 'refresh', text: `Maintenance needs ${more} more`, go: ['staff'] }] : [];
  const prompts = openPrompts(s).map((p) => ({ key: `prompt:${p.id}`, icon: 'chat', text: `${chatAppName(s)} is waiting for your reply`, go: ['yak', p.id] }));
  for (const n of [...prompts, ...extra, ...needsYou(s), ...upkeep]) {
    if (s.outage && n.key === 'outage') continue;
    const idle = n.key === 'idle' ? idlePeople(s).filter((p) => !gone(`idle:${p.id}`)) : null;
    if (idle && !idle.length) continue;
    const one = idle?.length === 1 ? idle[0] : null;
    out.push({
      key: n.key, tone: n.urgent ? 'danger' : 'ask', verb: VERB[n.icon] ?? 'Look', go: n.go, quick: n.quick,
      title: one ? `${one.name} is idle` : idle ? `${idle.length} people are idle` : n.text, note: '', person: one,
      leave: idle ? idle.map((p) => `idle:${p.id}`) : [n.key],
    });
  }
  return out.filter((r) => r.tone === 'danger' || !gone(r.key));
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

const COLUMNS = ['cash', 'strain', 'brand', 'score'];
export function shortAmount(part) {
  if (part.amount == null) return '';
  const a = part.amount;
  // Nothing left to move: the meter is at its end.
  if (a === 0) return part.direction === 'down' || part.good === false ? 'already empty' : 'already full';
  if (part.unit === 'cash') return fmtMoney(a, { sign: true });
  if (part.unit === 'cashPerWeek') return `${fmtMoney(a, { sign: true })}/wk`;
  if (part.unit === 'pct') return `${a > 0 ? '+' : ''}${a}%`;
  return `${a > 0 ? '+' : ''}${a}`;
}

// One choice's parts as the card draws them: a cell for each column it moves, the other changes as words,
// whether any of it is unknown, and who pays.
// `here` holds the ids of people on staff: a part can name someone who is not in the office yet.
// Parts add up only when they land together: the same key, the same week and the same length, each with an
// amount. Company amounts simply add; people's are averaged over the team. Anything else keeps its own line.
function together(parts, team) {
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

export function choiceView(parts = [], here = null) {
  const cells = {};
  const moved = {};
  const notes = [];
  const who = new Set();
  // What each person would pay in stamina, and the sum of it over everyone who does.
  const each = new Map();
  let pooled = 0;
  let vague = false;
  // Stamina that lands now is counted person by person, so each can be shown their own share.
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
    notes.push([p.label, size, when].filter(Boolean).join(' '));
  }
  return { cells, moved, notes, vague, who: [...who], each, pooled };
}

// "You have now" and, with a choice previewed, what it would leave. A figure the choice does not move stays.
export function totals(s, view) {
  const now = { cash: s.cash, strain: teamStamina(s), brand: Math.round(s.brand ?? 0) };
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
