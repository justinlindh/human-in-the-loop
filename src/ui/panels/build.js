import { h, setText, setWidth, setClass, fmtMoney, fmtNum, toggleClass } from '../dom.js';
import { CATEGORIES, ANGLES, MODELS, B, CATEGORY, ROLES, MODEL } from '../content.js';
import { portrait, liveView, tabs, confirmButton, moodFace } from '../widgets.js';
import { faceOf } from './peopleList.js';
import { icon } from '../icons.js';
import { researchView } from './research.js';
import { agentsHere } from '../v2content.js';
import { looked, unlooked } from '../hud/unlockNote.js';
import { lockLine } from '../hud/model.js';
import { lockedKey } from '../locked.js';
import { STATS } from '../stats.js';
import { picker, personOption } from '../picker.js';
import { openStaffUp, staffUpPool, leavesNoMaintenance, NO_MAINTENANCE_NOTE } from './bulkAssign.js';
import { createSquadStrip, commitPlan } from '../squadPick.js';
import { openAddPeople } from './addPeople.js';
import { pictureView } from './newPictures.js';
import { fillInProduct } from '../../sim/fill-in.js';
import { audienceFit, audienceCampaign } from '../../sim/audience.js';
import { audienceOn, fitProgress, canPromote } from '../audience.js';
import { priceOf } from '../price.js';
import { brokenTime } from '../../sim/products.js';
import { WEB2_COPY } from '../../data/early-eras.js';
import { y2kProjectOpen, y2kSeason } from '../../sim/y2k.js';
import { Y2K_PROJECT } from '../../data/y2k.js';
import { hasInventory } from './inventory.js';
import { liveOnes, productList } from './yourProducts.js';
import { projectLabel, KIND_LABEL, isAvailable, assignmentText, doingText, suggestName, automatedProject, NAME_MAX } from './common.js';
import { testWork, testWait } from '../firstTest.js';
import { releaseCrews } from '../releaseCrew.js';
import { automationCap } from '../../sim/automation.js';
import { isUnlocked } from '../../sim/unlocks.js';

const NOBODY = 'Pick at least one person';

// Product stats as the player sees them (New ideas are stored as novelty).
export const STAT_INFO = STATS.map((s) => ({ id: s.id, name: s.product, color: s.color, icon: s.icon }));

// A company's half-made product, kept while the player is away turning on what would build it.
const drafts = new WeakMap();

export function buildPanel(ctx, arg) {
  let tab = arg?.tab ?? (arg?.projectId || arg?.productId ? 'projects' : 'new');
  const form = { name: suggestName(null, ctx.getState().era.id, ctx.getState().seed), category: null, angle: null, model: 'chatgbt', size: 'small', team: null, audience: null };
  let getPlan = null; // the team picker's plan for confirming: squads to post and people to assign
  // A starter preset: fields plus the founders as the team.
  const preset = arg?.preset ?? null;
  if (preset) {
    const s0 = ctx.getState();
    if (s0.market.unlockedCategories.includes(preset.category)) form.category = preset.category;
    if (s0.market.unlockedAngles.includes(preset.angle)) form.angle = preset.angle;
    form.model = preset.model ?? form.model;
    form.size = preset.size ?? form.size;
    form.name = suggestName(form.category, ctx.getState().era.id, ctx.getState().seed);
    form.team = new Set(s0.staff.filter((p) => p.founder && isAvailable(p)).map((p) => p.id));
    // The starter product comes with its audience picked, as when the form fills itself in.
    const fill = fillInProduct(s0);
    if (fill.category === form.category && fill.angle === form.angle) form.audience = fill.audience ?? null;
  }

  // The first tab lists the products once there is one; the form is a press from there.
  const hasProducts = () => liveOnes(ctx.getState()).length > 0;
  let asked = !!preset || arg?.view === 'new' || !hasProducts();
  // Opened for a crew (the launch card, the needs list), the form has them picked.
  if (arg?.team?.length) form.team = new Set(arg.team);
  const listing = () => !asked && hasProducts();
  const t = tabs([{ id: 'new', icon: 'new', label: 'New Product' }, { id: 'projects', icon: 'project', label: 'Projects' }, { id: 'research', icon: 'research', label: 'Internal tools' }], tab, (id) => { tab = id; asked = !hasProducts(); t.set(id); render(); });
  // Internal tools is marked on its tab until it has been looked at.
  const toolsMark = unlooked(ctx.getState(), 'research') ? h('span.section-new', { title: 'New' }) : null;
  if (toolsMark) {
    t.el.lastElementChild.style.position = 'relative';
    t.el.lastElementChild.append(toolsMark);
  }
  const lookAtTools = () => {
    if (tab !== 'research' || !unlooked(ctx.getState(), 'research')) return;
    ctx.act(looked('research'));
    toolsMark?.remove();
  };
  // Until Internal tools opens, its tab is a locked one.
  const toolsLine = lockLine(ctx.getState(), 'research');
  const toolsKey = toolsLine ? lockedKey('tab', 'Internal tools', toolsLine) : null;
  if (toolsKey) {
    t.setHidden('research', true);
    t.el.append(toolsKey.btn);
    if (tab === 'research') { tab = 'new'; t.set(tab); }
  }
  let focusProject = arg?.projectId ?? null;
  const host = h('div');
  const inventoryLink = h('button.btn.inventory-link', { onclick: () => ctx.open('reports', { tab: 'inventory' }) }, 'Inventory and box sales: open Reports');

  const newView = liveView(
    (s) => [form.category, form.angle, form.model, form.size, form.audience, s.products.map((p) => `${p.id}${p.killed}`).join(), s.market.unlockedCategories.join(), s.market.unlockedAngles.join(),
      Object.values(s.models).map((m) => `${m.available}${m.deprecated}${m.capability}`).join(), s.officeStage, s.era?.id,
      priceOf(s, CATEGORIES[0].id).text,
      s.staff.map((p) => `${p.id}${faceOf(p)}${p.assignment.type}${p.assignment.targetId}`).join(), s.outage?.responderIds?.join()].join('|'),
    (s, bind) => renderNew(s, bind));

  const projView = liveView(
    (s) => [y2kSeason(s), s.flags.y2k?.contracts, s.projects.map((j) => `${j.id}${j.userTest?.fixed ?? ''}`).join(), (s.squads ?? []).map((q) => `${q.name}${q.posting.type}${q.posting.targetId}`).join(), s.staff.map((p) => `${p.id}${p.assignment.type}${p.assignment.targetId}${faceOf(p)}`).join(),
      s.products.map((p) => `${p.id}${p.killed}${p.migrationDueWeek}${p.version}${p.score}`).join(), s.unlocks?.marketing].join('|'),
    (s, bind) => renderProjects(s, bind));

  // Starting research jumps to its project card so the player can add a team.
  const resView = researchView(ctx, { onStarted: (projectId) => { focusProject = projectId; tab = 'projects'; t.set(tab); render(); } });
  const listView = liveView(
    (s) => liveOnes(s).map((p) => `${p.id}${p.name}${p.version}${p.score}`).join(),
    (s, bind) => productList(ctx, s, bind, () => { asked = true; render(); }));
  const viewFor = () => (tab === 'new' ? (listing() ? listView : newView) : tab === 'research' ? resView : projView);
  const back = h('button.btn.small.yp-back', { type: 'button', onclick: () => { asked = false; render(); } }, '‹ Your products');
  // The tab is named for what it shows: the list, or the form once that is open over it.
  const firstTab = () => t.setLabel('new', !hasProducts() || (tab === 'new' && asked) ? 'New Product' : 'Your products');

  // The form keeps its room for the pictures, so the inventory key waits on the Projects tab.
  function inventoryHidden(s) { return !hasInventory(s) || (tab === 'new' && !listing()); }

  let shownView = null;
  function render() {
    firstTab();
    lookAtTools();
    const view = viewFor();
    inventoryLink.hidden = inventoryHidden(ctx.getState());
    back.hidden = !(tab === 'new' && view === newView && hasProducts());
    // The list leads with the money; the way to the inventory follows it.
    host.replaceChildren(...(toolsKey ? [toolsKey.note] : []), ...(view === listView ? [view.el, inventoryLink] : [back, inventoryLink, view.el]));
    viewFor().update(ctx.getState(), true);
    // The form opens at its first choice, however far down the list its button was.
    const body = view === newView && view !== shownView ? host.closest('.panel-body') : null;
    if (body) body.scrollTop = 0;
    shownView = view;
    if (tab === 'projects' && focusProject) {
      const card = host.querySelector(`[data-project="${focusProject}"]`);
      if (card) { card.classList.add('focus'); card.scrollIntoView({ block: 'nearest' }); card.querySelector('.addsel')?.focus(); }
      focusProject = null;
    }
  }

  function refreshNew() { newView.update(ctx.getState(), true); }

  function renderNew(s, bind) {
    const draft = preset ? null : drafts.get(s);
    if (draft) {
      drafts.delete(s);
      Object.assign(form, draft, { team: new Set(arg?.team ?? []) });
    }
    // Within its few weeks, the crew of the newest release is who the form starts with.
    if (!form.team) {
      const crew = releaseCrews(s).find((c) => c.fresh);
      if (crew) form.team = new Set(crew.free.map((p) => p.id));
    }
    if (!form.team) {
      // Builders who are free, plus the founders; with nobody like that, whoever is idle.
      const free = (p) => isAvailable(p) && (p.assignment.type === 'idle' || (p.founder && p.assignment.type !== 'project'));
      const builders = s.staff.filter((p) => free(p) && (p.role === 'engineer' || p.role === 'designer' || p.founder));
      form.team = new Set((builders.length ? builders : s.staff.filter((p) => isAvailable(p) && p.assignment.type === 'idle')).map((p) => p.id));
    }
    for (const id of [...form.team]) if (!s.staff.some((p) => p.id === id && isAvailable(p))) form.team.delete(id);
    // The form arrives filled in; what the player or a preset chose stands.
    if (!form.category && !form.angle) {
      const fill = fillInProduct(s);
      Object.assign(form, { category: fill.category, angle: fill.angle, size: fill.size, model: fill.model ?? form.model, audience: form.audience ?? fill.audience ?? null });
      form.name = suggestName(form.category, s.era?.id, s.seed);
      form.namedFor = form.category;
    }
    // A suggested name follows the kind of app until the player types one of their own.
    if (!form.typed && form.namedFor !== form.category) {
      form.name = suggestName(form.category, s.era?.id, s.seed);
      form.namedFor = form.category;
    }
    if (!s.models[form.model]?.available || s.models[form.model]?.deprecated) form.model = MODELS.find((m) => s.models[m.id]?.available && !s.models[m.id]?.deprecated)?.id ?? form.model;

    // Name
    const nameInput = h('input.text', { value: form.name, maxlength: NAME_MAX, placeholder: 'Product name', title: `Up to ${NAME_MAX} characters`, oninput: (e) => { form.name = e.target.value; form.typed = true; newView.update(ctx.getState()); } });
    const nameRow = h('div.row', null, nameInput,
      h('button.btn.small', { onclick: () => { form.name = suggestName(form.category, ctx.getState().era.id, ctx.getState().seed); form.typed = false; nameInput.value = form.name; newView.update(ctx.getState()); }, title: 'Suggest a name' }, icon('dice'), ' Suggest'));

    const { avail, strip, team } = teamPicker(s);
    const { startBtn, note, maintNote } = startParts(bind);
    return h('div', null, preset ? starterHint() : null, pictureView({
      s, bind, form, refresh: refreshNew, modelNeeded: modelNeeded(), nameRow, startBtn, note, maintNote, blocker,
      // Who builds it with nobody picked, or nothing where picking somebody is the only way to start.
      standIn: (st) => (blocker(st) ? null : agentsHere(st) ? 'agents' : 'automation'),
      team: h('div', null, avail.length ? strip.el : null, avail.length ? team : h('div.empty', { text: 'Everyone is away.' })),
    }));
  }

  const starterHint = () => h('div.starterhint', null, icon('idea', { size: 18 }), h('span', { text: 'A good first product is picked for you: Email × Summarizer on ChatGBT, small, with both founders. Great combos earn stars once they launch. Press Start building, or change anything.' }));

  // Start building, why it can't, and what nobody on maintenance would mean.
  function startParts(bind) {
    const startBtn = h('button.btn.go.big', { onclick: () => start() }, icon('launch'), ' Start building');
    const note = h('div.faint.small');
    const words = h('span');
    const toSwitch = h('button.btn.small.blue.toautomation', { type: 'button', text: 'engineering automation', onclick: () => { ctx.sfx('click'); drafts.set(ctx.getState(), { ...form, team: null }); ctx.open('automation'); } });
    note.append(words);
    // Always laid out, so Start building stays put when the warning comes and goes.
    const maintNote = h('div.small.sumaint', { text: NO_MAINTENANCE_NOTE });
    bind((st) => {
      maintNote.style.visibility = leavesNoMaintenance(st, form.team) ? '' : 'hidden';
      const reason = blocker(st);
      startBtn.disabled = !!reason;
      const solo = !reason && form.team.size === 0;
      setClass(note, reason ? 'small bad-t blockwhy' : solo ? 'small good-t blockwhy' : 'faint small');
      // With nobody picked, the switch that would do instead is offered once it can be turned on.
      const offer = reason === NOBODY && canAutomate(st);
      // The slots already say what is being started.
      setText(words, offer ? `${NOBODY}, or turn on ` : reason ?? (solo ? `${agentsHere(st) ? 'Agents' : 'Automation'} will build this` : ''));
      if (offer !== toSwitch.isConnected && offer) note.append(toSwitch);
      else if (!offer) toSwitch.remove();
      // An empty line takes no room.
      note.hidden = !words.textContent;
    });
    return { startBtn, note, maintNote };
  }

  function teamPicker(s) {
    const team = h('div.picker');
    const avail = s.staff.filter(isAvailable);
    const rows = new Map(); // staff id -> { row, tag }
    // A squad chip and a row tap share form.team; this redraws the rows, the count and the chips from it.
    function refreshTeam() {
      for (const [id, r] of rows) {
        toggleClass(r.row, 'on', form.team.has(id));
        setText(r.tag, strip.squadOf(id)?.name ?? '');
      }
      strip.refresh();
      newView.update(ctx.getState());
    }
    const strip = createSquadStrip({ ctx, picked: form.team, pool: avail, onChange: refreshTeam });
    getPlan = () => strip.plan();
    for (const p of avail) {
      const onProj = p.assignment.type === 'project';
      const tag = h('span.sqtag');
      const row = h('button.pick', {
        onclick: () => { if (form.team.has(p.id)) form.team.delete(p.id); else form.team.add(p.id); refreshTeam(); },
        title: onProj ? `Currently on ${assignmentText(s, p)}. Picking moves them.` : doingText(s, p),
      },
      h('span.check', null, icon('check')),
      portrait(p, 30),
      (() => {
        const b = STATS.reduce((m, y) => ((p.skills?.[y.id] ?? 0) > (p.skills?.[m.id] ?? 0) ? y : m), STATS[0]);
        return h('span.pn', null, h('span.pnl', null, h('b', { text: p.name }), h('span.faint', { text: ` Lv${p.level}` })),
          h(`span.pjob${onProj ? '.onproj' : ''}`, { text: doingText(s, p) }),
          h('span.bestskill.pb', { title: `Best skill: ${b.skill} (drives ${b.product})` }, icon(b.icon, { size: 12 }), ` ${b.skill}`));
      })(),
      h('span.pr', { style: { background: ROLES[p.role]?.color } }),
      h('span.pm', null, moodFace(faceOf(p), 16)),
      tag);
      toggleClass(row, 'on', form.team.has(p.id));
      rows.set(p.id, { row, tag });
      team.append(row);
    }
    return { avail, strip, team };
  }

  // Angles carry ai: false for the pre-AI approaches; older data has no flag and always needs one.
  function modelNeeded() {
    const a = ANGLES.find((x) => x.id === form.angle);
    return a ? a.ai !== false : !ctx.getState().era;
  }

  // Checked live, so clearing the name or losing cash disables Start right away.
  // With engineering automation on, a new product builds with nobody picked.
  const autoBuilds = (s) => automatedProject(s, { kind: 'new' });
  const canAutomate = (s) => isUnlocked(s, 'automation') && automationCap(s, 'engineering') > 0;

  function blocker(s, { anyone = false } = {}) {
    if (!form.category) return 'Pick a category';
    if (!form.angle) return s.era ? 'Pick an approach' : 'Pick an AI angle';
    if (!anyone && audienceOn() && !form.audience) return 'Say who it\u2019s for';
    if (modelNeeded() && !(s.models[form.model]?.available && !s.models[form.model]?.deprecated)) return 'Pick a model vendor';
    if (!form.name.trim()) return 'Name it';
    if (form.name.trim().length > NAME_MAX) return `Names are up to ${NAME_MAX} characters`;
    if (s.cash < (B.sizes[form.size]?.cost ?? 0)) return 'Not enough cash';
    if ((!form.team || form.team.size === 0) && !autoBuilds(s)) return NOBODY;
    return null;
  }

  function start() {
    const why = blocker(ctx.getState());
    if (why) { ctx.toast(why, 'warn'); return; }
    // Taken before the project exists: which squads post as squads and who is assigned by hand.
    const plan = getPlan?.() ?? { squads: [], people: [...form.team] };
    const res = ctx.act({ type: 'startProject', kind: 'new', name: form.name.trim(), category: form.category, angle: form.angle, model: modelNeeded() ? form.model : null, size: form.size, ...(audienceOn() ? { audience: form.audience } : {}) });
    if (!res.ok) return;
    const s = ctx.getState();
    const proj = s.projects.find((j) => j.id === res.projectId);
    const done = proj ? commitPlan(ctx, plan, proj.id, form.team.size) : { placed: 0, wanted: form.team.size };
    if (done.placed < done.wanted) ctx.toast(`Only ${done.placed} of ${done.wanted} picked people could join ${proj?.name ?? 'the project'}.`, 'warn');
    ctx.sfx('confirm');
    form.name = suggestName(null, ctx.getState().era.id, ctx.getState().seed);
    form.team = null;
    form.angle = null;
    // The next form is filled in again from nothing.
    Object.assign(form, { category: null, typed: false, namedFor: null, audience: null });
    tab = 'projects';
    t.set(tab);
    render();
    // With the drawer out of the way time runs, the new work shows under the keys, and anything it raises
    // comes up over the office.
    ctx.closeDrawer?.();
  }

  function renderProjects(s, bind) {
    const out = [];
    if (!s.projects.length) out.push(h('div.empty', { text: 'Nothing in the works. Start a new product, or pick something below.' }));
    for (const j of s.projects) {
      const pct = h('span.num');
      const fill = h('i');
      const statEls = STAT_INFO.map((st) => {
        const v = h('b.num');
        const f = h('i', { style: { background: st.color } });
        return { st, v, f, el: h('div.pstat.named', { title: st.name }, h('span.skname', null, icon(st.icon, { size: 13 }), ` ${st.name}`), h('div.bar', null, f), v) };
      });
      const people = s.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
      const addSel = picker({
        key: `add:${j.id}`, className: 'addsel', placeholder: '+ Add person', keepValue: false, title: 'Put someone on this project',
        options: s.staff.filter((p) => isAvailable(p) && !(p.assignment.type === 'project' && p.assignment.targetId === j.id))
          .map((p) => {
            const best = STATS.reduce((a, x) => ((p.skills?.[x.id] ?? 0) > (p.skills?.[a.id] ?? 0) ? x : a), STATS[0]);
            const idle = p.assignment.type === 'idle';
            return personOption(p, { sub: idle ? `Best at ${best.skill}` : assignmentText(s, p), stat: `${best.skill.slice(0, 5)} ${Math.round(p.skills?.[best.id] ?? 0)}` });
          }),
        onChange: (id) => ctx.act({ type: 'assign', staffId: id, assignment: { type: 'project', targetId: j.id } }),
      }).el;
      const crew = h('div.crew', null, ...people.map((p) => h('span.crewmate', { title: `${p.name}: click to take off this project` },
        portrait(p, 26), h('span', { text: p.name.split(' ')[0] }),
        h('button.x', { onclick: () => ctx.act({ type: 'assign', staffId: p.id, assignment: { type: ROLES[p.role]?.defaultAssignment ?? 'idle', targetId: null } }) }, icon('close', { size: 12 })))),
      people.length ? null : automatedProject(s, j) ? h('span.small.muted', { text: agentsHere(s) ? 'Agents are building this.' : 'Automation is building this.' }) : h('span.bad-t.small', { text: 'Nobody is working on this!' }), addSel,
      (s.squads ?? []).length ? h('button.btn.small.blue.addpeople-btn', { title: 'Pick people, or a whole squad', onclick: () => { ctx.sfx('click'); openAddPeople(ctx, j.id); } }, icon('team', { size: 14 }), ' Add people') : null,
      staffUpPool(s).length > 1 ? h('button.btn.small.blue.staffup-btn', { title: 'Move several people from maintenance or idle', onclick: () => { ctx.sfx('click'); openStaffUp(ctx, j.id); } }, icon('menu.staff', { size: 14 }), ' Staff up') : null);
      // A squad posted here gets a chip: its name and how many of it are on the project. Tap opens it.
      const squadChips = (s.squads ?? []).filter((q) => q.posting.type === 'project' && q.posting.targetId === j.id).map((q) => {
        const on = q.memberIds.filter((id) => people.some((p) => p.id === id)).length;
        return h('button.pill.squadpill.projsq', { type: 'button', title: 'Open this squad', onclick: () => ctx.open('staff', { tab: 'squads', squadId: q.id }) },
          icon('team', { size: 12 }), ` ${q.name} · ${on} of ${q.memberIds.length}`);
      });
      // What a new product is; any other kind is told by its chip alone.
      const meta = j.kind === 'new' ? `${CATEGORY[j.category]?.name ?? j.category} × ${ANGLES.find((a) => a.id === j.angle)?.name ?? j.angle}${j.model ? ` · ${MODEL[j.model]?.name ?? j.model}` : ''}` : null;
      // Who it is for, and how the work so far fits them. An update goes by the product's audience.
      const updated = j.kind === 'update' ? s.products.find((p) => p.id === j.productId) : null;
      const forWhom = audienceOn() ? (j.kind === 'new' ? j.audience : updated?.audience) : null;
      const who = forWhom ? fitProgress(forWhom, audienceFit(s, j, forWhom), j.angle ?? updated?.angle) : null;
      out.push(h('div.card.proj', { dataset: { project: j.id } },
        h('div.row', null, h('span.pill.ink', { text: KIND_LABEL[j.kind] ?? j.kind }), h('b.ptitle', { text: projectLabel(s, j) }), ...squadChips, meta ? h('span.faint.small', { text: meta }) : null, h('span.spacer'), pct,
          // Cancelling loses the progress, so it takes a second tap to confirm.
          confirmButton('Cancel', 'Lose progress?', 'small.danger.pcancel', () => { if (ctx.act({ type: 'cancelProject', projectId: j.id }).ok) ctx.sfx('close'); })),
        testWork(j) ? h('div.small.testwork', { text: testWork(j) }) : null,
        h('div.bar.thick', null, fill),
        j.kind === 'new' || j.kind === 'update' ? h('div.pstats', null, ...statEls.map((x) => x.el)) : null,
        who?.el ?? null,
        j.compatibility ? h('div.small.legacy-compat', { text: `${WEB2_COPY.legacy_compat.name}: +${Math.round((j.compatibility.factor - 1) * 100)}% work, included in the total. ${WEB2_COPY.web2_best_viewed.text}` }) : null,
        crew));
      bind((st) => {
        const cur = st.projects.find((x) => x.id === j.id);
        if (!cur) return;
        const f = cur.pointsNeeded > 0 ? cur.progress / cur.pointsNeeded : 0;
        setWidth(fill, f);
        setText(pct, testWait(st, cur) ?? `${Math.floor(Math.min(1, f) * 100)}%  ${fmtNum(cur.progress)}/${fmtNum(cur.pointsNeeded)}`);
        const mx = Math.max(1, ...STAT_INFO.map((x) => cur.stats?.[x.id] ?? 0));
        for (const x of statEls) { const v = cur.stats?.[x.st.id] ?? 0; setWidth(x.f, v / mx); setText(x.v, Math.round(v)); }
        // Only a first launch is paid for, at the price agreed when it started; an update's campaign is free.
        who?.set(audienceFit(st, cur, forWhom), cur.kind === 'update'
          ? { free: audienceCampaign(st, forWhom).name } : { name: audienceCampaign(st, forWhom).name, price: cur.audienceCost ?? null, cash: st.cash });
      });
    }

    // Other kinds of work
    if (y2kSeason(s)) out.push(h('div.card', { dataset: { projectKind: 'y2k_compliance' } },
      h('b', { text: 'Y2K compliance contracts' }),
      h('p.small', { text: `${Y2K_PROJECT.desc} ${B.y2k.contractPoints} work points; pays ${fmtMoney(B.y2k.contractFee)} on completion. ${Math.max(0, B.y2k.contractLimit - (s.flags.y2k?.contracts ?? 0))} contracts left. Assign people after starting.` }),
      h('button.btn.blue', { disabled: !y2kProjectOpen(s), onclick: () => startKind({ kind: 'y2k_compliance' }) }, 'Start compliance contract')));
    const live = s.products.filter((p) => !p.killed);
    const updSel = picker({
      // An advisor option naming a product picks it here.
      key: 'update-product', value: live.some((p) => p.id === arg?.productId) ? arg.productId : live[0]?.id ?? '', title: 'Which product to update',
      options: live.map((p) => ({ value: p.id, label: `${p.name} v${p.version}`, stat: `score ${p.score.toFixed(1)}`, icon: 'update' })),
    });
    const migr = live.filter((p) => p.migrationDueWeek !== null && p.migrationDueWeek !== undefined);
    // An advisor option naming a product lands on its migration row when one is due (the option is
    // then "Start the migration"), else on Update a product.
    const argMigrates = migr.some((p) => p.id === arg?.productId);
    const other = h('div.grid.others', null,
      h('div.card.other', { dataset: !argMigrates && live.some((p) => p.id === arg?.productId) ? { product: arg.productId } : {} },
        h('b', null, icon('update'), ' Update a product'),
        h('span.small.muted', { text: 'Makes it fresh again and gets new reviews.' }),
        live.length ? h('div.row', null, updSel.el, h('button.btn.small.blue', { onclick: () => startKind({ kind: 'update', productId: updSel.value }) }, 'Start')) : h('span.faint.small', { text: 'No live products yet.' })),
      // Migration is about a vendor's model version: with no live product built on one (the early eras), no card.
      !live.some((p) => p.model) && !migr.length ? null : h('div.card.other', null,
        h('b', null, icon('migrate'), ' Model migration'),
        h('span.small.muted', { text: 'Vendors retire old versions. Skip a migration and the product breaks more every week.' }),
        migr.length ? h('div.col', null, ...migr.map((p) => h('div.row', { dataset: p.id === arg?.productId ? { product: p.id } : {} },
          h('span.small', { text: `${p.name}: due ${p.migrationDueWeek <= s.week ? 'NOW' : `in ${p.migrationDueWeek - s.week}w`}`, class: p.migrationDueWeek <= s.week ? 'bad-t small' : 'warn-t small' }),
          h('button.btn.small.blue', { onclick: () => startKind({ kind: 'migration', productId: p.id }) }, 'Migrate'))))
          : h('span.faint.small', { text: 'Nothing due.' })),
      h('div.card.other', null,
        h('b', null, icon('refactor'), ' Refactor'),
        h('span.small.muted', { text: `Humans read and clean the code. Cleans up messy code (now ${Math.round(s.comprehensionDebt)}).` }),
        h('button.btn.small.blue', { onclick: () => startKind({ kind: 'refactor' }) }, 'Start refactor')),
      h('div.card.other', null,
        h('b', null, icon('craft'), ' Craft project'),
        h('span.small.muted', { text: 'A lovingly hand-made side project. Big meaning boost for whoever builds it.' }),
        h('button.btn.small.blue', { onclick: () => startKind({ kind: 'craft' }) }, 'Start craft project')));
    // On the screen Marketing is a tab of this menu, and each live product opens it picked.
    // A failing product the player left is off "things need you", so it keeps a mark here.
    const isLeft = ctx.leftNeeds?.for(s);
    const failing = (p) => p.health < B.needsYou.health && !!isLeft?.(`weak:${p.id}`);
    const promote = (!s.unlocks || s.unlocks.marketing != null) && canPromote(s);
    if (live.length && (promote || live.some(failing))) out.push(h('div.section.newonly', { style: { marginTop: '1em' } }, h('h3', null, 'Live products'),
      ...live.map((p) => h('div.row.liverow', { dataset: { live: p.id } }, h('b', { text: `${p.name} v${p.version}` }), h('span.small.muted', { text: `score ${p.score.toFixed(1)}` }),
        failing(p) ? h('span.small.bad-t.leftmark', { text: brokenTime(s, p).words }) : null, h('span.spacer'),
        promote ? h('button.btn.small.blue.promote', { type: 'button', onclick: () => ctx.open('marketing', { productId: p.id }) }, 'Promote') : null))));
    out.push(h('div.section', { style: { marginTop: '1em' } }, h('h3', null, 'Start other work'), other));
    return out;
  }

  function startKind(action) {
    const res = ctx.act({ type: 'startProject', ...action });
    if (res.ok) ctx.sfx('confirm');
  }

  render();
  return {
    el: host,
    tabs: t.el,
    update(s) {
      inventoryLink.hidden = inventoryHidden(s);
      t.setLabel('projects', `Projects (${s.projects.length})`);
      // The last product can be killed while the list is up, which leaves only the form.
      if (!viewFor().el.isConnected && host.isConnected) { render(); return; }
      firstTab();
      viewFor().update(s);
    },
  };
}
