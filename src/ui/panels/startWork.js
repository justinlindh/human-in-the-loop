// "Who works on it": the one window every start of work on something that exists goes through. The crew comes
// picked, nothing starts or is spent until the button is pressed, and closing it changes nothing.
import { h, setText, toggleClass } from '../dom.js';
import { ROLES } from '../content.js';
import { RESEARCH } from '../../data/research.js';
import { periodCopy } from '../../data/period-content.js';
import { portrait } from '../widgets.js';
import { icon } from '../icons.js';
import { createSquadStrip, commitPlan } from '../squadPick.js';
import { suggestCrew, builds, shortWithout, SHORT } from '../crew.js';
import { addsLine, addsScale } from '../adds.js';
import { startPreview } from './startPreview.js';
import { B } from '../../sim/balance.js';
import { brokenTime, upkeepWear } from '../../sim/products.js';
import { liveProducts } from '../../sim/projects.js';
import { isAvailable, assignmentText, automatedProject } from './common.js';
import { leavesNoMaintenance, NO_MAINTENANCE_NOTE } from './bulkAssign.js';
import { agentsHere } from '../v2content.js';

const weeks = (n) => `about ${n} ${n === 1 ? 'week' : 'weeks'}`;

// What a row says somebody is doing now, which is what they would leave.
export function doingNow(state, p) {
  const { type } = p.assignment ?? { type: 'idle' };
  if (type === 'idle') return 'nothing to do';
  if (type === 'oversight') return `checking the ${agentsHere(state) ? 'agents' : 'work'}`;
  const text = assignmentText(state, p);
  return type === 'project' ? `on ${text}` : `on ${text[0].toLowerCase()}${text.slice(1)}`;
}

const FAST_WEAR = 10; // health lost over the work that counts as wearing out fast

// What that much missing maintenance does to the products by the time the work ships.
function wearWords(state, shortage, weeks) {
  const lost = weeks == null ? null : upkeepWear(state, shortage) * weeks;
  const line = B.needsYou.health;
  const [worst] = lost === null ? [] : liveProducts(state)
    .filter((p) => !p.boxed && p.health >= line && p.health - lost < line)
    .sort((a, b) => b.mrr - a.mrr);
  if (worst) return `If nobody takes over, ${worst.name} will be broken ${brokenTime(state, worst, Math.max(0, worst.health - lost)).often} by the time this ships.`;
  return `Your products wear out ${lost === null || lost >= FAST_WEAR ? 'fast' : 'a little'} meanwhile.`;
}

// What the window says about maintenance with these people ticked, or null. `weeks` is how long the work
// takes them, null where nothing would move it.
export function maintenanceNote(state, picked, weeks = null) {
  const none = leavesNoMaintenance(state, picked);
  const off = state.staff.filter((p) => picked.has(p.id) && p.assignment?.type === 'maintenance');
  if (!none && !off.length) return null;
  const after = shortWithout(state, [...picked]);
  const short = after > SHORT;
  let first = NO_MAINTENANCE_NOTE;
  if (!none) {
    const before = shortWithout(state, []);
    if (!short || after <= before) return null;
    const one = off.length === 1 ? off[0].name.split(' ')[0] : null;
    const covered = (s) => `${Math.round(100 * (1 - s))}%`;
    first = before > SHORT
      ? `Maintenance drops from ${covered(before)} to ${covered(after)} covered without ${one ?? 'them'}.`
      : `Maintenance is only ${covered(after)} covered until ${one ? `${one} is` : "they're"} back.`;
  }
  return short ? `${first} ${wearWords(state, after, weeks)}` : first;
}

// The window's title and its one line saying why.
export function startWords(state, action) {
  const product = state.products.find((p) => p.id === action.productId);
  if (action.kind === 'research') {
    const r = periodCopy(state, 'research', RESEARCH[action.researchId]);
    return { title: `Build ${r?.name ?? 'an internal tool'}`, why: r?.desc ?? '' };
  }
  if (action.kind === 'migration') {
    const due = (product?.migrationDueWeek ?? state.week) - state.week;
    return { title: `Migrate ${product?.name}`, why: due > 0 ? `The model it runs on retires in ${due} ${due === 1 ? 'week' : 'weeks'}.` : 'The model it runs on has retired, so it breaks more every week.' };
  }
  return { title: `Start ${product?.name} v${(product?.version ?? 1) + 1}`, why: `v${product?.version ?? 1} scored ${product?.score?.toFixed(1) ?? '?'}. A new version makes it fresh again and gets new reviews.` };
}

export function openStartWork(ctx, action, { onStarted = null, back = null } = {}) {
  const s0 = ctx.getState();
  // A start the game would refuse says why instead of opening.
  if (!startPreview(s0, action, [])) { ctx.act({ type: 'startProject', ...action }); return; }
  const suggested = suggestCrew(s0, action);
  const picked = new Set(suggested);
  const rank = (p) => (picked.has(p.id) ? 0 : !builds(p) ? 3 : p.assignment?.type === 'idle' ? 1 : 2);
  const pool = s0.staff.filter(isAvailable).sort((a, b) => rank(a) - rank(b));
  const automated = automatedProject(s0, action);
  const { title, why } = startWords(s0, action);

  const rows = new Map();
  const scale = addsScale(s0);
  const timeEl = h('b.swtime');
  const leaveEl = h('div.swleave');
  const goT = h('span');
  const maintNote = h('div.small.sumaint');
  const go = h('button.btn.go.big', { type: 'button', onclick: () => commit() }, icon('launch'), ' ', goT);
  let close = null;

  function refresh() {
    const s = ctx.getState();
    for (const [id, r] of rows) { toggleClass(r.row, 'on', picked.has(id)); r.row.setAttribute('aria-pressed', picked.has(id) ? 'true' : 'false'); setText(r.tag, strip.squadOf(id)?.name ?? ''); }
    const look = startPreview(s, action, [...picked]);
    const n = picked.size;
    const when = !look ? '' : look.weeks === null ? (n ? 'These people would not move it.' : 'Nobody would be building it yet.')
      : automated ? `Agents build it: ${weeks(look.weeks)}.` : `Takes ${weeks(look.weeks)}.`;
    setText(timeEl, when);
    leaveEl.replaceChildren(...(look?.leaving ?? []).map((text) => h('div.small.warn-t', { text })));
    const note = maintenanceNote(s, picked, look?.weeks);
    maintNote.hidden = !note;
    setText(maintNote, note ?? '');
    setText(goT, n ? `Start with ${n} ${n === 1 ? 'person' : 'people'}` : automated ? 'Start, agents build it' : 'Start, and add people later');
    strip.refresh();
  }
  const strip = createSquadStrip({ ctx, picked, pool, onChange: refresh });

  const list = h('div.picker.sulist', null, ...pool.map((p) => {
    const tag = h('span.sqtag');
    const row = h('button.pick', { type: 'button', dataset: { staff: p.id }, onclick: () => { if (picked.has(p.id)) picked.delete(p.id); else picked.add(p.id); refresh(); } },
      h('span.check', null, icon('check')), portrait(p, 30),
      h('span.pn', null, h('span.pnl', null, h('b', { text: p.name }), h('span.faint', { text: ` Lv${p.level}` })), h('span.small.faint', { text: doingNow(s0, p) }), addsLine(s0, p, { scale })),
      h('span.pr', { style: { background: ROLES[p.role]?.color } }), tag);
    rows.set(p.id, { row, tag });
    return row;
  }));

  function commit() {
    const plan = strip.plan();
    const res = ctx.act({ type: 'startProject', ...action });
    if (!res.ok) return;
    ctx.sfx('confirm');
    if (picked.size) commitPlan(ctx, plan, res.projectId, picked.size);
    close?.();
    onStarted?.(res.projectId);
  }

  const free = pool.some((p) => builds(p) && ['idle', ROLES[p.role]?.defaultAssignment].includes(p.assignment?.type));
  const body = h('div.col.staffup.startwork', null,
    h('div.swwhy', { text: why }),
    free ? null : h('div.sumaint', { text: 'Nobody is free right now. Pick somebody to move, or start and add people later.' }),
    strip.el, list,
    h('div.row.wrap.swfoot', null, h('div.swsum', null, timeEl, leaveEl), h('span.spacer'), go, maintNote));
  refresh();
  close = ctx.openModal({ title, iconName: action.kind === 'research' ? `research.${action.researchId}` : action.kind === 'migration' ? 'migrate' : 'update', body, back });
}
