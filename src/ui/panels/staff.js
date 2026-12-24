import { setTip } from '../tooltip.js';
import { skillName, seniorityName, timelineFrom } from '../growth.js';
import { meaningHelp } from '../meaningHelp.js';
import { h, setText, setWidth, fmtMoney, toggleClass } from '../dom.js';
import { B, MOOD_INFO, capacityOf, traitInfo, roleName } from '../content.js';
import { portrait, portraitLive, roleChip, seniorityChip, traitChips, liveView, tabs, confirmButton, sparkline, moodColor } from '../widgets.js';
import { assignmentOptions, doingText, mentorOf, menteeOf, mentoringText, isAvailable, countingSkill } from './common.js';
import { icon } from '../icons.js';
import { STATS, strengthChip } from '../stats.js';
import { hireView } from './hire.js';
import { squadsView, squadsUnlocked, squadOf, SQUAD_MAX } from './squads.js';
import { PATHS } from '../../data/paths.js';
import { TRAINING } from '../../data/training.js';
import { offerLines } from '../trainingCard.js';
import { eraAtLeast } from '../../sim/eras.js';
import { trainOffer, trainReason } from '../../sim/training.js';
import { careerPaths } from '../../sim/index.js';
import { picker, personOption } from '../picker.js';
import { createWire } from '../next/beads.js';
import { peopleList, groupsOf } from './peopleList.js';
import { compareView } from './compare.js';
import { personPage } from './personPage.js';
import { touchUI } from '../media.js';
import { recordStats, recordLine, recordLeaders, hasRecord } from '../record.js';
import { meaningShown, energyOf, isTired, strainOf, STRAIN_WARN, agentsHere } from '../v2content.js';

// Career path picker for a senior with pathPending.
// What grew since a card was last opened, as short phrases.
function sinceOf(u) {
  if (!u) return [];
  return [u.levels ? `+${u.levels} level${u.levels === 1 ? '' : 's'}` : null, u.promoted ? `promoted to ${seniorityName(u.promoted)}` : null,
    ...Object.entries(u.gains).filter(([, n]) => n > 0).map(([k, n]) => `${skillName(k)} +${Math.round(n)}`), ...u.traits.map((t) => `earned ${t}`)].filter(Boolean);
}

export function openPathPicker(ctx, staffId) {
  const p = ctx.getState().staff.find((x) => x.id === staffId);
  if (!p) return;
  const paths = careerPaths(ctx.getState(), p.role);
  let close = null;
  const body = h('div.pathpick', null,
    h('div.row', null, portrait(p, 56), h('div', null, h('b', { text: p.name }),
      h('div.small.muted', { text: `Senior ${roleName(p.role)}. Pick one path; it stays with them. At level 20 they become a Legend and the perk grows by a quarter.` }))),
    h('div.pathcards', null, ...paths.map((path) => h('button.pathcard', {
      onclick: () => { if (ctx.act({ type: 'choosePath', staffId: p.id, pathId: path.id }).ok) { ctx.sfx('confirm'); ctx.pathPicked?.(p.id, path.id); close?.(); } },
    }, h('b.pname', null, icon('path', { size: 14 }), ` ${path.name}`), h('span.small', { text: path.desc }), h('span.pick', { text: 'Choose' })))));
  close = ctx.openModal({ title: 'Choose a career path', iconName: 'path', body, cls: 'paths' });
}

// Training program picker; the workshop needs a skill focus.
export function openTraining(ctx, staffId) {
  const p = ctx.getState().staff.find((x) => x.id === staffId);
  if (!p) return;
  let focus = STATS.reduce((lo, st) => (p.skills[st.id] < p.skills[lo] ? st.id : lo), 'features');
  let close = null;
  // The person's own reason covers all three programs, so it is said once and turns every button off.
  const wait = trainReason(ctx.getState(), p.id);
  const cards = Object.values(TRAINING).map((t) => {
    // The sim says what this person can get; a workshop's answer follows the chosen skill.
    const gives = h('div.small');
    const fill = () => {
      const offer = trainOffer(ctx.getState(), p.id, t.id, t.skill ? focus : null);
      const lines = offer ? offerLines(offer) : [`+${t.xp} XP`, t.skill && `+${t.skill} to one skill`, t.meaning && `+${t.meaning} meaning`,
        t.brand && 'a little brand'].filter(Boolean);
      setText(gives, lines.join(' \u00b7 '));
    };
    fill();
    const focusSel = t.skill ? picker({
      key: `focus:${p.id}:${t.id}`, value: focus, title: 'Which skill the workshop trains',
      options: STATS.map((st) => ({ value: st.id, label: `Focus: ${st.skill}`, icon: st.icon, stat: String(Math.round(p.skills[st.id] ?? 0)) })),
      onChange: (v) => { focus = v; fill(); },
    }).el : null;
    const go = h('button.btn.small.blue', {
      onclick: () => {
        const res = ctx.act({ type: 'train', staffId: p.id, program: t.id, focus: t.skill ? focus : undefined });
        if (res.ok) { ctx.sfx('coin'); close?.(); }
      },
    }, `${t.awayWeeks ? 'Send' : 'Start'} · ${fmtMoney(t.cost)}`);
    const why = h('span.why.small');
    const reason = wait ? null : trainReason(ctx.getState(), p.id, t.id);
    if (wait || reason) go.disabled = true;
    if (reason) setText(why, reason);
    return h('div.card.trcard', null,
      h('div.row', null, icon(`train.${t.id}`), h('b', { text: t.name }), h('span.spacer'),
        h('span', { class: t.awayWeeks ? 'pill warn' : 'pill good', text: t.awayWeeks ? `Away ${t.awayWeeks}w` : 'Stays at their desk' })),
      h('div.small.muted', { text: t.desc }),
      gives,
      focusSel,
      h('div.row', null, why, h('span.spacer'), go));
  });
  const body = h('div', null,
    h('div.row', null, portrait(p, 44), h('b', { text: `Train ${p.name}` }), h('span.spacer'), h('span.small.muted', { text: `Lv ${p.level}` })),
    wait ? h('div.why.small.trwait', { text: wait }) : null,
    h('div.trcards', null, ...cards));
  close = ctx.openModal({ title: 'Training', iconName: 'training', body, cls: 'training' });
}

function pathBadge(p) {
  if (p.pathPending) return h('span.pill.pathpend.tiny', { title: 'Ready to choose a career path' }, icon('path', { size: 11 }), ' Pick path');
  if (!p.path) return null;
  return h('span.pill.pathb.tiny', { title: PATHS[p.path]?.desc ?? '' }, p.legend ? icon('legend', { size: 11 }) : null, `${p.legend ? ' Legend ' : ''}${PATHS[p.path]?.name ?? p.path}`);
}

const LEVEL_WHAT = 'Each level: more work done, and better at fixing outages.';
const SEN_ORDER ={ junior: 0, mid: 1, senior: 2 };
// The face says burnt out; the line says which cause it is and what it takes. With Energy to spare it is
// low meaning. Spent Energy comes back only with time away from work.
const burnoutWhy = (p) => (p.mood !== 'burnout' ? null
  : strainOf(p) < B.strainRecoveredBelow ? 'Burnt out: the work feels empty' : 'Burnt out: needs time off to recover');
const COLS = [
  { id: 'name', label: 'Name', key: (p) => p.name },
  { id: 'energy', label: 'Energy', key: (p) => energyOf(p) },
  { id: 'role', label: 'Role', key: (p) => p.role },
  { id: 'level', label: 'Level', key: (p) => SEN_ORDER[p.seniority] * 100 + p.level },
  { id: 'salary', label: 'Pay/wk', key: (p) => p.salary ?? 0 },
  { id: 'best', label: 'Best at', key: (p) => STATS.findIndex((x) => x.id === STATS.reduce((m, y) => ((p.skills?.[y.id] ?? 0) > (p.skills?.[m.id] ?? 0) ? y : m), STATS[0]).id) },
  { id: 'meaning', label: 'Meaning', key: (p) => p.meaning },
  { id: 'assignment', label: 'Doing', key: (p) => p.assignment.type },
  { id: 'traits', label: 'Traits', key: (p) => p.traits.length },
];

function assignSelect(ctx, s, p, highlight = false) {
  const opts = assignmentOptions(s, p);
  const groups = {};
  for (const o of opts) (groups[o.group] ??= []).push(o);
  const pk = picker({
    key: `assign:${p.id}`,
    className: 'assign',
    title: 'What they work on',
    value: `${p.assignment.type}:${p.assignment.targetId ?? ''}`,
    disabled: p.mood === 'away',
    options: Object.values(groups).flat().map((o) => (ctx.next ? { ...o, sub: countingSkill(p, o.type) } : o)),
    onChange: (v, o) => ctx.act({ type: 'assign', staffId: p.id, assignment: { type: o.type, targetId: o.targetId } }),
  });
  if (highlight) pk.el.classList.add('advhi');
  return pk.el;
}

// The landing hints an advisor option's target carries (assign, focus, note); null when it has none.
export function landingOf(a) {
  if (!a || !(a.assign || a.focus || a.note)) return null;
  return { assign: a.assign ?? null, focus: ['training', 'timeOff', 'mentor'].includes(a.focus) ? a.focus : null, menteeId: a.menteeId ?? null, note: typeof a.note === 'string' ? a.note : '' };
}

export function staffPanel(ctx, arg) {
  let tab = ['hire', 'squads'].includes(arg?.tab) ? arg.tab : 'team';
  let detailId = arg?.staffId ?? null;
  // An advisor's landing on a person: the assignment it suggests (applied only on Confirm), a control to
  // highlight and a one-line reason. Cleared when the player confirms, dismisses or leaves the person.
  let landing = landingOf(arg);
  let sinceFor = null, sinceList = [];
  let sort = { col: 'role', dir: 1 };

  // Squads unlocks later, so it goes last and Hire keeps its place.
  const t = tabs([{ id: 'team', icon: 'menu.staff', label: 'Team' }, { id: 'hire', icon: 'hire', label: 'Hire' }, { id: 'squads', icon: 'team', label: 'Squads' }], tab, (id) => { tab = id; detailId = null; landing = null; comparing = false; t.set(id); render(); });
  const host = h('div');

  const table = liveView(
    (s) => [sort.col, sort.dir, meaningShown(s), s.projects.map((j) => j.id).join(), s.policies?.sabbatical ? 1 : 0, (s.outage?.responderIds ?? []).join(),
      (s.squads ?? []).map((sq) => `${sq.name}:${sq.memberIds.join()}`).join(';'),
      s.staff.map((p) => `${p.id}${p.assignment.type}${p.assignment.targetId}${p.menteeId ?? ''}${p.mood}${p.seniority}${p.level}${p.path}${p.pathPending}${p.legend}${p.remote ? 'r' : ''}${p.salary}`).join()].join('|'),
    (s, bind) => renderTable(s, bind));
  const detail = liveView(
    (s) => { const p = s.staff.find((x) => x.id === detailId); return p ? [p.id, p.assignment.type, p.assignment.targetId, s.staff.map((x) => `${x.menteeId ?? ''}${x.mood}`).join(), p.mood, p.level, p.seniority, p.path, p.pathPending, p.legend, p.traits.join(), p.trainedWeek, landing ?`${landing.assign?.type}${landing.assign?.targetId}${landing.focus}` : '', s.projects.length, s.staff.length, s.policies?.sabbatical ? 1 : 0, s.week, Math.round(strainOf(p) / 5), ...(ctx.next ? [more, !!s.flags?.leaveBooked?.[p.id], trainReason(s, p.id)] : [])].join('|') : 'gone'; },
    (s, bind) => renderDetail(s, bind));
  if (ctx.next) detail.el.classList.add('nx-pp');
  const hire = hireView(ctx);
  if (arg?.tab === 'hire') hire.focus(arg.job, arg.desk, arg.candidateId);
  const squads = squadsView(ctx, { openCard: (id) => { tab = 'team'; detailId = id; t.set('team'); render(); } });
  let sqShown = null;
  // On the new screen the team is a list by what people do, with everyone's figures side by side behind Compare.
  let comparing = false;
  // Which of the person page's two extra sections is open.
  let more = null;
  // Set where the way in asked for the person's jobs.
  let wantsWork = false;
  const list = ctx.next ? peopleList(ctx, {
    openCard: (id, { work = false } = {}) => { detailId = id; wantsWork = work; if (work) sinceFor = null; render(); },
    compare: () => { comparing = true; render(); },
  }) : null;
  const compare = ctx.next ? compareView(ctx, {
    openCard: (id) => { detailId = id; render(); },
    back: () => { comparing = false; render(); },
    assign: (s, p) => assignSelect(ctx, s, p),
  }) : null;
  const team = () => (!list ? table : comparing ? compare : list);
  const current = () => (tab === 'hire' ? hire : tab === 'squads' ? squads : detailId ? detail : team());
  // Where the team list was left, for coming back to it.
  let listAt = 0;

  function render() {
    const v = current();
    const body = v.el !== host.firstChild ? host.closest('.panel-body') : null;
    if (body && host.firstChild === team().el) listAt = body.scrollTop;
    host.replaceChildren(v.el);
    // The new screen's person page takes the panel, with its own way back.
    if (ctx.next) t.el.hidden = v === detail || v === compare;
    v.update(ctx.getState(), true);
    // A new page starts at its top; the team list, where it was left.
    if (body) body.scrollTop = v === team() ? listAt : 0;
  }

  // The team as the table shows it.
  function tableOrder(s) {
    const col = COLS.find((c) => c.id === sort.col && (meaningShown(s) || c.id !== 'meaning')) ?? COLS.find((c) => c.id === 'role');
    return [...s.staff].sort((a, b) => {
      const ka = col.key(a), kb = col.key(b);
      return (ka < kb ? -1 : ka > kb ? 1 : 0) * sort.dir || a.name.localeCompare(b.name);
    });
  }

  // Previous and Next on a person's page follow the list the player came from.
  function step(by) {
    const s = ctx.getState();
    const order = !ctx.next ? tableOrder(s) : comparing ? compare.order(s) : groupsOf(s).flatMap((g) => g.people);
    const at = order.findIndex((x) => x.id === detailId);
    if (at < 0) return;
    detailId = order[(at + by + order.length) % order.length].id;
    sinceFor = null;
    landing = null;
    render();
  }

  function renderTable(s, bind) {
    const showM = meaningShown(s);
    const cols = COLS.filter((c) => showM || c.id !== 'meaning');
    const head = h('tr', null, ...cols.map((c) => {
      const th = h(`th.c-${c.id}`, { onclick: () => { sort = sort.col === c.id ? { col: c.id, dir: -sort.dir } : { col: c.id, dir: c.id === 'meaning' ? 1 : 1 }; table.update(ctx.getState(), true); } },
        c.label, sort.col === c.id ? h('span.sort', null, ' ', icon(sort.dir > 0 ? 'sort.up' : 'sort.down')) : null);
      toggleClass(th, 'on', sort.col === c.id);
      return th;
    }));
    const rows = tableOrder(s);
    const body = h('tbody');
    // Track record leaders, recomputed once a week rather than per row per frame.
    let leaders = new Map(), leadersWeek = null;
    bind((st) => { if (st.week !== leadersWeek) { leadersWeek = st.week; leaders = recordLeaders(st.staff); } });
    for (const p of rows) {
      const rec = h('div.recline');
      const top = h('span.pill.tiny.top');
      // Grew since you last opened their card (#549).
      const grew = h('span.pill.tiny.grew', { text: 'Grew', title: 'Gained a level, skill or trait since you last opened their card' });
      grew.style.display = ctx.growth?.hasUnseen(p.id) ? '' : 'none';
      let recWeek = null;
      const tired = h('span.tired', { title: 'Running low on energy' }, icon('battery.low', { size: 16 }));
      const eWire = createWire('stamina');
      const eVal = h('span.num');
      const mWire = showM ? createWire('stamina') : null;
      const mVal = h('span.num');
      const pay = h('span', { title: 'Weekly salary. It is part of the weekly payroll on the Cash card.' });
      const tr = h('tr', { onclick: () => { detailId = p.id; render(); }, title: 'Click for details' },
        h('td.nm', null, h('div.row', null, portrait(p, 30), h('div', null, h('b', { text: p.name }), p.founder ? h('span.pill.ink.tiny', { text: 'Founder' }) : null,
          s.outage?.responderIds?.includes(p.id) ? h('span.pill.tiny.bad', { title: 'Responding to the outage; back to their work at the all-clear' }, icon('tray.outage', { size: 11 }), ' Responding') : null,
          squadOf(s, p.id) ? h('span.pill.tiny.squadpill', { title: 'Squad' }, icon('team', { size: 11 }), ` ${squadOf(s, p.id).name}`) : null,
          p.remote ? h('span.pill.tiny.remote', { title: 'Working from home this week' }, icon('home', { size: 11 }), ' Home') : null,
          p.menteeId ? h('span.pill.tiny', null, icon('mentor', { size: 11 }), ` ${mentoringText(s, p)}`) : null, pathBadge(p), grew, top, rec))),
        h('td.ecol', { title: MOOD_INFO[p.mood]?.name }, h('div.row', { dataset: { label: 'Energy' } }, h('span.mico', null, icon(`mood.${p.mood}`, { size: 24 })), eWire.el, eVal, tired)),
        h('td.rcol', null, roleChip(p.role)),
        h('td.lcol', null, seniorityChip(p.seniority), h('span.num.lv', { text: ` Lv${p.level}` })),
        h('td.paycol.num', null, pay),
        h('td.bestcol', null, bestChip(p)),
        showM ? h('td.mcol', null, h('div.row', { dataset: { label: 'Meaning' } }, mWire.el, mVal)) : null,
        h('td.acol', null, assignSelect(ctx, s, p)),
        h('td.tr', null, ...traitChips(p.traits, s)));
      toggleClass(tr, 'sad', p.mood === 'burnout');
      body.append(tr);
      bind((st) => {
        const cur = st.staff.find((x) => x.id === p.id);
        if (!cur) return;
        setText(pay, fmtMoney(cur.salary ?? 0));
        const worn = isTired(cur);
        eWire.set(energyOf(cur), { jump: true });
        eWire.tint(worn ? 'var(--debt)' : '');
        setText(eVal, energyOf(cur));
        tired.style.display = worn ? '' : 'none';
        if (mWire) {
          mWire.set(cur.meaning, { jump: true });
          mWire.tint(moodColor(cur));
          setText(mVal, Math.round(cur.meaning));
        }
        if (st.week !== recWeek) {
          recWeek = st.week;
          const line = recordLine(cur, 2);
          setText(rec, line);
          rec.style.display = line ? '' : 'none';
          setTip(rec, ['Track record', ...recordStats(cur).map((x) => x.text)].join('\n'));
          const badge = leaders.get(cur.id);
          setText(top, badge ?? '');
          top.style.display = badge ? '' : 'none';
        }
      });
    }
    const cap = capacityOf(s);
    const sad = s.staff.filter((p) => p.mood === 'burnout' || p.mood === 'coasting').length;
    const juniors = s.staff.filter((p) => p.seniority === 'junior').length;
    const mentored = s.staff.filter((p) => p.seniority === 'junior' && mentorOf(s, p)).length;
    return [
      h('div.row.wrap.summaryline', null,
        h('span.pill', null, icon('team'), ` ${s.staff.length}/${cap} seats`),
        h('span.pill', { title: 'Everyone\'s salary added up, every week' }, icon('money'), ` ${fmtMoney(s.staff.reduce((n, p) => n + (p.salary ?? 0), 0))}/wk payroll`),
        h('span', { class: sad ? 'pill warn' : 'pill good' }, icon(sad ? 'mood.coasting' : 'mood.ok'), sad ? ` ${sad} unhappy` : ' Everyone is okay'),
        h('span', { class: juniors && mentored < juniors ? 'pill warn' : 'pill' }, icon('mentor'), ` ${mentored}/${juniors} juniors mentored`),
        h('span.spacer'),
        h('button.btn.small.primary.main', { onclick: () => { tab = 'hire'; t.set('hire'); render(); } }, icon('hire'), ' Hire people')),
      h(showM ? 'table.stafftable.hasm' : 'table.stafftable', null, h('thead', null, head), body),
    ];
  }

  const showMore = () => host.querySelector('.nx-pp-more')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });

  function renderDetail(s, bind) {
    const p = s.staff.find((x) => x.id === detailId);
    const back = h('button.btn.small', { onclick: () => { detailId = null; sinceFor = null; landing = null; render(); } }, icon('arrow.back'), ctx.next ? ' Back' : ' Back to team');
    if (!p) return [back, h('div.empty', { text: 'They are no longer with the company.' })];

    // What grew since the last look, then mark it seen; and the person's growth timeline.
    // Captured once per opening of this card, so a weekly re-render keeps showing it.
    if (sinceFor !== p.id) {
      sinceFor = p.id;
      sinceList = sinceOf(ctx.growth?.unseen(p.id));
      ctx.growth?.markSeen(p.id);
      // An advisor who points at a job or a control gets it in view.
      more = wantsWork || landing?.assign || landing?.focus ? 'work' : null;
      // Asked for the jobs: bring them into view once the page is on screen.
      if (wantsWork) requestAnimationFrame(() => requestAnimationFrame(showMore));
      wantsWork = false;
    }
    const since = sinceList;
    const tl = timelineFrom(p, ctx.growth?.timeline(p.id) ?? []);
    const growthBox = h('div.section.growth', null, h('h3', null, 'Growth'),
      since.length ? h('div.gsince', null, h('b', { text: 'Since you last looked: ' }), since.join(', ')) : null,
      h('ul.gtl', null, ...tl.map((x) => h(`li.${x.kind}`, null, h('span.w.num', { text: `W${x.week}` }), ` ${x.text}`)),
        h('li.joined', null, h('span.w.num', { text: `W${p.hiredWeek ?? 0}` }), p.founder ? ' Founded the company' : ' Joined')));

    // Track record: the role's top three stats large, the rest listed below (tap-reachable here).
    const recMain = h('div.recmain');
    const recMore = h('div.recmore.small.muted');
    const recBox = h('div.section.record', null, h('h3', null, icon('award'), ' Track record'), recMain, recMore);
    let recKey = null;
    bind((st) => {
      const c = st.staff.find((x) => x.id === p.id);
      if (!c) return;
      const all = recordStats(c);
      const key = all.map((x) => `${x.key}${Math.round(x.value)}`).join();
      if (key === recKey) return;
      recKey = key;
      recBox.style.display = hasRecord(c) ? '' : 'none';
      recMain.replaceChildren(...(all.length ? all.slice(0, 3).map((x) => h('div.recstat', null, h('b.num', { text: x.text.split(' ')[0] }), h('span.small', { text: ` ${x.text.split(' ').slice(1).join(' ')}` })))
        : [h('span.faint.small', { text: 'Nothing on the board yet.' })]));
      setText(recMore, all.slice(3).map((x) => x.text).join(' · '));
      recMore.style.display = all.length > 3 ? '' : 'none';
    });
    const xpFill = h('i', { style: { background: '#ffb020' } });
    const xpText = h('span.num.small');
    const need = (B.xpPerLevel ?? 60) * p.level;
    bind((st) => { const c = st.staff.find((x) => x.id === p.id); if (!c) return; setWidth(xpFill, c.xp / need); setText(xpText, `${Math.floor(c.xp)}/${need} xp`); });

    const statBar = (label, get, color, max = 100, fmt = (v) => Math.round(v), sub = null) => {
      const wire = createWire('know');
      // A colour may follow the value, for a meter whose hue carries its state.
      const hue = typeof color === 'function' ? color : () => color;
      const v = h('b.num');
      bind((st) => { const c = st.staff.find((x) => x.id === p.id); if (!c) return; wire.tint(hue(c)); wire.set((get(c) / max) * 100, { jump: (ctx.controls?.getSpeed?.() ?? 1) >= 4 }); setText(v, fmt(get(c))); });
      return h('div.dstat', null, h('span', null, label, sub ? h('span.dsub', { text: sub }) : null), wire.el, v);
    };

    const log = ctx.meaningLog?.get(p.id) ?? [];
    const spark = log.length >= 2 ? sparkline(log, { color: moodColor(p) }) : h('span.faint.small', { text: 'Collecting weekly data...' });

    // Actions
    const acts = h('div.grid.actions');
    const away = !isAvailable(p);
    const assign = (type, targetId = null) => ctx.act({ type: 'assign', staffId: p.id, assignment: { type, targetId } });
    // Leave given during a workshop starts the week after it lands; until then they still count as at work.
    const booked = !!s.flags?.leaveBooked?.[p.id];
    const first = (x) => x.name.split(' ')[0];
    const setMentee = (staffId, menteeId) => ctx.act({ type: 'setMentee', staffId, menteeId });
    const stopButton = (mentorId) => h('button.btn.small.mstop', { type: 'button', onclick: () => setMentee(mentorId, null) }, 'Stop mentoring');
    let mentorAct = null;
    if (p.seniority === 'junior') {
      const m = mentorOf(s, p);
      const mentors = s.staff.filter((x) => x.seniority !== 'junior' && isAvailable(x) && x.id !== p.id);
      // A junior has one mentor, so changing stops the old one first and puts them back if the new one is refused.
      const pick = (id) => {
        if (m) setMentee(m.id, null);
        const had = s.staff.find((x) => x.id === id)?.menteeId ?? null;
        if (!setMentee(id, p.id).ok && m) { setMentee(m.id, p.id); if (had) setMentee(id, had); }
      };
      const sel = picker({
        key: `mentor:${p.id}`, placeholder: m ? `Mentor: ${m.name}` : 'Pick a mentor...', keepValue: false, title: 'Who mentors them',
        options: mentors.filter((x) => x !== m).map((x) => {
          const other = menteeOf(s, x);
          return personOption(x, { sub: `${x.seniority[0].toUpperCase()}${x.seniority.slice(1)} ${roleName(x.role).toLowerCase()}`, busy: other ? `Mentoring ${first(other)}` : null });
        }),
        onChange: pick,
      }).el;
      const mentorHint = eraAtLeast(s, 'chatgbt')
        ? m ? 'Learning fast, and less bothered by automation.' : 'Without a mentor, juniors grow slowly while automation eats their practice work.'
        : m ? 'Learning fast with someone to ask for help.' : 'Without a mentor, juniors have fewer chances to learn from experienced colleagues.';
      mentorAct = h('div.act.mentoract', null, h('b', null, icon('mentor'), ' Mentor'), h('span.small.muted', { text: mentorHint }), sel, m ? stopButton(m.id) : null);
    } else {
      const junior = menteeOf(s, p);
      const juniors = s.staff.filter((x) => x.seniority === 'junior');
      const sel = picker({
        placeholder: junior ? `Mentoring ${junior.name}` : juniors.length ? 'Mentor a junior...' : 'No juniors to mentor',
        key: `mentee:${p.id}`, keepValue: false, disabled: away || !juniors.length, title: 'Mentor a junior',
        options: juniors.filter((x) => x !== junior).map((x) => personOption(x, { busy: mentorOf(s, x) ? `Has ${first(mentorOf(s, x))}` : null, free: !mentorOf(s, x) })),
        onChange: (id) => setMentee(p.id, id),
      }).el;
      mentorAct = h('div.act.mentoract', null, h('b', null, icon('mentor'), ' Mentor a junior'),
        h('span.small.muted', { text: 'Beside their own job. Grows the next generation and restores meaning.' }), sel, junior ? stopButton(p.id) : null);
    }
    acts.append(mentorAct);
    if (p.seniority === 'senior') {
      acts.append(h('div.act', null, h('b', null, icon('hardProblem'), ' Hard problem'), h('span.small.muted', { text: 'Something gnarly only a human can crack. Ideas and meaning.' }),
        h('button.btn.small', { disabled: away || p.assignment.type === 'hardProblem', onclick: () => assign('hardProblem') }, p.assignment.type === 'hardProblem' ? 'On it' : 'Assign')));
    }
    acts.append(h('div.act', null, h('b', null, icon('oversight'), agentsHere(s) ? ' Checking the agents' : ' Checking the work'), h('span.small.muted', { text: agentsHere(s) ? 'Watches the agents. Catching incidents feels great.' : "Reviews the team's work. Catching problems early feels great." }),
      h('button.btn.small', { disabled: away || p.assignment.type === 'oversight', onclick: () => assign('oversight') }, p.assignment.type === 'oversight' ? 'On duty' : 'Assign')));
    acts.append(h('div.act', null, h('b', null, icon('sabbatical'), ' Sabbatical'), h('span.small.muted', { text: s.policies?.sabbatical ? `${B.sabbaticalWeeks ?? 4} weeks off. Comes back refreshed.` : 'Needs the Sabbatical Program policy.' }),
      h('button.btn.small', { disabled: away || booked, onclick: () => assign('sabbatical') }, away ? 'Away' : booked ? 'Leave booked' : 'Send')));
    const trainWait = away ? null : trainReason(s, p.id);
    acts.append(h('div.act', null, h('b', null, icon('training'), ' Training'), h('span.small.muted', { text: trainWait ?? 'Workshop, conference, or course. XP, skills and meaning.' }),
      h('button.btn.small.blue', { disabled: away, onclick: () => openTraining(ctx, p.id) }, 'Pick a program')));
    const fire = p.founder
      ? h('button.btn.small.danger', { disabled: true, title: 'Founders cannot be fired' }, 'Founder')
      // The new page has no card around it to say what goes, so the first press says it.
      : confirmButton('Let go', ctx.next ? 'Their know-how goes too. Again?' : 'Really? Click again', 'small.danger',() => { if (ctx.act({ type: 'fire', staffId: p.id }).ok) { detailId = null; render(); } });
    // The new page keeps this one in its foot.
    if (!ctx.next) acts.append(h('div.act', null, h('b', null, icon('letgo'), ' Let go'), h('span.small.muted', { text: 'Their knowledge walks out the door with them.' }), fire));

    // Advice to train someone who can't go is not shown.
    const hint = landing?.focus === 'training' && trainReason(s, p.id) ? null : landing;
    if (hint?.focus === 'training') acts.querySelector('.act .btn.blue')?.classList.add('advhi');
    // An advisor's mentoring suggestion names the junior, and waits for Confirm like a job.
    const pupil = hint?.focus === 'mentor' ? s.staff.find((x) => x.id === hint.menteeId && p.menteeId !== x.id) ?? null : null;
    if (hint?.focus === 'mentor') mentorAct.classList.add('advhi');
    const suggested = pupil ? { label: `Mentor ${pupil.name}`, action: { type: 'setMentee', staffId: p.id, menteeId: pupil.id } } : landing?.assign ? assignmentOptions(s, p).find((o) => o.type === landing.assign.type && (o.targetId ?? null) === (landing.assign.targetId ?? null)) : null;
    const landingCard = hint && (suggested || hint.note || hint.focus) ? h('div.card.landing', null,
      icon('idea', { size: 20 }),
      h('div', { style: { flex: 1, minWidth: 0 } },
        suggested ? h("b", { text: `Suggested for ${p.name.split(" ")[0]}: ${suggested.label}` }) : h('b', { text: hint.focus === 'training' ? 'Suggested: training' : hint.focus === 'timeOff' ? 'Suggested: time off' : hint.focus === 'mentor' ? 'Suggested: mentoring' : 'Advisor' }),
        hint.note ? h('div.small', { text: hint.note }) : null,
        suggested ? h('div.small.muted', { text: 'Nothing changes until you confirm.' }) : null),
      suggested ? h('div.row.wrap', null,
        h('button.btn.small.go', { onclick: () => { if (ctx.act(suggested.action ?? { type: 'assign', staffId: p.id, assignment: { type: suggested.type, targetId: suggested.targetId } }).ok) { ctx.sfx('confirm'); landing = null; render(); } } }, 'Confirm'),
        h('button.btn.small', { onclick: () => { landing = null; render(); } }, 'Not now')) : null) : null;

    const mood = MOOD_INFO[p.mood] ?? MOOD_INFO.ok;
    const showM = meaningShown(s);
    // Running on empty for a while: say so, with the two levers that help right now.
    const strain = strainOf(p);
    const onProject = p.assignment.type === 'project';
    const emptyCard = !ctx.next && !away && strain >= STRAIN_WARN ? h('div.card.emptywarn', null,
      icon('battery.low', { size: 22 }),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('b', { text: `Running on empty (Energy ${energyOf(p)})` }),
        h('div.small', { text: p.mood === 'burnout'
          ? 'Still at work with nothing left. Time off is what brings them back.'
          : 'Too much load for too long. Keep this up and burnout comes next, then a resignation letter.' })),
      h('div.row.wrap', null,
        h('button.btn.small', { disabled: p.assignment.type === 'idle', title: onProject ? 'Take them off their project for now' : '', onclick: () => { if (assign('idle').ok) ctx.sfx('click'); } }, 'Lighter load'),
        h('button.btn.small.go', { disabled: away || booked, title: 'Two weeks away. Energy comes back fast.', onclick: () => { if (ctx.act({ type: 'timeOff', staffId: p.id }).ok) ctx.sfx('confirm'); } }, booked ? 'Leave booked' : 'Time off'))) : null;
    // Time off is offered on the running-on-empty card, and here for a burnt-out person or when an advisor points at it.
    const hiTime = landing?.focus === 'timeOff' ? '.advhi' : '';
    if (!emptyCard && (ctx.next || p.mood === 'burnout' || landing?.focus === 'timeOff')) {
      acts.append(h('div.act', null, h('b', null, icon('sabbatical'), ' Time off'), h('span.small.muted', { text: 'Two weeks away. Energy comes back fast.' }),
        h(`button.btn.small.go${hiTime}`, { disabled: away || booked, onclick: () => { if (ctx.act({ type: 'timeOff', staffId: p.id }).ok) ctx.sfx('confirm'); } }, away ? 'Away' : booked ? 'Leave booked' : 'Send')));
    }
    if (landing?.focus === 'timeOff') emptyCard?.querySelector('.btn.go')?.classList.add('advhi');
    if (landing?.focus && landing.note) (acts.querySelector('.advhi') ?? emptyCard?.querySelector('.advhi'))?.before(h('div.small.advnote', { text: landing.note }));
    const why = h('div.small.moodwhy');
    bind((st) => { const c = st.staff.find((x) => x.id === p.id); const text = c && burnoutWhy(c); setText(why, text ?? ''); why.style.display = text ? '' : 'none'; });
    const pager = s.staff.length < 2 ? null : h('div.pager', null,
      h('button.btn.small.pnav', { type: 'button', title: 'Previous person (left arrow)', onclick: () => step(-1) }, icon('arrow.back'), ' Previous'),
      h('button.btn.small.pnav', { type: 'button', title: 'Next person (right arrow)', onclick: () => step(1) }, 'Next ', icon('caret.right')));
    if (ctx.next) {
      return personPage(ctx, s, p, bind, {
        pager, back, landing: landingCard, acts, assign: assignSelect(ctx, s, p, !!landing?.assign), leave: fire,
        path: p.pathPending ? h('button.btn.primary', { onclick: () => openPathPicker(ctx, p.id) }, icon('path'), ' Choose a career path') : null,
        growth: [
          h('div.row', null, h('b.num', { text: `Lv ${p.level}` }), h('div.bar', { style: { flex: 1 } }, xpFill), xpText),
          h('div.small.muted', { text: `Hired week ${p.hiredWeek}` }),
          p.path ? h('div.pathinfo', null, h('b', null, p.legend ? icon('legend') : icon('path'), ` ${p.legend ? 'Legend ' : ''}${PATHS[p.path]?.name ?? p.path}`),
            h('div.small.muted', { text: PATHS[p.path]?.desc ?? '' })) : null,
          h('div.section', null, h('h3', null, 'Condition'),
            h('div.moodbadge', { style: { background: mood.color } }, icon(`mood.${p.mood}`), ` ${mood.name}`),
            showM ? statBar('Meaning', (c) => c.meaning, moodColor(p)) : null,
            showM ? h('div.small.muted.meaningwhy', { text: meaningHelp(s, p) }) : null),
          showM ? h('div.section', null, h('h3', null, 'Meaning lately'), spark) : null,
          p.traits.length ? h('div.section', null, h('h3', null, 'Traits'), ...p.traits.map((id) => { const ti = traitInfo(id, s); return h('div.traitrow', null, h('span.pill.trait', { text: ti.name }), h('span.small.muted', { text: ti.desc })); })) : null,
          recBox,
          growthBox,
        ].filter(Boolean),
        wantsHelp: landing?.focus === 'timeOff',
        open: more,
        toggle: (which) => {
          more = more === which ? null : which;
          detail.update(ctx.getState(), true);
          // What opens is below the fold, so bring it up.
          if (more) showMore();
        },
        done: () => detail.update(ctx.getState(), true),
      });
    }
    return [
      h('div.row.wrap.detailbar', null, back, h('span.spacer'), pager),
      h('div.faint.small.detailtip', { text: `Tip: ${touchUI() ? 'tap' : 'click'} people in the office to open this.` }),
      landingCard,
      emptyCard,
      h('div.detail', null,
        h('div.dleft', null,
          h('div.bigportrait', null, portraitLive(p, 112)),
          h('h2.dname', { text: p.name }),
          h('div.row.wrap', null, roleChip(p.role), seniorityChip(p.seniority), p.founder ? h('span.pill.ink', { text: 'Founder' }) : null),
          h('div.row', null, h('b.num', { text: `Lv ${p.level}` }), h('div.bar', { style: { flex: 1 } }, xpFill), xpText),
          h('div.small.muted.levelwhat', { text: LEVEL_WHAT }),
          h('div.small.muted', { text: `Salary ${fmtMoney(p.salary)}/wk · hired week ${p.hiredWeek}` }),
          recBox,
          h('div.moodbadge', { style: { background: mood.color } }, icon(`mood.${p.mood}`), ` ${mood.name}`),
          why,
          // The job picker comes before the longer matter: on a phone what follows it is off the screen.
          h('div.small', null, h('b', { text: 'Doing: ' }), doingText(s, p)),
          mentoringText(s, p) ? h('div.small.mentoring', { text: mentoringText(s, p) }) : null,
          assignSelect(ctx, s, p, !!landing?.assign),
          p.pathPending ? h('button.btn.primary', { onclick: () => openPathPicker(ctx, p.id) }, icon('path'), ' Choose a career path')
            : p.path ? h('div.pathinfo', null, h('b', null, p.legend ? icon('legend') : icon('path'), ` ${p.legend ? 'Legend ' : ''}${PATHS[p.path]?.name ?? p.path}`),
              h('div.small.muted', { text: PATHS[p.path]?.desc ?? '' })) : null,
          ctx.firstPerson?.available() ? h('button.btn.small.seeas', { type: 'button', title: 'Look through their eyes', onclick: () => ctx.firstPerson.seeAs(p.id, p.name.split(' ')[0]) }, 'See as ', p.name.split(' ')[0]) : null),
        h('div.dmid', null,
          h('div.section', null, h('h3', null, 'Condition'),
            statBar('Energy', energyOf, (c) => (isTired(c) ? 'var(--debt)' : 'var(--stamina)')),
            showM ? statBar('Meaning', (c) => c.meaning, moodColor(p)) : null),
          h('div.section', null, h('h3', null, 'Skills', h('span.aside', null, strengthChip(p))),
            ...STATS.map((st) => statBar(h('span.skname', null, icon(st.icon, { size: 14 }), ` ${st.skill}`), (c) => c.skills[st.id], st.color, 100, (v) => Math.round(v), `drives ${st.product}`))),
          showM ? h('div.section', null, h('h3', null, 'Meaning lately'), spark) : null),
        h('div.dright', null,
          h('div.section', null, h('h3', null, 'Traits'),
            p.traits.length ? h('div.grid', null, ...p.traits.map((id) => { const ti = traitInfo(id, s); return h('div.traitrow', null, h('span.pill.trait', { text: ti.name }), h('span.small.muted', { text: ti.desc })); }))
              : h('span.faint.small', { text: 'No notable traits.' })),
          growthBox,
          h('div.section', null, h('h3', null, 'Actions'), acts))),
    ];
  }

  render();
  if (tab === 'squads') squads.focus(arg?.squadId);
  // Brings the control an advisor pointed at into view (Time off sits at the bottom of Actions).
  const showFocus = () => { if (landing?.focus) requestAnimationFrame(() => requestAnimationFrame(() => host.querySelector('.advhi')?.scrollIntoView({ block: 'center', behavior: 'smooth' }))); };
  showFocus();
  if (arg?.pickPath && arg.staffId) setTimeout(() => openPathPicker(ctx, arg.staffId), 0);
  return {
    el: host,
    tabs: t.el,
    // Left and right walk the team while a person's page is open.
    onKey(e) {
      if (tab !== 'team' || !detailId || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return false;
      step(e.key === 'ArrowLeft' ? -1 : 1);
      return true;
    },
    update(s) {
      t.setLabel('team', `Team (${s.staff.length})`);
      t.setLabel('hire', `Hire (${s.candidates.length})`);
      const sqOn = squadsUnlocked(s);
      if (sqOn !== sqShown) { sqShown = sqOn; t.setHidden('squads', !sqOn); }
      t.setLabel('squads', `Squads (${s.squads?.length ?? 0} of ${SQUAD_MAX})`);
      if (tab === 'squads' && !sqOn) { tab = 'team'; t.set('team'); render(); }
      current().update(s);
    },
    show(a) {
      if (a?.tab === 'squads') { if (tab !== 'squads') { tab = 'squads'; detailId = null; t.set('squads'); render(); } squads.focus(a.squadId); }
      else if (a?.tab === 'hire') { hire.focus(a.job, a.desk, a.candidateId); tab = 'hire'; detailId = null; landing = null; t.set('hire'); render(); }
      else if (a?.staffId) { tab = 'team'; detailId = a.staffId; landing = landingOf(a); t.set('team'); render(); showFocus(); }
      else if (a?.tab === 'team') { tab = 'team'; detailId = null; landing = null; t.set('team'); render(); }
    },
  };
}


// Dense lists show only the person's best skill: icon and name, no number.
function bestChip(p) {
  const b = STATS.reduce((best, x) => ((p.skills?.[x.id] ?? 0) > (p.skills?.[best.id] ?? 0) ? x : best), STATS[0]);
  return h('span.bestskill', { title: `Best skill: ${b.skill} ${p.skills?.[b.id] ?? 0} (drives ${b.product})` }, icon(b.icon, { size: 14 }), ` ${b.skill}`);
}
